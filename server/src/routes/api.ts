import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { pool } from '../config/db';
import { authenticate, authorize, signToken, AuthRequest } from '../middleware/auth';
import { generateAvailableSlots } from '../services/slotService';
import {
  createSlotHold,
  confirmBooking,
  transitionBookingStatus,
  rescheduleBookingAtomic,
} from '../services/bookingService';
import { buildIcsContent, buildGoogleCalendarUrl } from '../services/icsService';
import { bookingQueue } from '../jobs/scheduler';

export const apiRouter = Router();

// --- AUTH ---
apiRouter.post('/auth/register', async (req, res) => {
  const { name, email, password, role = 'CUSTOMER', timezone = 'Asia/Karachi', category, bio, location } =
    req.body;
  if (!['CUSTOMER', 'PROVIDER'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  const hash = await bcrypt.hash(password, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const userRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role, timezone)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role, timezone`,
      [name, email.toLowerCase(), hash, role, timezone]
    );
    const user = userRes.rows[0];
    if (role === 'PROVIDER') {
      await client.query(
        `INSERT INTO providers (user_id, category, bio, location, is_approved) VALUES ($1, $2, $3, $4, FALSE)`,
        [user.id, category || 'General', bio || '', location || '']
      );
    }
    await client.query('COMMIT');
    res.status(201).json({ user, token: signToken({ id: user.id, role: user.role, email: user.email }) });
  } catch (err: any) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.detail || err.message });
  } finally {
    client.release();
  }
});

apiRouter.post('/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const result = await pool.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({
    token: signToken({ id: user.id, role: user.role, email: user.email }),
    user: { id: user.id, name: user.name, email: user.email, role: user.role, timezone: user.timezone },
  });
});

apiRouter.post('/auth/forgot-password', async (req, res) => {
  const { email } = req.body;
  const token = crypto.randomBytes(24).toString('hex');
  await pool.query(
    `UPDATE users SET reset_token = $1, reset_token_expires = NOW() + INTERVAL '1 hour' WHERE email = $2`,
    [token, email?.toLowerCase()]
  );
  await bookingQueue.add('send-email', {
    to: email,
    subject: 'Password Reset Request',
    html: `<p>Use this reset token: <b>${token}</b></p>`,
  });
  res.json({ message: 'If email exists, reset instructions have been sent.' });
});

apiRouter.post('/auth/reset-password', async (req, res) => {
  const { token, newPassword } = req.body;
  const hash = await bcrypt.hash(newPassword, 10);
  const resUpdate = await pool.query(
    `UPDATE users SET password_hash = $1, reset_token = NULL, reset_token_expires = NULL
     WHERE reset_token = $2 AND reset_token_expires > NOW() RETURNING id`,
    [hash, token]
  );
  if (resUpdate.rowCount === 0) return res.status(400).json({ error: 'Invalid or expired reset token' });
  res.json({ message: 'Password updated successfully' });
});

apiRouter.put('/profile', authenticate, async (req: AuthRequest, res) => {
  const { name, avatar_url, timezone } = req.body;
  const updated = await pool.query(
    `UPDATE users SET name = COALESCE($1, name), avatar_url = COALESCE($2, avatar_url), timezone = COALESCE($3, timezone)
     WHERE id = $4 RETURNING id, name, email, role, avatar_url, timezone`,
    [name, avatar_url, timezone, req.user!.id]
  );
  res.json(updated.rows[0]);
});

// --- PUBLIC DIRECTORY & SLOTS ---
apiRouter.get('/providers', async (req, res) => {
  const { search = '', category = '' } = req.query;
  const rows = await pool.query(
    `SELECT p.*, u.name, u.timezone
     FROM providers p
     JOIN users u ON u.id = p.user_id
     WHERE p.is_approved = TRUE
       AND ($1 = '' OR p.category ILIKE $1)
       AND ($2 = '' OR u.name ILIKE $2 OR p.bio ILIKE $2)`,
    [category, `%${search}%`]
  );
  res.json(rows.rows);
});

apiRouter.get('/providers/:id', async (req, res) => {
  const prov = await pool.query(
    `SELECT p.*, u.name, u.timezone FROM providers p JOIN users u ON u.id = p.user_id WHERE p.id = $1`,
    [req.params.id]
  );
  if (prov.rowCount === 0) return res.status(404).json({ error: 'Provider not found' });
  const services = await pool.query('SELECT * FROM services WHERE provider_id = $1', [req.params.id]);
  res.json({ ...prov.rows[0], services: services.rows });
});

// Efficient Slot Generation Endpoint (no N+1)
apiRouter.get('/providers/:id/slots', async (req, res) => {
  const { serviceId, startDate, endDate, customerTimezone = 'UTC' } = req.query as Record<string, string>;
  const providerId = Number(req.params.id);

  const [provRes, svcRes, rulesRes, exRes, busyRes] = await Promise.all([
    pool.query(
      `SELECT p.*, u.timezone FROM providers p JOIN users u ON u.id = p.user_id WHERE p.id = $1`,
      [providerId]
    ),
    pool.query('SELECT * FROM services WHERE id = $1 AND provider_id = $2', [serviceId, providerId]),
    pool.query('SELECT * FROM availability_rules WHERE provider_id = $1', [providerId]),
    pool.query(
      `SELECT to_char(exception_date, 'YYYY-MM-DD') as exception_date, is_unavailable, start_time, end_time
       FROM availability_exceptions WHERE provider_id = $1 AND exception_date BETWEEN $2 AND $3`,
      [providerId, startDate, endDate]
    ),
    pool.query(
      `SELECT start_utc, blocked_end_utc FROM bookings
       WHERE provider_id = $1 AND status IN ('PENDING', 'CONFIRMED')
         AND start_utc >= ($2::date - INTERVAL '1 day') AND blocked_end_utc <= ($3::date + INTERVAL '2 days')
       UNION ALL
       SELECT start_utc, blocked_end_utc FROM slot_holds
       WHERE provider_id = $1 AND expires_at > NOW()`,
      [providerId, startDate, endDate]
    ),
  ]);

  if (provRes.rowCount === 0 || svcRes.rowCount === 0) {
    return res.status(404).json({ error: 'Provider or service not found' });
  }

  const prov = provRes.rows[0];
  const svc = svcRes.rows[0];

  const slots = generateAvailableSlots({
    startDate,
    endDate,
    providerTimezone: prov.timezone,
    customerTimezone,
    durationMinutes: svc.duration_minutes,
    bufferMinutes: svc.buffer_minutes,
    minNoticeMinutes: prov.min_notice_minutes,
    maxAdvanceDays: prov.max_advance_days,
    rules: rulesRes.rows,
    exceptions: exRes.rows,
    busyIntervals: busyRes.rows,
  });

  res.json(slots);
});

// --- PROVIDER MANAGEMENT (Enforced ownership) ---
apiRouter.post('/provider/services', authenticate, authorize('PROVIDER'), async (req: AuthRequest, res) => {
  const { name, description, duration_minutes, buffer_minutes = 0, price } = req.body;
  const prov = await pool.query('SELECT id FROM providers WHERE user_id = $1', [req.user!.id]);
  const created = await pool.query(
    `INSERT INTO services (provider_id, name, description, duration_minutes, buffer_minutes, price)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [prov.rows[0].id, name, description, duration_minutes, buffer_minutes, price]
  );
  res.status(201).json(created.rows[0]);
});

apiRouter.post('/provider/availability', authenticate, authorize('PROVIDER'), async (req: AuthRequest, res) => {
  const { day_of_week, start_time, end_time } = req.body;
  if (start_time >= end_time) return res.status(400).json({ error: 'Start time must be before end time' });

  const prov = await pool.query('SELECT id FROM providers WHERE user_id = $1', [req.user!.id]);
  const providerId = prov.rows[0].id;

  // Reject overlapping time ranges on the server
  const overlap = await pool.query(
    `SELECT id FROM availability_rules
     WHERE provider_id = $1 AND day_of_week = $2 AND start_time < $4::time AND end_time > $3::time`,
    [providerId, day_of_week, start_time, end_time]
  );
  if (overlap.rowCount! > 0) return res.status(400).json({ error: 'Overlapping availability range' });

  const inserted = await pool.query(
    `INSERT INTO availability_rules (provider_id, day_of_week, start_time, end_time)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [providerId, day_of_week, start_time, end_time]
  );
  res.status(201).json(inserted.rows[0]);
});

apiRouter.get('/provider/dashboard', authenticate, authorize('PROVIDER'), async (req: AuthRequest, res) => {
  const prov = await pool.query('SELECT id FROM providers WHERE user_id = $1', [req.user!.id]);
  const providerId = prov.rows[0].id;

  const [bookings, stats] = await Promise.all([
    pool.query(
      `SELECT b.*, u.name AS customer_name, u.email AS customer_email, s.name AS service_name
       FROM bookings b
       JOIN users u ON u.id = b.customer_id
       JOIN services s ON s.id = b.service_id
       WHERE b.provider_id = $1 ORDER BY b.start_utc ASC`,
      [providerId]
    ),
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE start_utc >= DATE_TRUNC('week', NOW())) AS bookings_this_week,
         ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'CANCELLED') / NULLIF(COUNT(*), 0), 2) AS cancellation_rate
       FROM bookings WHERE provider_id = $1`,
      [providerId]
    ),
  ]);

  res.json({ bookings: bookings.rows, stats: stats.rows[0] });
});

// --- BOOKINGS & HOLDS ---
apiRouter.post('/holds', authenticate, authorize('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const hold = await createSlotHold({ ...req.body, customerId: req.user!.id });
    res.status(201).json(hold);
  } catch (err: any) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

apiRouter.post('/bookings', authenticate, authorize('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const booking = await confirmBooking({ ...req.body, customerId: req.user!.id });
    await bookingQueue.add('send-email', {
      to: req.user!.email,
      subject: 'Booking Confirmed',
      html: `<p>Your booking #${booking.id} is confirmed for ${booking.start_utc} UTC.</p>`,
    });
    res.status(201).json(booking);
  } catch (err: any) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

apiRouter.get('/bookings/my', authenticate, authorize('CUSTOMER'), async (req: AuthRequest, res) => {
  const rows = await pool.query(
    `SELECT b.*, s.name AS service_name, s.price, u.name AS provider_name, p.location
     FROM bookings b
     JOIN services s ON s.id = b.service_id
     JOIN providers p ON p.id = b.provider_id
     JOIN users u ON u.id = p.user_id
     WHERE b.customer_id = $1 ORDER BY b.start_utc DESC`,
    [req.user!.id]
  );
  const enriched = rows.rows.map((b) => ({
    ...b,
    googleCalendarUrl: buildGoogleCalendarUrl({
      title: `${b.service_name} with ${b.provider_name}`,
      description: `Booking #${b.id}`,
      location: b.location,
      startUtc: b.start_utc,
      endUtc: b.end_utc,
    }),
  }));
  res.json(enriched);
});

apiRouter.get('/bookings/:id/ics', authenticate, async (req: AuthRequest, res) => {
  const row = await pool.query(
    `SELECT b.*, s.name AS service_name, u.name AS provider_name, p.location
     FROM bookings b
     JOIN services s ON s.id = b.service_id
     JOIN providers p ON p.id = b.provider_id
     JOIN users u ON u.id = p.user_id
     WHERE b.id = $1`,
    [req.params.id]
  );
  if (row.rowCount === 0) return res.status(404).send('Not found');
  const b = row.rows[0];
  const ics = buildIcsContent({
    bookingId: b.id,
    title: `${b.service_name} with ${b.provider_name}`,
    description: `Booking #${b.id}`,
    location: b.location,
    startUtc: b.start_utc,
    endUtc: b.end_utc,
  });
  res.setHeader('Content-Type', 'text/calendar');
  res.setHeader('Content-Disposition', `attachment; filename="booking-${b.id}.ics"`);
  res.send(ics);
});

apiRouter.patch('/bookings/:id/status', authenticate, async (req: AuthRequest, res) => {
  try {
    const updated = await transitionBookingStatus({
      bookingId: Number(req.params.id),
      toStatus: req.body.status,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      note: req.body.note,
    });
    res.json(updated);
  } catch (err: any) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

apiRouter.post('/bookings/:id/reschedule', authenticate, authorize('CUSTOMER'), async (req: AuthRequest, res) => {
  try {
    const newBooking = await rescheduleBookingAtomic({
      bookingId: Number(req.params.id),
      newStartUtc: req.body.newStartUtc,
      actorId: req.user!.id,
    });
    res.json(newBooking);
  } catch (err: any) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

// --- ADMIN ---
apiRouter.get('/admin/overview', authenticate, authorize('ADMIN'), async (_req, res) => {
  const [users, providers, bookings] = await Promise.all([
    pool.query('SELECT id, name, email, role, timezone, created_at FROM users ORDER BY id'),
    pool.query(
      `SELECT p.*, u.name, u.email FROM providers p JOIN users u ON u.id = p.user_id ORDER BY p.id`
    ),
    pool.query('SELECT * FROM bookings ORDER BY created_at DESC LIMIT 100'),
  ]);
  res.json({ users: users.rows, providers: providers.rows, bookings: bookings.rows });
});

apiRouter.patch('/admin/providers/:id/approve', authenticate, authorize('ADMIN'), async (req, res) => {
  const updated = await pool.query('UPDATE providers SET is_approved = $1 WHERE id = $2 RETURNING *', [
    req.body.is_approved ?? true,
    req.params.id,
  ]);
  res.json(updated.rows[0]);
});
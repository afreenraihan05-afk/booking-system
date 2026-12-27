import { pool } from '../config/db';
import { DateTime } from 'luxon';

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';

const VALID_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'CANCELLED', 'NO_SHOW'],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Creates a temporary 5-minute hold using a PostgreSQL transaction + row lock.
 */
export async function createSlotHold(params: {
  providerId: number;
  serviceId: number;
  customerId: number;
  startUtc: string;
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the provider row to serialize concurrent booking requests for this provider
    const provRes = await client.query('SELECT id FROM providers WHERE id = $1 FOR UPDATE', [
      params.providerId,
    ]);
    if (provRes.rowCount === 0) throw new Error('Provider not found');

    const svcRes = await client.query(
      'SELECT duration_minutes, buffer_minutes FROM services WHERE id = $1 AND provider_id = $2',
      [params.serviceId, params.providerId]
    );
    if (svcRes.rowCount === 0) throw new Error('Service not found');

    const { duration_minutes, buffer_minutes } = svcRes.rows[0];
    const start = DateTime.fromISO(params.startUtc, { zone: 'utc' });
    const end = start.plus({ minutes: duration_minutes });
    const blockedEnd = start.plus({ minutes: duration_minutes + buffer_minutes });
    const expiresAt = DateTime.utc().plus({ minutes: 5 });

    // Clean up expired holds first
    await client.query('DELETE FROM slot_holds WHERE provider_id = $1 AND expires_at <= NOW()', [
      params.providerId,
    ]);

    // Ensure no overlap with active bookings
    const conflictBooking = await client.query(
      `SELECT id FROM bookings
       WHERE provider_id = $1
         AND status IN ('PENDING', 'CONFIRMED')
         AND tstzrange(start_utc, blocked_end_utc, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')`,
      [params.providerId, start.toISO(), blockedEnd.toISO()]
    );
    if (conflictBooking.rowCount! > 0) {
      const err: any = new Error('Slot is already booked');
      err.statusCode = 409;
      throw err;
    }

    // Insert hold (EXCLUDE constraint also guards against concurrent holds)
    const holdRes = await client.query(
      `INSERT INTO slot_holds (provider_id, service_id, customer_id, start_utc, end_utc, blocked_end_utc, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        params.providerId,
        params.serviceId,
        params.customerId,
        start.toISO(),
        end.toISO(),
        blockedEnd.toISO(),
        expiresAt.toISO(),
      ]
    );

    await client.query('COMMIT');
    return holdRes.rows[0];
  } catch (err: any) {
    await client.query('ROLLBACK');
    if (err.code === '23P01') {
      err.statusCode = 409;
      err.message = 'This time slot was just held or booked by another customer.';
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Confirms a booking directly or from an active hold inside a locked transaction.
 */
export async function confirmBooking(params: {
  providerId: number;
  serviceId: number;
  customerId: number;
  startUtc: string;
  holdId?: number;
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Serialize writes per provider
    await client.query('SELECT id FROM providers WHERE id = $1 FOR UPDATE', [params.providerId]);

    const svcRes = await client.query(
      'SELECT duration_minutes, buffer_minutes FROM services WHERE id = $1 AND provider_id = $2',
      [params.serviceId, params.providerId]
    );
    if (svcRes.rowCount === 0) throw new Error('Service not found');

    const { duration_minutes, buffer_minutes } = svcRes.rows[0];
    const start = DateTime.fromISO(params.startUtc, { zone: 'utc' });
    const end = start.plus({ minutes: duration_minutes });
    const blockedEnd = start.plus({ minutes: duration_minutes + buffer_minutes });

    // Remove expired holds & customer's own hold if confirming from hold
    await client.query('DELETE FROM slot_holds WHERE provider_id = $1 AND expires_at <= NOW()', [
      params.providerId,
    ]);
    if (params.holdId) {
      const delHold = await client.query(
        'DELETE FROM slot_holds WHERE id = $1 AND customer_id = $2 RETURNING id',
        [params.holdId, params.customerId]
      );
      if (delHold.rowCount === 0) {
        const err: any = new Error('Slot hold expired or invalid');
        err.statusCode = 409;
        throw err;
      }
    } else {
      // Check if another user holds this slot
      const activeHold = await client.query(
        `SELECT id FROM slot_holds
         WHERE provider_id = $1 AND customer_id != $2 AND expires_at > NOW()
           AND tstzrange(start_utc, blocked_end_utc, '[)') && tstzrange($3::timestamptz, $4::timestamptz, '[)')`,
        [params.providerId, params.customerId, start.toISO(), blockedEnd.toISO()]
      );
      if (activeHold.rowCount! > 0) {
        const err: any = new Error('Slot is currently held by another customer');
        err.statusCode = 409;
        throw err;
      }
    }

    // Insert booking; EXCLUDE USING gist constraint prevents double booking even under race conditions
    const bookRes = await client.query(
      `INSERT INTO bookings (provider_id, service_id, customer_id, start_utc, end_utc, blocked_end_utc, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'CONFIRMED')
       RETURNING *`,
      [params.providerId, params.serviceId, params.customerId, start.toISO(), end.toISO(), blockedEnd.toISO()]
    );

    const booking = bookRes.rows[0];
    await client.query(
      `INSERT INTO booking_status_logs (booking_id, from_status, to_status, actor_id, note)
       VALUES ($1, NULL, 'CONFIRMED', $2, 'Initial booking confirmation')`,
      [booking.id, params.customerId]
    );

    await client.query('COMMIT');
    return booking;
  } catch (err: any) {
    await client.query('ROLLBACK');
    if (err.code === '23P01') {
      err.statusCode = 409;
      err.message = 'Double booking prevented: slot is already taken.';
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Transitions booking state with server-side policy & audit logging.
 */
export async function transitionBookingStatus(params: {
  bookingId: number;
  toStatus: BookingStatus;
  actorId: number;
  actorRole: 'CUSTOMER' | 'PROVIDER' | 'ADMIN';
  note?: string;
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `SELECT b.*, p.cancellation_cutoff_hours, p.user_id AS provider_user_id
       FROM bookings b
       JOIN providers p ON p.id = b.provider_id
       WHERE b.id = $1 FOR UPDATE`,
      [params.bookingId]
    );
    if (res.rowCount === 0) throw new Error('Booking not found');
    const booking = res.rows[0];

    if (params.actorRole === 'CUSTOMER' && booking.customer_id !== params.actorId) {
      throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
    }
    if (params.actorRole === 'PROVIDER' && booking.provider_user_id !== params.actorId) {
      throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
    }

    if (!canTransition(booking.status, params.toStatus)) {
      throw Object.assign(
        new Error(`Invalid transition from ${booking.status} to ${params.toStatus}`),
        { statusCode: 400 }
      );
    }

    // Enforce cancellation cutoff for customers
    if (params.actorRole === 'CUSTOMER' && params.toStatus === 'CANCELLED') {
      const hoursLeft = DateTime.fromJSDate(booking.start_utc).diff(DateTime.utc(), 'hours').hours;
      if (hoursLeft < booking.cancellation_cutoff_hours) {
        throw Object.assign(
          new Error(`Cannot cancel within ${booking.cancellation_cutoff_hours} hours of appointment`),
          { statusCode: 400 }
        );
      }
    }

    const updated = await client.query(
      `UPDATE bookings SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [params.toStatus, params.bookingId]
    );

    await client.query(
      `INSERT INTO booking_status_logs (booking_id, from_status, to_status, actor_id, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [params.bookingId, booking.status, params.toStatus, params.actorId, params.note || null]
    );

    await client.query('COMMIT');
    return updated.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Atomic reschedule: old slot is ONLY cancelled if new slot is secured in the same transaction.
 */
export async function rescheduleBookingAtomic(params: {
  bookingId: number;
  newStartUtc: string;
  actorId: number;
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const oldRes = await client.query(
      `SELECT b.*, s.duration_minutes, s.buffer_minutes, p.cancellation_cutoff_hours
       FROM bookings b
       JOIN services s ON s.id = b.service_id
       JOIN providers p ON p.id = b.provider_id
       WHERE b.id = $1 FOR UPDATE`,
      [params.bookingId]
    );
    if (oldRes.rowCount === 0) throw new Error('Booking not found');
    const oldBooking = oldRes.rows[0];

    if (oldBooking.customer_id !== params.actorId) {
      throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
    }
    if (!['PENDING', 'CONFIRMED'].includes(oldBooking.status)) {
      throw Object.assign(new Error('Only active bookings can be rescheduled'), { statusCode: 400 });
    }

    const hoursLeft = DateTime.fromJSDate(oldBooking.start_utc).diff(DateTime.utc(), 'hours').hours;
    if (hoursLeft < oldBooking.cancellation_cutoff_hours) {
      throw Object.assign(
        new Error(`Reschedule cutoff (${oldBooking.cancellation_cutoff_hours}h) has passed`),
        { statusCode: 400 }
      );
    }

    // Lock provider row
    await client.query('SELECT id FROM providers WHERE id = $1 FOR UPDATE', [oldBooking.provider_id]);

    const newStart = DateTime.fromISO(params.newStartUtc, { zone: 'utc' });
    const newEnd = newStart.plus({ minutes: oldBooking.duration_minutes });
    const newBlockedEnd = newStart.plus({
      minutes: oldBooking.duration_minutes + oldBooking.buffer_minutes,
    });

    // 1. Cancel old booking first inside transaction (rolled back automatically if step 2 fails!)
    await client.query(`UPDATE bookings SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1`, [
      oldBooking.id,
    ]);
    await client.query(
      `INSERT INTO booking_status_logs (booking_id, from_status, to_status, actor_id, note)
       VALUES ($1, $2, 'CANCELLED', $3, 'Cancelled due to reschedule')`,
      [oldBooking.id, oldBooking.status, params.actorId]
    );

    // 2. Insert new booking (if conflict occurs, ROLLBACK keeps old booking intact!)
    const newRes = await client.query(
      `INSERT INTO bookings (provider_id, service_id, customer_id, start_utc, end_utc, blocked_end_utc, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'CONFIRMED')
       RETURNING *`,
      [
        oldBooking.provider_id,
        oldBooking.service_id,
        oldBooking.customer_id,
        newStart.toISO(),
        newEnd.toISO(),
        newBlockedEnd.toISO(),
      ]
    );

    await client.query(
      `INSERT INTO booking_status_logs (booking_id, from_status, to_status, actor_id, note)
       VALUES ($1, NULL, 'CONFIRMED', $2, $3)`,
      [newRes.rows[0].id, params.actorId, `Rescheduled from booking #${oldBooking.id}`]
    );

    await client.query('COMMIT');
    return newRes.rows[0];
  } catch (err: any) {
    await client.query('ROLLBACK');
    if (err.code === '23P01') {
      err.statusCode = 409;
      err.message = 'New slot is unavailable. Your original booking remains unchanged.';
    }
    throw err;
  } finally {
    client.release();
  }
}
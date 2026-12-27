// server/src/seed.ts (1 admin, 2 providers with availability, 1 customer, sample bookings)
import bcrypt from 'bcryptjs';
import { pool } from './config/db';
import { DateTime } from 'luxon';

async function seed() {
  const hash = await bcrypt.hash('Password123!', 10);
  await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');

  // 1. Admin
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role, timezone)
     VALUES ('System Admin', 'admin@demo.com', $1, 'ADMIN', 'Asia/Karachi')`,
    [hash]
  );

  // 2. Two Providers
  const p1User = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, timezone)
     VALUES ('Dr. Ayesha Khan', 'ayesha@demo.com', $1, 'PROVIDER', 'Asia/Karachi') RETURNING id`,
    [hash]
  );
  const p2User = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, timezone)
     VALUES ('Ali Raza (Career Coach)', 'ali@demo.com', $1, 'PROVIDER', 'America/New_York') RETURNING id`,
    [hash]
  );

  const p1 = await pool.query(
    `INSERT INTO providers (user_id, category, bio, location, is_approved)
     VALUES ($1, 'Clinic', 'General Physician with 10+ years experience.', 'Lahore, PK', TRUE) RETURNING id`,
    [p1User.rows[0].id]
  );
  const p2 = await pool.query(
    `INSERT INTO providers (user_id, category, bio, location, is_approved)
     VALUES ($1, 'Consultant', 'Tech interview & resume mentor.', 'Remote / NY', TRUE) RETURNING id`,
    [p2User.rows[0].id]
  );

  const s1 = await pool.query(
    `INSERT INTO services (provider_id, name, description, duration_minutes, buffer_minutes, price)
     VALUES ($1, 'Medical Consultation', '30 min checkup', 30, 10, 2500) RETURNING id`,
    [p1.rows[0].id]
  );
  await pool.query(
    `INSERT INTO services (provider_id, name, description, duration_minutes, buffer_minutes, price)
     VALUES ($1, 'Mock Interview', '45 min technical mock', 45, 15, 50)`,
    [p2.rows[0].id]
  );

  // Mon-Fri weekly rules (09:00-13:00 & 14:00-17:00)
  for (const provId of [p1.rows[0].id, p2.rows[0].id]) {
    for (const day of [1, 2, 3, 4, 5]) {
      await pool.query(
        `INSERT INTO availability_rules (provider_id, day_of_week, start_time, end_time)
         VALUES ($1, $2, '09:00', '13:00'), ($1, $2, '14:00', '17:00')`,
        [provId, day]
      );
    }
  }

  // 3. One Customer
  const cust = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, timezone)
     VALUES ('Zainab Tariq', 'customer@demo.com', $1, 'CUSTOMER', 'Asia/Karachi') RETURNING id`,
    [hash]
  );

  // 4. Sample Booking (2 days ahead at 09:00 UTC)
  const start = DateTime.utc().plus({ days: 2 }).set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
  await pool.query(
    `INSERT INTO bookings (provider_id, service_id, customer_id, start_utc, end_utc, blocked_end_utc, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'CONFIRMED')`,
    [
      p1.rows[0].id,
      s1.rows[0].id,
      cust.rows[0].id,
      start.toISO(),
      start.plus({ minutes: 30 }).toISO(),
      start.plus({ minutes: 40 }).toISO(),
    ]
  );

  console.log('Seed complete! Password for all demo accounts: Password123!');
  process.exit(0);
}
seed();
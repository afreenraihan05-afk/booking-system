import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { pool } from '../config/db';
import { sendEmail } from '../services/emailService';

const connection = new IORedis({
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: Number(process.env.REDIS_PORT || 6379),
  maxRetriesPerRequest: null,
});

export const bookingQueue = new Queue('booking-jobs', { connection });

export async function startScheduler() {
  // Repeatable job every minute: release expired holds & trigger due reminders
  await bookingQueue.add(
    'sweep-tasks',
    {},
    { repeat: { every: 60_000 }, jobId: 'repeatable-sweep-tasks' }
  );

  new Worker(
    'booking-jobs',
    async (job) => {
      if (job.name === 'sweep-tasks') {
        // 1. Release expired holds
        const released = await pool.query('DELETE FROM slot_holds WHERE expires_at <= NOW() RETURNING id');
        if (released.rowCount! > 0) {
          console.log(`[Job] Released ${released.rowCount} expired slot holds`);
        }

        // 2. 24-hour reminders (atomic update ensures NO duplicate reminders)
        const rem24 = await pool.query(`
          UPDATE bookings b
          SET reminder_24h_sent_at = NOW()
          FROM users u, services s
          WHERE b.customer_id = u.id AND b.service_id = s.id
            AND b.status = 'CONFIRMED'
            AND b.reminder_24h_sent_at IS NULL
            AND b.start_utc BETWEEN NOW() + INTERVAL '23 hours' AND NOW() + INTERVAL '24 hours'
          RETURNING u.email, u.name, s.name AS service_name, b.start_utc
        `);
        for (const r of rem24.rows) {
          await sendEmail(
            r.email,
            `Reminder: ${r.service_name} in 24 hours`,
            `<p>Hi ${r.name}, reminder for your appointment at ${r.start_utc} UTC.</p>`
          );
        }

        // 3. 1-hour reminders (atomic update ensures NO duplicate reminders)
        const rem1 = await pool.query(`
          UPDATE bookings b
          SET reminder_1h_sent_at = NOW()
          FROM users u, services s
          WHERE b.customer_id = u.id AND b.service_id = s.id
            AND b.status = 'CONFIRMED'
            AND b.reminder_1h_sent_at IS NULL
            AND b.start_utc BETWEEN NOW() AND NOW() + INTERVAL '1 hour'
          RETURNING u.email, u.name, s.name AS service_name, b.start_utc
        `);
        for (const r of rem1.rows) {
          await sendEmail(
            r.email,
            `Reminder: ${r.service_name} in 1 hour`,
            `<p>Hi ${r.name}, your appointment starts soon (${r.start_utc} UTC).</p>`
          );
        }
      } else if (job.name === 'send-email') {
        const { to, subject, html } = job.data;
        await sendEmail(to, subject, html);
      }
    },
    { connection }
  );
}
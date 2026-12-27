import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';
import { generateAvailableSlots } from '../src/services/slotService';
import { canTransition } from '../src/services/bookingService';

describe('Slot Generation (Buffers, Overlaps, DST)', () => {
  it('excludes overlapping bookings and applies buffer correctly', () => {
    const slots = generateAvailableSlots({
      startDate: '2026-11-02',
      endDate: '2026-11-02',
      providerTimezone: 'UTC',
      customerTimezone: 'UTC',
      durationMinutes: 30,
      bufferMinutes: 15,
      minNoticeMinutes: 0,
      maxAdvanceDays: 30,
      nowUtc: DateTime.fromISO('2026-11-01T00:00:00Z'),
      rules: [{ day_of_week: 1, start_time: '09:00:00', end_time: '11:00:00' }],
      exceptions: [],
      busyIntervals: [
        { start_utc: '2026-11-02T09:00:00Z', blocked_end_utc: '2026-11-02T09:45:00Z' },
      ],
    });
    expect(slots[0].available).toBe(false);
    expect(slots[1].available).toBe(true);
    expect(slots[1].startUtc).toBe('2026-11-02T09:45:00.000Z');
  });

  it('handles US Daylight Saving fallback (Nov 1, 2026: EDT -04 -> EST -05)', () => {
    // 2026-11-01 America/New_York transitions from UTC-4 to UTC-5 at 02:00 AM
    const slots = generateAvailableSlots({
      startDate: '2026-11-01',
      endDate: '2026-11-01',
      providerTimezone: 'America/New_York',
      customerTimezone: 'UTC',
      durationMinutes: 60,
      bufferMinutes: 0,
      minNoticeMinutes: 0,
      maxAdvanceDays: 30,
      nowUtc: DateTime.fromISO('2026-10-30T00:00:00Z'),
      rules: [{ day_of_week: 0, start_time: '09:00:00', end_time: '10:00:00' }],
      exceptions: [],
      busyIntervals: [],
    });
    // 09:00 EST after fallback = 14:00 UTC (not 13:00 UTC!)
    expect(slots[0].startUtc).toBe('2026-11-01T14:00:00.000Z');
  });
});

describe('Booking State Machine', () => {
  it('allows valid transitions and blocks invalid ones', () => {
    expect(canTransition('PENDING', 'CONFIRMED')).toBe(true);
    expect(canTransition('CONFIRMED', 'COMPLETED')).toBe(true);
    expect(canTransition('CANCELLED', 'CONFIRMED')).toBe(false);
    expect(canTransition('COMPLETED', 'CANCELLED')).toBe(false);
  });
});
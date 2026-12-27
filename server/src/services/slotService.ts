import { DateTime, Interval } from 'luxon';

export interface AvailabilityRule {
  day_of_week: number; // 0 = Sun, 1 = Mon .. 6 = Sat
  start_time: string;  // "09:00:00"
  end_time: string;    // "13:00:00"
}

export interface AvailabilityException {
  exception_date: string; // "YYYY-MM-DD"
  is_unavailable: boolean;
  start_time?: string | null;
  end_time?: string | null;
}

export interface BusyInterval {
  start_utc: string | Date;
  blocked_end_utc: string | Date;
}

export interface SlotGenerationInput {
  startDate: string;          // "YYYY-MM-DD"
  endDate: string;            // "YYYY-MM-DD"
  providerTimezone: string;   // e.g. "America/New_York" or "Asia/Karachi"
  customerTimezone: string;   // e.g. "Europe/London"
  durationMinutes: number;
  bufferMinutes: number;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  rules: AvailabilityRule[];
  exceptions: AvailabilityException[];
  busyIntervals: BusyInterval[];
  nowUtc?: DateTime;          // injectable for unit tests
}

export interface GeneratedSlot {
  startUtc: string;
  endUtc: string;
  blockedEndUtc: string;
  displayStart: string;
  displayEnd: string;
  available: boolean;
}

/**
 * Generates bookable slots in UTC and formats them in customer's timezone,
 * handling buffers, exceptions, busy bookings/holds, and DST transitions.
 */
export function generateAvailableSlots(input: SlotGenerationInput): GeneratedSlot[] {
  const now = (input.nowUtc || DateTime.utc()).toUTC();
  const minAllowedStart = now.plus({ minutes: input.minNoticeMinutes });
  const maxAllowedStart = now.plus({ days: input.maxAdvanceDays });

  // Convert busy intervals (bookings + active holds) into Luxon UTC Intervals
  const busyUtc = input.busyIntervals.map((b) =>
    Interval.fromDateTimes(
      DateTime.fromJSDate(new Date(b.start_utc), { zone: 'utc' }),
      DateTime.fromJSDate(new Date(b.blocked_end_utc), { zone: 'utc' })
    )
  );

  const slots: GeneratedSlot[] = [];
  let cursor = DateTime.fromISO(input.startDate, { zone: input.providerTimezone }).startOf('day');
  const endCursor = DateTime.fromISO(input.endDate, { zone: input.providerTimezone }).startOf('day');

  while (cursor <= endCursor) {
    const dateStr = cursor.toISODate()!;
    // Luxon weekday: 1=Mon..7=Sun -> convert to JS 0=Sun..6=Sat
    const jsDayOfWeek = cursor.weekday === 7 ? 0 : cursor.weekday;

    // Check full-day holidays / exceptions
    const dayExceptions = input.exceptions.filter((ex) => ex.exception_date === dateStr);
    const fullDayOff = dayExceptions.some((ex) => ex.is_unavailable && !ex.start_time);

    if (!fullDayOff) {
      const dayRules = input.rules.filter((r) => r.day_of_week === jsDayOfWeek);

      // Build blocked break intervals for this date in UTC
      const breakIntervals = dayExceptions
        .filter((ex) => ex.is_unavailable && ex.start_time && ex.end_time)
        .map((ex) => {
          const bStart = DateTime.fromISO(`${dateStr}T${ex.start_time}`, { zone: input.providerTimezone }).toUTC();
          const bEnd = DateTime.fromISO(`${dateStr}T${ex.end_time}`, { zone: input.providerTimezone }).toUTC();
          return Interval.fromDateTimes(bStart, bEnd);
        });

      const allBlocked = [...busyUtc, ...breakIntervals];

      for (const rule of dayRules) {
        // Construct wall-clock start/end in provider's timezone (handles DST automatically)
        const windowStart = DateTime.fromISO(`${dateStr}T${rule.start_time}`, {
          zone: input.providerTimezone,
        }).toUTC();
        const windowEnd = DateTime.fromISO(`${dateStr}T${rule.end_time}`, {
          zone: input.providerTimezone,
        }).toUTC();

        let slotStart = windowStart;
        const stepMinutes = input.durationMinutes + input.bufferMinutes;

        while (slotStart.plus({ minutes: input.durationMinutes }) <= windowEnd) {
          const slotEnd = slotStart.plus({ minutes: input.durationMinutes });
          const blockedEnd = slotStart.plus({ minutes: stepMinutes });
          const candidateInterval = Interval.fromDateTimes(slotStart, blockedEnd);

          const withinNotice = slotStart >= minAllowedStart && slotStart <= maxAllowedStart;
          const overlapsBusy = allBlocked.some((b) => b.overlaps(candidateInterval));

          slots.push({
            startUtc: slotStart.toISO()!,
            endUtc: slotEnd.toISO()!,
            blockedEndUtc: blockedEnd.toISO()!,
            displayStart: slotStart.setZone(input.customerTimezone).toISO()!,
            displayEnd: slotEnd.setZone(input.customerTimezone).toISO()!,
            available: withinNotice && !overlapsBusy,
          });

          slotStart = slotStart.plus({ minutes: stepMinutes });
        }
      }
    }

    cursor = cursor.plus({ days: 1 });
  }

  return slots;
}
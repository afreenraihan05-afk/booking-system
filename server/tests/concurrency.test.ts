import { describe, it, expect } from 'vitest';
import { DateTime } from 'luxon';

const API = 'http://localhost:5000/api';

describe('Concurrency Double-Booking Prevention (20 parallel requests)', () => {
  it('allows exactly 1 booking out of 20 simultaneous requests for the same slot', async () => {
    // Ensure server + seed DB are running before running this integration test
    const loginRes = await fetch(`${API}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'customer@demo.com', password: 'Password123!' }),
    });
    const { token } = await loginRes.json();

    const targetStart = DateTime.utc()
      .plus({ days: 5 })
      .set({ hour: 10, minute: 0, second: 0, millisecond: 0 })
      .toISO();

    const requests = Array.from({ length: 20 }, () =>
      fetch(`${API}/bookings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ providerId: 1, serviceId: 1, startUtc: targetStart }),
      })
    );

    const responses = await Promise.all(requests);
    const succeeded = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(succeeded.length).toBe(1);
    expect(conflicts.length).toBe(19);
  });
});
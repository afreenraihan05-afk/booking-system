import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function MyBookingsPage() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState<any[]>([]);
  const [rescheduleTarget, setRescheduleTarget] = useState<any>(null);
  const [availableSlots, setAvailableSlots] = useState<any[]>([]);
  const [message, setMessage] = useState('');
  const tz = user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Karachi';

  const loadBookings = async () => {
    const res = await api.get('/bookings/my');
    setBookings(res.data);
  };

  useEffect(() => {
    loadBookings();
  }, []);

  const handleCancel = async (id: number) => {
    setMessage('');
    try {
      await api.patch(`/bookings/${id}/status`, { status: 'CANCELLED', note: 'Cancelled by customer' });
      setMessage('Booking cancelled.');
      loadBookings();
    } catch (err: any) {
      setMessage(err.response?.data?.error || 'Could not cancel booking');
    }
  };

  const openReschedule = async (booking: any) => {
    setRescheduleTarget(booking);
    const start = DateTime.now().toISODate();
    const end = DateTime.now().plus({ days: 7 }).toISODate();
    const res = await api.get(`/providers/${booking.provider_id}/slots`, {
      params: { serviceId: booking.service_id, startDate: start, endDate: end, customerTimezone: tz },
    });
    setAvailableSlots(res.data.filter((s: any) => s.available));
  };

  const handleReschedule = async (newStartUtc: string) => {
    setMessage('');
    try {
      await api.post(`/bookings/${rescheduleTarget.id}/reschedule`, { newStartUtc });
      setRescheduleTarget(null);
      setMessage('Appointment rescheduled atomically!');
      loadBookings();
    } catch (err: any) {
      setMessage(err.response?.data?.error || 'Reschedule failed');
    }
  };

  const downloadIcs = async (id: number) => {
    const res = await api.get(`/bookings/${id}/ics`, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `booking-${id}.ics`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <h1 className="text-2xl font-bold">My Bookings ({tz})</h1>

      {message && <div className="p-3 bg-blue-50 text-blue-800 rounded">{message}</div>}

      {rescheduleTarget && (
        <div className="bg-amber-50 border border-amber-300 p-4 rounded-xl space-y-3">
          <div className="flex justify-between items-center">
            <h2 className="font-semibold">
              Select New Slot for {rescheduleTarget.service_name}
            </h2>
            <button onClick={() => setRescheduleTarget(null)} className="text-sm text-gray-600">
              Close
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {availableSlots.slice(0, 12).map((s) => (
              <button
                key={s.startUtc}
                onClick={() => handleReschedule(s.startUtc)}
                className="p-2 bg-white border rounded text-xs hover:bg-blue-50"
              >
                {DateTime.fromISO(s.displayStart).toFormat('EEE dd MMM, hh:mm a')}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {bookings.map((b) => (
          <div key={b.id} className="bg-white p-5 rounded-xl shadow flex flex-col md:flex-row justify-between gap-4">
            <div>
              <span className="text-xs font-bold px-2 py-1 rounded bg-gray-100">{b.status}</span>
              <h3 className="text-lg font-bold mt-1">{b.service_name}</h3>
              <p className="text-sm text-gray-600">
                With {b.provider_name} • {b.location}
              </p>
              <p className="text-sm font-medium text-blue-700 mt-1">
                {DateTime.fromISO(b.start_utc).setZone(tz).toFormat('cccc, dd LLL yyyy • hh:mm a')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => downloadIcs(b.id)}
                className="px-3 py-1.5 text-xs border rounded hover:bg-gray-50"
              >
                Download .ics
              </button>
              <a
                href={b.googleCalendarUrl}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 text-xs border rounded text-blue-600 hover:bg-blue-50"
              >
                + Google Calendar
              </a>
              {['PENDING', 'CONFIRMED'].includes(b.status) && (
                <>
                  <button
                    onClick={() => openReschedule(b)}
                    className="px-3 py-1.5 text-xs bg-amber-500 text-white rounded"
                  >
                    Reschedule
                  </button>
                  <button
                    onClick={() => handleCancel(b.id)}
                    className="px-3 py-1.5 text-xs bg-red-600 text-white rounded"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
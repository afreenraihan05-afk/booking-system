import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import { api } from '../services/api';

export default function ProviderDashboard() {
  const [bookings, setBookings] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({ bookings_this_week: 0, cancellation_rate: 0 });
  const [svcForm, setSvcForm] = useState({ name: '', description: '', duration_minutes: 30, buffer_minutes: 10, price: 50 });
  const [availForm, setAvailForm] = useState({ day_of_week: 1, start_time: '09:00', end_time: '17:00' });
  const [msg, setMsg] = useState('');

  const loadDashboard = async () => {
    const res = await api.get('/provider/dashboard');
    setBookings(res.data.bookings);
    setStats(res.data.stats);
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const updateStatus = async (id: number, status: string) => {
    try {
      await api.patch(`/bookings/${id}/status`, { status });
      loadDashboard();
    } catch (err: any) {
      setMsg(err.response?.data?.error || 'Update failed');
    }
  };

  const addService = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/provider/services', svcForm);
    setMsg('Service created!');
    setSvcForm({ name: '', description: '', duration_minutes: 30, buffer_minutes: 10, price: 50 });
  };

  const addAvailability = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    try {
      await api.post('/provider/availability', availForm);
      setMsg('Availability rule added!');
    } catch (err: any) {
      setMsg(err.response?.data?.error || 'Failed to add rule');
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <h1 className="text-2xl font-bold">Provider Dashboard</h1>
      {msg && <div className="p-3 bg-blue-50 text-blue-800 rounded">{msg}</div>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl shadow">
          <p className="text-sm text-gray-500">Bookings This Week</p>
          <p className="text-3xl font-bold">{stats?.bookings_this_week || 0}</p>
        </div>
        <div className="bg-white p-5 rounded-xl shadow">
          <p className="text-sm text-gray-500">Cancellation Rate</p>
          <p className="text-3xl font-bold">{stats?.cancellation_rate || 0}%</p>
        </div>
        <div className="bg-white p-5 rounded-xl shadow">
          <p className="text-sm text-gray-500">Total Appointments</p>
          <p className="text-3xl font-bold">{bookings.length}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form onSubmit={addService} className="bg-white p-5 rounded-xl shadow space-y-3">
          <h2 className="font-bold text-lg">Add Service</h2>
          <input
            type="text"
            placeholder="Service Name"
            required
            value={svcForm.name}
            onChange={(e) => setSvcForm({ ...svcForm, name: e.target.value })}
            className="w-full border p-2 rounded"
          />
          <input
            type="text"
            placeholder="Description"
            value={svcForm.description}
            onChange={(e) => setSvcForm({ ...svcForm, description: e.target.value })}
            className="w-full border p-2 rounded"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              placeholder="Duration (m)"
              value={svcForm.duration_minutes}
              onChange={(e) => setSvcForm({ ...svcForm, duration_minutes: Number(e.target.value) })}
              className="border p-2 rounded"
            />
            <input
              type="number"
              placeholder="Buffer (m)"
              value={svcForm.buffer_minutes}
              onChange={(e) => setSvcForm({ ...svcForm, buffer_minutes: Number(e.target.value) })}
              className="border p-2 rounded"
            />
            <input
              type="number"
              placeholder="Price ($)"
              value={svcForm.price}
              onChange={(e) => setSvcForm({ ...svcForm, price: Number(e.target.value) })}
              className="border p-2 rounded"
            />
          </div>
          <button className="bg-blue-600 text-white px-4 py-2 rounded">Save Service</button>
        </form>

        <form onSubmit={addAvailability} className="bg-white p-5 rounded-xl shadow space-y-3">
          <h2 className="font-bold text-lg">Add Weekly Availability</h2>
          <select
            value={availForm.day_of_week}
            onChange={(e) => setAvailForm({ ...availForm, day_of_week: Number(e.target.value) })}
            className="w-full border p-2 rounded"
          >
            <option value={1}>Monday</option>
            <option value={2}>Tuesday</option>
            <option value={3}>Wednesday</option>
            <option value={4}>Thursday</option>
            <option value={5}>Friday</option>
            <option value={6}>Saturday</option>
            <option value={0}>Sunday</option>
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="time"
              value={availForm.start_time}
              onChange={(e) => setAvailForm({ ...availForm, start_time: e.target.value })}
              className="border p-2 rounded"
            />
            <input
              type="time"
              value={availForm.end_time}
              onChange={(e) => setAvailForm({ ...availForm, end_time: e.target.value })}
              className="border p-2 rounded"
            />
          </div>
          <button className="bg-green-600 text-white px-4 py-2 rounded">Add Time Range</button>
        </form>
      </div>

      <div className="bg-white p-5 rounded-xl shadow space-y-3">
        <h2 className="font-bold text-lg">Upcoming & Past Appointments</h2>
        <div className="space-y-2">
          {bookings.map((b) => (
            <div key={b.id} className="border p-3 rounded flex flex-wrap justify-between items-center gap-3">
              <div>
                <p className="font-semibold">
                  {b.service_name} — {b.customer_name} ({b.customer_email})
                </p>
                <p className="text-xs text-gray-500">
                  {DateTime.fromISO(b.start_utc).toLocaleString(DateTime.DATETIME_MED)} • Status: <b>{b.status}</b>
                </p>
              </div>
              <div className="flex gap-2">
                {b.status === 'PENDING' && (
                  <button onClick={() => updateStatus(b.id, 'CONFIRMED')} className="px-2 py-1 text-xs bg-blue-600 text-white rounded">
                    Confirm
                  </button>
                )}
                {b.status === 'CONFIRMED' && (
                  <>
                    <button onClick={() => updateStatus(b.id, 'COMPLETED')} className="px-2 py-1 text-xs bg-green-600 text-white rounded">
                      Complete
                    </button>
                    <button onClick={() => updateStatus(b.id, 'NO_SHOW')} className="px-2 py-1 text-xs bg-gray-600 text-white rounded">
                      No-Show
                    </button>
                    <button onClick={() => updateStatus(b.id, 'CANCELLED')} className="px-2 py-1 text-xs bg-red-600 text-white rounded">
                      Decline
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
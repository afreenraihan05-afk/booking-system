import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { DateTime } from 'luxon';
import { api } from '../services/api';

export default function ProviderBookingPage() {
  const { id } = useParams();
  const [provider, setProvider] = useState<any>(null);
  const [selectedService, setSelectedService] = useState<number | null>(null);
  const [customerTz, setCustomerTz] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Karachi'
  );
  const [slots, setSlots] = useState<any[]>([]);
  const [activeHold, setActiveHold] = useState<any>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    api.get(`/providers/${id}`).then((res) => {
      setProvider(res.data);
      if (res.data.services?.[0]) setSelectedService(res.data.services[0].id);
    });
  }, [id]);

  useEffect(() => {
    if (!selectedService) return;
    const start = DateTime.now().toISODate();
    const end = DateTime.now().plus({ days: 6 }).toISODate(); // 7-day Week View
    api
      .get(`/providers/${id}/slots`, {
        params: { serviceId: selectedService, startDate: start, endDate: end, customerTimezone: customerTz },
      })
      .then((res) => setSlots(res.data));
  }, [id, selectedService, customerTz]);

  const handleHoldSlot = async (startUtc: string) => {
    setMessage('');
    try {
      const res = await api.post('/holds', { providerId: Number(id), serviceId: selectedService, startUtc });
      setActiveHold(res.data);
    } catch (err: any) {
      setMessage(err.response?.data?.error || 'Could not hold slot');
    }
  };

  const handleConfirm = async () => {
    try {
      await api.post('/bookings', {
        providerId: Number(id),
        serviceId: selectedService,
        startUtc: activeHold.start_utc,
        holdId: activeHold.id,
      });
      setActiveHold(null);
      setMessage('Appointment confirmed! Confirmation email & .ics ready in My Bookings.');
    } catch (err: any) {
      setMessage(err.response?.data?.error || 'Booking failed');
    }
  };

  if (!provider) return <p className="p-6">Loading...</p>;

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <div className="bg-white p-6 rounded-xl shadow">
        <h1 className="text-2xl font-bold">{provider.name}</h1>
        <p className="text-sm text-gray-500">{provider.category} • {provider.location}</p>
        <p className="mt-2 text-gray-700">{provider.bio}</p>
      </div>

      <div className="flex flex-wrap gap-4 items-center">
        <select
          className="border p-2 rounded"
          value={selectedService ?? ''}
          onChange={(e) => setSelectedService(Number(e.target.value))}
        >
          {provider.services.map((s: any) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.duration_minutes}m) - ${s.price}
            </option>
          ))}
        </select>

        <select className="border p-2 rounded" value={customerTz} onChange={(e) => setCustomerTz(e.target.value)}>
          <option value="Asia/Karachi">Asia/Karachi</option>
          <option value="America/New_York">America/New_York</option>
          <option value="Europe/London">Europe/London</option>
          <option value="UTC">UTC</option>
        </select>
      </div>

      {message && <div className="p-3 bg-blue-50 text-blue-800 rounded">{message}</div>}

      {activeHold && (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded flex justify-between items-center">
          <span>
            Slot held until {DateTime.fromISO(activeHold.expires_at).setZone(customerTz).toFormat('hh:mm a')}!
          </span>
          <button onClick={handleConfirm} className="bg-green-600 text-white px-4 py-2 rounded">
            Confirm Booking
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {slots.map((slot) => (
          <button
            key={slot.startUtc}
            disabled={!slot.available}
            onClick={() => handleHoldSlot(slot.startUtc)}
            className={`p-3 rounded border text-sm ${
              slot.available
                ? 'bg-white hover:bg-blue-50 border-blue-300 text-blue-700'
                : 'bg-gray-100 text-gray-400 cursor-not-allowed line-through'
            }`}
          >
            {DateTime.fromISO(slot.displayStart).toFormat('EEE dd MMM, hh:mm a')}
          </button>
        ))}
      </div>
    </div>
  );
}
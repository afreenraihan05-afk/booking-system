import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';

export default function DirectoryPage() {
  const [providers, setProviders] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);

  const loadProviders = async () => {
    setLoading(true);
    try {
      const res = await api.get('/providers', { params: { search, category } });
      setProviders(res.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProviders();
  }, [category]);

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div className="bg-white p-6 rounded-xl shadow flex flex-col md:flex-row gap-4 items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Book an Appointment</h1>
          <p className="text-sm text-gray-500">Browse verified clinics, consultants, tutors, and salons.</p>
        </div>

        <div className="flex flex-wrap gap-2 w-full md:w-auto">
          <input
            type="text"
            placeholder="Search provider or specialty..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="border p-2 rounded flex-1 md:w-64"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="border p-2 rounded"
          >
            <option value="">All Categories</option>
            <option value="Clinic">Clinic</option>
            <option value="Consultant">Consultant</option>
            <option value="Tutor">Tutor</option>
            <option value="Salon">Salon</option>
          </select>
          <button onClick={loadProviders} className="bg-blue-600 text-white px-4 py-2 rounded">
            Search
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-center text-gray-500">Loading providers...</p>
      ) : providers.length === 0 ? (
        <p className="text-center text-gray-500">No approved providers found.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {providers.map((p) => (
            <div key={p.id} className="bg-white p-5 rounded-xl shadow flex flex-col justify-between space-y-4">
              <div>
                <span className="inline-block text-xs font-semibold bg-blue-50 text-blue-700 px-2 py-1 rounded">
                  {p.category}
                </span>
                <h2 className="text-lg font-bold mt-2">{p.name}</h2>
                <p className="text-xs text-gray-500">{p.location} • {p.timezone}</p>
                <p className="text-sm text-gray-600 mt-2">{p.bio}</p>
              </div>
              <Link
                to={`/providers/${p.id}`}
                className="block text-center bg-blue-600 text-white py-2 rounded hover:bg-blue-700 text-sm font-medium"
              >
                View Services & Book
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
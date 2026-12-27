import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

type Role = 'CUSTOMER' | 'PROVIDER' | 'ADMIN';
type BookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';

interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  timezone?: string;
  created_at: string;
}

interface AdminProvider {
  id: number;
  user_id: number;
  name: string;
  email: string;
  category: string;
  bio?: string;
  location?: string;
  is_approved: boolean;
}

interface AdminBooking {
  id: number;
  customer_id: number;
  provider_id: number;
  service_id: number;
  status: BookingStatus;
  start_utc: string;
  end_utc: string;
  created_at: string;
}

type ActiveTab = 'providers' | 'users' | 'bookings';

const STATUS_BADGE_STYLES: Record<BookingStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200',
  CONFIRMED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  CANCELLED: 'bg-rose-100 text-rose-800 border-rose-200',
  COMPLETED: 'bg-blue-100 text-blue-800 border-blue-200',
  NO_SHOW: 'bg-gray-200 text-gray-700 border-gray-300',
};

export default function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const currentUser = user as { id?: number; name?: string; role?: string; timezone?: string } | null;

  const [activeTab, setActiveTab] = useState<ActiveTab>('providers');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [providers, setProviders] = useState<AdminProvider[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [bookings, setBookings] = useState<AdminBooking[]>([]);

  const [providerFilter, setProviderFilter] = useState<'ALL' | 'PENDING' | 'APPROVED'>('ALL');
  const [userSearch, setUserSearch] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL');
  const [bookingStatusFilter, setBookingStatusFilter] = useState<'ALL' | BookingStatus>('ALL');

  // Redirect non-admin logged-in users
  useEffect(() => {
    if (currentUser && currentUser.role !== 'ADMIN') {
      navigate('/');
    }
  }, [currentUser, navigate]);

  // Fetch admin overview from GET /api/admin/overview
  const fetchDashboardData = async () => {
    if (!currentUser || currentUser.role !== 'ADMIN') {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/admin/overview');
      setUsers(res.data?.users ?? []);
      setProviders(res.data?.providers ?? []);
      setBookings(res.data?.bookings ?? []);
    } catch (err: unknown) {
      const errData = (err as { response?: { data?: { error?: string; message?: string } } })
        ?.response?.data;
      setError(errData?.error || errData?.message || 'Failed to load admin dashboard data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [currentUser?.role]);

  // Compute platform statistics from fetched overview data
  const stats = useMemo(() => {
    const pendingProviders = providers.filter((p) => !p.is_approved).length;
    const confirmedBookings = bookings.filter((b) => b.status === 'CONFIRMED').length;
    const cancelledBookings = bookings.filter((b) => b.status === 'CANCELLED').length;
    return {
      totalUsers: users.length,
      totalProviders: providers.length,
      pendingProviders,
      totalBookings: bookings.length,
      confirmedBookings,
      cancelledBookings,
    };
  }, [users, providers, bookings]);

  // Lookup maps so bookings table displays customer & provider names cleanly
  const userMap = useMemo(() => {
    const map = new Map<number, AdminUser>();
    users.forEach((u) => map.set(u.id, u));
    return map;
  }, [users]);

  const providerMap = useMemo(() => {
    const map = new Map<number, AdminProvider>();
    providers.forEach((p) => map.set(p.id, p));
    return map;
  }, [providers]);

  const formatDateTime = (isoString: string) => {
    const timeZone =
      currentUser?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    return new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    }).format(new Date(isoString));
  };

  // Approve or revoke provider using PATCH /api/admin/providers/:id/approve
  const handleProviderApproval = async (providerId: number, approve: boolean) => {
    setBusyId(providerId);
    setActionMessage(null);
    setError(null);
    try {
      const res = await api.patch(`/admin/providers/${providerId}/approve`, {
        is_approved: approve,
      });
      const updated = res.data;
      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId ? { ...p, is_approved: updated?.is_approved ?? approve } : p
        )
      );
      setActionMessage(
        approve
          ? 'Provider approved and is now visible in the public directory.'
          : 'Provider approval revoked.'
      );
    } catch (err: unknown) {
      const errData = (err as { response?: { data?: { error?: string; message?: string } } })
        ?.response?.data;
      setError(errData?.error || errData?.message || 'Failed to update provider approval.');
    } finally {
      setBusyId(null);
    }
  };

  const filteredProviders = useMemo(() => {
    return providers.filter((p) => {
      if (providerFilter === 'PENDING') return !p.is_approved;
      if (providerFilter === 'APPROVED') return p.is_approved;
      return true;
    });
  }, [providers, providerFilter]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
      const query = userSearch.trim().toLowerCase();
      const matchesQuery =
        !query ||
        u.name.toLowerCase().includes(query) ||
        u.email.toLowerCase().includes(query);
      return matchesRole && matchesQuery;
    });
  }, [users, roleFilter, userSearch]);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) =>
      bookingStatusFilter === 'ALL' ? true : b.status === bookingStatusFilter
    );
  }, [bookings, bookingStatusFilter]);

  // If not logged in as Admin, show clean login prompt
  if (!currentUser) {
    return (
      <div className="max-w-md mx-auto mt-16 bg-white p-8 rounded-xl border border-gray-200 shadow-sm text-center space-y-4">
        <h1 className="text-xl font-bold text-gray-900">Admin Access Required</h1>
        <p className="text-sm text-gray-600">
          Please log in with an Admin account to manage users, providers, and bookings.
        </p>
        <Link
          to="/login"
          className="inline-block px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition"
        >
          Go to Login
        </Link>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto py-16 px-4 text-center text-gray-600 text-sm font-medium">
        Loading Admin Dashboard...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Admin Dashboard</h1>
          <p className="text-sm text-gray-500">
            Manage platform users, approve service providers, and monitor all bookings.
          </p>
        </div>
        <button
          onClick={fetchDashboardData}
          className="inline-flex items-center px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-100 transition"
        >
          Refresh Data
        </button>
      </div>

      {/* Alerts */}
      {error && (
        <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}
      {actionMessage && (
        <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
          {actionMessage}
        </div>
      )}

      {/* Platform Statistics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Users"
          value={stats.totalUsers}
          subtext="Customers, Providers & Admins"
        />
        <StatCard
          label="Pending Approvals"
          value={stats.pendingProviders}
          subtext={`Out of ${stats.totalProviders} total providers`}
          highlight={stats.pendingProviders > 0}
        />
        <StatCard
          label="Total Bookings"
          value={stats.totalBookings}
          subtext={`${stats.confirmedBookings} confirmed`}
        />
        <StatCard
          label="Cancelled Bookings"
          value={stats.cancelledBookings}
          subtext={
            stats.totalBookings > 0
              ? `${Math.round((stats.cancelledBookings / stats.totalBookings) * 100)}% cancellation rate`
              : '0% cancellation rate'
          }
        />
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex space-x-6">
          <TabButton
            active={activeTab === 'providers'}
            onClick={() => setActiveTab('providers')}
            label={`Providers (${providers.length})`}
            badge={stats.pendingProviders > 0 ? stats.pendingProviders : undefined}
          />
          <TabButton
            active={activeTab === 'users'}
            onClick={() => setActiveTab('users')}
            label={`Users (${users.length})`}
          />
          <TabButton
            active={activeTab === 'bookings'}
            onClick={() => setActiveTab('bookings')}
            label={`All Bookings (${bookings.length})`}
          />
        </nav>
      </div>

      {/* TAB 1: PROVIDER APPROVALS */}
      {activeTab === 'providers' && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-gray-800">Provider Directory Approvals</h2>
            <div className="flex gap-2">
              {(['ALL', 'PENDING', 'APPROVED'] as const).map((status) => (
                <button
                  key={status}
                  onClick={() => setProviderFilter(status)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition ${
                    providerFilter === status
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Provider</th>
                  <th className="px-4 py-3 text-left font-medium">Category</th>
                  <th className="px-4 py-3 text-left font-medium">Location</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredProviders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                      No providers found for this filter.
                    </td>
                  </tr>
                ) : (
                  filteredProviders.map((provider) => (
                    <tr key={provider.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900">{provider.name}</div>
                        <div className="text-xs text-gray-500">{provider.email}</div>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{provider.category || '—'}</td>
                      <td className="px-4 py-3 text-gray-600">{provider.location || 'Remote'}</td>
                      <td className="px-4 py-3">
                        {provider.is_approved ? (
                          <span className="inline-flex px-2.5 py-0.5 text-xs font-medium rounded-full bg-emerald-100 text-emerald-800">
                            Approved
                          </span>
                        ) : (
                          <span className="inline-flex px-2.5 py-0.5 text-xs font-medium rounded-full bg-amber-100 text-amber-800">
                            Pending Approval
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {!provider.is_approved ? (
                          <button
                            disabled={busyId === provider.id}
                            onClick={() => handleProviderApproval(provider.id, true)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                          >
                            {busyId === provider.id ? 'Saving...' : 'Approve'}
                          </button>
                        ) : (
                          <button
                            disabled={busyId === provider.id}
                            onClick={() => handleProviderApproval(provider.id, false)}
                            className="px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg disabled:opacity-50"
                          >
                            {busyId === provider.id ? 'Saving...' : 'Revoke'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: USERS */}
      {activeTab === 'users' && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-gray-800">Registered Users</h2>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Search name or email..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'ALL' | Role)}
                className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white"
              >
                <option value="ALL">All Roles</option>
                <option value="CUSTOMER">Customers</option>
                <option value="PROVIDER">Providers</option>
                <option value="ADMIN">Admins</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">ID</th>
                  <th className="px-4 py-3 text-left font-medium">User</th>
                  <th className="px-4 py-3 text-left font-medium">Role</th>
                  <th className="px-4 py-3 text-left font-medium">Timezone</th>
                  <th className="px-4 py-3 text-left font-medium">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                      No users match your search criteria.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-gray-500">#{u.id}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900">{u.name}</div>
                        <div className="text-xs text-gray-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex px-2 py-0.5 text-xs font-medium rounded bg-gray-100 text-gray-700">
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{u.timezone || 'UTC'}</td>
                      <td className="px-4 py-3 text-gray-600">
                        {u.created_at ? new Date(u.created_at).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ALL BOOKINGS */}
      {activeTab === 'bookings' && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-gray-800">All Platform Bookings</h2>
            <select
              value={bookingStatusFilter}
              onChange={(e) => setBookingStatusFilter(e.target.value as 'ALL' | BookingStatus)}
              className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="CONFIRMED">CONFIRMED</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="NO_SHOW">NO_SHOW</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">ID</th>
                  <th className="px-4 py-3 text-left font-medium">Customer</th>
                  <th className="px-4 py-3 text-left font-medium">Provider</th>
                  <th className="px-4 py-3 text-left font-medium">Start Time (Local)</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredBookings.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                      No bookings found.
                    </td>
                  </tr>
                ) : (
                  filteredBookings.map((booking) => {
                    const customer = userMap.get(booking.customer_id);
                    const provider = providerMap.get(booking.provider_id);
                    return (
                      <tr key={booking.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-gray-500">#{booking.id}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-gray-900">
                            {customer?.name || `Customer #${booking.customer_id}`}
                          </div>
                          {customer?.email && (
                            <div className="text-xs text-gray-500">{customer.email}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-gray-700">
                          {provider?.name || `Provider #${booking.provider_id}`}
                        </td>
                        <td className="px-4 py-3 text-gray-600">
                          {formatDateTime(booking.start_utc)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex px-2.5 py-0.5 text-xs font-medium rounded-full border ${
                              STATUS_BADGE_STYLES[booking.status]
                            }`}
                          >
                            {booking.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  subtext,
  highlight,
}: {
  label: string;
  value: number;
  subtext: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`p-5 rounded-xl border shadow-sm bg-white ${
        highlight ? 'border-amber-300 ring-1 ring-amber-200' : 'border-gray-200'
      }`}
    >
      <p className="text-xs font-medium uppercase tracking-wider text-gray-500">{label}</p>
      <p className="mt-2 text-3xl font-bold text-gray-900">{value}</p>
      <p className="mt-1 text-xs text-gray-500">{subtext}</p>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  label,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  badge?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={`py-3 px-1 border-b-2 text-sm font-medium inline-flex items-center gap-2 transition ${
        active
          ? 'border-blue-600 text-blue-600'
          : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
      }`}
    >
      <span>{label}</span>
      {badge !== undefined && (
        <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-100 text-amber-800">
          {badge}
        </span>
      )}
    </button>
  );
}
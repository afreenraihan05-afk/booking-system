import { BrowserRouter, Routes, Route, Link, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import DirectoryPage from './pages/DirectoryPage';
import ProviderBookingPage from './pages/ProviderBookingPage';
import LoginPage from './pages/LoginPage';
import MyBookingsPage from './pages/MyBookingsPage';
import ProviderDashboard from './pages/ProviderDashboard';
import AdminDashboard from './pages/AdminDashboard';

function Navbar() {
  const { user, logout } = useAuth();
  return (
    <nav className="bg-white shadow-sm border-b px-6 py-3 flex flex-wrap justify-between items-center gap-4">
      <Link to="/" className="text-xl font-bold text-blue-600">
        BookEase
      </Link>
      <div className="flex flex-wrap items-center gap-4 text-sm font-medium">
        <Link to="/" className="hover:text-blue-600">Directory</Link>
        {user?.role === 'CUSTOMER' && (
          <Link to="/my-bookings" className="hover:text-blue-600">My Bookings</Link>
        )}
        {user?.role === 'PROVIDER' && (
          <Link to="/provider" className="hover:text-blue-600">Provider Dashboard</Link>
        )}
        {user?.role === 'ADMIN' && (
          <Link to="/admin" className="hover:text-blue-600">Admin Dashboard</Link>
        )}
        {user ? (
          <div className="flex items-center gap-3">
            <span className="text-xs bg-gray-100 px-2 py-1 rounded">
              {user.name} ({user.role})
            </span>
            <button onClick={logout} className="text-red-600 hover:underline">
              Logout
            </button>
          </div>
        ) : (
          <Link to="/login" className="bg-blue-600 text-white px-4 py-1.5 rounded">
            Login
          </Link>
        )}
      </div>
    </nav>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-gray-50 text-gray-900">
          <Navbar />
          <Routes>
            <Route path="/" element={<DirectoryPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/providers/:id" element={<ProviderBookingPage />} />
            <Route path="/my-bookings" element={<MyBookingsPage />} />
            <Route path="/provider" element={<ProviderDashboard />} />
            <Route path="/admin" element={<AdminDashboard />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}
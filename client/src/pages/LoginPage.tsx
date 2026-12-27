import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'CUSTOMER' | 'PROVIDER'>('CUSTOMER');
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Karachi'
  );
  const [category, setCategory] = useState('Clinic');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      if (mode === 'login') {
        const u = await login(email, password);
        if (u.role === 'ADMIN') navigate('/admin');
        else if (u.role === 'PROVIDER') navigate('/provider');
        else navigate('/');
      } else if (mode === 'register') {
        const u = await register({
          name,
          email,
          password,
          role,
          timezone,
          ...(role === 'PROVIDER' ? { category, bio, location } : {}),
        });
        if (u.role === 'PROVIDER') navigate('/provider');
        else navigate('/');
      } else {
        await api.post('/auth/forgot-password', { email });
        setMessage('Reset instructions sent! If you received a token, enter it below.');
      }
    } catch (err: any) {
      setError(err.response?.data?.error || 'Request failed');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.post('/auth/reset-password', { token: resetToken, newPassword });
      setMessage(res.data.message);
      setMode('login');
    } catch (err: any) {
      setError(err.response?.data?.error || 'Reset failed');
    }
  };

  return (
    <div className="max-w-md mx-auto mt-10 bg-white p-6 rounded-xl shadow space-y-4">
      <div className="flex gap-2 border-b pb-3">
        <button
          onClick={() => setMode('login')}
          className={`flex-1 py-2 rounded font-medium ${mode === 'login' ? 'bg-blue-600 text-white' : 'bg-gray-100'}`}
        >
          Login
        </button>
        <button
          onClick={() => setMode('register')}
          className={`flex-1 py-2 rounded font-medium ${mode === 'register' ? 'bg-blue-600 text-white' : 'bg-gray-100'}`}
        >
          Register
        </button>
      </div>

      {error && <div className="p-3 bg-red-50 text-red-700 text-sm rounded">{error}</div>}
      {message && <div className="p-3 bg-green-50 text-green-700 text-sm rounded">{message}</div>}

      <form onSubmit={handleSubmit} className="space-y-3">
        {mode === 'register' && (
          <>
            <input
              type="text"
              placeholder="Full Name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full border p-2 rounded"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'CUSTOMER' | 'PROVIDER')}
              className="w-full border p-2 rounded"
            >
              <option value="CUSTOMER">Customer</option>
              <option value="PROVIDER">Service Provider</option>
            </select>
            <input
              type="text"
              placeholder="Timezone (e.g. Asia/Karachi)"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full border p-2 rounded"
            />
            {role === 'PROVIDER' && (
              <>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full border p-2 rounded"
                >
                  <option value="Clinic">Clinic</option>
                  <option value="Consultant">Consultant</option>
                  <option value="Salon">Salon</option>
                  <option value="Tutor">Tutor</option>
                </select>
                <input
                  type="text"
                  placeholder="Location (e.g. Lahore / Remote)"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full border p-2 rounded"
                />
                <textarea
                  placeholder="Short Bio"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full border p-2 rounded"
                />
              </>
            )}
          </>
        )}

        <input
          type="email"
          placeholder="Email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full border p-2 rounded"
        />

        {mode !== 'forgot' && (
          <input
            type="password"
            placeholder="Password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full border p-2 rounded"
          />
        )}

        <button type="submit" className="w-full bg-blue-600 text-white py-2 rounded font-medium hover:bg-blue-700">
          {mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create Account' : 'Send Reset Token'}
        </button>
      </form>

      {mode === 'forgot' && (
        <form onSubmit={handleResetPassword} className="space-y-2 border-t pt-3">
          <input
            type="text"
            placeholder="Paste Reset Token"
            value={resetToken}
            onChange={(e) => setResetToken(e.target.value)}
            className="w-full border p-2 rounded"
          />
          <input
            type="password"
            placeholder="New Password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full border p-2 rounded"
          />
          <button type="submit" className="w-full bg-green-600 text-white py-2 rounded">
            Reset Password
          </button>
        </form>
      )}

      <div className="flex justify-between text-xs text-blue-600 pt-2">
        <button onClick={() => setMode(mode === 'forgot' ? 'login' : 'forgot')}>
          {mode === 'forgot' ? 'Back to Login' : 'Forgot Password?'}
        </button>
      </div>

      <div className="bg-gray-50 p-3 rounded text-xs text-gray-600 space-y-1">
        <p className="font-semibold">Demo Accounts (Password: Password123!):</p>
        <p>Customer: customer@demo.com</p>
        <p>Provider: ayesha@demo.com</p>
        <p>Admin: admin@demo.com</p>
      </div>
    </div>
  );
}
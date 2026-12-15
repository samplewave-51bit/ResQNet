import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  Ambulance,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldCheck,
  Siren,
  Stethoscope,
  Upload,
} from 'lucide-react';
import { api, type MedicalSpecialty } from '../lib/api';
import { getHomePathForRole, useAuth } from '../lib/auth-context';

const GOOGLE_PRESET_ACCOUNTS = [
  { name: 'Priya Nair', email: 'priya.nair@gmail.com', defaultPw: 'Priya@Gmail26!' },
  { name: 'Rahul Verma', email: 'rahul.verma@gmail.com', defaultPw: 'Rahul@Gmail26!' },
  { name: 'Dr. Sneha Kulkarni', email: 'dr.sneha.k@gmail.com', defaultPw: 'Sneha@Gmail26!' },
];

function GoogleButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full inline-flex items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-xs hover:bg-slate-50 transition-colors"
    >
      <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
        />
        <path
          fill="#FBBC05"
          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
        />
      </svg>
      Continue with Google
    </button>
  );
}

export function LoginPage() {
  const { user, setSession } = useAuth();
  const navigate = useNavigate();
  const [phoneOrEmail, setPhoneOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [googleStep, setGoogleStep] = useState<'choose' | 'custom' | 'consent'>('choose');
  const [googleEmail, setGoogleEmail] = useState('');
  const [googleName, setGoogleName] = useState('');
  const [googlePassword, setGooglePassword] = useState('');
  const [allowProfile, setAllowProfile] = useState(true);
  const [allowLocation, setAllowLocation] = useState(true);
  const [allowMedia, setAllowMedia] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (user) {
    return <Navigate to={getHomePathForRole(user)} replace />;
  }

  const derivedGoogleUsername = (googleEmail.trim().split('@')[0] || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '_');

  const handleLogin = async (id = phoneOrEmail, pw = password) => {
    setError(null);
    setLoading(true);
    try {
      const auth = await api.login(id, pw);
      setSession(auth);
      navigate(getHomePathForRole(auth.user), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSubmit = async () => {
    if (!googleEmail.trim() || !googleName.trim()) {
      setError('Please enter your Google name and email');
      return;
    }
    if (!allowProfile || !allowLocation) {
      setError('Please allow profile and live location tracking to continue.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const auth = await api.googleAuth({
        email: googleEmail.trim(),
        name: googleName.trim(),
        username: derivedGoogleUsername,
        password: googlePassword,
      });
      setSession(auth);
      navigate(getHomePathForRole(auth.user), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-8 space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-extrabold text-slate-900">
            Sign in to ResQNet
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Access your citizen, ambulance, or medical practitioner workspace
          </p>
        </div>

        <GoogleButton
          onClick={() => {
            setGoogleStep('choose');
            setShowGoogleModal(true);
          }}
        />

        {showGoogleModal && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3 shadow-xs">
            {googleStep === 'choose' && (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-900">
                    Choose a Google account
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowGoogleModal(false)}
                    className="text-xs text-slate-500 hover:text-slate-800"
                  >
                    Close
                  </button>
                </div>
                <div className="space-y-2">
                  {GOOGLE_PRESET_ACCOUNTS.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => {
                        setGoogleName(acc.name);
                        setGoogleEmail(acc.email);
                        setGooglePassword(acc.defaultPw);
                        setGoogleStep('consent');
                      }}
                      className="w-full flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left hover:bg-sky-50/60 transition-colors"
                    >
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                        {acc.name[0]}
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-900">{acc.name}</p>
                        <p className="text-[11px] text-slate-500">{acc.email}</p>
                      </div>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleName('');
                      setGoogleEmail('');
                      setGooglePassword('');
                      setGoogleStep('custom');
                    }}
                    className="w-full rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    + Use another Google account
                  </button>
                </div>
              </>
            )}

            {googleStep === 'custom' && (
              <div className="space-y-2.5">
                <p className="text-xs font-bold text-slate-900">
                  Sign in with your Google Account
                </p>
                <input
                  type="text"
                  placeholder="Full Name (e.g., Priya Nair)"
                  value={googleName}
                  onChange={(e) => setGoogleName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
                <input
                  type="email"
                  placeholder="Google Email (e.g., priya.nair@gmail.com)"
                  value={googleEmail}
                  onChange={(e) => setGoogleEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
                <input
                  type="password"
                  placeholder="Google Account Password"
                  value={googlePassword}
                  onChange={(e) => setGooglePassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setGoogleStep('consent')}
                    className="flex-1 rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-500"
                  >
                    Next
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoogleStep('choose')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                  >
                    Back
                  </button>
                </div>
              </div>
            )}

            {googleStep === 'consent' && (
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    ResQNet wants to access your Google Account
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {googleName} ({googleEmail})
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs space-y-1">
                  <p className="text-slate-600">
                    Default Username:{' '}
                    <strong className="text-slate-900">{derivedGoogleUsername || 'user'}</strong>
                  </p>
                  <p className="text-slate-600">
                    Password:{' '}
                    <strong className="text-slate-900">
                      {googlePassword ? 'Synced with Google Account password' : 'Auto-linked'}
                    </strong>
                  </p>
                </div>

                <div className="space-y-1.5 text-xs text-slate-700">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={allowProfile}
                      onChange={(e) => setAllowProfile(e.target.checked)}
                    />
                    Allow name, email, and profile info (Required)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={allowLocation}
                      onChange={(e) => setAllowLocation(e.target.checked)}
                    />
                    Allow live GPS location tracking for emergency dispatch (Required)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={allowMedia}
                      onChange={(e) => setAllowMedia(e.target.checked)}
                    />
                    Allow camera &amp; media access when reporting accidents
                  </label>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleGoogleSubmit()}
                    className="flex-1 rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-60"
                  >
                    Allow &amp; Continue
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoogleStep('choose')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-slate-200" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-white px-2 text-slate-400 font-semibold">
              Or sign in with phone / email
            </span>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        <div className="space-y-3">
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Username or Email</span>
            <input
              type="text"
              value={phoneOrEmail}
              onChange={(e) => setPhoneOrEmail(e.target.value)}
              placeholder="e.g., citizen, ambulance1, doctor"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Password</span>
            <div className="relative mt-1 flex items-center">
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute left-3 text-slate-500 hover:text-slate-800 focus:outline-none"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </label>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleLogin()}
            className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </div>

        <p className="text-center text-xs text-slate-500">
          New to ResQNet?{' '}
          <Link to="/register" className="font-bold text-rose-600 hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { user, setSession } = useAuth();
  const navigate = useNavigate();

  const [role, setRole] = useState<'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL'>('BYSTANDER');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [specialty, setSpecialty] = useState<MedicalSpecialty>('PRIMARY_DOCTOR');
  const [licenseId, setLicenseId] = useState('');
  const [licenseDocName, setLicenseDocName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (user) {
    return <Navigate to={getHomePathForRole(user)} replace />;
  }

  const passwordChecks = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    { label: 'At least one letter (A-Z, a-z)', ok: /[A-Za-z]/.test(password) },
    { label: 'At least one number (0-9)', ok: /[0-9]/.test(password) },
    { label: 'At least one special character (!@#$...)', ok: /[^A-Za-z0-9]/.test(password) },
  ];

  const handleSubmit = async () => {
    setError(null);
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username.trim())) {
      setError('Username must be 3-32 characters (letters, numbers, ., _, or -).');
      return;
    }
    if (name.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (phone.trim().length < 7) {
      setError('Please enter a valid phone number (minimum 7 digits).');
      return;
    }
    const missing = passwordChecks.filter((c) => !c.ok).map((c) => c.label.toLowerCase());
    if (missing.length > 0) {
      setError(`Password is missing: ${missing.join(', ')}.`);
      return;
    }
    if (role === 'PROFESSIONAL' && !licenseId.trim()) {
      setError('Medical License ID is required for Medical Practitioners.');
      return;
    }

    setLoading(true);
    try {
      const auth = await api.register({
        username: username.trim().toLowerCase(),
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        password,
        role,
        consentLocationShare: true,
        responderProfile:
          role === 'AMBULANCE'
            ? {
                responderType: 'AMBULANCE',
                vehicleNumber: vehicleNumber.trim() || undefined,
                licenseOrCertId: licenseId.trim() || 'AMB-REG-001',
              }
            : role === 'PROFESSIONAL'
              ? {
                  responderType: 'PROFESSIONAL',
                  licenseOrCertId: licenseId.trim() || 'MED-REG-001',
                }
              : undefined,
      });

      if (role === 'PROFESSIONAL' && auth.accessToken) {
        await api.updatePractitionerLicense(auth.accessToken, {
          medicalSpecialty: specialty,
          licenseOrCertId: licenseId.trim() || 'MED-REG-001',
          licenseDocumentName: licenseDocName || 'license-upload.pdf',
        });
      }

      setSession(auth);
      navigate(getHomePathForRole(auth.user), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm space-y-5">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Create your ResQNet account
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Choose your role in the emergency response network.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['BYSTANDER', 'Citizen', Siren],
              ['AMBULANCE', 'Ambulance', Ambulance],
              ['PROFESSIONAL', 'Practitioner', Stethoscope],
            ] as const
          ).map(([r, label, Icon]) => (
            <button
              key={r}
              type="button"
              onClick={() => setRole(r)}
              className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-bold transition-all ${
                role === r
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <label className="block text-sm">
          <span className="font-semibold text-slate-700">Username</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            placeholder="e.g., aarav_citizen, dr_mehta, amb_blr_4"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Full Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              placeholder="Aarav Sharma"
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Phone Number</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              placeholder="+919876543210"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Email (Optional)</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              placeholder="name@example.com"
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Password</span>
            <div className="relative mt-1 flex items-center">
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute left-3 text-slate-500 hover:text-slate-800 focus:outline-none"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="8+ chars, letters, numbers & symbol"
                className="w-full rounded-xl border border-slate-300 pl-10 pr-3 py-2 text-sm"
              />
            </div>
          </label>
        </div>

        <ul className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px]">
          {passwordChecks.map((c) => (
            <li
              key={c.label}
              className={`font-medium ${c.ok ? 'text-emerald-700' : 'text-slate-500'}`}
            >
              {c.ok ? '✓' : '○'} {c.label}
            </li>
          ))}
        </ul>

        {role === 'AMBULANCE' && (
          <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-sky-200 bg-sky-50/60 p-4">
            <label className="block text-sm">
              <span className="font-semibold text-slate-700">Vehicle Number</span>
              <input
                type="text"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                placeholder="KA-01-G-1089"
              />
            </label>
            <label className="block text-sm">
              <span className="font-semibold text-slate-700">Ambulance Permit ID</span>
              <input
                type="text"
                value={licenseId}
                onChange={(e) => setLicenseId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                placeholder="AMB-KA-9001"
              />
            </label>
          </div>
        )}

        {role === 'PROFESSIONAL' && (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <label className="block text-sm">
          <span className="font-semibold text-slate-700">Username</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            placeholder="e.g., aarav_citizen, dr_mehta, amb_blr_4"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-semibold text-slate-700">Medical Role</span>
                <select
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value as MedicalSpecialty)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="PRIMARY_DOCTOR">Primary Doctor</option>
                  <option value="PHYSICIAN">Physician</option>
                  <option value="NURSE">Nurse</option>
                  <option value="SURGEON">Surgeon</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="font-semibold text-slate-700">Medical License ID</span>
                <input
                  type="text"
                  value={licenseId}
                  onChange={(e) => setLicenseId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  placeholder="KMC-12345"
                />
              </label>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-emerald-400 bg-white px-3 py-2.5 text-xs font-semibold text-emerald-800">
              <Upload className="h-4 w-4" />
              {licenseDocName ? `Selected: ${licenseDocName}` : 'Upload Medical License (PDF/Image)'}
              <input
                type="file"
                accept=".pdf,image/*"
                className="hidden"
                onChange={(e) => setLicenseDocName(e.target.files?.[0]?.name ?? '')}
              />
            </label>
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleSubmit()}
          className="w-full rounded-xl bg-rose-600 px-4 py-3 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-60"
        >
          {loading ? 'Creating account...' : 'Create Account'}
        </button>

        <p className="text-center text-xs text-slate-500">
          Already registered?{' '}
          <Link to="/login" className="font-bold text-slate-900 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export function OnboardingPage() {
  const { token, user, setSession } = useAuth();
  const navigate = useNavigate();

  const [role, setRole] = useState<'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL'>('BYSTANDER');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [specialty, setSpecialty] = useState<MedicalSpecialty>('PRIMARY_DOCTOR');
  const [licenseId, setLicenseId] = useState('');
  const [licenseDocName, setLicenseDocName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!user || !token) return <Navigate to="/login" replace />;
  if (!user.needsRoleSelection) return <Navigate to={getHomePathForRole(user)} replace />;

  const handleComplete = async () => {
    setError(null);
    setLoading(true);
    try {
      const auth = await api.completeOnboarding(token, {
        role,
        phone: phone.trim() || undefined,
        vehicleNumber: vehicleNumber.trim() || undefined,
        licenseOrCertId: licenseId.trim() || undefined,
        medicalSpecialty: role === 'PROFESSIONAL' ? specialty : undefined,
        licenseDocumentName: licenseDocName || undefined,
      });
      setSession(auth);
      navigate(getHomePathForRole(auth.user), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm space-y-5">
        <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold">
          <CheckCircle2 className="h-4 w-4" />
          Signed in with Google as {user.name} ({user.email})
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900">
          What would you like to register as?
        </h1>

        <div className="grid gap-3">
          {(
            [
              ['BYSTANDER', 'Common Citizen', 'Report accidents and track live rescue units', Siren],
              ['AMBULANCE', 'Ambulance Unit', 'Receive crash alerts, dispatch, and track history', Ambulance],
              ['PROFESSIONAL', 'Medical Practitioner', 'Primary doctor, physician, nurse, or surgeon on call', Stethoscope],
            ] as const
          ).map(([r, title, desc, Icon]) => (
            <button
              key={r}
              type="button"
              onClick={() => setRole(r)}
              className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-all ${
                role === r
                  ? 'border-slate-900 bg-slate-50 ring-2 ring-slate-900/10'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-5 w-5 text-slate-800 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-bold text-slate-900">{title}</p>
                <p className="text-xs text-slate-500">{desc}</p>
              </div>
            </button>
          ))}
        </div>

        <label className="block text-sm">
          <span className="font-semibold text-slate-700">Contact Phone</span>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </label>

        {role === 'AMBULANCE' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Vehicle Number (e.g., KA-01-G-1089)"
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Permit / License ID"
              value={licenseId}
              onChange={(e) => setLicenseId(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        )}

        {role === 'PROFESSIONAL' && (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <select
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value as MedicalSpecialty)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="PRIMARY_DOCTOR">Primary Doctor</option>
              <option value="PHYSICIAN">Physician</option>
              <option value="NURSE">Nurse</option>
              <option value="SURGEON">Surgeon</option>
            </select>
            <input
              type="text"
              placeholder="Medical License ID (use INVALID-... to test rejection)"
              value={licenseId}
              onChange={(e) => setLicenseId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-emerald-400 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">
              <Upload className="h-4 w-4" />
              {licenseDocName ? `Uploaded: ${licenseDocName}` : 'Upload License Document'}
              <input
                type="file"
                accept=".pdf,image/*"
                className="hidden"
                onChange={(e) => setLicenseDocName(e.target.files?.[0]?.name ?? '')}
              />
            </label>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleComplete()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800"
        >
          <ShieldCheck className="h-4 w-4" />
          {loading ? 'Saving role...' : 'Continue to Workspace'}
        </button>
      </div>
    </div>
  );
}

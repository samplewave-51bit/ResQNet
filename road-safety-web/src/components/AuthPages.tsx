import { useEffect, useRef, useState } from 'react';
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

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: Record<string, unknown>,
          ) => void;
        };
      };
    };
  }
}

function GoogleOAuthSection({
  onCredential,
  onError,
}: {
  onCredential: (idToken: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const [configNotice, setConfigNotice] = useState(false);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  useEffect(() => {
    if (!googleClientId || !buttonContainerRef.current) return;
    const gsi = window.google?.accounts?.id;
    if (!gsi) return;

    gsi.initialize({
      client_id: googleClientId,
      callback: (response) => {
        if (response.credential) {
          void onCredential(response.credential);
        } else {
          onError('Google did not return a valid identity credential.');
        }
      },
    });

    buttonContainerRef.current.innerHTML = '';
    gsi.renderButton(buttonContainerRef.current, {
      theme: 'outline',
      size: 'large',
      width: '360',
      text: 'continue_with',
    });
  }, [googleClientId, onCredential, onError]);

  if (googleClientId) {
    return (
      <div className="flex justify-center">
        <div ref={buttonContainerRef} aria-label="Continue with Google" />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setConfigNotice((prev) => !prev)}
        className="w-full inline-flex items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors"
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
      {configNotice && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1"
        >
          <p className="font-bold">Google OAuth Client ID Required</p>
          <p>
            Set <code>VITE_GOOGLE_CLIENT_ID</code> in{' '}
            <code>road-safety-web/.env</code> and <code>GOOGLE_CLIENT_ID</code>{' '}
            in <code>road-safety-api/.env</code> (with{' '}
            <code>http://localhost:5173</code> as Authorized JavaScript Origin
            in Google Cloud Console) to enable live Google Identity Services.
          </p>
        </div>
      )}
    </div>
  );
}

export function LoginPage() {
  const { user, setSession } = useAuth();
  const navigate = useNavigate();
  const [phoneOrEmail, setPhoneOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (user) {
    return <Navigate to={getHomePathForRole(user)} replace />;
  }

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

  const handleGoogleCredential = async (idToken: string) => {
    setError(null);
    setLoading(true);
    try {
      const auth = await api.googleAuth(idToken);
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
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-7 shadow-sm space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            Sign in to ResQNet
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Access your citizen, ambulance, or medical practitioner workspace
          </p>
        </div>

        <GoogleOAuthSection
          onCredential={handleGoogleCredential}
          onError={setError}
        />

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-slate-200 dark:border-slate-800" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-white dark:bg-slate-900 px-2 text-slate-400 font-semibold">
              Or sign in with phone / email
            </span>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        <div className="space-y-3">
          <label className="block text-sm">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Username or Email</span>
            <input
              type="text"
              value={phoneOrEmail}
              onChange={(e) => setPhoneOrEmail(e.target.value)}
              placeholder="e.g., citizen, ambulance1, doctor"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Password</span>
            <div className="relative mt-1 flex items-center">
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute left-3 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 focus:outline-none"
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
                className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
              />
            </div>
          </label>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleLogin()}
            className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800 dark:bg-rose-600 dark:hover:bg-rose-500 disabled:opacity-60"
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

  const handleGoogleCredential = async (idToken: string) => {
    setError(null);
    setLoading(true);
    try {
      const auth = await api.googleAuth(idToken);
      setSession(auth);
      navigate(getHomePathForRole(auth.user), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-8">
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-7 shadow-sm space-y-5">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            Create your ResQNet account
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Register with Google or fill in your details below.
          </p>
        </div>

        <GoogleOAuthSection
          onCredential={handleGoogleCredential}
          onError={setError}
        />

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-slate-200 dark:border-slate-800" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-white dark:bg-slate-900 px-2 text-slate-400 font-semibold">
              Or register manually
            </span>
          </div>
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
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs dark:border-rose-500 dark:bg-rose-600'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <label className="block text-sm">
          <span className="font-semibold text-slate-700 dark:text-slate-200">Username</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            placeholder="e.g., aarav_citizen, dr_mehta, amb_blr_4"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Full Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              placeholder="Aarav Sharma"
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Phone Number</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              placeholder="+919876543210"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Email (Optional)</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              placeholder="name@example.com"
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Password</span>
            <div className="relative mt-1 flex items-center">
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute left-3 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 focus:outline-none"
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
                className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </label>
        </div>

        <ul className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] dark:border-slate-800 dark:bg-slate-950">
          {passwordChecks.map((c) => (
            <li
              key={c.label}
              className={`font-medium ${c.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}
            >
              {c.ok ? '✓' : '○'} {c.label}
            </li>
          ))}
        </ul>

        {role === 'AMBULANCE' && (
          <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-800 dark:bg-sky-950/30">
            <label className="block text-sm">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Vehicle Number</span>
              <input
                type="text"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                placeholder="KA-01-G-1089"
              />
            </label>
            <label className="block text-sm">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Ambulance Permit ID</span>
              <input
                type="text"
                value={licenseId}
                onChange={(e) => setLicenseId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                placeholder="AMB-KA-9001"
              />
            </label>
          </div>
        )}

        {role === 'PROFESSIONAL' && (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-800 dark:bg-emerald-950/30">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Medical Role</span>
                <select
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value as MedicalSpecialty)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="PRIMARY_DOCTOR">Primary Doctor</option>
                  <option value="PHYSICIAN">Physician</option>
                  <option value="NURSE">Nurse</option>
                  <option value="SURGEON">Surgeon</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Medical License ID</span>
                <input
                  type="text"
                  value={licenseId}
                  onChange={(e) => setLicenseId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  placeholder="KMC-12345"
                />
              </label>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-emerald-400 bg-white px-3 py-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-700 dark:bg-slate-950 dark:text-emerald-300">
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
          <Link to="/login" className="font-bold text-slate-900 dark:text-white hover:underline">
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
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-7 shadow-sm space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
            <CheckCircle2 className="h-4 w-4" />
            Verified via Google ({user.email})
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Default Username: <strong className="text-slate-900 dark:text-white">{user.username}</strong> (passwordless Google OAuth)
          </p>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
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
                  ? 'border-slate-900 bg-slate-50 ring-2 ring-slate-900/10 dark:border-rose-500 dark:bg-slate-800 dark:ring-rose-500/20'
                  : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60'
              }`}
            >
              <Icon className="h-5 w-5 text-slate-800 dark:text-slate-200 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">{title}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{desc}</p>
              </div>
            </button>
          ))}
        </div>

        <label className="block text-sm">
          <span className="font-semibold text-slate-700 dark:text-slate-200">Contact Phone</span>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </label>

        {role === 'AMBULANCE' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Vehicle Number (e.g., KA-01-G-1089)"
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              placeholder="Permit / License ID"
              value={licenseId}
              onChange={(e) => setLicenseId(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        )}

        {role === 'PROFESSIONAL' && (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/30 p-4">
            <select
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value as MedicalSpecialty)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-emerald-400 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-700 dark:bg-slate-950 dark:text-emerald-300">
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

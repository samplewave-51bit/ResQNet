import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AmbulanceView } from './components/AmbulanceView';
import { LoginPage, OnboardingPage, RegisterPage } from './components/AuthPages';
import { BystanderView } from './components/BystanderView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { Navbar } from './components/Navbar';
import { OpsDashboardView } from './components/OpsDashboardView';
import { PractitionerView } from './components/PractitionerView';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ResQBot } from './components/ResQBot';
import { AuthProvider } from './lib/auth-context';
import { ThemeProvider } from './lib/theme-context';
import { ToastProvider } from './lib/toast-context';

export function AppRoutes() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      <Navbar />
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <ErrorBoundary>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/onboarding" element={<OnboardingPage />} />
            <Route path="/sos" element={<BystanderView />} />

            <Route
              path="/citizen"
              element={
                <ProtectedRoute allowedRoles={['BYSTANDER']}>
                  <BystanderView />
                </ProtectedRoute>
              }
            />

            <Route
              path="/ambulance"
              element={
                <ProtectedRoute allowedRoles={['AMBULANCE']}>
                  <AmbulanceView />
                </ProtectedRoute>
              }
            />

            <Route
              path="/practitioner"
              element={
                <ProtectedRoute allowedRoles={['PROFESSIONAL']}>
                  <PractitionerView />
                </ProtectedRoute>
              }
            />

            <Route
              path="/ops"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <OpsDashboardView />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </main>
      <ResQBot />
    </div>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;

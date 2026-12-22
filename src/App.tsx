import { Suspense, lazy, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { AuthProvider, RealtimeProvider, ToastProvider, useAuth } from './context/AppProviders';
import { ROLE_HOME } from './lib/constants';
import type { Role } from './lib/types';
import Layout from './components/Layout';
import { Spinner } from './components/ui';

const Landing = lazy(() => import('./pages/Landing'));
const Auth = lazy(() => import('./pages/Auth'));
const Citizen = lazy(() => import('./pages/Citizen'));
const Detection = lazy(() => import('./pages/Detection'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const EmergencyMap = lazy(() => import('./pages/EmergencyMap'));
const Sensors = lazy(() => import('./pages/Sensors'));
const Incidents = lazy(() => import('./pages/Incidents'));
const IncidentDetail = lazy(() => import('./pages/IncidentDetail'));
const Responder = lazy(() => import('./pages/Responder'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Settings = lazy(() => import('./pages/Settings'));
const DemoLab = lazy(() => import('./pages/DemoLab'));

function FullScreenLoader({ label = 'Loading Sentinel AI…' }: { label?: string }) {
  return (
    <div className="app-bg flex min-h-screen flex-col items-center justify-center gap-4 text-slate-200">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-red-500 to-orange-500 shadow-lg shadow-red-950/50"><ShieldCheck className="h-6 w-6 text-white" /></div>
      <div className="flex items-center gap-2 text-sm font-medium text-slate-300"><Spinner className="h-4 w-4 text-sky-400" />{label}</div>
    </div>
  );
}

function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  return <Outlet />;
}

function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to={ROLE_HOME[user.role] || '/'} replace />;
  return <>{children}</>;
}

function HomeRedirect() {
  const { user, ready } = useAuth();
  if (!ready) return <FullScreenLoader />;
  return <Navigate to={user ? ROLE_HOME[user.role] || '/' : '/'} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <RealtimeProvider>
          <Suspense fallback={<FullScreenLoader />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Auth mode="login" />} />
              <Route path="/register" element={<Auth mode="register" />} />

              <Route element={<RequireAuth />}>
                <Route element={<Layout />}>
                  <Route path="/app" element={<HomeRedirect />} />
                  <Route path="/citizen" element={<RoleGate roles={['citizen']}><Citizen /></RoleGate>} />
                  <Route path="/detection" element={<Detection />} />
                  <Route path="/map" element={<EmergencyMap />} />
                  <Route path="/dashboard" element={<RoleGate roles={['admin', 'police', 'responder']}><Dashboard /></RoleGate>} />
                  <Route path="/incidents" element={<RoleGate roles={['admin', 'police', 'responder']}><Incidents /></RoleGate>} />
                  <Route path="/incidents/:id" element={<IncidentDetail />} />
                  <Route path="/responder" element={<RoleGate roles={['admin', 'police', 'responder']}><Responder /></RoleGate>} />
                  <Route path="/sensors" element={<RoleGate roles={['admin', 'police', 'responder']}><Sensors /></RoleGate>} />
                  <Route path="/analytics" element={<RoleGate roles={['admin', 'police', 'responder']}><Analytics /></RoleGate>} />
                  <Route path="/demo" element={<RoleGate roles={['admin', 'police', 'responder']}><DemoLab /></RoleGate>} />
                  <Route path="/settings" element={<RoleGate roles={['admin']}><Settings /></RoleGate>} />
                </Route>
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </RealtimeProvider>
      </ToastProvider>
    </AuthProvider>
  );
}

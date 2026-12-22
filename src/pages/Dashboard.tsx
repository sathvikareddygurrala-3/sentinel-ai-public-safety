import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, CheckCircle2, ClipboardCheck, Flame, MapPin, RefreshCw, Siren } from 'lucide-react';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { Incident } from '../lib/types';
import { ErrorAlert, LiveDot, LoadingBlock, Notice, PageHeader, SectionHeading, Spinner, StatCard } from '../components/ui';
import MapView from '../components/MapView';
import IncidentRow from '../components/IncidentRow';
import { DEMO_NOTICE } from '../lib/constants';

const ACTIVE = ['pending_verification', 'verified', 'dispatched', 'acknowledged', 'in_progress'];

export default function Dashboard() {
  const { user } = useAuth();
  const { connected, lastEvent } = useRealtime();
  const { toast } = useToast();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const data = await api.get<Incident[]>('/incidents?limit=300');
      setIncidents(data);
      setError(null);
    } catch (err) {
      if (!silent) setError(errorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!lastEvent) return;
    if (!['incident:new', 'incident:update', 'sensor:update', 'community:new'].includes(lastEvent.type)) return;
    const t = window.setTimeout(() => load(true), 500);
    return () => window.clearTimeout(t);
  }, [lastEvent, load]);

  useEffect(() => {
    const timer = window.setInterval(() => load(true), 25000);
    return () => window.clearInterval(timer);
  }, [load]);

  const stats = useMemo(() => {
    const active = incidents.filter((i) => ACTIVE.includes(i.status));
    return {
      active: active.length,
      critical: active.filter((i) => i.riskLevel === 'critical').length,
      high: active.filter((i) => i.riskLevel === 'high').length,
      pending: active.filter((i) => i.status === 'pending_verification').length,
      resolved: incidents.filter((i) => i.status === 'resolved').length,
      simulated: incidents.filter((i) => i.isSimulated).length,
    };
  }, [incidents]);

  const priority = useMemo(
    () => incidents
      .filter((i) => ACTIVE.includes(i.status))
      .sort((a, b) => {
        const pa = a.status === 'pending_verification' ? 1 : 0;
        const pb = b.status === 'pending_verification' ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return b.riskScore - a.riskScore;
      })
      .slice(0, 8),
    [incidents],
  );

  const recent = useMemo(
    () => [...incidents].sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt)).slice(0, 8),
    [incidents],
  );

  const mapIncidents = useMemo(
    () => incidents.filter((i) => i.lat !== null && i.lng !== null && ACTIVE.includes(i.status)).slice(0, 120),
    [incidents],
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await load(true);
    toast({ kind: 'success', title: 'Dashboard refreshed' });
  };

  const displayName = user?.name?.split(' ')[0] || 'Responder';

  return (
    <div>
      <PageHeader
        eyebrow="Emergency Operations Centre"
        title={`Welcome back, ${displayName}`}
        subtitle="One shared operational picture across every signal, incident and simulated test notification. Verify before you escalate."
        actions={
          <>
            <span className="hidden items-center rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 sm:inline-flex"><LiveDot connected={connected} /></span>
            <button type="button" onClick={handleRefresh} disabled={refreshing} className="btn btn-dark btn-sm">
              {refreshing ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}Refresh
            </button>
          </>
        }
      />

      <Notice tone="warning" className="mb-6 border-amber-400/20 bg-amber-500/10 text-amber-100">{DEMO_NOTICE}</Notice>

      {loading ? <LoadingBlock dark label="Loading live operations data…" /> : null}
      {!loading && error ? <ErrorAlert message={error} onRetry={() => load()} className="mb-6" /> : null}

      {!loading && !error ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Active incidents" value={stats.active} hint={`${stats.high} high risk in progress`} icon={Activity} tone="blue" onClick={() => undefined} />
            <StatCard label="Critical active" value={stats.critical} hint="Needs immediate review" icon={Flame} tone="red" />
            <StatCard label="Pending verification" value={stats.pending} hint="Human decision required" icon={ClipboardCheck} tone="amber" />
            <StatCard label="Resolved" value={stats.resolved} hint="Closed with resolution notes" icon={CheckCircle2} tone="green" />
            <StatCard label="Simulated incidents" value={stats.simulated} hint="Labelled simulated data" icon={Siren} tone="violet" />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
            <div className="card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4">
                <SectionHeading
                  title="Live incident map"
                  subtitle="Active incidents in the current operating area"
                  className="mb-0"
                  action={<Link to="/map" className="btn btn-secondary btn-sm"><MapPin className="h-3.5 w-3.5" />Open full map</Link>}
                />
              </div>
              <MapView
                incidents={mapIncidents.map((i) => ({ id: i.id, code: i.code, title: i.title, category: i.category, riskLevel: i.riskLevel, status: i.status, lat: i.lat, lng: i.lng, locationLabel: i.locationLabel, isSimulated: i.isSimulated }))}
                height="430px"
                className="rounded-none border-0"
              />
            </div>

            <div className="card p-5">
              <SectionHeading
                title="Priority queue"
                subtitle="Pending review first, then highest combined risk"
                action={<Link to="/incidents" className="btn btn-secondary btn-sm">All incidents</Link>}
              />
              {priority.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500">
                  No active incidents right now. Run a demo scenario to generate one.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {priority.map((inc) => <IncidentRow key={inc.id} incident={inc} compact />)}
                </div>
              )}
            </div>
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
            <div className="card p-5">
              <SectionHeading title="Recent incidents" subtitle="Latest detections across all sources" action={<Link to="/incidents" className="btn btn-secondary btn-sm">Manage incidents</Link>} />
              {recent.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No incidents yet. Use the Demo Scenarios page to start a scenario.</p>
              ) : (
                <div className="space-y-2.5">
                  {recent.map((inc) => <IncidentRow key={inc.id} incident={inc} />)}
                </div>
              )}
            </div>

            <div className="space-y-6">
              <div className="card p-5">
                <SectionHeading title="Quick actions" subtitle="Common response workflows" />
                <div className="grid grid-cols-2 gap-3">
                  <Link to="/demo" className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-4 transition hover:border-sky-300 hover:bg-sky-50">
                    <Siren className="h-5 w-5 text-red-600" />
                    <span className="mt-2 text-sm font-bold text-slate-900">Run demo scenario</span>
                    <span className="mt-0.5 text-xs text-slate-500">All 8 simulated scenarios</span>
                  </Link>
                  <Link to="/detection" className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-4 transition hover:border-sky-300 hover:bg-sky-50">
                    <Activity className="h-5 w-5 text-sky-600" />
                    <span className="mt-2 text-sm font-bold text-slate-900">Detection centre</span>
                    <span className="mt-0.5 text-xs text-slate-500">Analyse text, audio, video</span>
                  </Link>
                  <Link to="/responder" className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-4 transition hover:border-sky-300 hover:bg-sky-50">
                    <ClipboardCheck className="h-5 w-5 text-emerald-600" />
                    <span className="mt-2 text-sm font-bold text-slate-900">Responder desk</span>
                    <span className="mt-0.5 text-xs text-slate-500">Verify and update status</span>
                  </Link>
                  <Link to="/sensors" className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-4 transition hover:border-sky-300 hover:bg-sky-50">
                    <Flame className="h-5 w-5 text-orange-600" />
                    <span className="mt-2 text-sm font-bold text-slate-900">Sensor monitoring</span>
                    <span className="mt-0.5 text-xs text-slate-500">Live IoT readings</span>
                  </Link>
                </div>
              </div>

              <div className="card p-5">
                <SectionHeading title="Operating rules" subtitle="How Sentinel AI stays safe" />
                <ul className="space-y-2.5 text-sm text-slate-600">
                  <li className="flex gap-2.5"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />AI detections stay pending until a human verifies them.</li>
                  <li className="flex gap-2.5"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />Dispatch notifications are simulated test records only.</li>
                  <li className="flex gap-2.5"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />Combined risk is separate from each source confidence.</li>
                  <li className="flex gap-2.5"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />False alarms and feedback are stored for evaluation.</li>
                </ul>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

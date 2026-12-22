import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, AlertTriangle, BarChart3, CheckCircle2, Clock, Cpu, MapPin, RefreshCw, ShieldCheck, Timer, TrendingUp,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api, errorMessage } from '../lib/api';
import type { AnalyticsOverview } from '../lib/types';
import { CATEGORY_META, RISK_META, STATUS_META } from '../lib/constants';
import { EmptyState, ErrorAlert, LoadingBlock, Notice, PageHeader, SectionHeading, Spinner, StatCard } from '../components/ui';
import MapView from '../components/MapView';
import { fmtDateTime, fmtDuration, timeAgo } from '../lib/utils';

const RISK_COLORS: Record<string, string> = { critical: '#ef4444', high: '#f97316', medium: '#eab308', low: '#10b981' };
const CATEGORY_COLORS: Record<string, string> = { accident: '#f97316', violence: '#e11d48', medical: '#0ea5e9', fire: '#dc2626', suspicious: '#8b5cf6', other: '#64748b' };

function ChartTip({ active, payload, label }: { active?: boolean; payload?: Array<{ name?: string; value?: number | string; color?: string; payload?: any }>; label?: string | number }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-bold text-slate-800">{payload[0]?.payload?.label || payload[0]?.payload?.date || label}</p>
      {payload.map((p, i) => (
        <p key={i} className="flex items-center justify-between gap-4 text-slate-600">
          <span>{p.name}</span><span className="font-bold tabular-nums" style={{ color: p.color }}>{p.value}</span>
        </p>
      ))}
    </div>
  );
}

const RESPONSE_META: { key: string; label: string; hint: string }[] = [
  { key: 'detectionToVerification', label: 'Detection → Verification', hint: 'Time until a human verified the incident' },
  { key: 'verificationToAcknowledgement', label: 'Verification → Acknowledgement', hint: 'Time until a responder acknowledged' },
  { key: 'acknowledgementToResolution', label: 'Acknowledgement → Resolution', hint: 'Time on scene until resolved' },
  { key: 'detectionToResolution', label: 'Detection → Resolution', hint: 'Total incident lifecycle' },
];

export default function Analytics() {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      setData(await api.get<AnalyticsOverview>('/analytics/overview'));
      setError(null);
    } catch (err) {
      if (!silent) setError(errorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const daily = useMemo(() => (data?.daily || []).map((d) => ({ ...d, label: d.date.slice(5) })), [data]);
  const categoryData = useMemo(() => (data?.byCategory || []).filter((c) => c.count > 0), [data]);
  const riskData = useMemo(() => (data?.byRisk || []).filter((r) => r.count > 0), [data]);
  const statusData = useMemo(() => (data?.byStatus || []).map((s) => ({ ...s, label: s.label || STATUS_META[s.key]?.label || s.key })), [data]);
  const feedbackData = useMemo(() => {
    if (!data) return [];
    return [
      { key: 'genuine', label: 'Genuine', count: data.feedback.genuine, color: '#10b981' },
      { key: 'false', label: 'False alert', count: data.feedback.false, color: '#ef4444' },
      { key: 'inconclusive', label: 'Inconclusive', count: data.feedback.inconclusive, color: '#94a3b8' },
    ].filter((f) => f.count > 0);
  }, [data]);

  return (
    <div>
      <PageHeader
        eyebrow="Operational intelligence"
        title="Analytics"
        subtitle="Incident trends, category mix, response-time metrics, feedback and privacy-protected heat cells. Simulated and live inputs are separated."
        actions={<button type="button" onClick={() => load(true)} disabled={refreshing} className="btn btn-dark btn-sm">{refreshing ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}Refresh</button>}
      />

      {loading ? <LoadingBlock dark label="Crunching incident analytics…" /> : null}
      {!loading && error ? <ErrorAlert message={error} onRetry={() => load()} /> : null}

      {!loading && !error && data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Total incidents" value={data.summary.total} hint={`${data.summary.today} detected today`} icon={BarChart3} tone="blue" />
            <StatCard label="Active now" value={data.summary.active} hint={`${data.summary.criticalActive} critical · ${data.summary.highActive} high`} icon={Activity} tone="orange" />
            <StatCard label="Pending verification" value={data.summary.pendingVerification} hint="Waiting for a human decision" icon={AlertTriangle} tone="amber" />
            <StatCard label="Resolved" value={data.summary.resolved} hint={`${data.summary.falseAlerts} marked false alert`} icon={CheckCircle2} tone="green" />
            <StatCard label="Sensors online" value={`${data.sensorSummary.online}/${data.sensorSummary.total}`} hint={`${data.sensorSummary.simulated} simulated · ${data.sensorSummary.hardware} hardware`} icon={Cpu} tone="violet" />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="chip chip-indigo">Simulated incidents: {data.summary.simulated}</span>
            <span className="chip chip-green">Real user input: {data.summary.realInput}</span>
            <span className="ml-auto">Generated {fmtDateTime(data.generatedAt)}</span>
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.3fr_0.7fr]">
            <div className="card p-5 sm:p-6">
              <SectionHeading title="Incident trend · last 14 days" subtitle="Detected incidents, critical incidents and resolutions per day" action={<TrendingUp className="h-4 w-4 text-slate-400" />} />
              <div className="h-[290px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={daily} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip content={<ChartTip />} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line type="monotone" dataKey="count" name="Detected" stroke="#0ea5e9" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                    <Line type="monotone" dataKey="critical" name="Critical" stroke="#ef4444" strokeWidth={2} dot={{ r: 2.5 }} />
                    <Line type="monotone" dataKey="resolved" name="Resolved" stroke="#10b981" strokeWidth={2} dot={{ r: 2.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card p-5 sm:p-6">
              <SectionHeading title="Risk mix" subtitle="Combined risk level of all incidents" />
              {riskData.length === 0 ? <EmptyState icon={ShieldCheck} title="No incidents yet" /> : (
                <>
                  <div className="h-[210px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={riskData} dataKey="count" nameKey="key" innerRadius={52} outerRadius={82} paddingAngle={3}>
                          {riskData.map((entry) => <Cell key={entry.key} fill={RISK_COLORS[entry.key] || '#64748b'} />)}
                        </Pie>
                        <Tooltip content={<ChartTip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="mt-1 grid grid-cols-2 gap-2">
                    {riskData.map((r) => (
                      <li key={r.key} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-700"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: RISK_COLORS[r.key] }} />{RISK_META[r.key]?.label || r.key}</span>
                        <span className="font-bold tabular-nums text-slate-900">{r.count}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="card p-5 sm:p-6">
              <SectionHeading title="Incidents by category" subtitle="Across every source type" />
              {categoryData.length === 0 ? <EmptyState icon={BarChart3} title="No category data yet" /> : (
                <div className="h-[270px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categoryData} margin={{ top: 8, right: 12, left: -22, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip content={<ChartTip />} cursor={{ fill: '#f1f5f9' }} />
                      <Bar dataKey="count" name="Incidents" radius={[8, 8, 0, 0]}>
                        {categoryData.map((c) => <Cell key={c.key} fill={CATEGORY_COLORS[c.key] || CATEGORY_META[c.key]?.color || '#64748b'} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="card p-5 sm:p-6">
              <SectionHeading title="Incidents by status" subtitle="Current workflow state of every incident" />
              {statusData.length === 0 ? <EmptyState icon={BarChart3} title="No status data yet" /> : (
                <div className="h-[270px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={statusData} layout="vertical" margin={{ top: 4, right: 20, left: 12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis type="category" dataKey="label" width={128} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip content={<ChartTip />} cursor={{ fill: '#f1f5f9' }} />
                      <Bar dataKey="count" name="Incidents" fill="#0ea5e9" radius={[0, 8, 8, 0]} barSize={18} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
            <div className="card p-5 sm:p-6">
              <SectionHeading title="Response-time metrics" subtitle="Average durations from recorded workflow timestamps" action={<Timer className="h-4 w-4 text-slate-400" />} />
              <div className="grid gap-3 sm:grid-cols-2">
                {RESPONSE_META.map((m) => {
                  const item = data.responseTimes[m.key] || { avgSeconds: null, samples: 0 };
                  return (
                    <div key={m.key} className="rounded-xl border border-slate-200 p-4">
                      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500"><Clock className="h-3.5 w-3.5" />{m.label}</div>
                      <p className="mt-2 text-2xl font-extrabold tabular-nums text-slate-900">{fmtDuration(item.avgSeconds)}</p>
                      <p className="mt-1 text-xs text-slate-500">{item.samples} sample{item.samples === 1 ? '' : 's'} · {m.hint}</p>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Metrics use only incidents that reached each stage. Small samples are normal in a demo database.</p>
            </div>

            <div className="card p-5 sm:p-6">
              <SectionHeading title="Evaluation feedback" subtitle="Administrator verdicts stored for review" />
              {feedbackData.length === 0 ? <EmptyState icon={CheckCircle2} title="No feedback recorded yet" text="Administrators can add feedback on any incident detail page." /> : (
                <>
                  <div className="h-[180px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={feedbackData} dataKey="count" nameKey="label" innerRadius={44} outerRadius={72} paddingAngle={3}>
                          {feedbackData.map((f) => <Cell key={f.key} fill={f.color} />)}
                        </Pie>
                        <Tooltip content={<ChartTip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="mt-2 space-y-2">
                    {feedbackData.map((f) => (
                      <li key={f.key} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-700"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: f.color }} />{f.label}</span>
                        <span className="font-bold tabular-nums text-slate-900">{f.count}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Feedback is stored for evaluation only. The system does not retrain or deploy models automatically.</p>
                </>
              )}
            </div>
          </div>

          <div className="card mt-6 overflow-hidden">
            <div className="p-5 sm:p-6">
              <SectionHeading title="Incident heatmap" subtitle="Approximate 1.1 km cells protect individual privacy. Cells are not exact addresses." action={<MapPin className="h-4 w-4 text-slate-400" />} />
            </div>
            {data.heatmap.length === 0 ? <div className="px-6 pb-6"><EmptyState icon={MapPin} title="No heat cells yet" text="Heat cells appear after incidents with coordinates are recorded." /></div> : (
              <>
                <MapView
                  heat={data.heatmap.map((h) => ({ id: h.id, lat: h.lat, lng: h.lng, count: h.count, label: h.label }))}
                  height="380px"
                  showHeatLegend
                  className="rounded-none border-0"
                />
                <div className="p-5 sm:p-6">
                  <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {data.heatmap.slice(0, 9).map((h) => (
                      <li key={h.id} className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-50 text-xs font-extrabold text-red-600">{h.count}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold text-slate-800">{h.label}</span>
                          <span className="text-[11px] text-slate-500">Last report {timeAgo(h.lastAt)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>

          <Notice tone="neutral" className="mt-6">
            Analytics use the same live database as the dashboard. Run demo scenarios or update incident statuses to see these charts change. <Link to="/demo" className="link">Open demo scenarios →</Link>
          </Notice>
        </>
      ) : null}
    </div>
  );
}

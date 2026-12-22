import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, CarFront, CheckCircle2, Flame, FlaskConical, GitMerge, HeartPulse, Play, ShieldAlert, Sparkles, Users, VolumeX, Wind, type LucideIcon,
} from 'lucide-react';
import { useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { DemoResult, ScenarioInfo } from '../lib/types';
import { ErrorAlert, LoadingBlock, Notice, PageHeader, SectionHeading, SimulatedBadge, Spinner, cn } from '../components/ui';
import { riskChipClass } from '../lib/demoHelpers';

const ICONS: Record<string, LucideIcon> = {
  car: CarFront, shield: ShieldAlert, flame: Flame, heart: HeartPulse, users: Users, wind: Wind, volume: VolumeX, git: GitMerge,
};

const ORDER = ['road_accident', 'physical_fight', 'fire_detection', 'medical_sos', 'crowd_panic', 'gas_leak', 'silent_sos', 'multi_signal'];

export default function DemoLab() {
  const { lastEvent } = useRealtime();
  const { toast } = useToast();
  const [scenarios, setScenarios] = useState<ScenarioInfo[]>([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [results, setResults] = useState<DemoResult[]>([]);
  const [recentIncidents, setRecentIncidents] = useState<{ id: string; code: string; title: string; at: string }[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ scenarios: ScenarioInfo[]; notice: string }>('/demo/scenarios');
      const sorted = [...res.scenarios].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
      setScenarios(sorted);
      setNotice(res.notice);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRecent = useCallback(async () => {
    try {
      const list = await api.get<{ id: string; code: string; title: string; detectedAt: string }[]>('/incidents?limit=12');
      setRecentIncidents(list.map((i) => ({ id: i.id, code: i.code, title: i.title, at: i.detectedAt })));
    } catch {
      // Recent list is optional.
    }
  }, []);

  useEffect(() => { load(); loadRecent(); }, [load, loadRecent]);

  useEffect(() => {
    if (!lastEvent || !['incident:new', 'incident:update'].includes(lastEvent.type)) return;
    const t = window.setTimeout(loadRecent, 700);
    return () => window.clearTimeout(t);
  }, [lastEvent, loadRecent]);

  const runOne = async (key: string, quiet = false): Promise<DemoResult | null> => {
    setRunning(key);
    try {
      const res = await api.post<DemoResult>(`/demo/scenarios/${key}`, {});
      setResults((prev) => [res, ...prev.filter((r) => r.scenario.key !== key && r.incident?.id !== res.incident?.id)].slice(0, 12));
      if (!quiet) {
        toast({
          kind: 'success', title: `${res.scenario.title} scenario complete`,
          message: res.incident ? `${res.incident.code} · ${res.incident.riskLevel} risk · ${res.merged ? 'signals correlated' : 'created'}. Simulated data.` : 'Scenario ran without an incident.',
        });
      } else {
        toast({
          kind: 'info', title: `${res.scenario.title}`,
          message: res.incident ? `${res.incident.code} · ${res.incident.riskLevel} risk${res.merged ? ' · correlated' : ''}` : 'Completed.',
        });
      }
      return res;
    } catch (err) {
      toast({ kind: 'error', title: `${key.replace(/_/g, ' ')} scenario failed`, message: errorMessage(err) });
      return null;
    } finally {
      setRunning(null);
    }
  };

  const runAll = async () => {
    if (runningAll || running) return;
    setRunningAll(true);
    let ok = 0;
    let failed = 0;
    for (const s of scenarios) {
      setRunning(s.key);
      try {
        const res = await api.post<DemoResult>(`/demo/scenarios/${s.key}`, {});
        ok += 1;
        setResults((prev) => [res, ...prev.filter((r) => r.scenario.key !== res.scenario.key)].slice(0, 12));
      } catch (err) {
        failed += 1;
        toast({ kind: 'error', title: `${s.title} failed`, message: errorMessage(err) });
      }
    }
    setRunning(null);
    setRunningAll(false);
    loadRecent();
    toast({
      kind: failed ? 'warning' : 'success',
      title: failed ? `Run finished: ${ok} passed, ${failed} failed` : `All ${ok} demo scenarios completed`,
      message: 'Each scenario created simulated data. Open the dashboard or incident list to review the correlated results.',
    });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Simulation lab"
        title="Demo Scenarios"
        subtitle="Run any of the eight end-to-end scenarios. Each one writes clearly labelled simulated signals into the real database so you can test correlation, verification and dispatch."
        actions={
          <>
            <Link to="/incidents" className="btn btn-dark btn-sm">Open incidents</Link>
            <button type="button" onClick={runAll} disabled={runningAll || !!running || loading} className="btn btn-primary btn-sm">
              {runningAll ? <Spinner className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{runningAll ? 'Running all…' : 'Run all 8 scenarios'}
            </button>
          </>
        }
      />

      {notice ? <Notice tone="warning" className="mb-6 border-amber-400/20 bg-amber-500/10 text-amber-100">{notice} No real emergency service is contacted.</Notice> : null}

      {loading ? <LoadingBlock dark label="Loading demo scenarios…" /> : null}
      {!loading && error ? <ErrorAlert message={error} onRetry={load} /> : null}

      {!loading && !error ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {scenarios.map((s, idx) => {
              const Icon = ICONS[s.icon] || FlaskConical;
              const busy = running === s.key;
              const result = results.find((r) => r.scenario.key === s.key);
              return (
                <div key={s.key} className="card flex flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700 text-white shadow-md"><Icon className="h-5 w-5" /></span>
                    <div className="flex flex-col items-end gap-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Scenario 0{idx + 1}</span>
                      <SimulatedBadge simulated />
                    </div>
                  </div>
                  <h3 className="mt-4 text-base font-extrabold tracking-tight text-slate-900">{s.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-slate-600">{s.description}</p>
                  <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700">Expected result</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-sky-950">{s.expected}</p>
                  </div>
                  <div className="mt-auto flex items-center gap-2 pt-4">
                    <button type="button" onClick={() => runOne(s.key)} disabled={!!running || runningAll} className="btn btn-primary btn-sm flex-1">
                      {busy ? <Spinner className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{busy ? 'Running…' : 'Run scenario'}
                    </button>
                    {result?.incident ? (
                      <Link to={`/incidents/${result.incident.id}`} className="btn btn-secondary btn-sm" aria-label={`Open incident ${result.incident.code}`}>Open</Link>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-8 grid gap-6 xl:grid-cols-[1.3fr_0.7fr]">
            <div>
              <SectionHeading title="Scenario results" subtitle="Step-by-step output from the backend, newest first" className="!text-white [&_p]:!text-slate-400" />
              {results.length === 0 ? (
                <div className="dark-panel p-8 text-center">
                  <Sparkles className="mx-auto h-7 w-7 text-sky-300" />
                  <p className="mt-3 text-sm font-bold text-white">No scenario has been run in this session yet</p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-400">Pick a scenario above. The result shows every signal that was created or correlated, the resulting incident and the test dispatch summary.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {results.map((r, idx) => (
                    <div key={`${r.scenario.key}-${r.incident?.id || idx}-${idx}`} className="dark-panel p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="chip chip-dark">Scenario</span>
                            <h3 className="text-[15px] font-bold text-white">{r.scenario.title}</h3>
                            {r.merged ? <span className="chip chip-violet"><GitMerge className="h-3.5 w-3.5" />Signals correlated</span> : null}
                            {r.incident ? <SimulatedBadge simulated={r.incident.isSimulated} /> : null}
                          </div>
                          {r.incident ? (
                            <p className="mt-1.5 text-xs text-slate-400">
                              {r.incident.code} · {r.incident.title} · {r.incident.locationLabel || 'no location'} · {r.incident.sourceCount} source{r.incident.sourceCount === 1 ? '' : 's'} · {r.incident.sourceCount > 1 ? 'combined ' : ''}risk {r.incident.riskScore}/100
                            </p>
                          ) : null}
                        </div>
                        {r.incident ? (
                          <Link to={`/incidents/${r.incident.id}`} className="btn btn-primary btn-sm shrink-0">Open incident<ArrowRight className="h-3.5 w-3.5" /></Link>
                        ) : null}
                      </div>

                      {r.incident ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <span className={cn('chip', riskChipClass(r.incident.riskLevel))}>{r.incident.riskLevel} risk</span>
                          <span className="chip chip-dark">Status: {r.incident.status.replace(/_/g, ' ')}</span>
                          <span className="chip chip-dark">Verification: {r.incident.verificationStatus.replace(/_/g, ' ')}</span>
                          {r.incident.assignedService ? <span className="chip chip-dark">Suggested: {r.incident.assignedService}</span> : null}
                        </div>
                      ) : null}

                      <ol className="mt-4 space-y-2">
                        {r.steps.map((step, i) => (
                          <li key={i} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-slate-300">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[10px] font-bold text-sky-300">{i + 1}</span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>

                      {r.dispatch ? (
                        <div className="mt-4 rounded-xl border border-amber-400/20 bg-amber-500/10 px-3.5 py-3 text-xs leading-relaxed text-amber-100">
                          <span className="font-bold">Simulated dispatch:</span> {r.dispatch.serviceLabels?.join(', ') || 'response desk'}. {r.dispatch.notice}
                        </div>
                      ) : null}
                      {r.trustedContacts && r.trustedContacts.length > 0 ? (
                        <div className="mt-2 rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-3.5 py-3 text-xs leading-relaxed text-emerald-100">
                          <span className="font-bold">Trusted contacts (simulated):</span> {r.trustedContacts.map((c) => `${c.name} (${c.phone})`).join(', ')}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-6">
              <div className="dark-panel p-5">
                <h3 className="text-sm font-bold text-white">Latest incidents in the database</h3>
                <p className="mt-0.5 text-xs text-slate-400">Live records, updated after each scenario</p>
                {recentIncidents.length === 0 ? (
                  <p className="mt-4 text-xs text-slate-400">No incidents recorded yet.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {recentIncidents.map((i) => (
                      <li key={i.id}>
                        <Link to={`/incidents/${i.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 transition hover:bg-white/[0.07]">
                          <span className="min-w-0">
                            <span className="block font-mono text-[10px] font-semibold text-slate-400">{i.code}</span>
                            <span className="block truncate text-[13px] font-semibold text-white">{i.title}</span>
                          </span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-slate-500" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="dark-panel p-5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-white"><CheckCircle2 className="h-4 w-4 text-emerald-400" />What to check after a run</h3>
                <ul className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-slate-300">
                  <li>· Open the incident and confirm that each source keeps its own confidence.</li>
                  <li>· Compare the combined risk score with the risk breakdown table.</li>
                  <li>· Verify or reject pending incidents from the Responder Desk.</li>
                  <li>· Check the in-app notification bell for simulated test notifications.</li>
                  <li>· See the new records on the Live Dashboard and Emergency Map.</li>
                </ul>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link to="/dashboard" className="btn btn-primary btn-sm">Live dashboard</Link>
                  <Link to="/responder" className="btn btn-dark btn-sm">Responder desk</Link>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, Cpu, Copy, Droplets, Flame, Gauge, Plus, RadioTower, RefreshCw, Settings2, Thermometer, Vibrate, Wind, Wifi, WifiOff, Zap,
} from 'lucide-react';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { SensorDetail, SensorDevice, SimulateSensorResponse } from '../lib/types';
import { SENSOR_TYPE_OPTIONS } from '../lib/constants';
import { ErrorAlert, LoadingBlock, Modal, Notice, PageHeader, SectionHeading, SimulatedBadge, Spinner, cn } from '../components/ui';
import { fmtDateTime, timeAgo } from '../lib/utils';

const EVENTS: { key: string; label: string; hint: string; icon: typeof Zap }[] = [
  { key: 'impact', label: 'Impact', hint: 'Sudden shock above impact threshold', icon: Zap },
  { key: 'vibration', label: 'Vibration', hint: 'Sustained abnormal vibration', icon: Vibrate },
  { key: 'smoke', label: 'Smoke', hint: 'Smoke above threshold', icon: Flame },
  { key: 'gas', label: 'Gas', hint: 'Gas above threshold', icon: Wind },
  { key: 'panic', label: 'Panic', hint: 'Panic button press', icon: RadioTower },
  { key: 'normal', label: 'Normal reading', hint: 'Baseline reading, no alert', icon: Activity },
];

const THRESHOLD_FIELDS: { key: keyof SensorDevice['thresholds']; label: string; step: number }[] = [
  { key: 'impact_g', label: 'Impact (g)', step: 0.1 },
  { key: 'vibration', label: 'Vibration', step: 0.1 },
  { key: 'smoke_ppm', label: 'Smoke (ppm)', step: 10 },
  { key: 'gas_ppm', label: 'Gas (ppm)', step: 10 },
  { key: 'temperature_c', label: 'Temperature (°C)', step: 1 },
];

export default function Sensors() {
  const { user } = useAuth();
  const { lastEvent } = useRealtime();
  const { toast } = useToast();
  const isAdmin = user?.role === 'admin';

  const [devices, setDevices] = useState<SensorDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SensorDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [simBusy, setSimBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  // Add device modal (admin)
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('impact');
  const [newLabel, setNewLabel] = useState('');
  const [newLat, setNewLat] = useState('');
  const [newLng, setNewLng] = useState('');
  const [newSim, setNewSim] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [createdKey, setCreatedKey] = useState<{ name: string; key: string } | null>(null);

  // Threshold editing (admin)
  const [thresholds, setThresholds] = useState<Record<string, string>>({});
  const [savingThresholds, setSavingThresholds] = useState(false);

  const loadDevices = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.get<SensorDevice[]>('/sensors');
      setDevices(data);
      setError(null);
      setSelectedId((prev) => prev || data[0]?.id || null);
    } catch (err) {
      if (!silent) setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: string, silent = false) => {
    if (!silent) setDetailLoading(true);
    try {
      const data = await api.get<SensorDetail>(`/sensors/${id}?readings=40&events=25`);
      setDetail(data);
      setThresholds(Object.fromEntries(THRESHOLD_FIELDS.map((f) => [f.key, String(data.device.thresholds[f.key])])));
    } catch (err) {
      if (!silent) toast({ kind: 'error', title: 'Could not load sensor details', message: errorMessage(err) });
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

  useEffect(() => { loadDevices(); }, [loadDevices]);
  useEffect(() => { if (selectedId) loadDetail(selectedId); }, [selectedId, loadDetail]);

  useEffect(() => {
    if (!lastEvent || !['sensor:update', 'sensor:status', 'incident:new', 'incident:update'].includes(lastEvent.type)) return;
    const t = window.setTimeout(() => {
      loadDevices(true);
      if (selectedId) loadDetail(selectedId, true);
    }, 500);
    return () => window.clearTimeout(t);
  }, [lastEvent, loadDevices, loadDetail, selectedId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      loadDevices(true);
      if (selectedId) loadDetail(selectedId, true);
    }, 25000);
    return () => window.clearInterval(timer);
  }, [loadDevices, loadDetail, selectedId]);

  const simulate = async (eventType: string) => {
    if (!selectedId) return;
    setSimBusy(eventType);
    try {
      const res = await api.post<SimulateSensorResponse>(`/sensors/${selectedId}/simulate`, { eventType });
      const created = res.events || [];
      if (created.length > 0) {
        toast({ kind: 'success', title: `Simulated ${eventType} event recorded`, message: created.map((e) => `${e.incident.code}${e.merged ? ' (merged)' : ''}`).join(', ') + '. Marked as simulated data.' });
      } else {
        toast({ kind: 'info', title: `Simulated ${eventType} reading recorded`, message: 'No threshold was crossed, so no incident was created.' });
      }
      await loadDevices(true);
      if (selectedId) await loadDetail(selectedId, true);
    } catch (err) {
      toast({ kind: 'error', title: 'Simulation failed', message: errorMessage(err) });
    } finally {
      setSimBusy(null);
    }
  };

  const patchDevice = async (body: Record<string, unknown>, successTitle: string) => {
    if (!selectedId) return;
    try {
      await api.patch(`/sensors/${selectedId}`, body);
      toast({ kind: 'success', title: successTitle });
      await loadDevices(true);
      await loadDetail(selectedId, true);
    } catch (err) {
      toast({ kind: 'error', title: 'Update failed', message: errorMessage(err) });
    }
  };

  const saveThresholds = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const next: Record<string, number> = {};
    for (const f of THRESHOLD_FIELDS) {
      const val = Number(thresholds[f.key]);
      if (!Number.isFinite(val) || val <= 0) {
        toast({ kind: 'warning', title: `Enter a valid number for ${f.label}` });
        return;
      }
      next[f.key] = val;
    }
    setSavingThresholds(true);
    try {
      await api.patch(`/sensors/${detail.device.id}`, { thresholds: next });
      toast({ kind: 'success', title: 'Thresholds saved' });
      await loadDevices(true);
      await loadDetail(detail.device.id, true);
    } catch (err) {
      toast({ kind: 'error', title: 'Could not save thresholds', message: errorMessage(err) });
    } finally {
      setSavingThresholds(false);
    }
  };

  const createDevice = async (e: FormEvent) => {
    e.preventDefault();
    if (newName.trim().length < 2) { toast({ kind: 'warning', title: 'Enter a device name' }); return; }
    if (!newLabel.trim()) { toast({ kind: 'warning', title: 'Enter the installation location' }); return; }
    const lat = newLat.trim() === '' ? null : Number(newLat);
    const lng = newLng.trim() === '' ? null : Number(newLng);
    if ((lat !== null && !Number.isFinite(lat)) || (lng !== null && !Number.isFinite(lng))) {
      toast({ kind: 'warning', title: 'Coordinates must be numbers' });
      return;
    }
    setAddBusy(true);
    try {
      const created = await api.post<SensorDevice>('/sensors', {
        name: newName.trim(), type: newType, locationLabel: newLabel.trim(), latitude: lat, longitude: lng, isSimulated: newSim,
      });
      toast({ kind: 'success', title: 'Sensor device registered', message: newSim ? 'It starts in simulated mode.' : 'Give the device key to your ESP32 to start sending telemetry.' });
      setAddOpen(false);
      setNewName(''); setNewLabel(''); setNewLat(''); setNewLng(''); setNewSim(false);
      if (created.deviceKey) setCreatedKey({ name: created.name, key: created.deviceKey });
      await loadDevices(true);
      setSelectedId(created.id);
    } catch (err) {
      toast({ kind: 'error', title: 'Could not register device', message: errorMessage(err) });
    } finally {
      setAddBusy(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ kind: 'success', title: `${label} copied` });
    } catch {
      toast({ kind: 'warning', title: 'Copy failed', message: 'Select and copy the text manually.' });
    }
  };

  const filteredDevices = useMemo(
    () => devices.filter((d) => !filter || `${d.name} ${d.locationLabel || ''} ${d.type} ${d.status}`.toLowerCase().includes(filter.toLowerCase())),
    [devices, filter],
  );

  const online = devices.filter((d) => d.status === 'online').length;
  const selectedDevice = detail?.device || devices.find((d) => d.id === selectedId) || null;
  const latest = detail?.device.latestReading || selectedDevice?.latestReading || null;

  const readingMetric = (label: string, value: string, numeric: number, threshold: number, unit: string, tone: string) => {
    const ratio = threshold > 0 ? Math.min(1, numeric / threshold) : 0;
    const over = numeric >= threshold;
    return (
      <div className="rounded-xl border border-slate-200 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
          {over ? <span className="chip chip-red">Above limit</span> : <span className="chip chip-green">Normal</span>}
        </div>
        <p className="mt-1.5 text-xl font-extrabold tabular-nums text-slate-900">{value}<span className="ml-1 text-xs font-semibold text-slate-500">{unit}</span></p>
        <p className="mt-0.5 text-[11px] text-slate-500">Threshold {threshold} {unit}</p>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
          <div className={cn('h-full rounded-full transition-all', over ? 'bg-red-500' : tone)} style={{ width: `${Math.round(ratio * 100)}%` }} />
        </div>
      </div>
    );
  };

  const curlSnippet = (key: string) => `curl -X POST http://localhost:4000/api/iot/telemetry \\
  -H "Content-Type: application/json" \\
  -H "X-Device-Key: ${key}" \\
  -d '{"accelerometer":{"x":0.02,"y":0.01,"z":0.99},"vibration":0.1,"smoke_ppm":40,"gas_ppm":30,"temperature":29}'`;

  return (
    <div>
      <PageHeader
        eyebrow="IoT sensor network"
        title="Sensor Monitoring"
        subtitle="Live ESP32 and simulated sensor readings with threshold alerts. Each threshold crossing creates a labelled signal for human review."
        actions={
          <>
            <button type="button" onClick={() => { loadDevices(true); if (selectedId) loadDetail(selectedId, true); }} className="btn btn-dark btn-sm"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
            {isAdmin ? <button type="button" onClick={() => setAddOpen(true)} className="btn btn-primary btn-sm"><Plus className="h-3.5 w-3.5" />Add device</button> : null}
          </>
        }
      />

      <Notice tone="warning" className="mb-6 border-amber-400/20 bg-amber-500/10 text-amber-100">
        Simulated devices tick every 6 seconds with baseline readings. Use the event buttons to trigger threshold crossings. Real hardware sends telemetry to <span className="font-mono">POST /api/iot/telemetry</span> with an <span className="font-mono">X-Device-Key</span> header.
      </Notice>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Devices', value: devices.length, tone: 'text-white' },
          { label: 'Online', value: online, tone: 'text-emerald-300' },
          { label: 'Simulated', value: devices.filter((d) => d.isSimulated).length, tone: 'text-violet-300' },
          { label: 'Hardware (ESP32)', value: devices.filter((d) => !d.isSimulated).length, tone: 'text-sky-300' },
        ].map((s) => (
          <div key={s.label} className="dark-panel p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{s.label}</p>
            <p className={cn('mt-1 text-2xl font-extrabold tabular-nums', s.tone)}>{s.value}</p>
          </div>
        ))}
      </div>

      {loading ? <LoadingBlock dark label="Loading sensor network…" /> : null}
      {!loading && error ? <ErrorAlert message={error} onRetry={() => loadDevices()} /> : null}

      {!loading && !error ? (
        <div className="grid gap-6 xl:grid-cols-[0.85fr_1.15fr]">
          {/* Device list */}
          <div className="card p-4 sm:p-5">
            <SectionHeading title="Sensor devices" subtitle={`${filteredDevices.length} of ${devices.length} shown`} />
            <input className="input mb-3" placeholder="Search by name, location or status" aria-label="Search devices" value={filter} onChange={(e) => setFilter(e.target.value)} />
            {filteredDevices.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">No sensor devices match this search.</p>
            ) : (
              <ul className="space-y-2">
                {filteredDevices.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button" onClick={() => setSelectedId(d.id)}
                      className={cn('flex w-full items-start gap-3 rounded-xl border p-3 text-left transition', selectedId === d.id ? 'border-sky-400 bg-sky-50 ring-1 ring-sky-200' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50')}
                    >
                      <span className={cn('mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', d.status === 'online' ? 'bg-emerald-50 text-emerald-600' : d.status === 'disabled' ? 'bg-slate-100 text-slate-400' : 'bg-red-50 text-red-500')}>
                        {d.status === 'online' ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-slate-900">{d.name}</span>
                          {d.isSimulated ? <SimulatedBadge simulated /> : null}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">{d.locationLabel || 'Unassigned location'} · {d.type}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className={cn('chip !px-2 !py-0.5 !text-[10px]', d.status === 'online' ? 'chip-green' : d.status === 'disabled' ? 'chip-slate' : 'chip-red')}>{d.status}</span>
                          <span>{d.lastSeen ? timeAgo(d.lastSeen) : 'No data yet'}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Device detail */}
          <div className="space-y-6">
            {selectedDevice ? (
              <>
                <div className="card p-5 sm:p-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-slate-900">{selectedDevice.name}</h2>
                        <span className={cn('chip', selectedDevice.status === 'online' ? 'chip-green' : selectedDevice.status === 'disabled' ? 'chip-slate' : 'chip-red')}>{selectedDevice.status}</span>
                        <SimulatedBadge simulated={selectedDevice.isSimulated} />
                      </div>
                      <p className="mt-1 text-sm text-slate-500">{selectedDevice.locationLabel || 'Unassigned location'} · type {selectedDevice.type} · firmware {selectedDevice.firmware || '—'}</p>
                      <p className="mt-0.5 text-xs text-slate-400">Device ID {selectedDevice.id} · last seen {selectedDevice.lastSeen ? fmtDateTime(selectedDevice.lastSeen) : 'never'}</p>
                    </div>
                    {isAdmin ? (
                      <div className="flex flex-wrap gap-2">
                        {selectedDevice.status !== 'disabled' ? (
                          <button type="button" onClick={() => patchDevice({ status: 'disabled' }, 'Device disabled')} className="btn btn-secondary btn-sm">Disable</button>
                        ) : (
                          <button type="button" onClick={() => patchDevice({ status: selectedDevice.isSimulated ? 'online' : 'offline' }, 'Device enabled')} className="btn btn-success btn-sm">Enable</button>
                        )}
                      </div>
                    ) : null}
                  </div>

                  {isAdmin && selectedDevice.deviceKey ? (
                    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">ESP32 device key</p>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => copyText(selectedDevice.deviceKey || '', 'Device key')} className="btn btn-secondary btn-sm"><Copy className="h-3.5 w-3.5" />Copy key</button>
                          <button type="button" onClick={() => copyText(curlSnippet(selectedDevice.deviceKey || ''), 'Example command')} className="btn btn-secondary btn-sm"><Copy className="h-3.5 w-3.5" />Copy test command</button>
                        </div>
                      </div>
                      <code className="mt-2 block break-all rounded-lg bg-navy-950 px-3 py-2 font-mono text-xs text-emerald-300">{selectedDevice.deviceKey}</code>
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">Keep this key secret. Send telemetry with the header <span className="font-mono">X-Device-Key</span>. The device becomes online when the first reading arrives; it turns offline after 60 seconds without telemetry.</p>
                    </div>
                  ) : null}
                </div>

                <div className="card p-5 sm:p-6">
                  <SectionHeading title="Live readings" subtitle={latest ? `Last reading ${timeAgo(latest.createdAt)}` : 'Waiting for the first reading'} action={detailLoading ? <Spinner className="h-4 w-4 text-sky-500" /> : null} />
                  {latest ? (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {readingMetric('Impact', latest.impactG.toFixed(2), latest.impactG, selectedDevice.thresholds.impact_g, 'g', 'bg-amber-500')}
                      {readingMetric('Vibration', latest.vibration.toFixed(2), latest.vibration, selectedDevice.thresholds.vibration, 'level', 'bg-orange-500')}
                      {readingMetric('Smoke', latest.smokePpm.toFixed(1), latest.smokePpm, selectedDevice.thresholds.smoke_ppm, 'ppm', 'bg-slate-600')}
                      {readingMetric('Gas', latest.gasPpm.toFixed(1), latest.gasPpm, selectedDevice.thresholds.gas_ppm, 'ppm', 'bg-sky-500')}
                      {readingMetric('Temperature', latest.temperature.toFixed(1), latest.temperature, selectedDevice.thresholds.temperature_c, '°C', 'bg-red-500')}
                      <div className="rounded-xl border border-slate-200 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Panic button</span>
                          {latest.panic ? <span className="chip chip-red">Pressed</span> : <span className="chip chip-slate">Not pressed</span>}
                        </div>
                        <p className="mt-1.5 flex items-center gap-2 text-xl font-extrabold text-slate-900"><Gauge className="h-5 w-5 text-slate-400" />{latest.panic ? 'YES' : 'No'}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">Accelerometer x {latest.accelerometer.x} · y {latest.accelerometer.y} · z {latest.accelerometer.z}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">No readings recorded for this device yet. Use a simulation button below or send telemetry from the device.</p>
                  )}

                  <div className="mt-5">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Simulate an event (records simulated data)</p>
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {EVENTS.map((ev) => {
                        const Icon = ev.icon;
                        return (
                          <button
                            key={ev.key} type="button" onClick={() => simulate(ev.key)} disabled={!!simBusy || selectedDevice.status === 'disabled'}
                            className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-orange-300 hover:bg-orange-50 disabled:opacity-50"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
                              {simBusy === ev.key ? <Spinner className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                            </span>
                            <span>
                              <span className="block text-[13px] font-bold text-slate-800">{ev.label}</span>
                              <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{ev.hint}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {selectedDevice.status === 'disabled' ? <p className="mt-2 text-xs font-medium text-amber-700">This device is disabled. Enable it before simulating events.</p> : null}
                  </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="card p-5">
                    <SectionHeading title="Recent threshold events" subtitle="Each alert event links to its incident" />
                    {detail?.events?.length ? (
                      <ul className="thin-scroll max-h-[320px] space-y-2 overflow-y-auto pr-1">
                        {detail.events.map((ev) => (
                          <li key={ev.id} className="rounded-xl border border-slate-200 p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="chip chip-orange">{ev.eventType}</span>
                              {ev.value !== null && ev.value !== undefined ? <span className="text-xs font-semibold text-slate-700">{ev.value}{ev.unit ? ` ${ev.unit}` : ''}</span> : null}
                              {ev.isSimulated ? <span className="chip chip-indigo">Simulated</span> : null}
                              <span className="ml-auto text-[11px] text-slate-400">{timeAgo(ev.createdAt)}</span>
                            </div>
                            {ev.message ? <p className="mt-1 text-xs leading-relaxed text-slate-600">{ev.message}</p> : null}
                            {ev.incidentId ? <Link to={`/incidents/${ev.incidentId}`} className="link mt-1 inline-block text-xs">Open {ev.incidentCode || 'incident'}</Link> : null}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">No threshold events yet for this device.</p>}
                  </div>

                  <div className="card p-5">
                    {isAdmin ? (
                      <form onSubmit={saveThresholds}>
                        <SectionHeading title="Alert thresholds" subtitle="Admin only. Changes apply to new readings." action={<Settings2 className="h-4 w-4 text-slate-400" />} />
                        <div className="grid gap-3 sm:grid-cols-2">
                          {THRESHOLD_FIELDS.map((f) => (
                            <div key={f.key}>
                              <label className="label" htmlFor={`th-${f.key}`}>{f.label}</label>
                              <input
                                id={`th-${f.key}`} type="number" step={f.step} min="0.1" className="input"
                                value={thresholds[f.key] ?? ''}
                                onChange={(e) => setThresholds((p) => ({ ...p, [f.key]: e.target.value }))}
                              />
                            </div>
                          ))}
                        </div>
                        <button type="submit" disabled={savingThresholds} className="btn btn-primary btn-sm mt-4">
                          {savingThresholds ? <Spinner className="h-3.5 w-3.5" /> : null}Save thresholds
                        </button>
                      </form>
                    ) : (
                      <>
                        <SectionHeading title="Current thresholds" subtitle="Set by an administrator" />
                        <dl className="grid grid-cols-2 gap-3 text-sm">
                          {THRESHOLD_FIELDS.map((f) => (
                            <div key={f.key} className="rounded-xl border border-slate-200 p-3">
                              <dt className="text-[11px] font-semibold text-slate-500">{f.label}</dt>
                              <dd className="mt-0.5 font-bold text-slate-800">{selectedDevice.thresholds[f.key]}</dd>
                            </div>
                          ))}
                        </dl>
                      </>
                    )}
                    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500">
                      <Cpu className="mr-1 inline h-3.5 w-3.5" />Hardware integration: <span className="font-mono">POST /api/iot/telemetry</span> with header <span className="font-mono">X-Device-Key</span>. Optional MQTT topics are bridged when <span className="font-mono">MQTT_URL</span> is configured.
                    </div>
                  </div>
                </div>

                <div className="card p-5">
                  <SectionHeading title="Recent readings" subtitle={`Latest ${detail?.readings?.length || 0} records`} action={<Activity className="h-4 w-4 text-slate-400" />} />
                  {detail?.readings?.length ? (
                    <div className="overflow-x-auto">
                      <table className="table-base !min-w-[640px]">
                        <thead>
                          <tr><th>Time</th><th>Impact g</th><th>Vibration</th><th>Smoke ppm</th><th>Gas ppm</th><th>Temp °C</th><th>Alert</th><th>Source</th></tr>
                        </thead>
                        <tbody>
                          {detail.readings.slice(0, 15).map((r) => (
                            <tr key={r.id}>
                              <td className="whitespace-nowrap text-xs">{fmtDateTime(r.createdAt)}</td>
                              <td className="tabular-nums">{r.impactG.toFixed(2)}</td>
                              <td className="tabular-nums">{r.vibration.toFixed(2)}</td>
                              <td className="tabular-nums">{r.smokePpm.toFixed(1)}</td>
                              <td className="tabular-nums">{r.gasPpm.toFixed(1)}</td>
                              <td className="tabular-nums">{r.temperature.toFixed(1)}</td>
                              <td>{r.alertFlag ? <span className="chip chip-red">Alert</span> : <span className="chip chip-slate">Normal</span>}</td>
                              <td>{r.isSimulated ? <span className="chip chip-indigo">Simulated</span> : <span className="chip chip-green">Hardware</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">No readings yet.</p>}
                </div>
              </>
            ) : (
              <div className="card p-10 text-center text-sm text-slate-500">Select a sensor device to see readings and events.</div>
            )}
          </div>
        </div>
      ) : null}

      {/* Add device modal */}
      <Modal
        open={addOpen}
        onClose={() => { if (!addBusy) setAddOpen(false); }}
        title="Register sensor device"
        subtitle="A device key is generated automatically. Simulated devices start online and send baseline readings."
        footer={
          <>
            <button type="button" className="btn btn-secondary" disabled={addBusy} onClick={() => setAddOpen(false)}>Cancel</button>
            <button type="submit" form="add-device-form" className="btn btn-primary" disabled={addBusy}>{addBusy ? <Spinner className="h-4 w-4" /> : <Plus className="h-4 w-4" />}Register device</button>
          </>
        }
      >
        <form id="add-device-form" onSubmit={createDevice} className="space-y-3">
          <div>
            <label className="label" htmlFor="dev-name">Device name</label>
            <input id="dev-name" className="input" maxLength={80} placeholder="Example: School Gate Impact Sensor" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="dev-type">Sensor type</label>
              <select id="dev-type" className="input" value={newType} onChange={(e) => setNewType(e.target.value)}>
                {SENSOR_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="dev-label">Location label</label>
              <input id="dev-label" className="input" maxLength={120} placeholder="Example: School Gate, Sector 5" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="dev-lat">Latitude (optional)</label>
              <input id="dev-lat" className="input" inputMode="decimal" placeholder="17.4200" value={newLat} onChange={(e) => setNewLat(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="dev-lng">Longitude (optional)</label>
              <input id="dev-lng" className="input" inputMode="decimal" placeholder="78.4700" value={newLng} onChange={(e) => setNewLng(e.target.value)} />
            </div>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={newSim} onChange={(e) => setNewSim(e.target.checked)} />
            <span><span className="block font-semibold">Simulated device</span><span className="text-xs text-slate-500">Starts online and receives baseline readings from the built-in simulator. Leave unchecked for a real ESP32 device.</span></span>
          </label>
        </form>
      </Modal>

      {/* New device key modal */}
      <Modal
        open={!!createdKey}
        onClose={() => setCreatedKey(null)}
        title="Device registered"
        subtitle="Copy the device key now and store it safely."
        footer={<button type="button" className="btn btn-primary" onClick={() => setCreatedKey(null)}>Done</button>}
      >
        {createdKey ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600"><strong>{createdKey.name}</strong> is ready. Send telemetry to <span className="font-mono">POST /api/iot/telemetry</span> with header <span className="font-mono">X-Device-Key</span>.</p>
            <code className="block break-all rounded-xl bg-navy-950 px-3.5 py-3 font-mono text-sm text-emerald-300">{createdKey.key}</code>
            <button type="button" onClick={() => copyText(createdKey.key, 'Device key')} className="btn btn-secondary btn-sm"><Copy className="h-3.5 w-3.5" />Copy key</button>
            <pre className="thin-scroll overflow-x-auto rounded-xl bg-slate-100 p-3 font-mono text-[11px] leading-relaxed text-slate-700">{curlSnippet(createdKey.key)}</pre>
            <p className="text-[11px] leading-relaxed text-slate-500">Fields: accelerometer x/y/z, gyro x/y/z, vibration, smoke_ppm, gas_ppm, temperature, latitude, longitude, panic. Send at least one field.</p>
          </div>
        ) : null}
      </Modal>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5"><Droplets className="h-3.5 w-3.5" /><Thermometer className="h-3.5 w-3.5" />Thresholds are configured per device.</span>
        <Link to="/demo" className="link !text-sky-300">Run the fire or gas demo scenario →</Link>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle2, Clock, Crosshair, HeartPulse, MapPin, Phone, Plus, RefreshCw, ShieldAlert, Siren, Trash2, Users, VolumeX,
} from 'lucide-react';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { CommunityReport, Incident, SosResponse, TrustedContact } from '../lib/types';
import { CATEGORY_OPTIONS, CITY_CENTER, HAZARD_LABELS } from '../lib/constants';
import { getBrowserLocation } from '../lib/browser';
import { ErrorAlert, LoadingBlock, Notice, PageHeader, SectionHeading, Spinner, cn } from '../components/ui';
import MapView from '../components/MapView';
import IncidentRow from '../components/IncidentRow';
import { fmtClock, timeAgo } from '../lib/utils';

interface SosState {
  stage: 'sending' | 'window' | 'confirmed' | 'cancelled';
  incident: Incident;
  cancelDeadline?: string | null;
  cancelWindowSeconds?: number;
  dispatch?: { serviceLabels: string[]; notice: string } | null;
  trustedContacts?: { id: string; name: string; phone: string; simulated: boolean }[];
}

export default function Citizen() {
  const { user } = useAuth();
  const { lastEvent } = useRealtime();
  const { toast } = useToast();

  // Location picker
  const [latText, setLatText] = useState('');
  const [lngText, setLngText] = useState('');
  const [locLabel, setLocLabel] = useState('');
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const picked = useMemo(() => {
    const lat = Number(latText); const lng = Number(lngText);
    return latText.trim() !== '' && lngText.trim() !== '' && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }, [latText, lngText]);

  // SOS
  const [category, setCategory] = useState('medical');
  const [description, setDescription] = useState('');
  const [silent, setSilent] = useState(false);
  const [sendingSos, setSendingSos] = useState(false);
  const [sos, setSos] = useState<SosState | null>(null);
  const [sosBusy, setSosBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [myIncidents, setMyIncidents] = useState<Incident[]>([]);
  const [myLoading, setMyLoading] = useState(true);
  const [myError, setMyError] = useState<string | null>(null);

  // Trusted contacts
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [tcName, setTcName] = useState('');
  const [tcPhone, setTcPhone] = useState('');
  const [tcRelation, setTcRelation] = useState('');
  const [tcBusy, setTcBusy] = useState(false);

  // Community reports
  const [reports, setReports] = useState<CommunityReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [hazardType, setHazardType] = useState('streetlight');
  const [hazardDesc, setHazardDesc] = useState('');
  const [hazardBusy, setHazardBusy] = useState(false);

  const sosRef = useRef<SosState | null>(null);
  sosRef.current = sos;

  const loadMine = useCallback(async (silent = false) => {
    try {
      const data = await api.get<Incident[]>('/incidents?mine=1&limit=50');
      setMyIncidents(data);
      setMyError(null);
    } catch (err) {
      if (!silent) setMyError(errorMessage(err));
    } finally {
      setMyLoading(false);
    }
  }, []);

  const loadContacts = useCallback(async () => {
    try {
      setContacts(await api.get<TrustedContact[]>('/trusted-contacts'));
    } catch (err) {
      toast({ kind: 'error', title: 'Could not load trusted contacts', message: errorMessage(err) });
    } finally {
      setContactsLoading(false);
    }
  }, [toast]);

  const loadReports = useCallback(async () => {
    try {
      setReports(await api.get<CommunityReport[]>('/community-reports'));
    } catch (err) {
      toast({ kind: 'error', title: 'Could not load your reports', message: errorMessage(err) });
    } finally {
      setReportsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadMine();
    loadContacts();
    loadReports();
    // If the page is reopened while an SOS is still pending, restore it from the user's incidents.
    api.get<Incident[]>('/incidents?mine=1&limit=50').then((list) => {
      const pendingSos = list.find((i) => i.status === 'pending_verification' && ['sos', 'silent_sos'].includes(i.subtype || '') && i.cancelDeadline && Date.parse(i.cancelDeadline) > Date.now());
      if (pendingSos) {
        setSos({ stage: 'window', incident: pendingSos, cancelDeadline: pendingSos.cancelDeadline, cancelWindowSeconds: Math.max(0, Math.round((Date.parse(pendingSos.cancelDeadline || '') - Date.now()) / 1000)) });
      }
    }).catch(() => { /* The list error is already shown above. */ });
  }, [loadMine, loadContacts, loadReports]);

  useEffect(() => {
    if (lastEvent?.type === 'incident:new' || lastEvent?.type === 'incident:update') {
      const t = window.setTimeout(() => loadMine(true), 500);
      return () => window.clearTimeout(t);
    }
    if (lastEvent?.type === 'community:new') {
      const t = window.setTimeout(() => loadReports(), 500);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [lastEvent, loadMine, loadReports]);

  // Countdown tick
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const secondsLeft = sos?.stage === 'window' && sos.cancelDeadline ? Math.max(0, Math.ceil((Date.parse(sos.cancelDeadline) - now) / 1000)) : 0;

  // When the window closes, ask the server for the final state of the SOS.
  useEffect(() => {
    if (sos?.stage !== 'window' || secondsLeft > 0) return;
    let cancelled = false;
    const check = async () => {
      try {
        const res = await api.get<{ incident: Incident }>(`/incidents/${sos.incident.id}`);
        if (cancelled) return;
        const inc = res.incident;
        if (inc.status === 'pending_verification') return;
        if (inc.status === 'cancelled') {
          setSos((prev) => (prev ? { ...prev, stage: 'cancelled', incident: inc } : prev));
        } else {
          setSos((prev) => (prev ? { ...prev, stage: 'confirmed', incident: inc } : prev));
          toast({ kind: 'warning', title: 'SOS confirmed', message: 'The cancellation window closed. Simulated test notifications were recorded for responders.' });
        }
        loadMine(true);
      } catch {
        // Keep showing the window state; the next tick retries.
      }
    };
    check();
    const retry = window.setInterval(check, 2000);
    return () => { cancelled = true; window.clearInterval(retry); };
  }, [sos?.stage, sos?.incident.id, secondsLeft, loadMine, toast]);

  const useMyLocation = async () => {
    setLocating(true);
    try {
      const loc = await getBrowserLocation();
      setLatText(loc.lat.toFixed(6));
      setLngText(loc.lng.toFixed(6));
      setAccuracy(loc.accuracy ?? null);
      if (!locLabel.trim()) setLocLabel('My current location (browser GPS)');
      toast({ kind: 'success', title: 'Location added', message: `Accuracy about ${Math.round(loc.accuracy ?? 0)} m. You can edit it before sending.` });
    } catch (err) {
      toast({ kind: 'warning', title: 'Location not available', message: errorMessage(err) });
    } finally {
      setLocating(false);
    }
  };

  const useDemoCenter = () => {
    setLatText(String(CITY_CENTER.lat));
    setLngText(String(CITY_CENTER.lng));
    setAccuracy(null);
    if (!locLabel.trim()) setLocLabel(CITY_CENTER.label);
  };

  const triggerSos = async () => {
    if (!picked) {
      toast({ kind: 'warning', title: 'Add your location first', message: 'Use the location button, pick a point on the map, or type coordinates.' });
      return;
    }
    setSendingSos(true);
    try {
      const res = await api.post<SosResponse>('/sos', {
        lat: picked.lat, lng: picked.lng, accuracy: accuracy ?? undefined,
        locationLabel: locLabel.trim() || undefined, description: description.trim(), silent, category, immediate: false,
      });
      setSos({
        stage: res.requiresConfirmation ? 'window' : 'confirmed', incident: res.incident, cancelDeadline: res.cancelDeadline,
        cancelWindowSeconds: res.cancelWindowSeconds, dispatch: res.dispatch, trustedContacts: res.trustedContacts,
      });
      setNow(Date.now());
      setDescription('');
      toast({
        kind: 'warning', title: res.requiresConfirmation ? 'SOS started — cancel window open' : 'SOS activated',
        message: res.requiresConfirmation ? `You have ${res.cancelWindowSeconds} seconds to cancel if this was a mistake.` : 'Your alert was created.',
      });
      loadMine(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Could not start SOS', message: errorMessage(err) });
    } finally {
      setSendingSos(false);
    }
  };

  const confirmSosNow = async () => {
    const current = sosRef.current;
    if (!current) return;
    setSosBusy(true);
    try {
      const res = await api.post<SosResponse>(`/sos/${current.incident.id}/confirm`);
      setSos((prev) => (prev ? {
        ...prev, stage: 'confirmed', incident: res.incident || prev.incident, dispatch: res.dispatch ?? prev.dispatch, trustedContacts: res.trustedContacts ?? prev.trustedContacts,
      } : prev));
      toast({ kind: 'success', title: 'SOS confirmed', message: 'Simulated test notifications are now queued for responders. This is a demo system, not a real emergency call.' });
      loadMine(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Could not confirm SOS', message: errorMessage(err) });
    } finally {
      setSosBusy(false);
    }
  };

  const cancelSosNow = async (incidentId?: string) => {
    const targetId = incidentId || sosRef.current?.incident.id;
    if (!targetId) return;
    setSosBusy(true);
    try {
      const res = await api.post<{ incident: Incident }>(`/sos/${targetId}/cancel`);
      setSos((prev) => (prev && prev.incident.id === targetId ? { ...prev, stage: 'cancelled', incident: res.incident || prev.incident } : prev));
      toast({ kind: 'success', title: 'SOS cancelled', message: 'No responders were alerted.' });
      loadMine(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Could not cancel SOS', message: errorMessage(err) });
    } finally {
      setSosBusy(false);
    }
  };

  const dismissSos = () => setSos(null);

  const addContact = async (e: FormEvent) => {
    e.preventDefault();
    if (tcName.trim().length < 2) { toast({ kind: 'warning', title: 'Enter a contact name' }); return; }
    setTcBusy(true);
    try {
      const created = await api.post<TrustedContact>('/trusted-contacts', { name: tcName.trim(), phone: tcPhone.trim(), relationship: tcRelation.trim() || undefined });
      setContacts((prev) => [...prev, created]);
      setTcName(''); setTcPhone(''); setTcRelation('');
      toast({ kind: 'success', title: 'Trusted contact added', message: 'In simulated mode, alerts to this contact are recorded but not really sent.' });
    } catch (err) {
      toast({ kind: 'error', title: 'Could not add contact', message: errorMessage(err) });
    } finally {
      setTcBusy(false);
    }
  };

  const removeContact = async (id: string) => {
    try {
      await api.del(`/trusted-contacts/${id}`);
      setContacts((prev) => prev.filter((c) => c.id !== id));
      toast({ kind: 'success', title: 'Trusted contact removed' });
    } catch (err) {
      toast({ kind: 'error', title: 'Could not remove contact', message: errorMessage(err) });
    }
  };

  const submitHazard = async (e: FormEvent) => {
    e.preventDefault();
    if (hazardDesc.trim().length < 5) { toast({ kind: 'warning', title: 'Describe the hazard', message: 'Add at least 5 characters.' }); return; }
    setHazardBusy(true);
    try {
      await api.post<CommunityReport>('/community-reports', {
        hazardType, description: hazardDesc.trim(), lat: picked?.lat, lng: picked?.lng, locationLabel: locLabel.trim() || undefined,
      });
      setHazardDesc('');
      toast({ kind: 'success', title: 'Hazard report submitted', message: 'Responders can review it in their operations view.' });
      loadReports();
    } catch (err) {
      toast({ kind: 'error', title: 'Could not submit report', message: errorMessage(err) });
    } finally {
      setHazardBusy(false);
    }
  };

  const pendingSosIncidents = myIncidents.filter((i) => i.status === 'pending_verification' && ['sos', 'silent_sos'].includes(i.subtype || '') && i.cancelDeadline && Date.parse(i.cancelDeadline) > Date.now());
  const openReports = reports.filter((r) => r.status !== 'resolved').length;

  return (
    <div>
      <PageHeader
        eyebrow="Citizen hub"
        title={`Hello, ${user?.name?.split(' ')[0] || 'Citizen'}`}
        subtitle="Raise an SOS, share your location and report hazards. Everything here runs in a clearly labelled simulation mode."
        actions={
          <button type="button" onClick={() => loadMine(true)} className="btn btn-dark btn-sm"><RefreshCw className="h-3.5 w-3.5" />Refresh my alerts</button>
        }
      />

      <Notice tone="success" className="mb-6 border-emerald-400/20 bg-emerald-500/10 text-emerald-100">
        This demo never calls real emergency services. For a real emergency, contact your local emergency number directly. The platform records simulated test notifications only.
      </Notice>

      {sos ? (
        <div className={cn('mb-6 rounded-2xl border p-5 text-white shadow-xl', sos.stage === 'window' ? 'border-red-400/40 bg-gradient-to-r from-red-950 to-[#1a0a12]' : sos.stage === 'confirmed' ? 'border-amber-400/30 bg-gradient-to-r from-amber-950/80 to-[#1b1408]' : 'border-emerald-400/30 bg-gradient-to-r from-emerald-950/80 to-[#071a14]')}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-red-200">
                  {silent ? <VolumeX className="h-4 w-4" /> : <Siren className="h-4 w-4" />}
                  {sos.incident.subtype === 'silent_sos' ? 'Silent SOS' : 'SOS alert'}
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-200">{sos.incident.code}</span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-white">
                {sos.stage === 'window' ? 'Cancel window is open' : sos.stage === 'confirmed' ? 'SOS confirmed — simulated help requested' : 'SOS cancelled'}
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-300">
                {sos.stage === 'window' ? 'If you started this by mistake, cancel now. If the timer runs out, your alert is confirmed automatically.' : null}
                {sos.stage === 'confirmed' ? 'Responders see a simulated test notification. The incident is verified and dispatched in the demo. No real agency was called.' : null}
                {sos.stage === 'cancelled' ? 'No responders were notified. You can start a new SOS at any time.' : null}
              </p>
              {sos.stage === 'confirmed' && sos.dispatch ? (
                <p className="mt-2 text-xs text-slate-300">Simulated recipients: {sos.dispatch.serviceLabels?.join(', ') || 'response desk'}. {sos.trustedContacts?.length ? `${sos.trustedContacts.length} trusted contact alert(s) recorded as simulated.` : ''}</p>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-col items-center gap-2">
              {sos.stage === 'window' ? (
                <>
                  <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full border-4 border-red-400/70 bg-red-500/15">
                    <span className="text-3xl font-extrabold tabular-nums text-white">{secondsLeft}</span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-red-200">seconds</span>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" disabled={sosBusy} onClick={confirmSosNow} className="btn btn-primary btn-sm">Confirm now</button>
                    <button type="button" disabled={sosBusy} onClick={() => cancelSosNow()} className="btn btn-secondary btn-sm">{sosBusy ? <Spinner className="h-3.5 w-3.5" /> : null}Cancel SOS</button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {sos.stage === 'confirmed' ? <Link to={`/incidents/${sos.incident.id}`} className="btn btn-dark btn-sm">Open incident</Link> : null}
                  <button type="button" onClick={dismissSos} className="btn btn-secondary btn-sm">Dismiss</button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        {/* SOS panel */}
        <div className="card overflow-hidden">
          <div className="bg-gradient-to-r from-red-600 to-orange-600 px-5 py-4 text-white sm:px-6">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20"><Siren className="h-5 w-5" /></span>
              <div>
                <h2 className="text-lg font-bold">Emergency SOS</h2>
                <p className="text-xs text-red-100">Your location and message are shared with responders after the short cancel window.</p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-5 sm:p-6">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="sos-category">Emergency type</label>
                <select id="sos-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORY_OPTIONS.filter((o) => ['medical', 'violence', 'accident', 'fire', 'other'].includes(o.value)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <span className="label">Mode</span>
                <label className="flex h-[42px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-700">
                  <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={silent} onChange={(e) => setSilent(e.target.checked)} />
                  Silent SOS <span className="text-xs text-slate-400">(no sound, hidden from public map)</span>
                </label>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="sos-desc">Short message (optional)</label>
              <textarea id="sos-desc" className="input min-h-[80px]" maxLength={1000} placeholder="Example: Severe chest pain, I need medical help near the metro exit." value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-800">Your location</span>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={useMyLocation} disabled={locating} className="btn btn-secondary btn-sm">{locating ? <Spinner className="h-3.5 w-3.5" /> : <Crosshair className="h-3.5 w-3.5" />}Use my location</button>
                  <button type="button" onClick={useDemoCenter} className="btn btn-ghost btn-sm">Use demo centre</button>
                </div>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="label" htmlFor="cit-lat">Latitude</label>
                  <input id="cit-lat" className="input" inputMode="decimal" placeholder="17.3850" value={latText} onChange={(e) => { setLatText(e.target.value); setAccuracy(null); }} />
                </div>
                <div>
                  <label className="label" htmlFor="cit-lng">Longitude</label>
                  <input id="cit-lng" className="input" inputMode="decimal" placeholder="78.4867" value={lngText} onChange={(e) => { setLngText(e.target.value); setAccuracy(null); }} />
                </div>
                <div>
                  <label className="label" htmlFor="cit-label">Place name</label>
                  <input id="cit-label" className="input" maxLength={140} placeholder="Street, landmark" value={locLabel} onChange={(e) => setLocLabel(e.target.value)} />
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">Or tap the map below to drop a pin. Location is only read after you press a button or tap the map.</p>
            </div>

            {pendingSosIncidents.length > 0 ? (
              <div className="space-y-2">
                {pendingSosIncidents.map((inc) => (
                  <div key={inc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm">
                    <span className="font-medium text-amber-900">Pending SOS {inc.code} · {Math.max(0, Math.ceil((Date.parse(inc.cancelDeadline || '') - now) / 1000))}s left</span>
                    <button type="button" onClick={() => cancelSosNow(inc.id)} disabled={sosBusy} className="btn btn-secondary btn-sm">Cancel SOS</button>
                  </div>
                ))}
              </div>
            ) : null}

            <button type="button" onClick={triggerSos} disabled={sendingSos} className="btn btn-primary btn-lg w-full text-base">
              {sendingSos ? <Spinner className="h-5 w-5" /> : <HeartPulse className="h-5 w-5" />}
              {silent ? 'Activate silent SOS' : 'Activate SOS'}
            </button>
            <p className="text-center text-[11px] leading-relaxed text-slate-500">
              A short cancel window opens first, so accidental taps can be stopped. Nothing is sent automatically to real emergency services.
            </p>
          </div>
        </div>

        {/* Map picker + quick links */}
        <div className="space-y-6">
          <div className="card overflow-hidden">
            <div className="p-5">
              <SectionHeading title="Pick your location on the map" subtitle="Tap anywhere on the map to set the pin for SOS and hazard reports." className="mb-3" />
              <p className="text-xs text-slate-500">{picked ? `Pin: ${picked.lat.toFixed(5)}, ${picked.lng.toFixed(5)}` : 'No pin selected yet. Tap the map or use the location button.'}</p>
            </div>
            <MapView
              height="320px"
              zoom={12}
              pickLocation={picked}
              onMapClick={(lat, lng) => { setLatText(lat.toFixed(6)); setLngText(lng.toFixed(6)); setAccuracy(null); }}
              className="rounded-none border-0"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Link to="/detection" className="card flex items-center gap-3 p-4 transition hover:shadow-lg">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600"><ShieldAlert className="h-5 w-5" /></span>
              <span><span className="block text-sm font-bold text-slate-900">Report an emergency</span><span className="text-xs text-slate-500">Text, audio or video</span></span>
            </Link>
            <Link to="/map" className="card flex items-center gap-3 p-4 transition hover:shadow-lg">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><MapPin className="h-5 w-5" /></span>
              <span><span className="block text-sm font-bold text-slate-900">Emergency map</span><span className="text-xs text-slate-500">Public alerts and services</span></span>
            </Link>
          </div>

          {/* Trusted contacts */}
          <div className="card p-5 sm:p-6">
            <SectionHeading title="Trusted contacts" subtitle="Used for silent SOS and confirmed SOS alerts. Delivery is simulated." action={<Users className="h-4 w-4 text-slate-400" />} />
            {contactsLoading ? <LoadingBlock label="Loading contacts…" /> : (
              <>
                {contacts.length === 0 ? <p className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">No trusted contacts saved yet.</p> : (
                  <ul className="space-y-2">
                    {contacts.map((c) => (
                      <li key={c.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><Phone className="h-4 w-4" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-800">{c.name}{c.relationship ? <span className="ml-1.5 text-xs font-normal text-slate-500">({c.relationship})</span> : null}</p>
                          <p className="text-xs text-slate-500">{c.phone}</p>
                        </div>
                        <button type="button" onClick={() => removeContact(c.id)} className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${c.name}`}><Trash2 className="h-4 w-4" /></button>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={addContact} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_0.8fr_auto]">
                  <input className="input" placeholder="Name" aria-label="Contact name" value={tcName} onChange={(e) => setTcName(e.target.value)} maxLength={80} />
                  <input className="input" placeholder="Phone" aria-label="Contact phone" value={tcPhone} onChange={(e) => setTcPhone(e.target.value)} maxLength={30} />
                  <input className="input" placeholder="Relation" aria-label="Relationship" value={tcRelation} onChange={(e) => setTcRelation(e.target.value)} maxLength={50} />
                  <button type="submit" disabled={tcBusy} className="btn btn-primary btn-sm">{tcBusy ? <Spinner className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}Add</button>
                </form>
                <p className="mt-2 text-[11px] text-slate-500">Up to 5 contacts. Phone numbers are only used for simulated test alerts.</p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* My alerts */}
      <div className="mt-6 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        <div className="card p-5 sm:p-6">
          <SectionHeading title="My alerts" subtitle="Incidents you raised or that are linked to your account" action={<Clock className="h-4 w-4 text-slate-400" />} />
          {myLoading ? <LoadingBlock label="Loading your alerts…" /> : null}
          {!myLoading && myError ? <ErrorAlert message={myError} onRetry={() => loadMine()} /> : null}
          {!myLoading && !myError && myIncidents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
              <AlertTriangle className="mx-auto h-6 w-6 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-700">No alerts yet</p>
              <p className="mt-1 text-xs text-slate-500">Use SOS or report an emergency from the detection centre. Your reports appear here.</p>
            </div>
          ) : null}
          {!myLoading && !myError && myIncidents.length > 0 ? (
            <div className="space-y-2.5">
              {myIncidents.slice(0, 8).map((inc) => <IncidentRow key={inc.id} incident={inc} compact />)}
            </div>
          ) : null}
        </div>

        {/* Community hazard reports */}
        <div className="card p-5 sm:p-6">
          <SectionHeading title="Community hazard report" subtitle="Report unsafe roads, lights, waterlogging and other public hazards" action={<span className="chip chip-amber">{openReports} open</span>} />
          <form onSubmit={submitHazard} className="space-y-3">
            <div>
              <label className="label" htmlFor="hazard-type">Hazard type</label>
              <select id="hazard-type" className="input" value={hazardType} onChange={(e) => setHazardType(e.target.value)}>
                {Object.entries(HAZARD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="hazard-desc">Description</label>
              <textarea id="hazard-desc" className="input min-h-[80px]" maxLength={1000} placeholder="Describe the hazard and how long it has been there." value={hazardDesc} onChange={(e) => setHazardDesc(e.target.value)} />
            </div>
            <p className="text-[11px] text-slate-500">Location: {locLabel.trim() || (picked ? `${picked.lat.toFixed(5)}, ${picked.lng.toFixed(5)}` : 'not set — add a location above to place it on the map')}</p>
            <button type="submit" disabled={hazardBusy} className="btn btn-primary btn-sm">{hazardBusy ? <Spinner className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}Submit hazard report</button>
          </form>

          <div className="mt-5">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Your reports</p>
            {reportsLoading ? <LoadingBlock label="Loading reports…" /> : reports.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">You have not submitted any hazard reports yet.</p>
            ) : (
              <ul className="space-y-2">
                {reports.slice(0, 6).map((r) => (
                  <li key={r.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-slate-800">{HAZARD_LABELS[r.hazardType] || r.hazardType}</span>
                      <span className={cn('chip', r.status === 'resolved' ? 'chip-green' : r.status === 'reviewing' ? 'chip-blue' : 'chip-amber')}>{r.status}</span>
                      <span className="ml-auto text-[11px] text-slate-500">{timeAgo(r.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{r.description}</p>
                    <p className="mt-1 text-[11px] text-slate-400">{r.locationLabel || 'No location provided'}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <p className="mt-6 text-center text-[11px] text-slate-500">Cancel window test time: {fmtClock(new Date(now))} · All alerts shown are simulated test records.</p>
    </div>
  );
}

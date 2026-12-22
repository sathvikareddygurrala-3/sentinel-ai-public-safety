import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AudioLines, Camera, CheckCircle2, Crosshair, FileAudio, FileVideo, FlaskConical, GitMerge, History, Info, MapPin, MessageSquareText, RefreshCw, Sparkles, Upload,
} from 'lucide-react';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { AnalysisResponse, AnalysisResult } from '../lib/types';
import { CITY_CENTER, DEMO_NOTICE } from '../lib/constants';
import { getBrowserLocation } from '../lib/browser';
import { ConfidenceBar, EmptyState, EngineBadge, ErrorAlert, LoadingBlock, Notice, PageHeader, SectionHeading, SimulatedBadge, Spinner, cn } from '../components/ui';
import { fmtDateTime, pct, titleCase } from '../lib/utils';

type Tab = 'text' | 'audio' | 'video' | 'sample';

const AUDIO_PRESETS = [
  { key: 'screaming', label: 'Screaming / distress', hint: 'High-pitched distress sounds' },
  { key: 'shouting', label: 'Aggressive shouting', hint: 'Loud argument or shouting' },
  { key: 'glass_break', label: 'Glass breaking', hint: 'Shatter pattern' },
  { key: 'collision', label: 'Vehicle collision', hint: 'Crash and impact sounds' },
  { key: 'explosion', label: 'Explosion-like sound', hint: 'Sharp blast pattern' },
  { key: 'unusual', label: 'Unusual sustained noise', hint: 'Anomaly without a clear class' },
];

const VIDEO_PRESETS = [
  { key: 'fight', label: 'Physical fight', hint: 'Two or more people struggling' },
  { key: 'accident', label: 'Vehicle collision', hint: 'Vehicles and people on the road' },
  { key: 'fall', label: 'Person fallen', hint: 'A person lying on the ground' },
  { key: 'fire', label: 'Smoke or fire', hint: 'Visible smoke or flame' },
  { key: 'crowd', label: 'Crowd surge', hint: 'Unusual crowd movement' },
  { key: 'suspicious', label: 'Suspicious activity', hint: 'Unusual behaviour near an asset' },
];

export default function Detection() {
  const { user } = useAuth();
  const { lastEvent } = useRealtime();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('text');

  // Shared location
  const [latText, setLatText] = useState('');
  const [lngText, setLngText] = useState('');
  const [locLabel, setLocLabel] = useState('');
  const [locating, setLocating] = useState(false);

  // Text
  const [message, setMessage] = useState('');
  const [textBusy, setTextBusy] = useState(false);

  // Media
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);

  // Samples
  const [sampleType, setSampleType] = useState<'audio' | 'video'>('audio');
  const [preset, setPreset] = useState('screaming');
  const [cameraLabel, setCameraLabel] = useState('CCTV Demo Camera');
  const [sampleBusy, setSampleBusy] = useState<string | null>(null);

  // Result + history
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [history, setHistory] = useState<AnalysisResult[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const coords = useMemo(() => {
    const lat = Number(latText); const lng = Number(lngText);
    const valid = latText.trim() !== '' && lngText.trim() !== '' && Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    return valid ? { lat, lng } : null;
  }, [latText, lngText]);

  const loadHistory = useCallback(async (silent = false) => {
    if (!silent) setHistoryLoading(true);
    try {
      setHistory(await api.get<AnalysisResult[]>('/analyses?limit=40'));
      setHistoryError(null);
    } catch (err) {
      if (!silent) setHistoryError(errorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  useEffect(() => {
    if (!lastEvent || !['incident:new', 'incident:update'].includes(lastEvent.type)) return;
    const t = window.setTimeout(() => loadHistory(true), 700);
    return () => window.clearTimeout(t);
  }, [lastEvent, loadHistory]);

  useEffect(() => {
    setPreset(sampleType === 'audio' ? 'screaming' : 'fight');
  }, [sampleType]);

  const locationPayload = () => ({
    ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
    ...(locLabel.trim() ? { locationLabel: locLabel.trim() } : {}),
  });

  const useMyLocation = async () => {
    setLocating(true);
    try {
      const loc = await getBrowserLocation();
      setLatText(loc.lat.toFixed(6));
      setLngText(loc.lng.toFixed(6));
      if (!locLabel.trim()) setLocLabel('My current location (browser GPS)');
      toast({ kind: 'success', title: 'Location added', message: 'The coordinates will be attached to your next analysis.' });
    } catch (err) {
      toast({ kind: 'warning', title: 'Location not available', message: errorMessage(err) });
    } finally {
      setLocating(false);
    }
  };

  const finishResult = (res: AnalysisResponse, successTitle: string, successMessage: string) => {
    setResult(res);
    setError(null);
    toast({ kind: res.incident ? (res.merged ? 'info' : 'success') : 'info', title: successTitle, message: successMessage });
    loadHistory(true);
  };

  const submitText = async (e: FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 3) {
      toast({ kind: 'warning', title: 'Describe the emergency first', message: 'Enter at least 3 characters.' });
      return;
    }
    setTextBusy(true);
    setError(null);
    try {
      const res = await api.post<AnalysisResponse>('/analysis/text', { message: message.trim(), ...locationPayload() });
      const inc = res.incident;
      finishResult(
        res,
        inc ? (res.merged ? `Correlated into ${inc.code}` : `Incident ${inc.code} created`) : 'Message analysed — no incident created',
        inc ? `${titleCase(res.analysis.category)} · confidence ${pct(res.analysis.confidence)} · ${res.merged ? 'merged with an existing incident' : 'awaiting human verification'}.` : 'The message did not cross the emergency threshold. Review the analysis below.',
      );
      setMessage('');
    } catch (err) {
      setError(errorMessage(err));
      toast({ kind: 'error', title: 'Text analysis failed', message: errorMessage(err) });
    } finally {
      setTextBusy(false);
    }
  };

  const submitMedia = async (kind: 'audio' | 'video') => {
    const file = kind === 'audio' ? audioFile : videoFile;
    if (!file) {
      toast({ kind: 'warning', title: 'Choose a file first', message: kind === 'audio' ? 'Select an audio file to analyse.' : 'Select a video or image file to analyse.' });
      return;
    }
    setMediaBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      if (coords) { form.append('lat', String(coords.lat)); form.append('lng', String(coords.lng)); }
      if (locLabel.trim()) form.append('locationLabel', locLabel.trim());
      const res = await api.upload<AnalysisResponse>(`/analysis/${kind}`, form);
      const inc = res.incident;
      finishResult(
        res,
        inc ? (res.merged ? `Correlated into ${inc.code}` : `Incident ${inc.code} created`) : 'File analysed — no incident created',
        inc ? `${titleCase(res.analysis.category)} · confidence ${pct(res.analysis.confidence)}. The upload is stored in the evidence vault.` : 'No emergency pattern crossed the threshold. Review the analysis below.',
      );
      if (kind === 'audio') setAudioFile(null); else setVideoFile(null);
    } catch (err) {
      setError(errorMessage(err));
      toast({ kind: 'error', title: 'Upload analysis failed', message: errorMessage(err) });
    } finally {
      setMediaBusy(false);
    }
  };

  const runSample = async (sourceType: 'audio' | 'video', presetKey: string) => {
    setSampleBusy(`${sourceType}:${presetKey}`);
    setError(null);
    try {
      const res = await api.post<AnalysisResponse>('/analysis/sample', {
        sourceType, preset: presetKey,
        ...(coords ? { lat: coords.lat, lng: coords.lng } : { lat: CITY_CENTER.lat, lng: CITY_CENTER.lng }),
        locationLabel: locLabel.trim() || CITY_CENTER.label,
        ...(sourceType === 'video' ? { cameraLabel: cameraLabel.trim() || 'CCTV Demo Camera' } : {}),
      });
      const inc = res.incident;
      finishResult(
        res,
        inc ? (res.merged ? `Simulated signal merged into ${inc.code}` : `Simulated signal created ${inc.code}`) : 'Simulated sample analysed',
        inc ? 'This sample is marked as simulated data and waits for human verification when needed.' : 'The sample did not cross the incident threshold.',
      );
    } catch (err) {
      setError(errorMessage(err));
      toast({ kind: 'error', title: 'Sample analysis failed', message: errorMessage(err) });
    } finally {
      setSampleBusy(null);
    }
  };

  const tabs: { key: Tab; label: string; icon: typeof MessageSquareText }[] = [
    { key: 'text', label: 'Text report', icon: MessageSquareText },
    { key: 'audio', label: 'Audio upload', icon: FileAudio },
    { key: 'video', label: 'Video / image upload', icon: FileVideo },
    { key: 'sample', label: 'Simulated camera / audio wall', icon: FlaskConical },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Multimodal detection"
        title="AI Detection Centre"
        subtitle="Send text, audio or video signals to the detection modules. Each module gives its own confidence; the correlation engine decides whether it joins an existing incident."
        actions={<button type="button" onClick={() => loadHistory(true)} className="btn btn-dark btn-sm"><RefreshCw className="h-3.5 w-3.5" />Refresh history</button>}
      />

      <Notice tone="warning" className="mb-6 border-amber-400/20 bg-amber-500/10 text-amber-100">{DEMO_NOTICE}</Notice>

      <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-6">
          {/* Location block */}
          <div className="card p-5 sm:p-6">
            <SectionHeading title="Signal location" subtitle="Optional but recommended. Signals near the same place and time are correlated." action={<button type="button" onClick={useMyLocation} disabled={locating} className="btn btn-secondary btn-sm">{locating ? <Spinner className="h-3.5 w-3.5" /> : <Crosshair className="h-3.5 w-3.5" />}Use my location</button>} />
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor="det-lat">Latitude</label>
                <input id="det-lat" className="input" inputMode="decimal" placeholder="17.3850" value={latText} onChange={(e) => setLatText(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="det-lng">Longitude</label>
                <input id="det-lng" className="input" inputMode="decimal" placeholder="78.4867" value={lngText} onChange={(e) => setLngText(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="det-label">Place name</label>
                <input id="det-label" className="input" maxLength={140} placeholder="Street, landmark or camera name" value={locLabel} onChange={(e) => setLocLabel(e.target.value)} />
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              {coords ? `Using ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}${locLabel.trim() ? ` — ${locLabel.trim()}` : ''}.` : 'No coordinates set. Text signals without a location still create an incident for review.'}
            </p>
          </div>

          {/* Input card */}
          <div className="card overflow-hidden">
            <div className="thin-scroll flex gap-1 overflow-x-auto border-b border-slate-100 p-2">
              {tabs.map((t) => {
                const Icon = t.icon;
                return (
                  <button key={t.key} type="button" onClick={() => setTab(t.key)} className={cn('tab-btn', tab === t.key && 'tab-btn-active')}>
                    <Icon className="h-4 w-4" />{t.label}
                  </button>
                );
              })}
            </div>

            <div className="p-5 sm:p-6">
              {tab === 'text' ? (
                <form onSubmit={submitText} className="space-y-4">
                  <div>
                    <label className="label" htmlFor="det-message">Emergency message</label>
                    <textarea
                      id="det-message" className="input min-h-[150px]" maxLength={2000}
                      placeholder="Example: There is a road accident near the flyover. Two bikes collided and a person is lying on the road and not moving."
                      value={message} onChange={(e) => setMessage(e.target.value)}
                    />
                    <p className="mt-1 text-[11px] text-slate-500">{message.length}/2000 characters. Do not include personal data that is not needed for the emergency.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="submit" disabled={textBusy} className="btn btn-primary">
                      {textBusy ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}Analyse text
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setMessage('A person is lying on the road after a bike accident near the metro station. They are bleeding and not moving.'); if (!locLabel.trim()) setLocLabel('Near Metro Station (text example)'); }}>
                      Insert an example
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500">The text module uses transparent keyword and rule patterns. It does not understand every language or nuance, so a human must verify results.</p>
                </form>
              ) : null}

              {tab === 'audio' ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center">
                    <FileAudio className="mx-auto h-8 w-8 text-violet-500" />
                    <p className="mt-2 text-sm font-bold text-slate-800">Upload an audio file for analysis</p>
                    <p className="mt-1 text-xs text-slate-500">MP3, WAV, OGG, M4A, WebM, AAC or FLAC. Files are stored securely and served only through authenticated download.</p>
                    <input
                      type="file" accept=".mp3,.wav,.ogg,.m4a,.webm,.aac,.flac,audio/*" className="input mt-4 !py-2"
                      aria-label="Audio file"
                      onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
                    />
                    {audioFile ? <p className="mt-2 text-xs font-medium text-slate-600">Selected: {audioFile.name} ({(audioFile.size / 1024).toFixed(1)} KB)</p> : null}
                  </div>
                  <button type="button" onClick={() => submitMedia('audio')} disabled={mediaBusy} className="btn btn-primary">
                    {mediaBusy ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />}Analyse audio file
                  </button>
                  <p className="text-xs leading-relaxed text-slate-500">For WAV files, the module reads loudness and energy patterns. Other formats use file metadata and a rule-based fallback. Results are decision support only.</p>
                </div>
              ) : null}

              {tab === 'video' ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center">
                    <FileVideo className="mx-auto h-8 w-8 text-sky-500" />
                    <p className="mt-2 text-sm font-bold text-slate-800">Upload a video or image for analysis</p>
                    <p className="mt-1 text-xs text-slate-500">MP4, WebM, MOV, JPG, PNG or WebP. The system never accesses your camera by itself.</p>
                    <input
                      type="file" accept=".mp4,.webm,.mov,.jpg,.jpeg,.png,.webp,video/*,image/*" className="input mt-4 !py-2"
                      aria-label="Video or image file"
                      onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
                    />
                    {videoFile ? <p className="mt-2 text-xs font-medium text-slate-600">Selected: {videoFile.name} ({(videoFile.size / 1024).toFixed(1)} KB)</p> : null}
                  </div>
                  <button type="button" onClick={() => submitMedia('video')} disabled={mediaBusy} className="btn btn-primary">
                    {mediaBusy ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />}Analyse video / image
                  </button>
                  <p className="text-xs leading-relaxed text-slate-500">This build uses a rule-based fallback for uploaded media and does not run a trained vision model. No facial recognition is used. Use the simulated camera wall to test specific scenarios.</p>
                </div>
              ) : null}

              {tab === 'sample' ? (
                <div className="space-y-4">
                  <Notice tone="info">
                    Samples are clearly marked as simulated data. They create real incident records in the database so you can test the full workflow.
                  </Notice>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setSampleType('audio')} className={cn('btn btn-sm', sampleType === 'audio' ? 'btn-primary' : 'btn-secondary')}><AudioLines className="h-3.5 w-3.5" />Audio samples</button>
                    <button type="button" onClick={() => setSampleType('video')} className={cn('btn btn-sm', sampleType === 'video' ? 'btn-primary' : 'btn-secondary')}><Camera className="h-3.5 w-3.5" />Camera samples</button>
                  </div>
                  {sampleType === 'video' ? (
                    <div>
                      <label className="label" htmlFor="det-camera">Camera label</label>
                      <input id="det-camera" className="input" maxLength={90} value={cameraLabel} onChange={(e) => setCameraLabel(e.target.value)} />
                    </div>
                  ) : null}
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {(sampleType === 'audio' ? AUDIO_PRESETS : VIDEO_PRESETS).map((p) => (
                      <button
                        key={p.key} type="button" onClick={() => runSample(sampleType, p.key)} disabled={!!sampleBusy}
                        className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-60"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                          {sampleBusy === `${sampleType}:${p.key}` ? <Spinner className="h-4 w-4" /> : sampleType === 'audio' ? <AudioLines className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                        </span>
                        <span>
                          <span className="block text-sm font-bold text-slate-800">{p.label}</span>
                          <span className="mt-0.5 block text-xs text-slate-500">{p.hint}</span>
                          <span className="mt-1 inline-block text-[11px] font-semibold text-sky-700">Run simulated sample →</span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500">Presets build a simulated signal with the category, confidence and weight stored in the backend. They do not analyse real recordings.</p>
                </div>
              ) : null}

              {error ? <ErrorAlert message={error} className="mt-4" /> : null}
            </div>
          </div>
        </div>

        {/* Result + history */}
        <div className="space-y-6">
          <div className="card p-5 sm:p-6">
            <SectionHeading title="Detection result" subtitle="Latest analysis output and the incident it created or joined" />
            {!result ? (
              <EmptyState icon={Sparkles} title="No result yet" text="Run an analysis on the left. The result shows confidence, extracted details and any correlated incident." />
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip chip-blue">{titleCase(result.analysis.sourceType)}</span>
                  <span className="chip chip-violet">{titleCase(result.analysis.category)}</span>
                  {result.analysis.urgency ? <span className="chip chip-amber">Urgency: {titleCase(result.analysis.urgency)}</span> : null}
                  <SimulatedBadge simulated={result.analysis.isSimulated} />
                  <EngineBadge engine={result.analysis.engine} />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600"><span>Module confidence (separate from combined risk)</span><span>{pct(result.analysis.confidence)}</span></div>
                  <ConfidenceBar value={result.analysis.confidence} color="#0ea5e9" />
                </div>
                {result.analysis.recommendedAction ? (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-[13px] leading-relaxed text-sky-950">
                    <p className="mb-1 font-bold">Recommended action</p>{result.analysis.recommendedAction}
                  </div>
                ) : null}
                {result.analysis.engineNote ? <p className="text-xs leading-relaxed text-slate-500">{result.analysis.engineNote}</p> : null}
                {result.analysis.labels?.length ? (
                  <div>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Detected labels</p>
                    <div className="flex flex-wrap gap-1.5">
                      {result.analysis.labels.map((l, i) => (
                        <span key={i} className="chip chip-slate">
                          {titleCase(l.label || l.key || l.category || 'label')}{typeof l.confidence === 'number' ? ` · ${pct(l.confidence)}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                {result.analysis.extracted && Object.keys(result.analysis.extracted).length > 0 ? (
                  <div>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Extracted details</p>
                    <dl className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
                      {Object.entries(result.analysis.extracted).map(([k, v]) => (
                        <div key={k} className="min-w-0">
                          <dt className="font-semibold text-slate-500">{titleCase(k)}</dt>
                          <dd className="mt-0.5 break-words text-slate-800">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : null}

                {result.incident ? (
                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500">{result.incident.code}</span>
                      <span className={cn('chip', result.incident.riskLevel === 'critical' ? 'chip-red' : result.incident.riskLevel === 'high' ? 'chip-orange' : result.incident.riskLevel === 'medium' ? 'chip-amber' : 'chip-green')}>{titleCase(result.incident.riskLevel)} risk</span>
                      {result.merged ? <span className="chip chip-violet"><GitMerge className="h-3.5 w-3.5" />Merged with existing incident</span> : <span className="chip chip-green"><CheckCircle2 className="h-3.5 w-3.5" />New incident</span>}
                    </div>
                    <p className="mt-2 text-sm font-bold text-slate-900">{result.incident.title}</p>
                    <p className="mt-1 text-xs text-slate-500">{result.incident.locationLabel || 'No location'} · Combined risk {result.incident.riskScore}/100 · {result.incident.sourceCount} source{result.incident.sourceCount === 1 ? '' : 's'}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link to={`/incidents/${result.incident.id}`} className="btn btn-primary btn-sm">Open incident</Link>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500"><Info className="h-3.5 w-3.5" />Status: {titleCase(result.incident.status)}</span>
                    </div>
                  </div>
                ) : (
                  <Notice tone="neutral">No incident was created from this analysis. It stays in the history for reference.</Notice>
                )}
              </div>
            )}
          </div>

          <div className="card p-5 sm:p-6">
            <SectionHeading title="Recent analyses" subtitle={user?.role === 'citizen' ? 'Your last analyses' : 'Analyses from all users'} action={<History className="h-4 w-4 text-slate-400" />} />
            {historyLoading ? <LoadingBlock label="Loading analysis history…" /> : null}
            {!historyLoading && historyError ? <ErrorAlert message={historyError} onRetry={() => loadHistory()} /> : null}
            {!historyLoading && !historyError && history.length === 0 ? <EmptyState icon={History} title="No analyses yet" /> : null}
            {!historyLoading && !historyError && history.length > 0 ? (
              <ul className="thin-scroll max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {history.map((a) => (
                  <li key={a.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="chip chip-blue">{titleCase(a.sourceType)}</span>
                      <span className="text-[13px] font-bold text-slate-800">{titleCase(a.category)}</span>
                      <span className="text-xs font-semibold text-slate-600">{pct(a.confidence)}</span>
                      {a.isSimulated ? <span className="chip chip-indigo">Simulated</span> : null}
                      <span className="ml-auto text-[11px] text-slate-400">{fmtDateTime(a.createdAt)}</span>
                    </div>
                    {a.fileName ? <p className="mt-1 truncate text-xs text-slate-500">{a.fileName}</p> : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                      {a.incidentId ? <Link to={`/incidents/${a.incidentId}`} className="link">Open {a.incidentCode || 'incident'}</Link> : <span className="text-slate-400">No incident created</span>}
                      {a.emergencyType ? <span className="text-slate-500">· {titleCase(a.emergencyType)}</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

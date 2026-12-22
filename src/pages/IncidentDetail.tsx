import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, CheckCircle2, Clock, Download, FileText, GitMerge, History, MapPin, PlayCircle, RefreshCw, ShieldCheck, Upload, XCircle,
} from 'lucide-react';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { EvidenceItem, IncidentDetailResponse, Signal, User } from '../lib/types';
import { CATEGORY_META, RISK_META, SOURCE_META } from '../lib/constants';
import { downloadBlob } from '../lib/browser';
import {
  CategoryBadge, ConfidenceBar, EmptyState, ErrorAlert, LoadingBlock, Modal, Notice, PageHeader, RiskBadge, SectionHeading, SimulatedBadge,
  SourceChip, Spinner, StatusBadge, VerificationBadge, cn,
} from '../components/ui';
import MapView from '../components/MapView';
import { coordsText, fmtDateTime, formatBytes, pct, timeAgo } from '../lib/utils';

type DialogAction = 'verify' | 'reject' | 'false_alarm' | 'resolve' | null;

export default function IncidentDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { lastEvent } = useRealtime();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState<IncidentDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogAction>(null);
  const [note, setNote] = useState('');
  const [riskOverride, setRiskOverride] = useState('');
  const [evidenceLabel, setEvidenceLabel] = useState('');
  const [evidenceAccess, setEvidenceAccess] = useState('responders');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [feedbackVerdict, setFeedbackVerdict] = useState('genuine');
  const [feedbackNotes, setFeedbackNotes] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!id) return;
    if (!silent) setLoading(true);
    try {
      const res = await api.get<IncidentDetailResponse>(`/incidents/${id}`);
      setData(res);
      setError(null);
    } catch (err) {
      if (!silent) setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!lastEvent || !['incident:update', 'incident:new'].includes(lastEvent.type)) return;
    const evtIncidentId = lastEvent.data?.incident?.id || lastEvent.data?.incidentId;
    if (evtIncidentId && evtIncidentId !== id) return;
    const t = window.setTimeout(() => load(true), 350);
    return () => window.clearTimeout(t);
  }, [lastEvent, id, load]);

  const incident = data?.incident;
  const isOwner = !!user && !!incident && (incident.ownerId === user.id || incident.createdBy === user.id);
  const isAdmin = user?.role === 'admin';

  const signals: Signal[] = useMemo(() => incident?.signals || [], [incident]);
  const activeSosWindow = !!incident && incident.status === 'pending_verification' && ['sos', 'silent_sos'].includes(incident.subtype || '') && !!incident.cancelDeadline && Date.parse(incident.cancelDeadline) > Date.now();

  const callVerify = async (decision: 'verify' | 'reject' | 'false_alarm', notes: string, override?: string) => {
    if (!incident) return;
    setBusy(decision);
    try {
      const body: Record<string, unknown> = { decision, notes: notes.trim() || undefined };
      if (decision === 'verify' && override) body.riskOverride = override;
      await api.patch(`/incidents/${incident.id}/verify`, body);
      toast({
        kind: 'success',
        title: decision === 'verify' ? `Incident ${incident.code} verified` : decision === 'reject' ? 'Incident rejected' : 'Incident marked as false alarm',
        message: decision === 'verify' ? 'Simulated test notifications were recorded. No real agency was contacted.' : 'The incident was closed by human review.',
      });
      setDialog(null);
      setNote('');
      setRiskOverride('');
      await load(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Action failed', message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const callStatus = async (status: string, statusNote?: string) => {
    if (!incident) return;
    setBusy(status);
    try {
      await api.patch(`/incidents/${incident.id}/status`, { status, note: statusNote });
      toast({ kind: 'success', title: `Status updated to ${status.replace('_', ' ')}`, message: `${incident.code} was updated and responders were notified in real time.` });
      setDialog(null);
      setNote('');
      await load(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Status update failed', message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const submitDialog = async () => {
    if (dialog === 'verify') await callVerify('verify', note, riskOverride);
    else if (dialog === 'reject') await callVerify('reject', note);
    else if (dialog === 'false_alarm') await callVerify('false_alarm', note);
    else if (dialog === 'resolve') {
      if (note.trim().length < 3) {
        toast({ kind: 'warning', title: 'Add a resolution note', message: 'A note of at least 3 characters is required.' });
        return;
      }
      await callStatus('resolved', note.trim());
    }
  };

  const cancelSos = async () => {
    if (!incident) return;
    setBusy('cancel-sos');
    try {
      await api.post(`/sos/${incident.id}/cancel`);
      toast({ kind: 'success', title: 'SOS cancelled', message: 'No responders were notified for this SOS.' });
      await load(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Could not cancel SOS', message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const downloadEvidence = async (ev: EvidenceItem) => {
    try {
      const blob = await api.download(`/evidence/${ev.id}/download`);
      downloadBlob(blob, ev.originalName || `evidence-${ev.id}`);
      toast({ kind: 'success', title: 'Evidence downloaded', message: ev.originalName || ev.label || ev.id });
    } catch (err) {
      toast({ kind: 'error', title: 'Download failed', message: errorMessage(err) });
    }
  };

  const uploadEvidence = async (e: FormEvent) => {
    e.preventDefault();
    if (!incident || !evidenceFile) {
      toast({ kind: 'warning', title: 'Choose a file first', message: 'Select an audio, video or image file to add to the evidence vault.' });
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', evidenceFile);
      form.append('label', evidenceLabel.trim() || `Evidence: ${evidenceFile.name}`);
      form.append('accessLevel', evidenceAccess);
      await api.upload(`/incidents/${incident.id}/evidence`, form);
      setEvidenceFile(null);
      setEvidenceLabel('');
      toast({ kind: 'success', title: 'Evidence uploaded', message: 'The file is stored in the authenticated evidence vault.' });
      await load(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Upload failed', message: errorMessage(err) });
    } finally {
      setUploading(false);
    }
  };

  const submitFeedback = async (e: FormEvent) => {
    e.preventDefault();
    if (!incident) return;
    setBusy('feedback');
    try {
      await api.post(`/incidents/${incident.id}/feedback`, { verdict: feedbackVerdict, notes: feedbackNotes.trim() || undefined });
      toast({ kind: 'success', title: 'Feedback recorded', message: 'The verdict is stored for evaluation. No automatic model retraining is done.' });
      setFeedbackNotes('');
      await load(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Feedback failed', message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <LoadingBlock dark label="Loading incident record…" />;
  if (error || !data || !incident) {
    return (
      <div>
        <Link to="/incidents" className="btn btn-dark btn-sm mb-4"><ArrowLeft className="h-3.5 w-3.5" />Back to incidents</Link>
        <ErrorAlert message={error || 'Incident not found.'} onRetry={() => load()} />
      </div>
    );
  }

  const closed = ['resolved', 'cancelled', 'false_alert', 'rejected'].includes(incident.status);
  const pending = incident.status === 'pending_verification';
  const canVerify = data.canManage && pending && !closed && !activeSosWindow;
  const riskFactors = incident.riskFactors || {};
  const breakdown = riskFactors.breakdown || [];
  const rules = riskFactors.rules || [];
  const correlation = riskFactors.correlation;
  const canUploadEvidence = data.canViewEvidence;

  const catColor = CATEGORY_META[incident.category]?.color || '#64748b';
  const riskColor = RISK_META[incident.riskLevel]?.color || '#64748b';

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => navigate(-1)} className="btn btn-dark btn-sm"><ArrowLeft className="h-3.5 w-3.5" />Back</button>
        <button type="button" onClick={() => load(true)} className="btn btn-dark btn-sm"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
      </div>

      <div className="card overflow-hidden">
        <div className="h-1.5 w-full" style={{ backgroundColor: catColor }} />
        <div className="p-5 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-slate-500">{incident.code}</span>
                <RiskBadge level={incident.riskLevel} />
                <StatusBadge status={incident.status} />
                <VerificationBadge status={incident.verificationStatus} />
                <SimulatedBadge simulated={incident.isSimulated} />
              </div>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{incident.title}</h1>
              {incident.description ? <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">{incident.description}</p> : null}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <CategoryBadge category={incident.category} subtype={incident.subtype} />
                <span className="chip chip-slate"><MapPin className="h-3.5 w-3.5" />{incident.locationLabel || coordsText(incident.lat, incident.lng)}</span>
                <span className="chip chip-slate"><Clock className="h-3.5 w-3.5" />Detected {timeAgo(incident.detectedAt)}</span>
                {incident.assignedToName ? <span className="chip chip-blue">Assigned: {incident.assignedToName}</span> : null}
                {incident.assignedService ? <span className="chip chip-orange">Service: {incident.assignedService}</span> : null}
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:w-[380px]">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Combined risk</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums" style={{ color: riskColor }}>{incident.riskScore}</p>
                <p className="text-[11px] font-semibold text-slate-500">{RISK_META[incident.riskLevel]?.label || incident.riskLevel} · out of 100</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Best confidence</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums text-sky-700">{pct(incident.confidence)}</p>
                <p className="text-[11px] font-semibold text-slate-500">One source signal</p>
              </div>
              <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center sm:col-span-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Sources</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums text-slate-800">{incident.sourceCount}</p>
                <p className="text-[11px] font-semibold text-slate-500">Correlated signals</p>
              </div>
            </div>
          </div>

          {riskFactors.override ? (
            <Notice tone="info" className="mt-5">
              <strong>Risk band adjusted by human review:</strong> {String(riskFactors.override.from)} → {String(riskFactors.override.to)}{riskFactors.override.byName ? ` by ${riskFactors.override.byName}` : ''}{riskFactors.override.note ? ` — ${riskFactors.override.note}` : ''}
            </Notice>
          ) : null}

          {incident.recommendedResponse ? (
            <div className="mt-5 rounded-xl border border-sky-200 bg-sky-50 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-sky-800">Recommended response · decision support only</p>
              <p className="mt-1.5 text-sm leading-relaxed text-sky-950">{incident.recommendedResponse}</p>
            </div>
          ) : null}

          {/* Actions */}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {activeSosWindow && isOwner ? (
              <>
                <span className="text-sm font-semibold text-amber-700">SOS confirmation window is open.</span>
                <button type="button" disabled={busy === 'cancel-sos'} onClick={cancelSos} className="btn btn-secondary btn-sm">{busy === 'cancel-sos' ? <Spinner className="h-3.5 w-3.5" /> : null}Cancel SOS</button>
              </>
            ) : null}
            {canVerify ? (
              <>
                <button type="button" disabled={!!busy} onClick={() => { setDialog('verify'); setNote(''); setRiskOverride(''); }} className="btn btn-success btn-sm"><ShieldCheck className="h-4 w-4" />Verify incident</button>
                <button type="button" disabled={!!busy} onClick={() => { setDialog('false_alarm'); setNote(''); }} className="btn btn-secondary btn-sm">Mark false alarm</button>
                <button type="button" disabled={!!busy} onClick={() => { setDialog('reject'); setNote(''); }} className="btn btn-ghost btn-sm"><XCircle className="h-4 w-4" />Reject</button>
              </>
            ) : null}
            {pending && data.canManage && activeSosWindow ? (
              <span className="text-sm font-medium text-amber-700">This SOS is inside its cancellation window. Wait for the citizen to confirm or cancel it.</span>
            ) : null}
            {data.canManage && ['verified', 'dispatched'].includes(incident.status) ? (
              <button type="button" disabled={!!busy} onClick={() => callStatus('acknowledged')} className="btn btn-primary btn-sm">
                {busy === 'acknowledged' ? <Spinner className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}Acknowledge alert
              </button>
            ) : null}
            {data.canManage && ['dispatched', 'acknowledged'].includes(incident.status) ? (
              <button type="button" disabled={!!busy} onClick={() => callStatus('in_progress')} className="btn btn-secondary btn-sm">
                {busy === 'in_progress' ? <Spinner className="h-4 w-4" /> : <PlayCircle className="h-4 w-4" />}Start response
              </button>
            ) : null}
            {data.canManage && ['dispatched', 'acknowledged', 'in_progress'].includes(incident.status) ? (
              <button type="button" disabled={!!busy} onClick={() => { setDialog('resolve'); setNote(''); }} className="btn btn-secondary btn-sm"><CheckCircle2 className="h-4 w-4" />Resolve incident</button>
            ) : null}
            {closed ? <span className="text-sm font-medium text-slate-600">This incident is closed. Records stay available for review and audit.</span> : null}
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-6">
          {/* Signals */}
          <div className="card p-5 sm:p-6">
            <SectionHeading title="Independent source signals" subtitle="Each signal keeps its own confidence. Combined risk is computed separately." />
            {signals.length === 0 ? <EmptyState icon={FileText} title="No signals recorded" /> : (
              <div className="space-y-3">
                {signals.map((sig) => {
                  const sMeta = SOURCE_META[sig.sourceType] || { label: sig.sourceType, chip: 'chip-slate' };
                  return (
                    <div key={sig.id} className="rounded-xl border border-slate-200 p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <SourceChip source={sig.sourceType} />
                        <span className="font-mono text-[10px] font-semibold text-slate-400">{sig.id}</span>
                        <SimulatedBadge simulated={sig.isSimulated} />
                        <span className="ml-auto text-xs font-medium text-slate-500">{timeAgo(sig.createdAt)}</span>
                      </div>
                      <p className="mt-2 text-sm font-bold text-slate-900">{sig.title}</p>
                      {sig.summary ? <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{sig.summary}</p> : null}
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div>
                          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-500"><span>Signal confidence</span><span>{pct(sig.confidence)}</span></div>
                          <ConfidenceBar value={sig.confidence} color={catColor} />
                        </div>
                        <div>
                          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-500"><span>Weighted contribution to risk</span><span>+{Number(sig.contribution || 0).toFixed(1)}</span></div>
                          <ConfidenceBar value={Math.min(1, Number(sig.contribution || 0) / 100)} color="#f97316" />
                        </div>
                      </div>
                      <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-slate-500">
                        <span className="rounded-md bg-slate-100 px-2 py-1">Weight {sig.weight}</span>
                        <span className="rounded-md bg-slate-100 px-2 py-1">Category {CATEGORY_META[sig.category]?.label || sig.category}{sig.subtype ? ` · ${sig.subtype.replace(/_/g, ' ')}` : ''}</span>
                        {sig.recommendedAction ? <span className="rounded-md bg-slate-100 px-2 py-1">{sMeta.label} engine recommendation</span> : null}
                      </div>
                      {sig.recommendedAction ? <p className="mt-2 text-xs leading-relaxed text-slate-500">{sig.recommendedAction}</p> : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Risk breakdown */}
          <div className="card p-5 sm:p-6">
            <SectionHeading title="Explainable risk score" subtitle="Weighted fusion of the source signals. The score is not an average of confidences." />
            {breakdown.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table-base !min-w-[520px]">
                  <thead>
                    <tr><th>Signal</th><th>Source</th><th>Confidence</th><th>Weight</th><th>Weighted</th><th>Contribution</th></tr>
                  </thead>
                  <tbody>
                    {breakdown.map((b, idx) => (
                      <tr key={b.signalId || idx}>
                        <td className="max-w-[220px] truncate font-medium text-slate-800">{b.title}</td>
                        <td><SourceChip source={b.sourceType} /></td>
                        <td className="tabular-nums">{pct(b.confidence)}</td>
                        <td className="tabular-nums">{b.weight}</td>
                        <td className="tabular-nums">{Number(b.weighted).toFixed(2)}</td>
                        <td className="font-semibold tabular-nums text-slate-900">+{Number(b.contribution).toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="text-sm text-slate-500">No breakdown was stored for this incident.</p>}
            {rules.length > 0 ? (
              <>
                <p className="mt-5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Rules that shaped this score</p>
                <ul className="mt-2 space-y-1.5">
                  {rules.map((r, i) => <li key={i} className="flex items-start gap-2 text-[13px] leading-relaxed text-slate-600"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />{r}</li>)}
                </ul>
              </>
            ) : null}
            {correlation?.explanation ? (
              <div className="mt-4 rounded-xl border border-violet-200 bg-violet-50 p-3.5 text-[13px] leading-relaxed text-violet-900">
                <span className="mr-1 inline-flex items-center gap-1.5 font-bold"><GitMerge className="h-4 w-4" />Correlation:</span>{correlation.explanation}
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-slate-500">
              <span className="rounded-md bg-slate-100 px-2 py-1">Thresholds: critical {riskFactors.thresholds?.critical ?? '—'} · high {riskFactors.thresholds?.high ?? '—'} · medium {riskFactors.thresholds?.medium ?? '—'}</span>
              {riskFactors.correlation?.windowSeconds ? <span className="rounded-md bg-slate-100 px-2 py-1">Window {riskFactors.correlation.windowSeconds}s · {riskFactors.correlation.distanceLimitMeters ?? '—'}m</span> : null}
              <span className="rounded-md bg-slate-100 px-2 py-1">Engine: rule-based decision support</span>
            </div>
          </div>

          {/* History */}
          <div className="card p-5 sm:p-6">
            <SectionHeading title="Incident timeline" subtitle="Every status change and human decision is recorded" />
            {data.history.length === 0 ? <EmptyState icon={History} title="No history yet" /> : (
              <ol className="relative ml-2 space-y-4 border-l border-slate-200 pl-5">
                {data.history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-sky-500 shadow" />
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={h.status} />
                      <span className="text-xs text-slate-500">{fmtDateTime(h.createdAt)}</span>
                      {h.changedByName ? <span className="text-xs font-medium text-slate-600">by {h.changedByName}</span> : <span className="text-xs text-slate-400">system</span>}
                    </div>
                    {h.note ? <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{h.note}</p> : null}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <div className="space-y-6">
          {/* Location */}
          <div className="card overflow-hidden">
            <div className="p-5">
              <SectionHeading title="Location" subtitle={incident.locationLabel || 'Coordinates recorded with the signal'} className="mb-3" />
              <p className="text-sm text-slate-600">{coordsText(incident.lat, incident.lng)}</p>
            </div>
            <MapView
              incidents={incident.lat !== null && incident.lng !== null ? [{ id: incident.id, code: incident.code, title: incident.title, category: incident.category, riskLevel: incident.riskLevel, status: incident.status, lat: incident.lat, lng: incident.lng, locationLabel: incident.locationLabel, isSimulated: incident.isSimulated }] : []}
              center={incident.lat !== null && incident.lng !== null ? [incident.lat, incident.lng] : undefined}
              zoom={14}
              height="260px"
              className="rounded-none border-0"
            />
          </div>

          {/* Key facts */}
          <div className="card p-5 sm:p-6">
            <SectionHeading title="Record facts" />
            <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
              {[
                ['Detected', fmtDateTime(incident.detectedAt)],
                ['Verified', fmtDateTime(incident.verifiedAt)],
                ['Dispatched', fmtDateTime(incident.dispatchedAt)],
                ['Acknowledged', fmtDateTime(incident.acknowledgedAt)],
                ['In progress', fmtDateTime(incident.inProgressAt)],
                ['Resolved', fmtDateTime(incident.resolvedAt)],
                ['Reported by', incident.createdByName || incident.ownerName || 'System'],
                ['Verified by', incident.verifiedByName || '—'],
                ['Owner', incident.ownerName || '—'],
                ['Scenario', incident.scenarioKey ? incident.scenarioKey.replace(/_/g, ' ') : '—'],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{k}</dt>
                  <dd className="mt-0.5 text-[13px] font-medium text-slate-800">{v}</dd>
                </div>
              ))}
            </dl>
            {incident.resolutionNotes ? (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Resolution notes</p>
                <p className="mt-1 text-[13px] leading-relaxed text-emerald-950">{incident.resolutionNotes}</p>
              </div>
            ) : null}
          </div>

          {/* Evidence */}
          {data.canViewEvidence ? (
            <div className="card p-5 sm:p-6">
              <SectionHeading title="Evidence vault" subtitle="Authenticated download only. Files are not publicly listed." />
              {data.evidence.length === 0 ? <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">No evidence attached to this incident yet.</p> : (
                <ul className="space-y-2.5">
                  {data.evidence.map((ev) => (
                    <li key={ev.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><FileText className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-slate-800">{ev.label || ev.originalName || 'Evidence'}</p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">{ev.kind} · {formatBytes(ev.sizeBytes)} · {ev.accessLevel} · {timeAgo(ev.createdAt)}</p>
                      </div>
                      <button type="button" onClick={() => downloadEvidence(ev)} className="btn btn-secondary btn-sm shrink-0"><Download className="h-3.5 w-3.5" />Download</button>
                    </li>
                  ))}
                </ul>
              )}

              {canUploadEvidence ? (
                <form onSubmit={uploadEvidence} className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-sm font-bold text-slate-800">Add evidence</p>
                  <div>
                    <label className="label" htmlFor="ev-file">File (audio, video or image)</label>
                    <input id="ev-file" type="file" className="input !py-2" accept="audio/*,video/*,image/*" onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)} />
                    <p className="mt-1 text-[11px] text-slate-500">Audio: MP3, WAV, OGG, M4A, WebM, AAC, FLAC. Video/image: MP4, WebM, MOV, JPG, PNG, WebP.</p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label" htmlFor="ev-label">Label</label>
                      <input id="ev-label" className="input" maxLength={140} placeholder="Short description" value={evidenceLabel} onChange={(e) => setEvidenceLabel(e.target.value)} />
                    </div>
                    <div>
                      <label className="label" htmlFor="ev-access">Access level</label>
                      <select id="ev-access" className="input" value={evidenceAccess} onChange={(e) => setEvidenceAccess(e.target.value)}>
                        <option value="responders">Responders (and incident owner)</option>
                        <option value="restricted">Restricted (admin or owner only)</option>
                      </select>
                    </div>
                  </div>
                  <button type="submit" disabled={uploading} className="btn btn-primary btn-sm">
                    {uploading ? <Spinner className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}Upload evidence
                  </button>
                </form>
              ) : null}
            </div>
          ) : null}

          {/* Admin feedback */}
          {isAdmin ? (
            <div className="card p-5 sm:p-6">
              <SectionHeading title="Evaluation feedback" subtitle="Admin only. Stored for analysis; the system does not retrain itself automatically." />
              {data.feedback.length > 0 ? (
                <ul className="mb-4 space-y-2">
                  {data.feedback.map((f) => (
                    <li key={f.id} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn('chip', f.verdict === 'genuine' ? 'chip-green' : f.verdict === 'false' ? 'chip-red' : 'chip-slate')}>{f.verdict}</span>
                        <span className="text-[11px] text-slate-500">{f.adminName || 'Admin'} · {fmtDateTime(f.createdAt)}</span>
                      </div>
                      {f.notes ? <p className="mt-1.5 text-[13px] text-slate-600">{f.notes}</p> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              <form onSubmit={submitFeedback} className="space-y-3">
                <div>
                  <label className="label" htmlFor="fb-verdict">Verdict</label>
                  <select id="fb-verdict" className="input" value={feedbackVerdict} onChange={(e) => setFeedbackVerdict(e.target.value)}>
                    <option value="genuine">Genuine emergency</option>
                    <option value="false">False alert</option>
                    <option value="inconclusive">Inconclusive</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="fb-notes">Notes</label>
                  <textarea id="fb-notes" className="input min-h-[72px]" maxLength={800} placeholder="What did the review show?" value={feedbackNotes} onChange={(e) => setFeedbackNotes(e.target.value)} />
                </div>
                {feedbackVerdict === 'false' ? <Notice tone="warning">Choosing “False alert” also marks an open incident as a false alert.</Notice> : null}
                <button type="submit" disabled={busy === 'feedback'} className="btn btn-primary btn-sm">
                  {busy === 'feedback' ? <Spinner className="h-3.5 w-3.5" /> : null}Save feedback
                </button>
              </form>
            </div>
          ) : null}
        </div>
      </div>

      <Modal
        open={!!dialog}
        onClose={() => { if (!busy) setDialog(null); }}
        title={
          dialog === 'verify' ? `Verify incident ${incident.code}` : dialog === 'resolve' ? `Resolve incident ${incident.code}`
            : dialog === 'reject' ? `Reject incident ${incident.code}` : `Mark ${incident.code} as a false alarm`
        }
        subtitle={
          dialog === 'verify' ? 'Humans verify before any alert goes out. Verification only records simulated test notifications.'
            : dialog === 'resolve' ? 'Add a short resolution note.'
              : 'This closes the incident. You can add a short reason.'
        }
        footer={
          <>
            <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => setDialog(null)}>Cancel</button>
            <button type="button" className={dialog === 'verify' ? 'btn btn-success' : dialog === 'resolve' ? 'btn btn-primary' : 'btn btn-danger'} disabled={!!busy} onClick={submitDialog}>
              {busy ? <Spinner className="h-4 w-4" /> : null}
              {dialog === 'verify' ? 'Verify incident' : dialog === 'resolve' ? 'Resolve incident' : dialog === 'reject' ? 'Reject incident' : 'Mark false alarm'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-sm font-bold text-slate-900">{incident.title}</p>
            <p className="mt-1 text-xs text-slate-500">{incident.locationLabel || coordsText(incident.lat, incident.lng)} · Risk {incident.riskScore}/100 · {incident.sourceCount} source{incident.sourceCount === 1 ? '' : 's'}</p>
          </div>
          {dialog === 'verify' ? (
            <div>
              <label className="label" htmlFor="verify-risk">Risk band override (optional)</label>
              <select id="verify-risk" className="input" value={riskOverride} onChange={(e) => setRiskOverride(e.target.value)}>
                <option value="">Keep computed risk band ({RISK_META[incident.riskLevel]?.label || incident.riskLevel})</option>
                {Object.entries(RISK_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
          ) : null}
          <div>
            <label className="label" htmlFor="detail-note">{dialog === 'resolve' ? 'Resolution note (required)' : 'Reviewer notes (optional)'}</label>
            <textarea
              id="detail-note" className="input min-h-[96px]" maxLength={dialog === 'resolve' ? 800 : 600}
              placeholder={dialog === 'resolve' ? 'Example: Team reached the location, assisted the people and the scene is safe.' : 'Add what you checked before deciding.'}
              value={note} onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

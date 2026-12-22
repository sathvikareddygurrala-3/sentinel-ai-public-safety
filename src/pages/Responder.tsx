import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, Headset, MapPin, PlayCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { Incident } from '../lib/types';
import { CATEGORY_OPTIONS, RISK_META } from '../lib/constants';
import { EmptyState, ErrorAlert, LoadingBlock, Modal, Notice, PageHeader, Spinner, StatCard } from '../components/ui';
import IncidentRow from '../components/IncidentRow';
import { fmtDuration, relativeDuration, secondsBetween } from '../lib/utils';

const ACTIVE = ['pending_verification', 'verified', 'dispatched', 'acknowledged', 'in_progress'];

type Tab = 'assigned' | 'pending' | 'active' | 'closed';

export default function Responder() {
  const { user } = useAuth();
  const { lastEvent } = useRealtime();
  const { toast } = useToast();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('pending');
  const [riskFilter, setRiskFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ incident: Incident; action: 'verify' | 'reject' | 'false_alarm' | 'resolved' } | null>(null);
  const [note, setNote] = useState('');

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
    if (!lastEvent || !['incident:new', 'incident:update'].includes(lastEvent.type)) return;
    const t = window.setTimeout(() => load(true), 450);
    return () => window.clearTimeout(t);
  }, [lastEvent, load]);

  const filteredBySelects = useMemo(
    () => incidents.filter((i) => (!riskFilter || i.riskLevel === riskFilter) && (!categoryFilter || i.category === categoryFilter)),
    [incidents, riskFilter, categoryFilter],
  );

  const tabs = useMemo(() => {
    const assigned = filteredBySelects.filter((i) => i.assignedTo === user?.id && ACTIVE.includes(i.status));
    const pending = filteredBySelects.filter((i) => i.status === 'pending_verification');
    const active = filteredBySelects.filter((i) => ['verified', 'dispatched', 'acknowledged', 'in_progress'].includes(i.status));
    const closed = filteredBySelects.filter((i) => ['resolved', 'cancelled', 'false_alert', 'rejected'].includes(i.status));
    return { assigned, pending, active, closed };
  }, [filteredBySelects, user?.id]);

  const list = useMemo(() => {
    const arr = tabs[tab];
    return [...arr].sort((a, b) => b.riskScore - a.riskScore || Date.parse(b.detectedAt) - Date.parse(a.detectedAt));
  }, [tabs, tab]);

  const myAssignedCount = tabs.assigned.length;
  const myResolved = incidents.filter((i) => i.assignedTo === user?.id && i.status === 'resolved').length;

  const sortedSosPending = (inc: Incident) => inc.status === 'pending_verification' && ['sos', 'silent_sos'].includes(inc.subtype || '') && !!inc.cancelDeadline && Date.parse(inc.cancelDeadline) > Date.now();

  const runAction = async (incident: Incident, body: Record<string, unknown>, successTitle: string) => {
    setBusyId(incident.id);
    try {
      await api.patch(`/incidents/${incident.id}/status`, body);
      toast({ kind: 'success', title: successTitle, message: `${incident.code} is now ${String(body.status).replace('_', ' ')}.` });
      await load(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Status update failed', message: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  };

  const openDialog = (incident: Incident, action: 'verify' | 'reject' | 'false_alarm' | 'resolved') => {
    setDialog({ incident, action });
    setNote('');
  };

  const submitDialog = async () => {
    if (!dialog) return;
    const { incident, action } = dialog;
    if (action === 'resolved' && note.trim().length < 3) {
      toast({ kind: 'warning', title: 'Add a short resolution note', message: 'A resolution note of at least 3 characters is required.' });
      return;
    }
    setBusyId(incident.id);
    try {
      if (action === 'resolved') {
        await api.patch(`/incidents/${incident.id}/status`, { status: 'resolved', note: note.trim() });
        toast({ kind: 'success', title: 'Incident resolved', message: `${incident.code} was closed. A simulated dispatch record was kept.` });
      } else {
        const decision = action === 'verify' ? 'verify' : action === 'reject' ? 'reject' : 'false_alarm';
        const res = await api.patch<{ incident: Incident; dispatch?: { serviceLabels: string[]; notice: string } | null }>(`/incidents/${incident.id}/verify`, { decision, notes: note.trim() || undefined });
        if (decision === 'verify') {
          toast({ kind: 'success', title: `Verified · ${incident.code}`, message: `Simulated test notification queued for ${res.dispatch?.serviceLabels?.join(', ') || 'response teams'}. No real agency was contacted.` });
        } else {
          toast({ kind: 'success', title: decision === 'reject' ? 'Incident rejected' : 'Marked as false alarm', message: `${incident.code} was closed by human review.` });
        }
      }
      setDialog(null);
      setNote('');
      await load(true);
    } catch (err) {
      toast({ kind: 'error', title: 'Action failed', message: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  };

  const TAB_META: { key: Tab; label: string; count: number }[] = [
    { key: 'pending', label: 'Pending verification', count: tabs.pending.length },
    { key: 'assigned', label: 'Assigned to me', count: tabs.assigned.length },
    { key: 'active', label: 'Active response', count: tabs.active.length },
    { key: 'closed', label: 'Closed', count: tabs.closed.length },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Responder desk"
        title="Response queue"
        subtitle="Verify incoming alerts, acknowledge dispatch records, start response and resolve incidents with notes. Every escalation needs a human decision."
        actions={
          <button type="button" onClick={() => load(true)} disabled={refreshing} className="btn btn-dark btn-sm">
            {refreshing ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}Refresh
          </button>
        }
      />

      <Notice tone="warning" className="mb-6 border-amber-400/20 bg-amber-500/10 text-amber-100">
        Dispatch notifications are simulated test records. No police station, ambulance, fire station or real contact is called by this system.
      </Notice>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Assigned to me" value={myAssignedCount} hint="Active incidents" icon={Headset} tone="blue" />
        <StatCard label="Pending verification" value={tabs.pending.length} hint="Awaiting human review" icon={ShieldCheck} tone="amber" />
        <StatCard label="In response" value={tabs.active.length} hint="Verified and not yet closed" icon={Clock} tone="orange" />
        <StatCard label="Resolved by me" value={myResolved} hint="Closed with notes" icon={CheckCircle2} tone="green" />
      </div>

      <div className="card mt-6 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {TAB_META.map((t) => (
              <button
                key={t.key} type="button" onClick={() => setTab(t.key)}
                className={`tab-btn ${tab === t.key ? 'tab-btn-active' : ''}`}
              >
                {t.label}
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${tab === t.key ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500'}`}>{t.count}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <select className="input !w-auto !py-2 text-xs" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)} aria-label="Filter by risk level">
              <option value="">All risk levels</option>
              {Object.entries(RISK_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select className="input !w-auto !py-2 text-xs" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Filter by category">
              <option value="">All categories</option>
              {CATEGORY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        </div>

        <div className="p-4">
          {loading ? <LoadingBlock label="Loading response queue…" /> : null}
          {!loading && error ? <ErrorAlert message={error} onRetry={() => load()} /> : null}
          {!loading && !error && list.length === 0 ? (
            <EmptyState
              icon={Headset}
              title="Nothing in this queue"
              text={tab === 'pending' ? 'There are no incidents waiting for human verification.' : 'No incidents match this view and filters.'}
              action={<Link to="/demo" className="btn btn-secondary btn-sm">Run a demo scenario</Link>}
            />
          ) : null}
          {!loading && !error && list.length > 0 ? (
            <div className="space-y-3">
              {list.map((inc) => {
                const busy = busyId === inc.id;
                const pending = inc.status === 'pending_verification';
                const lockedSos = sortedSosPending(inc);
                return (
                  <div key={inc.id} className="rounded-xl border border-slate-200 bg-white p-1.5">
                    <IncidentRow incident={inc} />
                    <div className="flex flex-wrap items-center gap-2 px-2 pb-2 pt-2 sm:pl-14">
                      {pending && !lockedSos ? (
                        <>
                          <button type="button" disabled={busy} onClick={() => openDialog(inc, 'verify')} className="btn btn-success btn-sm"><ShieldCheck className="h-3.5 w-3.5" />Verify</button>
                          <button type="button" disabled={busy} onClick={() => openDialog(inc, 'false_alarm')} className="btn btn-secondary btn-sm">Mark false alarm</button>
                          <button type="button" disabled={busy} onClick={() => openDialog(inc, 'reject')} className="btn btn-ghost btn-sm">Reject</button>
                        </>
                      ) : null}
                      {pending && lockedSos ? (
                        <span className="text-xs font-medium text-amber-700">SOS is inside its cancellation window. Wait for the citizen to confirm or cancel.</span>
                      ) : null}
                      {['verified', 'dispatched'].includes(inc.status) ? (
                        <button type="button" disabled={busy} onClick={() => runAction(inc, { status: 'acknowledged' }, 'Alert acknowledged')} className="btn btn-primary btn-sm">
                          {busy ? <Spinner className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}Acknowledge
                        </button>
                      ) : null}
                      {['dispatched', 'acknowledged'].includes(inc.status) ? (
                        <button type="button" disabled={busy} onClick={() => runAction(inc, { status: 'in_progress' }, 'Response started')} className="btn btn-secondary btn-sm">
                          {busy ? <Spinner className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}Start response
                        </button>
                      ) : null}
                      {['dispatched', 'acknowledged', 'in_progress'].includes(inc.status) ? (
                        <button type="button" disabled={busy} onClick={() => openDialog(inc, 'resolved')} className="btn btn-secondary btn-sm"><CheckCircle2 className="h-3.5 w-3.5" />Resolve</button>
                      ) : null}
                      {inc.status === 'in_progress' ? <span className="text-xs font-medium text-violet-700">In progress for {relativeDuration(inc.inProgressAt)}</span> : null}
                      {inc.resolvedAt ? (
                        <span className="text-xs font-medium text-emerald-700">Resolved in {fmtDuration(secondsBetween(inc.detectedAt, inc.resolvedAt))}</span>
                      ) : null}
                      <Link to={`/incidents/${inc.id}`} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline">
                        Open record<ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-slate-300">
        <span className="inline-flex items-center gap-2"><MapPin className="h-4 w-4 text-sky-300" />Need the geographic picture?</span>
        <Link to="/map" className="btn btn-dark btn-sm">Open emergency map</Link>
      </div>

      <Modal
        open={!!dialog}
        onClose={() => { if (!busyId) setDialog(null); }}
        title={
          dialog?.action === 'verify' ? `Verify incident ${dialog.incident.code}`
            : dialog?.action === 'resolved' ? `Resolve incident ${dialog?.incident.code}`
              : dialog?.action === 'reject' ? `Reject incident ${dialog?.incident.code}`
                : `Mark ${dialog?.incident.code} as a false alarm`
        }
        subtitle={
          dialog?.action === 'verify'
            ? 'Verification creates simulated test notifications for the suggested services. No real agency is contacted.'
            : dialog?.action === 'resolved'
              ? 'Add a short note that describes what was done.'
              : 'This closes the incident. You can add a short reason.'
        }
        footer={
          <>
            <button type="button" className="btn btn-secondary" disabled={!!busyId} onClick={() => setDialog(null)}>Cancel</button>
            <button
              type="button"
              className={dialog?.action === 'verify' ? 'btn btn-success' : dialog?.action === 'resolved' ? 'btn btn-primary' : 'btn btn-danger'}
              disabled={!!busyId}
              onClick={submitDialog}
            >
              {busyId ? <Spinner className="h-4 w-4" /> : null}
              {dialog?.action === 'verify' ? 'Verify and create test dispatch' : dialog?.action === 'resolved' ? 'Resolve incident' : dialog?.action === 'reject' ? 'Reject incident' : 'Mark false alarm'}
            </button>
          </>
        }
      >
        {dialog ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="text-sm font-bold text-slate-900">{dialog.incident.title}</p>
              <p className="mt-1 text-xs text-slate-500">{dialog.incident.locationLabel || 'Location not provided'} · Risk {dialog.incident.riskScore}/100 · {dialog.incident.sourceCount} source{dialog.incident.sourceCount === 1 ? '' : 's'}</p>
            </div>
            <div>
              <label className="label" htmlFor="responder-note">{dialog.action === 'resolved' ? 'Resolution note (required)' : 'Reviewer notes (optional)'}</label>
              <textarea
                id="responder-note" className="input min-h-[96px]" maxLength={dialog.action === 'resolved' ? 800 : 600}
                placeholder={dialog.action === 'resolved' ? 'Example: Team reached the spot, situation is safe and the road is clear.' : 'Example: Confirmed with the camera operator before verification.'}
                value={note} onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

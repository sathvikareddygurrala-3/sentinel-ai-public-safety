import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Filter, RefreshCw, Search, X } from 'lucide-react';
import { useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { Incident } from '../lib/types';
import { CATEGORY_OPTIONS, STATUS_META } from '../lib/constants';
import { EmptyState, ErrorAlert, LoadingBlock, Notice, PageHeader, Spinner } from '../components/ui';
import IncidentRow from '../components/IncidentRow';

interface Filters {
  q: string;
  category: string;
  risk: string;
  status: string;
  verification: string;
  from: string;
  to: string;
  mine: boolean;
  assigned: boolean;
}

const EMPTY: Filters = { q: '', category: '', risk: '', status: '', verification: '', from: '', to: '', mine: false, assigned: false };

const RISK_OPTIONS = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

const VERIFICATION_OPTIONS = [
  { value: 'pending_verification', label: 'Pending verification' },
  { value: 'verified', label: 'Verified' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'false_alert', label: 'False alarm' },
  { value: 'cancelled', label: 'Cancelled' },
];

export default function Incidents() {
  const { lastEvent } = useRealtime();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true); else setLoading(true);
    const params = new URLSearchParams({ limit: '300' });
    if (filters.q.trim()) params.set('q', filters.q.trim());
    if (filters.category) params.set('category', filters.category);
    if (filters.risk) params.set('risk', filters.risk);
    if (filters.status) params.set('status', filters.status);
    if (filters.verification) params.set('verification', filters.verification);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    if (filters.mine) params.set('mine', '1');
    if (filters.assigned) params.set('assigned', 'me');
    try {
      const data = await api.get<Incident[]>(`/incidents?${params.toString()}`);
      setIncidents(data);
      setError(null);
    } catch (err) {
      if (silent) toast({ kind: 'error', title: 'Could not refresh incidents', message: errorMessage(err) });
      else setError(errorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filters, toast]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (!lastEvent || !['incident:new', 'incident:update'].includes(lastEvent.type)) return;
    const t = window.setTimeout(() => load(true), 450);
    return () => window.clearTimeout(t);
  }, [lastEvent, load]);

  const activeFilterCount = useMemo(
    () => Object.entries(filters).filter(([, v]) => (typeof v === 'boolean' ? v : String(v).trim() !== '')).length,
    [filters],
  );

  const apply = () => setFilters({ ...draft, q: draft.q.trim() });
  const reset = () => { setDraft(EMPTY); setFilters(EMPTY); };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const inc of incidents) c[inc.status] = (c[inc.status] || 0) + 1;
    return c;
  }, [incidents]);

  const update = <K extends keyof Filters>(key: K, value: Filters[K]) => setDraft((prev) => ({ ...prev, [key]: value }));

  return (
    <div>
      <PageHeader
        eyebrow="Incident management"
        title="Incidents"
        subtitle="Filter, review and open every detected incident. Combined risk and verification status are shown for each record."
        actions={
          <button type="button" onClick={() => load(true)} disabled={refreshing} className="btn btn-dark btn-sm">
            {refreshing ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}Refresh
          </button>
        }
      />

      <div className="card mb-6 p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><Filter className="h-4 w-4 text-slate-500" />Filters</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="inc-search">Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="inc-search" className="input pl-9" placeholder="Code, title, location or subtype"
                value={draft.q}
                onChange={(e) => update('q', e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') apply(); }}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="inc-category">Category</label>
            <select id="inc-category" className="input" value={draft.category} onChange={(e) => update('category', e.target.value)}>
              <option value="">All categories</option>
              {CATEGORY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="inc-risk">Risk level</label>
            <select id="inc-risk" className="input" value={draft.risk} onChange={(e) => update('risk', e.target.value)}>
              <option value="">All risk levels</option>
              {RISK_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="inc-status">Status</label>
            <select id="inc-status" className="input" value={draft.status} onChange={(e) => update('status', e.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(STATUS_META).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="inc-verification">Verification</label>
            <select id="inc-verification" className="input" value={draft.verification} onChange={(e) => update('verification', e.target.value)}>
              <option value="">Any verification</option>
              {VERIFICATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="inc-from">Detected from</label>
            <input id="inc-from" type="date" className="input" value={draft.from} onChange={(e) => update('from', e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="inc-to">Detected to</label>
            <input id="inc-to" type="date" className="input" value={draft.to} onChange={(e) => update('to', e.target.value)} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={draft.mine} onChange={(e) => update('mine', e.target.checked)} />
            Created by me
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={draft.assigned} onChange={(e) => update('assigned', e.target.checked)} />
            Assigned to me
          </label>
          <div className="ml-auto flex items-center gap-2">
            {activeFilterCount > 0 ? <button type="button" onClick={reset} className="btn btn-ghost btn-sm"><X className="h-3.5 w-3.5" />Clear</button> : null}
            <button type="button" onClick={apply} className="btn btn-primary btn-sm"><Search className="h-3.5 w-3.5" />Apply filters</button>
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => { setDraft({ ...draft, status: '' }); setFilters({ ...filters, status: '', q: draft.q.trim() }); }} className={`chip ${!filters.status ? 'chip-blue' : 'chip-slate'} !px-3 !py-1.5`}>All</button>
        {['pending_verification', 'verified', 'dispatched', 'acknowledged', 'in_progress', 'resolved'].map((s) => (
          <button
            key={s} type="button"
            onClick={() => { const next = filters.status === s ? '' : s; setDraft((p) => ({ ...p, status: next })); setFilters((p) => ({ ...p, status: next })); }}
            className={`chip ${filters.status === s ? 'chip-blue' : 'chip-slate'} !px-3 !py-1.5`}
          >
            {STATUS_META[s]?.label || s}{counts[s] ? ` · ${counts[s]}` : ''}
          </button>
        ))}
        <span className="ml-auto text-xs font-medium text-slate-500">Showing {incidents.length} incident{incidents.length === 1 ? '' : 's'}</span>
      </div>

      {loading ? <LoadingBlock dark label="Loading incidents…" /> : null}
      {!loading && error ? <ErrorAlert message={error} onRetry={() => load()} /> : null}
      {!loading && !error && incidents.length === 0 ? (
        <div className="card">
          <EmptyState icon={Search} title="No incidents match these filters" text="Change or clear the filters, or run a demo scenario to create a new simulated incident." />
        </div>
      ) : null}
      {!loading && !error && incidents.length > 0 ? (
        <div className="space-y-2.5">
          {incidents.map((inc) => <IncidentRow key={inc.id} incident={inc} />)}
        </div>
      ) : null}

      <Notice tone="neutral" className="mt-6 border-white/10 bg-white/[0.04] text-slate-300">
        Only incidents that match your role are listed. Citizens see their own reports and public incidents; responders and administrators see all incidents.
      </Notice>
    </div>
  );
}

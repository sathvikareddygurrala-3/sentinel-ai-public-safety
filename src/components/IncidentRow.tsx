import { Link } from 'react-router-dom';
import { ChevronRight, MapPin } from 'lucide-react';
import type { Incident } from '../lib/types';
import { CATEGORY_META, RISK_META, categoryMeta } from '../lib/constants';
import { coordsText, timeAgo } from '../lib/utils';
import { CategoryBadge, RiskBadge, SimulatedBadge, SourceChip, StatusBadge } from './ui';

export default function IncidentRow({ incident, compact = false }: { incident: Incident; compact?: boolean }) {
  const meta = categoryMeta(incident.category);
  const riskMeta = RISK_META[incident.riskLevel] || RISK_META.low;
  const sources = incident.sources?.length ? incident.sources : incident.signals.map((s) => s.sourceType);
  const uniqueSources = Array.from(new Set(sources));
  const categoryLabel = CATEGORY_META[incident.category]?.label || incident.category;
  return (
    <Link
      to={`/incidents/${incident.id}`}
      className="group flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-3.5 transition hover:border-slate-300 hover:shadow-md sm:items-center sm:gap-4 sm:p-4"
    >
      <span
        className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white shadow-sm sm:mt-0"
        style={{ backgroundColor: meta.color }}
        aria-hidden="true"
      >
        {meta.short}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[11px] font-semibold text-slate-500">{incident.code}</span>
          <RiskBadge level={incident.riskLevel} />
          <StatusBadge status={incident.status} />
          {incident.isSimulated ? <SimulatedBadge simulated /> : null}
        </div>
        <p className="mt-1.5 truncate text-sm font-bold text-slate-900 group-hover:text-sky-700">{incident.title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{incident.locationLabel || coordsText(incident.lat, incident.lng)}</span></span>
          <span className="whitespace-nowrap">{timeAgo(incident.detectedAt)}</span>
          <span className="hidden whitespace-nowrap sm:inline">{categoryLabel}</span>
        </div>
        {!compact ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <CategoryBadge category={incident.category} subtype={incident.subtype} />
            {uniqueSources.map((s) => <SourceChip key={s} source={s} />)}
            <span className="chip chip-slate">Risk {incident.riskScore}/100</span>
            {incident.assignedToName ? <span className="chip chip-blue">Assigned: {incident.assignedToName}</span> : null}
          </div>
        ) : null}
      </div>
      <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
        <span className="text-lg font-extrabold tabular-nums" style={{ color: riskMeta.color }}>{incident.riskScore}</span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Risk score</span>
      </div>
      <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 sm:mt-0" />
    </Link>
  );
}

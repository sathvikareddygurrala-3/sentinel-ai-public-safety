import { useEffect, type ReactNode } from 'react';
import {
  AlertTriangle, CarFront, Cpu, Eye, Flame, FlaskConical, HeartPulse, Loader2, MessageSquareText, Mic, RadioTower,
  ShieldAlert, Siren, TriangleAlert, Video, Wifi, WifiOff, X, type LucideIcon,
} from 'lucide-react';
import { CATEGORY_META, categoryMeta, RISK_META, SOURCE_META, STATUS_META, VERIFICATION_META } from '../lib/constants';
import type { RiskLevel, SourceType } from '../lib/types';

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  accident: CarFront,
  violence: ShieldAlert,
  medical: HeartPulse,
  fire: Flame,
  suspicious: Eye,
  other: TriangleAlert,
};

export const SOURCE_ICONS: Record<string, LucideIcon> = {
  audio: Mic,
  video: Video,
  sensor: RadioTower,
  text: MessageSquareText,
  sos: Siren,
};

export function RiskBadge({ level, className = '' }: { level: RiskLevel | string; className?: string }) {
  const meta = RISK_META[level] || RISK_META.low;
  return <span className={cn('chip', meta.chip, className)}><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.color }} />{meta.label}</span>;
}

export function StatusBadge({ status, className = '' }: { status: string; className?: string }) {
  const meta = STATUS_META[status] || { label: status, chip: 'chip-slate' };
  return <span className={cn('chip', meta.chip, className)}>{meta.label}</span>;
}

export function VerificationBadge({ status, className = '' }: { status: string; className?: string }) {
  const meta = VERIFICATION_META[status] || { label: status, chip: 'chip-slate' };
  return <span className={cn('chip', meta.chip, className)}>{meta.label}</span>;
}

export function CategoryBadge({ category, subtype, className = '', light = false }: { category: string; subtype?: string | null; className?: string; light?: boolean }) {
  const meta = categoryMeta(category);
  const Icon = CATEGORY_ICONS[category] || TriangleAlert;
  const label = CATEGORY_META[category]?.label || 'Other';
  if (light) {
    return (
      <span className={cn('inline-flex items-center gap-2 text-xs font-semibold', className)}>
        <span className="flex h-7 w-7 items-center justify-center rounded-lg text-white" style={{ backgroundColor: meta.color }}><Icon className="h-3.5 w-3.5" /></span>
        <span>{label}{subtype === 'crowd_panic' ? ' · Crowd' : subtype === 'gas_leak' ? ' · Gas leak' : ''}</span>
      </span>
    );
  }
  return (
    <span className={cn('chip', meta.chip, className)}>
      <Icon className="h-3.5 w-3.5" />
      {label}{subtype === 'crowd_panic' ? ' · Crowd surge' : subtype === 'gas_leak' ? ' · Gas leak' : ''}
    </span>
  );
}

export function SourceChip({ source, className = '' }: { source: string; className?: string }) {
  const meta = SOURCE_META[source] || { label: source, chip: 'chip-slate' };
  const Icon = SOURCE_ICONS[source] || RadioTower;
  return <span className={cn('chip', meta.chip, className)}><Icon className="h-3.5 w-3.5" />{meta.label}</span>;
}

export function SimulatedBadge({ simulated, className = '' }: { simulated: boolean; className?: string }) {
  return simulated
    ? <span className={cn('chip chip-indigo', className)}><FlaskConical className="h-3.5 w-3.5" />Simulated data</span>
    : <span className={cn('chip chip-green', className)}><Wifi className="h-3.5 w-3.5" />Live input</span>;
}

export function EngineBadge({ engine, className = '' }: { engine?: string | null; className?: string }) {
  const simulated = engine === 'rule_based_simulation';
  return (
    <span className={cn('chip', simulated ? 'chip-violet' : 'chip-slate', className)}>
      <Cpu className="h-3.5 w-3.5" />{simulated ? 'Simulated · rule-based' : 'Rule-based engine'}
    </span>
  );
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <Loader2 className={cn('animate-spin', className)} aria-hidden="true" />;
}

export function LoadingBlock({ label = 'Loading…', dark = false, className = '' }: { label?: string; dark?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-3 py-12 text-sm font-medium', dark ? 'text-slate-300' : 'text-slate-500', className)}>
      <Spinner className="h-5 w-5 text-sky-500" />{label}
    </div>
  );
}

export function ErrorAlert({ message, onRetry, className = '' }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between', className)} role="alert">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
        <span className="font-medium leading-relaxed">{message}</span>
      </div>
      {onRetry ? <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}

export function EmptyState({ icon: Icon = AlertTriangle, title, text, action, className = '' }: { icon?: LucideIcon; title: string; text?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-4 py-12 text-center', className)}>
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><Icon className="h-6 w-6" /></div>
      <h3 className="mt-3 text-sm font-semibold text-slate-800">{title}</h3>
      {text ? <p className="mt-1 max-w-sm text-sm leading-relaxed text-slate-500">{text}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

const STAT_TONES: Record<string, string> = {
  red: 'bg-red-50 text-red-600',
  orange: 'bg-orange-50 text-orange-600',
  amber: 'bg-amber-50 text-amber-600',
  green: 'bg-emerald-50 text-emerald-600',
  blue: 'bg-sky-50 text-sky-600',
  violet: 'bg-violet-50 text-violet-600',
  slate: 'bg-slate-100 text-slate-600',
};

export function StatCard({ label, value, hint, icon: Icon, tone = 'slate', className = '', onClick }: {
  label: string; value: ReactNode; hint?: ReactNode; icon: LucideIcon; tone?: keyof typeof STAT_TONES; className?: string; onClick?: () => void;
}) {
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper type={onClick ? 'button' : undefined} onClick={onClick} className={cn('card flex items-start gap-4 p-5 text-left transition', onClick && 'hover:-translate-y-0.5 hover:shadow-lg', className)}>
      <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', STAT_TONES[tone])}><Icon className="h-5 w-5" /></div>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900 sm:text-[28px] sm:leading-8">{value}</p>
        {hint ? <p className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p> : null}
      </div>
    </Wrapper>
  );
}

export function ConfidenceBar({ value, color = '#0ea5e9', className = '' }: { value: number; color?: string; className?: string }) {
  const p = Math.max(0, Math.min(1, Number(value) || 0));
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-slate-200', className)}>
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.round(p * 100)}%`, backgroundColor: color }} />
    </div>
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const sizes = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };
  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-navy-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className={cn('relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white text-slate-900 shadow-2xl animate-slide-up sm:rounded-2xl', sizes[size])}>
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label="Close dialog"><X className="h-5 w-5" /></button>
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:px-6">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled = false }: { checked: boolean; onChange: (next: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-3', disabled && 'cursor-not-allowed opacity-60')}>
      <button
        type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => !disabled && onChange(!checked)}
        className={cn('relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-red-600' : 'bg-slate-300')}
      >
        <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-0.5')} />
      </button>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-800">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{hint}</span> : null}
      </span>
    </label>
  );
}

export function LiveDot({ connected, label = true, className = '' }: { connected: boolean; label?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-xs font-semibold', connected ? 'text-emerald-300' : 'text-slate-400', className)}>
      {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
      {label ? <span>{connected ? 'Live updates on' : 'Reconnecting…'}</span> : null}
    </span>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-sky-300">{eyebrow}</p> : null}
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-[28px]">{title}</h1>
        {subtitle ? <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-300">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionHeading({ title, subtitle, action, className = '' }: { title: string; subtitle?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-4 flex flex-wrap items-start justify-between gap-3', className)}>
      <div>
        <h2 className="text-base font-bold tracking-tight text-slate-900">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function Notice({ children, tone = 'info', className = '' }: { children: ReactNode; tone?: 'info' | 'warning' | 'danger' | 'success' | 'neutral'; className?: string }) {
  const tones: Record<string, string> = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
    danger: 'border-red-200 bg-red-50 text-red-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    neutral: 'border-slate-200 bg-slate-50 text-slate-700',
  };
  return <div className={cn('rounded-xl border px-4 py-3 text-sm leading-relaxed', tones[tone], className)}>{children}</div>;
}

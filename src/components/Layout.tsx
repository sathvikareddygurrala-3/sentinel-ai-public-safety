import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, Bell, BellRing, CheckCheck, ChevronDown, ClipboardList, FlaskConical, Headset, LayoutDashboard, LogOut,
  Map as MapIcon, Menu, RadioTower, ScanSearch, Settings, ShieldCheck, Siren, UserRound, X, type LucideIcon,
} from 'lucide-react';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import { ROLE_HOME, ROLE_LABELS } from '../lib/constants';
import type { NotificationItem, Role } from '../lib/types';
import { cn, LiveDot, Spinner, cn as cx } from './ui';
import { initials, timeAgo } from '../lib/utils';

interface NavItem { to: string; label: string; icon: LucideIcon; roles: Role[] }
interface NavSection { label: string; items: NavItem[] }

const NAV_SECTIONS: NavSection[] = [
  {
    label: 'Citizen services',
    items: [
      { to: '/citizen', label: 'Citizen Hub', icon: Siren, roles: ['citizen'] },
      { to: '/detection', label: 'AI Detection Centre', icon: ScanSearch, roles: ['citizen'] },
      { to: '/map', label: 'Emergency Map', icon: MapIcon, roles: ['citizen'] },
    ],
  },
  {
    label: 'Operations',
    items: [
      { to: '/dashboard', label: 'Live Dashboard', icon: LayoutDashboard, roles: ['admin', 'police', 'responder'] },
      { to: '/incidents', label: 'Incident Management', icon: ClipboardList, roles: ['admin', 'police', 'responder'] },
      { to: '/responder', label: 'Responder Desk', icon: Headset, roles: ['police', 'responder'] },
      { to: '/detection', label: 'AI Detection Centre', icon: ScanSearch, roles: ['admin', 'police', 'responder'] },
      { to: '/map', label: 'Emergency Map', icon: MapIcon, roles: ['admin', 'police', 'responder'] },
      { to: '/sensors', label: 'Sensor Monitoring', icon: RadioTower, roles: ['admin', 'police', 'responder'] },
      { to: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['admin', 'police', 'responder'] },
      { to: '/demo', label: 'Demo Scenarios', icon: FlaskConical, roles: ['admin', 'police', 'responder'] },
    ],
  },
  {
    label: 'Administration',
    items: [
      { to: '/settings', label: 'Admin Settings', icon: Settings, roles: ['admin'] },
    ],
  },
];

function navForRole(role?: string): NavSection[] {
  if (!role) return [];
  return NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => i.roles.includes(role as Role)) })).filter((s) => s.items.length > 0);
}

function isItemActive(pathname: string, to: string): boolean {
  if (pathname === to) return true;
  if (to === '/incidents' && pathname.startsWith('/incidents')) return true;
  return pathname.startsWith(`${to}/`);
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  const { connected } = useRealtime();
  const location = useLocation();
  const sections = useMemo(() => navForRole(user?.role), [user?.role]);
  const home = user ? ROLE_HOME[user.role] || '/' : '/';

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[72px] shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] px-5">
        <Link to={home} onClick={onNavigate} className="flex min-w-0 items-center gap-3">
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-red-500 to-orange-500 shadow-lg shadow-red-950/50">
            <ShieldCheck className="h-5 w-5 text-white" />
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#061120] bg-emerald-400" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-extrabold tracking-[0.13em] text-white">SENTINEL<span className="text-red-400"> AI</span></span>
            <span className="block truncate text-[9px] font-semibold uppercase tracking-[0.22em] text-slate-500">Public Safety Grid</span>
          </span>
        </Link>
        {onNavigate ? (
          <button type="button" onClick={onNavigate} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden" aria-label="Close navigation">
            <X className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      <nav className="thin-scroll flex-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
        {sections.map((section, idx) => (
          <div key={`${section.label}-${idx}`} className={cn(idx > 0 && 'mt-6')}>
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">{section.label}</p>
            <div className="space-y-1">
              {section.items.map((item) => {
                const active = isItemActive(location.pathname, item.to);
                const Icon = item.icon;
                return (
                  <NavLink
                    key={`${section.label}-${item.to}`}
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
                      active ? 'bg-white/[0.09] text-white shadow-inner' : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
                    )}
                  >
                    {active ? <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-red-500" /> : null}
                    <Icon className={cn('h-[18px] w-[18px] shrink-0 transition-colors', active ? 'text-red-400' : 'text-slate-500 group-hover:text-slate-300')} />
                    <span className="truncate">{item.label}</span>
                    {item.to === '/demo' ? <span className="ml-auto rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-300">Demo</span> : null}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 px-3 pb-4">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-semibold text-slate-200"><ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />Systems operational</span>
            <span className={cn('h-2 w-2 rounded-full', connected ? 'bg-emerald-400' : 'bg-amber-400')} />
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">Simulated test mode. No real emergency service is contacted automatically.</p>
          <p className="mt-2.5 border-t border-white/[0.07] pt-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Detect early · Alert smartly</p>
        </div>
      </div>
    </div>
  );
}

function pageTitle(pathname: string, role?: string): string {
  if (pathname.startsWith('/incidents/')) return 'Incident details';
  const all = NAV_SECTIONS.flatMap((s) => s.items).filter((i) => i.roles.includes((role || 'citizen') as Role));
  const match = all.find((i) => isItemActive(pathname, i.to));
  return match?.label || 'Sentinel AI';
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { connected, lastEvent } = useRealtime();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [floatOpen, setFloatOpen] = useState<'notifications' | 'profile' | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [notifLoading, setNotifLoading] = useState(true);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [permission, setPermission] = useState<string>(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const floatRef = useRef<HTMLDivElement | null>(null);

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await api.get<{ notifications: NotificationItem[]; unread: number }>('/notifications?limit=30');
      setNotifications(res.notifications);
      setUnread(res.unread);
      setNotifError(null);
    } catch (err) {
      setNotifError(errorMessage(err));
    } finally {
      setNotifLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshNotifications();
    const timer = window.setInterval(refreshNotifications, 30000);
    return () => window.clearInterval(timer);
  }, [refreshNotifications, user?.id]);

  useEffect(() => {
    if (lastEvent?.type === 'notification:new') refreshNotifications();
  }, [lastEvent, refreshNotifications]);

  useEffect(() => {
    setMobileOpen(false);
    setFloatOpen(null);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setFloatOpen(null); setMobileOpen(false); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (!user) return null;
  const home = ROLE_HOME[user.role] || '/';
  const unreadCount = notifications.filter((n) => !n.read).length || unread;

  const openNotifications = () => {
    setFloatOpen((prev) => (prev === 'notifications' ? null : 'notifications'));
    if (floatOpen !== 'notifications') refreshNotifications();
  };

  const markAllRead = async () => {
    try {
      await api.post('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnread(0);
    } catch (err) {
      toast({ kind: 'error', title: 'Could not mark notifications as read', message: errorMessage(err) });
    }
  };

  const openNotification = async (n: NotificationItem) => {
    if (!n.read) {
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      try { await api.patch(`/notifications/${n.id}/read`); } catch { /* Refresh below will reconcile. */ }
    }
    if (n.incidentId) {
      setFloatOpen(null);
      navigate(`/incidents/${n.incidentId}`);
    }
    refreshNotifications();
  };

  const askBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === 'granted') toast({ kind: 'success', title: 'Browser notifications enabled', message: 'New alerts will also appear as browser notifications while this tab is open.' });
      else if (result === 'denied') toast({ kind: 'warning', title: 'Browser notifications blocked', message: 'You can allow them in your browser site settings. In-app alerts still work.' });
    } catch {
      toast({ kind: 'error', title: 'Could not request browser notification permission' });
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const roleLabel = ROLE_LABELS[user.role] || user.role;

  return (
    <div className="app-bg min-h-screen">
      <aside className={cn('fixed inset-y-0 left-0 z-50 w-72 border-r border-white/[0.07] bg-[#061120] transition-transform duration-200 lg:translate-x-0', mobileOpen ? 'translate-x-0' : '-translate-x-full')}>
        <SidebarContent onNavigate={mobileOpen ? () => setMobileOpen(false) : undefined} />
      </aside>
      {mobileOpen ? <button type="button" aria-label="Close navigation overlay" className="fixed inset-0 z-40 bg-navy-950/70 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)} /> : null}

      <div className="flex min-h-screen flex-col lg:pl-72">
        <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#050d1b]/85 backdrop-blur-xl">
          <div className="flex h-[64px] items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-slate-300 transition hover:bg-white/10 hover:text-white lg:hidden" aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">{roleLabel}</p>
              <p className="truncate text-sm font-bold text-white">{pageTitle(location.pathname, user.role)}</p>
            </div>

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5" ref={floatRef}>
              <div className="hidden items-center rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 md:flex">
                <LiveDot connected={connected} />
              </div>

              <div className="relative">
                <button type="button" onClick={openNotifications} className="relative rounded-xl p-2 text-slate-300 transition hover:bg-white/10 hover:text-white" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} aria-expanded={floatOpen === 'notifications'}>
                  {unreadCount > 0 ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
                  {unreadCount > 0 ? <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-[#050d1b]">{unreadCount > 99 ? '99+' : unreadCount}</span> : null}
                </button>
              </div>

              <div className="relative">
                <button type="button" onClick={() => setFloatOpen((p) => (p === 'profile' ? null : 'profile'))} className="flex items-center gap-2.5 rounded-xl py-1.5 pl-1.5 pr-2 transition hover:bg-white/[0.07]" aria-label="Open profile menu" aria-expanded={floatOpen === 'profile'}>
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-blue-700 text-xs font-bold text-white">{initials(user.name)}</span>
                  <span className="hidden text-left md:block">
                    <span className="block max-w-[130px] truncate text-xs font-semibold text-white">{user.name}</span>
                    <span className="block text-[10px] text-slate-400">{roleLabel}</span>
                  </span>
                  <ChevronDown className="hidden h-4 w-4 text-slate-400 md:block" />
                </button>
              </div>

              {floatOpen ? <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setFloatOpen(null)} tabIndex={-1} /> : null}

              {floatOpen === 'notifications' ? (
                <div className="absolute right-3 top-[56px] z-50 w-[min(94vw,410px)] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:right-6 lg:right-8 animate-slide-up">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5">
                    <div>
                      <p className="text-sm font-bold text-slate-900">Notification centre</p>
                      <p className="text-xs text-slate-500">In-app alerts and simulated test records</p>
                    </div>
                    <button type="button" onClick={markAllRead} disabled={unreadCount === 0} className="btn btn-ghost btn-sm disabled:opacity-40"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>
                  </div>
                  {permission !== 'granted' && permission !== 'unsupported' ? (
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                      <p className="text-xs text-slate-600">{permission === 'denied' ? 'Browser notifications are blocked in site settings.' : 'Get browser notifications for new alerts.'}</p>
                      {permission !== 'denied' ? <button type="button" onClick={askBrowserNotifications} className="btn btn-secondary btn-sm shrink-0">Enable</button> : null}
                    </div>
                  ) : null}
                  <div className="thin-scroll max-h-[380px] overflow-y-auto">
                    {notifLoading ? <div className="flex justify-center py-10"><Spinner className="h-5 w-5 text-sky-500" /></div> : null}
                    {!notifLoading && notifError ? <div className="p-4"><ErrorBoxSmall message={notifError} onRetry={refreshNotifications} /></div> : null}
                    {!notifLoading && !notifError && notifications.length === 0 ? (
                      <div className="px-4 py-10 text-center">
                        <Bell className="mx-auto h-6 w-6 text-slate-300" />
                        <p className="mt-2 text-sm font-semibold text-slate-700">No notifications yet</p>
                        <p className="mt-1 text-xs text-slate-500">Incident alerts and simulated test deliveries will appear here.</p>
                      </div>
                    ) : null}
                    {notifications.map((n) => (
                      <button key={n.id} type="button" onClick={() => openNotification(n)} className={cn('flex w-full items-start gap-3 border-b border-slate-100 px-4 py-3.5 text-left transition hover:bg-slate-50', !n.read && 'bg-sky-50/50')}>
                        <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-slate-200' : n.priority === 'critical' ? 'bg-red-500' : 'bg-sky-500')} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            {n.priority === 'critical' || n.priority === 'high' ? <span className={cn('chip', n.priority === 'critical' ? 'chip-red' : 'chip-orange')}>{n.priority === 'critical' ? 'Critical' : 'High'}</span> : null}
                            {n.channel === 'simulated_test' || n.channel === 'trusted_contact' ? <span className="chip chip-indigo">Simulated test</span> : null}
                            <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{timeAgo(n.createdAt)}</span>
                          </span>
                          <span className="mt-1 block text-[13px] font-semibold leading-snug text-slate-900">{n.title}</span>
                          <span className="mt-1 line-clamp-3 block text-xs leading-relaxed text-slate-600">{n.body}</span>
                          {n.incidentId ? <span className="mt-1.5 inline-block text-[11px] font-semibold text-sky-700">Open incident →</span> : null}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-500">No SMS, email, voice call or real agency dispatch is sent in this build.</div>
                </div>
              ) : null}

              {floatOpen === 'profile' ? (
                <div className="absolute right-3 top-[56px] z-50 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:right-6 lg:right-8 animate-slide-up">
                  <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-4">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700 text-sm font-bold text-white">{initials(user.name)}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">{user.name}</p>
                      <p className="truncate text-xs text-slate-500">{user.email}</p>
                    </div>
                  </div>
                  <div className="space-y-1 px-3 py-3">
                    <div className="flex items-center gap-2 rounded-lg px-2 py-2 text-xs text-slate-600"><UserRound className="h-4 w-4 text-slate-400" />{roleLabel}{user.city ? ` · ${user.city}` : ''}</div>
                    <Link to={home} onClick={() => setFloatOpen(null)} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><ShieldCheck className="h-4 w-4 text-slate-400" />My dashboard</Link>
                    {typeof Notification !== 'undefined' && permission !== 'granted' ? (
                      <button type="button" onClick={askBrowserNotifications} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"><BellRing className="h-4 w-4 text-slate-400" />{permission === 'denied' ? 'Browser notifications blocked' : 'Enable browser notifications'}</button>
                    ) : null}
                    <button type="button" onClick={handleLogout} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-red-600 hover:bg-red-50"><LogOut className="h-4 w-4" />Sign out</button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="relative flex-1">
          <div className="mx-auto w-full max-w-[1520px] px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
            <Outlet />
          </div>
        </main>

        <footer className="border-t border-white/[0.06] px-4 py-4 text-center text-[11px] text-slate-500 sm:px-6 lg:px-8">
          Sentinel AI · Detect Early. Alert Smartly. Protect Lives. · Demo / simulation environment — rule-based detection, test notifications only.
        </footer>
      </div>
    </div>
  );
}

function ErrorBoxSmall({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
      <p>{message}</p>
      <button type="button" onClick={onRetry} className="mt-2 font-semibold underline">Try again</button>
    </div>
  );
}

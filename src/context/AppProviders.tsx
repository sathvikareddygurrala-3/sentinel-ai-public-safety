import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { api, clearStoredAuth, errorMessage, getStoredToken, setStoredAuth, updateStoredUser } from '../lib/api';
import type { NotificationItem, RealtimeEvent, User } from '../lib/types';

/* ------------------------------------------------------------------ */
/* AUTH                                                                */
/* ------------------------------------------------------------------ */

interface AuthContextValue {
  user: User | null;
  token: string | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (data: { name: string; email: string; password: string; phone?: string; city?: string }) => Promise<User>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredUser(): User | null {
  try {
    const raw = localStorage.getItem('sentinel_user');
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(readStoredUser);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const existing = getStoredToken();
    if (!existing) {
      setReady(true);
      return;
    }
    api.get<{ user: User }>('/auth/me')
      .then((res) => {
        if (cancelled) return;
        setUser(res.user);
        updateStoredUser(res.user);
      })
      .catch(() => {
        if (cancelled) return;
        clearStoredAuth();
        setUser(null);
        setToken(null);
      })
      .finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      clearStoredAuth();
      setUser(null);
      setToken(null);
    };
    window.addEventListener('sentinel:unauthorized', onUnauthorized);
    return () => window.removeEventListener('sentinel:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<{ token: string; user: User }>('/auth/login', { email, password });
    setStoredAuth(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (data: { name: string; email: string; password: string; phone?: string; city?: string }) => {
    const res = await api.post<{ token: string; user: User }>('/auth/register', data);
    setStoredAuth(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    clearStoredAuth();
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, token, ready, login, register, logout }), [user, token, ready, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/* ------------------------------------------------------------------ */
/* TOASTS                                                              */
/* ------------------------------------------------------------------ */

type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface ToastItem { id: number; kind: ToastKind; title: string; message?: string }
interface ToastContextValue { toast: (t: { kind?: ToastKind; title: string; message?: string }) => void }

const ToastContext = createContext<ToastContextValue | null>(null);

const TOAST_STYLE: Record<ToastKind, { border: string; icon: ReactNode; bg: string }> = {
  success: { border: 'border-l-emerald-400', icon: <CheckCircle2 className="h-5 w-5 text-emerald-400" />, bg: 'bg-emerald-500/10' },
  error: { border: 'border-l-red-500', icon: <XCircle className="h-5 w-5 text-red-400" />, bg: 'bg-red-500/15' },
  info: { border: 'border-l-sky-400', icon: <Info className="h-5 w-5 text-sky-400" />, bg: 'bg-sky-500/10' },
  warning: { border: 'border-l-amber-400', icon: <AlertTriangle className="h-5 w-5 text-amber-400" />, bg: 'bg-amber-500/10' },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  const toast = useCallback((t: { kind?: ToastKind; title: string; message?: string }) => {
    counter.current += 1;
    const id = counter.current;
    setToasts((prev) => [...prev.slice(-4), { id, kind: t.kind || 'info', title: t.title, message: t.message }]);
    window.setTimeout(() => dismiss(id), 5500);
  }, [dismiss]);

  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[300] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2" aria-live="polite">
        {toasts.slice(-4).map((t) => {
          const st = TOAST_STYLE[t.kind];
          return (
            <div key={t.id} className={`pointer-events-auto flex items-start gap-3 rounded-xl border border-white/10 ${st.border} border-l-4 ${st.bg} bg-navy-900/95 p-3.5 text-white shadow-2xl backdrop-blur animate-slide-up`}>
              <div className="mt-0.5 shrink-0">{st.icon}</div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-snug">{t.title}</p>
                {t.message ? <p className="mt-1 text-xs leading-relaxed text-slate-300">{t.message}</p> : null}
              </div>
              <button type="button" onClick={() => dismiss(t.id)} className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-white/10 hover:text-white" aria-label="Dismiss notification">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

/* ------------------------------------------------------------------ */
/* REALTIME                                                            */
/* ------------------------------------------------------------------ */

interface RealtimeContextValue {
  connected: boolean;
  lastEvent: RealtimeEvent | null;
}

const RealtimeContext = createContext<RealtimeContextValue>({ connected: false, lastEvent: null });

function showBrowserNotification(title: string, body: string, tag?: string) {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      // Browser notifications only. No sound, microphone or camera access is requested here.
      new Notification(title, { body, tag });
    }
  } catch {
    // Some browsers block page-level notifications; the in-app toast still works.
  }
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth();
  const { toast } = useToast();
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<RealtimeEvent | null>(null);
  const seqRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!token || !user) {
      setConnected(false);
      return;
    }
    let cancelled = false;
    let retryTimer: number | undefined;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${proto}://${window.location.host}/ws?token=${encodeURIComponent(token)}`);
      } catch {
        retryTimer = window.setTimeout(connect, 4000);
        return;
      }
      wsRef.current = ws;
      ws.onopen = () => { if (!cancelled) setConnected(true); };
      ws.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        retryTimer = window.setTimeout(connect, 3500);
      };
      ws.onerror = () => { try { ws.close(); } catch { /* noop */ } };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as { type: string; data: any; ts: string };
          if (msg.type === 'connected') return;
          seqRef.current += 1;
          const evt: RealtimeEvent = { type: msg.type, data: msg.data, ts: msg.ts || new Date().toISOString(), seq: seqRef.current };
          setLastEvent(evt);
          handleEvent(evt, user.id);
        } catch {
          // Ignore malformed realtime messages.
        }
      };
    };

    const handleEvent = (evt: RealtimeEvent, userId: string) => {
      if (evt.type === 'notification:new') {
        const n = evt.data?.notification as NotificationItem | undefined;
        if (!n) return;
        const isExternal = !n.userId && n.recipientRole === 'external_test';
        if (isExternal && user.role !== 'admin') return;
        toast({ kind: n.priority === 'critical' ? 'warning' : 'info', title: n.title, message: n.body.length > 170 ? `${n.body.slice(0, 170)}…` : n.body });
        showBrowserNotification(n.title, n.body, n.id);
        return;
      }
      if (evt.type === 'incident:new') {
        const inc = evt.data?.incident;
        if (!inc) return;
        const ownTriggered = inc.ownerId === userId || inc.createdBy === userId;
        if (ownTriggered && inc.subtype && ['sos', 'silent_sos'].includes(inc.subtype)) return; // The SOS panel shows its own confirmation.
        const title = `New ${inc.riskLevel} incident · ${inc.code}`;
        const message = `${inc.title}${inc.locationLabel ? ` — ${inc.locationLabel}` : ''}`;
        toast({ kind: inc.riskLevel === 'critical' ? 'warning' : 'info', title, message });
        showBrowserNotification(title, message, inc.id);
        return;
      }
      if (evt.type === 'incident:update' && evt.data?.correlated) {
        const inc = evt.data.incident;
        if (!inc) return;
        toast({ kind: 'info', title: `Signal correlated to ${inc.code}`, message: `${inc.sourceCount} source${inc.sourceCount === 1 ? '' : 's'} now support this incident. Combined risk ${inc.riskScore}/100.` });
        return;
      }
      if (evt.type === 'community:new') {
        toast({ kind: 'info', title: 'New community hazard report', message: evt.data?.report?.description?.slice(0, 140) || 'A citizen reported a public hazard.' });
      }
    };

    connect();
    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      setConnected(false);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        try { ws.close(); } catch { /* noop */ }
      }
    };
  }, [token, user, toast]);

  const value = useMemo(() => ({ connected, lastEvent }), [connected, lastEvent]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime() {
  return useContext(RealtimeContext);
}

/** Fetch JSON with a friendly error string. Used for one-off UI data loads. */
export async function safeGet<T>(path: string): Promise<{ data: T | null; error: string | null }> {
  try {
    return { data: await api.get<T>(path), error: null };
  } catch (err) {
    return { data: null, error: errorMessage(err) };
  }
}

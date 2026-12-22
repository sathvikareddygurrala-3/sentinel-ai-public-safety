import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, LockKeyhole, Mail, MapPin, Phone, ShieldCheck, Siren, Sparkles, UserRound,
} from 'lucide-react';
import { useAuth, useToast } from '../context/AppProviders';
import { errorMessage } from '../lib/api';
import { DEMO_ACCOUNTS, ROLE_HOME, ROLE_LABELS } from '../lib/constants';
import { cn, Spinner } from '../components/ui';

export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const isLogin = mode === 'login';
  const { user, login, register } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (user && !loading && !demoLoading) {
    return <Navigate to={ROLE_HOME[user.role] || '/app'} replace />;
  }

  const goAfterAuth = (targetUser: { role: string }) => {
    const destination = from && from.startsWith('/') && !from.startsWith('/login') && !from.startsWith('/register') ? from : ROLE_HOME[targetUser.role] || '/app';
    navigate(destination, { replace: true });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isLogin && name.trim().length < 2) { setError('Enter your full name (at least 2 characters).'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter a valid email address.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    setLoading(true);
    try {
      if (isLogin) {
        const u = await login(email.trim(), password);
        toast({ kind: 'success', title: `Welcome back, ${u.name.split(' ')[0]}`, message: `Signed in as ${ROLE_LABELS[u.role]}.` });
        goAfterAuth(u);
      } else {
        const u = await register({ name: name.trim(), email: email.trim(), password, phone: phone.trim() || undefined, city: city.trim() || undefined });
        toast({ kind: 'success', title: 'Citizen account created', message: 'You can now send SOS alerts, reports and media.' });
        goAfterAuth(u);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const demoLogin = async (account: typeof DEMO_ACCOUNTS[number]) => {
    setError(null);
    setDemoLoading(account.role);
    try {
      const u = await login(account.email, account.password);
      toast({ kind: 'success', title: `Signed in as ${account.label}`, message: `${u.name} · demo account` });
      navigate(ROLE_HOME[u.role] || '/app', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDemoLoading(null);
    }
  };

  const busy = loading || demoLoading !== null;

  return (
    <div className="min-h-screen bg-[#040a15] text-slate-100 lg:grid lg:grid-cols-[1.02fr_1fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden border-r border-white/[0.07] bg-[#061120] lg:flex lg:flex-col lg:justify-between lg:p-10 xl:p-14">
        <div className="hero-grid pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -left-24 top-1/3 h-96 w-96 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -right-20 bottom-10 h-80 w-80 rounded-full bg-red-500/10 blur-3xl" />
        <Link to="/" className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-red-500 to-orange-500 shadow-lg shadow-red-950/40"><ShieldCheck className="h-5 w-5 text-white" /></span>
          <span>
            <span className="block text-base font-extrabold tracking-[0.13em] text-white">SENTINEL<span className="text-red-400"> AI</span></span>
            <span className="block text-[9px] font-semibold uppercase tracking-[0.22em] text-slate-500">Public Safety Grid</span>
          </span>
        </Link>

        <div className="relative max-w-lg">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky-300">AI-powered multimodal public safety</p>
          <h1 className="mt-4 text-4xl font-extrabold leading-[1.08] tracking-tight xl:text-5xl">
            <span className="block text-white">Detect Early.</span>
            <span className="block text-white">Alert Smartly.</span>
            <span className="text-gradient block">Protect Lives.</span>
          </h1>
          <p className="mt-5 text-sm leading-relaxed text-slate-400">One operations centre for citizen SOS, audio, video, text, location and IoT sensor signals — with a human in control of every escalation.</p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            {[
              { icon: Siren, title: 'Smart SOS', text: 'Cancel window and silent mode' },
              { icon: Sparkles, title: 'Signal fusion', text: 'Several weak signals, one incident' },
              { icon: MapPin, title: 'Live map', text: 'Incidents and nearby facilities' },
              { icon: LockKeyhole, title: 'Safe by design', text: 'Consent-based, role-protected' },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.035] p-3.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300"><Icon className="h-4 w-4" /></span>
                  <span><span className="block text-sm font-semibold text-white">{f.title}</span><span className="mt-0.5 block text-xs text-slate-400">{f.text}</span></span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs leading-relaxed text-slate-400">
          <p className="font-semibold text-slate-200">Demonstration environment</p>
          <p className="mt-1">Detection uses explainable rule-based fallbacks. Notifications are simulated test records. No real agency, public emergency number or emergency service is contacted.</p>
        </div>
      </aside>

      {/* Form panel */}
      <main className="relative flex min-h-screen flex-col">
        <div className="flex items-center justify-between gap-3 px-5 py-5 sm:px-8 lg:px-10">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-medium text-slate-400 transition hover:text-white"><ArrowLeft className="h-4 w-4" />Back to home</Link>
          <Link to="/" className="flex items-center gap-2 lg:hidden"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-red-500 to-orange-500"><ShieldCheck className="h-4 w-4 text-white" /></span><span className="text-sm font-extrabold tracking-[0.1em] text-white">SENTINEL<span className="text-red-400"> AI</span></span></Link>
        </div>

        <div className="flex flex-1 items-center justify-center px-4 pb-12 sm:px-8">
          <div className="w-full max-w-[460px]">
            <div className="rounded-2xl border border-white/[0.08] bg-white p-6 text-slate-900 shadow-2xl shadow-black/40 sm:p-8">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-red-700 ring-1 ring-inset ring-red-100">{isLogin ? 'Secure access' : 'Citizen registration'}</span>
              <h2 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">{isLogin ? 'Sign in to Sentinel AI' : 'Create your citizen account'}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{isLogin ? 'Use a demo account or your own registered email and password.' : 'Citizen accounts can send SOS alerts, reports and media. Responder accounts are managed by an administrator.'}</p>

              {error ? <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium leading-relaxed text-red-700" role="alert">{error}</div> : null}

              <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
                {!isLogin ? (
                  <div>
                    <label htmlFor="auth-name" className="label !text-slate-600">Full name</label>
                    <div className="relative">
                      <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input id="auth-name" name="name" type="text" autoComplete="name" className="input !pl-10" placeholder="e.g. Ananya Rao" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
                    </div>
                  </div>
                ) : null}

                <div>
                  <label htmlFor="auth-email" className="label !text-slate-600">Email address</label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input id="auth-email" name="email" type="email" autoComplete="email" className="input !pl-10" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={160} />
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-password" className="label !text-slate-600">Password</label>
                  <div className="relative">
                    <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input id="auth-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={isLogin ? 'current-password' : 'new-password'} className="input !px-10" placeholder={isLogin ? 'Enter your password' : 'At least 8 characters, with a letter and a number'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} maxLength={128} />
                    <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                  </div>
                  {!isLogin ? <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">Use at least 8 characters, including one letter and one number.</p> : null}
                </div>

                {!isLogin ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="auth-phone" className="label !text-slate-600">Phone <span className="font-normal normal-case text-slate-400">(optional)</span></label>
                      <div className="relative">
                        <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input id="auth-phone" name="phone" type="tel" autoComplete="tel" className="input !pl-10" placeholder="+91…" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="auth-city" className="label !text-slate-600">City <span className="font-normal normal-case text-slate-400">(optional)</span></label>
                      <div className="relative">
                        <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input id="auth-city" name="city" type="text" autoComplete="address-level2" className="input !pl-10" placeholder="Hyderabad" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} />
                      </div>
                    </div>
                  </div>
                ) : null}

                <button type="submit" disabled={busy} className="btn btn-primary btn-lg w-full">
                  {loading ? <Spinner className="h-4 w-4" /> : null}
                  {loading ? (isLogin ? 'Signing in…' : 'Creating account…') : (isLogin ? 'Sign in securely' : 'Create citizen account')}
                  {!loading ? <ArrowRight className="h-4 w-4" /> : null}
                </button>
              </form>

              <p className="mt-5 text-center text-sm text-slate-500">
                {isLogin ? 'New to Sentinel AI? ' : 'Already registered? '}
                <Link to={isLogin ? '/register' : '/login'} className="link">{isLogin ? 'Create a citizen account' : 'Sign in instead'}</Link>
              </p>
            </div>

            {isLogin ? (
              <div className="mt-5 rounded-2xl border border-white/[0.08] bg-white/[0.035] p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-white">Demo accounts</p>
                    <p className="mt-0.5 text-xs text-slate-400">Select a role to sign in instantly.</p>
                  </div>
                  <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-300">Preloaded</span>
                </div>
                <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                  {DEMO_ACCOUNTS.map((a) => (
                    <button key={a.role} type="button" onClick={() => demoLogin(a)} disabled={busy} className="group flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-left transition hover:border-red-400/30 hover:bg-white/[0.07] disabled:opacity-50">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-slate-700 to-slate-800 text-slate-200 transition group-hover:from-red-500 group-hover:to-orange-500 group-hover:text-white">
                        {demoLoading === a.role ? <Spinner className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-white">{a.label}</span>
                        <span className="block truncate text-[10px] text-slate-400">{a.email} · {a.password}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />Demo data resets with <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[10px] text-slate-300">npm run seed</code>. Passwords are hashed in the local database.</p>
              </div>
            ) : (
              <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-slate-500"><LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />Your password is stored as a one-way hash. Location and media are shared only when you choose to submit them.</p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

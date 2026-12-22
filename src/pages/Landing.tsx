import { Link } from 'react-router-dom';
import {
  Activity, ArrowRight, AudioLines, BrainCircuit, CarFront, CheckCircle2, ClipboardCheck, Cpu, Eye, Flame, GitMerge,
  HeartPulse, Layers, LockKeyhole, MapPin, Mic, RadioTower, ScanSearch, ShieldCheck, Siren, Sparkles, TriangleAlert, Users,
  Video, Wifi, Workflow, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../context/AppProviders';
import { ROLE_HOME } from '../lib/constants';
import { SourceChip } from '../components/ui';

const FEATURES: { icon: LucideIcon; title: string; text: string; tag: string; tone: string }[] = [
  { icon: Mic, title: 'Audio analysis', text: 'Uploads and permitted live samples are screened for screaming, aggressive shouting, glass breaking, collision sounds and explosion-like patterns.', tag: 'Audio', tone: 'from-violet-500 to-fuchsia-600' },
  { icon: Video, title: 'Video & image analysis', text: 'Uploads and a clearly labelled simulated CCTV wall flag fights, accidents, falls, smoke, crowd surges and suspicious activity.', tag: 'Vision', tone: 'from-sky-500 to-blue-700' },
  { icon: AudioLines, title: 'Emergency text analysis', text: 'Citizen messages are classified into accident, violence, medical, fire, suspicious or other emergencies, with urgency and location hints.', tag: 'Text', tone: 'from-cyan-500 to-teal-600' },
  { icon: MapPin, title: 'Location intelligence', text: 'Consent-based browser location, manual pin selection, OpenStreetMap facilities and nearby emergency service distances.', tag: 'Geo', tone: 'from-emerald-500 to-green-700' },
  { icon: RadioTower, title: 'ESP32 IoT sensors', text: 'HTTP and optional MQTT ingestion for impact, vibration, smoke, gas and panic inputs, with a realistic simulator when hardware is absent.', tag: 'IoT', tone: 'from-orange-500 to-red-600' },
  { icon: GitMerge, title: 'Correlation engine', text: 'Separate signals from the same place and time are merged into one incident with explainable, weighted risk scoring.', tag: 'Fusion', tone: 'from-red-500 to-rose-700' },
];

const STEPS = [
  { icon: ScanSearch, title: 'Detect', text: 'Audio, video, text, location and sensor modules produce independent signals with their own confidence scores.' },
  { icon: BrainCircuit, title: 'Correlate', text: 'Nearby signals inside the time window merge into one incident. Remaining uncertainty is combined, not hidden.' },
  { icon: ClipboardCheck, title: 'Verify', text: 'A human reviewer confirms, rejects or marks the incident as a false alarm. AI never escalates on its own.' },
  { icon: Siren, title: 'Alert & respond', text: 'Verified incidents create simulated test notifications for responders, with acknowledgement and resolution timers.' },
];

const ROLES = [
  { icon: Siren, title: 'Citizens', points: ['One-tap SOS with a cancellation window', 'Silent SOS with trusted contacts', 'Upload audio, video and text reports', 'Track alert status and response updates'], tone: 'from-rose-500 to-red-600' },
  { icon: ShieldCheck, title: 'Police officers', points: ['Assigned and nearby incidents', 'Live map and verified evidence', 'Update response status', 'Record action taken and feedback'], tone: 'from-blue-500 to-indigo-700' },
  { icon: HeartPulse, title: 'Response teams', points: ['Accident, medical and fire queues', 'Priority based on combined risk', 'Start response and resolve with notes', 'Response-time timers for every stage'], tone: 'from-emerald-500 to-teal-700' },
  { icon: Layers, title: 'Administrators', points: ['Monitor every incident and sensor', 'Manage users, roles and contacts', 'Tune correlation and alert rules', 'Analytics, heatmaps and audit logs'], tone: 'from-amber-500 to-orange-600' },
];

const SCENARIOS = [
  'Road accident', 'Possible physical fight', 'Fire detection', 'Medical SOS', 'Crowd panic', 'Gas leakage', 'Silent SOS', 'Multi-signal correlation',
];

const HERO_FEED = [
  { icon: CarFront, color: 'bg-orange-500', title: 'Road collision near flyover', meta: 'Sector 12 · 2 sources', risk: 'Critical', riskClass: 'chip-red', sources: ['sensor', 'video'], time: '2m' },
  { icon: Users, color: 'bg-violet-500', title: 'Possible crowd surge', meta: 'City Center Plaza · awaiting review', risk: 'High', riskClass: 'chip-orange', sources: ['video'], time: '8m' },
  { icon: Flame, color: 'bg-red-600', title: 'Smoke threshold crossed', meta: 'City Market Building · 470 ppm', risk: 'High', riskClass: 'chip-orange', sources: ['sensor'], time: '12m' },
  { icon: HeartPulse, color: 'bg-sky-500', title: 'Medical emergency — SOS', meta: 'Metro station · verified', risk: 'Critical', riskClass: 'chip-red', sources: ['sos', 'text'], time: '16m' },
];

export default function Landing() {
  const { user } = useAuth();
  const home = user ? ROLE_HOME[user.role] || '/app' : '/login';

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#040a15] text-slate-100">
      {/* Top navigation */}
      <header className="sticky top-0 z-50 border-b border-white/[0.07] bg-[#040a15]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-red-500 to-orange-500 shadow-lg shadow-red-950/40"><ShieldCheck className="h-5 w-5 text-white" /></span>
            <span>
              <span className="block text-[15px] font-extrabold tracking-[0.13em] text-white">SENTINEL<span className="text-red-400"> AI</span></span>
              <span className="block text-[9px] font-semibold uppercase tracking-[0.22em] text-slate-500">Public Safety Grid</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-400 md:flex" aria-label="Landing navigation">
            <a href="#features" className="transition hover:text-white">Platform</a>
            <a href="#how" className="transition hover:text-white">How it works</a>
            <a href="#roles" className="transition hover:text-white">Roles</a>
            <a href="#scenarios" className="transition hover:text-white">Demo scenarios</a>
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <Link to={home} className="btn btn-primary btn-sm sm:px-4 sm:py-2.5"><ShieldCheck className="h-4 w-4" />Open dashboard</Link>
            ) : (
              <>
                <Link to="/login" className="btn btn-dark btn-sm sm:px-4 sm:py-2.5">Sign in</Link>
                <Link to="/register" className="btn btn-primary btn-sm sm:px-4 sm:py-2.5">Get started<ArrowRight className="h-3.5 w-3.5" /></Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="hero-grid pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -right-40 top-0 h-[520px] w-[520px] rounded-full bg-sky-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -left-40 top-40 h-[420px] w-[420px] rounded-full bg-red-500/10 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 pb-20 pt-14 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:px-8 lg:pb-28 lg:pt-20">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-red-400/25 bg-red-500/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-red-200">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" /></span>
              Multimodal public safety platform
            </div>
            <h1 className="mt-6 text-4xl font-extrabold leading-[1.06] tracking-tight sm:text-5xl lg:text-[62px]">
              <span className="block text-white">Detect Early.</span>
              <span className="block text-white">Alert Smartly.</span>
              <span className="text-gradient block">Protect Lives.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Sentinel AI brings audio, video, text, location and IoT sensor signals into one emergency operations centre. It correlates weak signals into one clear incident, explains the risk and keeps a human in control of every escalation.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to={home} className="btn btn-primary btn-lg shadow-lg shadow-red-950/40">{user ? 'Open operations dashboard' : 'Launch the live demo'}<ArrowRight className="h-4 w-4" /></Link>
              {!user ? <Link to="/register" className="btn btn-dark btn-lg">Create a citizen account</Link> : null}
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />No paid API required</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />Human verification built in</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />Simulated test notifications only</span>
            </div>
          </div>

          {/* Operations preview */}
          <div className="relative">
            <div className="absolute -inset-4 rounded-[32px] bg-gradient-to-br from-red-500/20 via-sky-500/10 to-transparent blur-2xl" />
            <div className="relative overflow-hidden rounded-[26px] border border-white/10 bg-[#081629]/95 p-4 shadow-2xl shadow-black/50 sm:p-5">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-500/15 text-red-400"><Activity className="h-4 w-4" /></span>
                  <div>
                    <p className="text-sm font-bold text-white">Emergency Operations Centre</p>
                    <p className="text-[11px] text-slate-500">Live monitoring preview · simulated data</p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />Live</span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2.5">
                {[{ label: 'Active', value: '6', tone: 'text-white' }, { label: 'Critical', value: '2', tone: 'text-red-400' }, { label: 'Pending review', value: '3', tone: 'text-amber-300' }].map((s) => (
                  <div key={s.label} className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{s.label}</p>
                    <p className={`mt-1 text-2xl font-bold tabular-nums ${s.tone}`}>{s.value}</p>
                  </div>
                ))}
              </div>

              <div className="mt-3 space-y-2.5">
                {HERO_FEED.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="rounded-xl border border-white/[0.07] bg-white/[0.035] p-3.5 transition hover:bg-white/[0.055]">
                      <div className="flex items-start gap-3">
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white ${item.color}`}><Icon className="h-4 w-4" /></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-[13px] font-semibold text-white">{item.title}</p>
                            <span className="shrink-0 text-[10px] text-slate-500">{item.time}</span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">{item.meta}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className={`chip ${item.riskClass} !px-2 !py-0.5 !text-[10px]`}><span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />{item.risk}</span>
                            {item.sources.map((s) => <SourceChip key={s} source={s} className="!px-2 !py-0.5 !text-[10px]" />)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-400/15 bg-red-500/[0.07] px-3.5 py-3">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-red-500/20">
                    <span className="absolute inset-0 rounded-full bg-red-500/30 animate-pulse-ring" />
                    <GitMerge className="h-4 w-4 text-red-300" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-white">3 signals → 1 incident</p>
                    <p className="text-[10px] text-slate-400">Audio + video + impact sensor correlated</p>
                  </div>
                </div>
                <span className="rounded-md bg-white/[0.07] px-2 py-1 font-mono text-[10px] font-semibold text-slate-300">Risk 96 / 100</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="relative border-y border-white/[0.07] bg-white/[0.02]">
        <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-y divide-white/[0.07] px-4 sm:px-6 md:grid-cols-4 md:divide-y-0 lg:px-8">
          {[
            { value: '5', label: 'Independent detection modules' },
            { value: '4', label: 'Role-based access levels' },
            { value: '8', label: 'One-click demo scenarios' },
            { value: '100%', label: 'Free and open-source stack' },
          ].map((s) => (
            <div key={s.label} className="px-4 py-6 text-center sm:py-7">
              <p className="text-3xl font-extrabold tracking-tight text-white">{s.value}</p>
              <p className="mt-1 text-xs font-medium text-slate-400">{s.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="relative mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky-300">One platform, five senses</p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">More than a single alert. A complete safety workflow.</h2>
          <p className="mt-4 text-base leading-relaxed text-slate-400">Each module produces a separate signal with its own confidence. The correlation engine then decides whether the signals describe one incident.</p>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03] p-6 transition hover:-translate-y-1 hover:border-white/15 hover:bg-white/[0.055]">
                <div className="flex items-start justify-between">
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${f.tone} text-white shadow-lg`}><Icon className="h-5 w-5" /></span>
                  <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{f.tag}</span>
                </div>
                <h3 className="mt-5 text-lg font-bold text-white">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{f.text}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-6 overflow-hidden rounded-2xl border border-red-400/15 bg-gradient-to-r from-red-500/[0.10] via-orange-500/[0.05] to-transparent p-6 sm:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-orange-300"><Sparkles className="h-3.5 w-3.5" />Unique core feature</div>
              <h3 className="mt-2 text-2xl font-bold text-white">Multimodal emergency correlation engine</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">A camera suggests a collision. Audio picks up a loud impact. An accelerometer records a sudden shock. Instead of four noisy alerts, Sentinel AI creates one incident, keeps each model confidence separate and shows the combined weighted risk with plain-language rules.</p>
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-2.5 text-xs sm:grid-cols-4 lg:grid-cols-2">
              {['Audio 0.80', 'Video 0.85', 'Sensor 0.90', 'Text 0.70'].map((s) => (
                <span key={s} className="rounded-lg border border-white/10 bg-navy-950/60 px-3 py-2 font-mono text-[11px] font-semibold text-slate-300">{s}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-20 border-y border-white/[0.07] bg-white/[0.02] py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky-300">From signal to safety</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">How Sentinel AI works</h2>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              return (
                <div key={s.title} className="relative rounded-2xl border border-white/[0.08] bg-[#081629]/80 p-6">
                  <div className="flex items-center justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300"><Icon className="h-5 w-5" /></span>
                    <span className="text-4xl font-extrabold tabular-nums text-white/[0.08]">0{i + 1}</span>
                  </div>
                  <h3 className="mt-5 text-base font-bold text-white">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{s.text}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Roles */}
      <section id="roles" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky-300">Built for every responder</p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">Four roles. One shared picture.</h2>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {ROLES.map((r) => {
            const Icon = r.icon;
            return (
              <div key={r.title} className="flex flex-col rounded-2xl border border-white/[0.08] bg-white/[0.03] p-6">
                <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${r.tone} text-white`}><Icon className="h-5 w-5" /></span>
                <h3 className="mt-4 text-lg font-bold text-white">{r.title}</h3>
                <ul className="mt-4 space-y-2.5">
                  {r.points.map((p) => <li key={p} className="flex items-start gap-2 text-[13px] leading-relaxed text-slate-400"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />{p}</li>)}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* Scenarios + safety */}
      <section id="scenarios" className="scroll-mt-20 border-y border-white/[0.07] bg-white/[0.02] py-20">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky-300">Demonstration environment</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-white">Eight demo scenarios, ready to run.</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">Every scenario creates clearly labelled simulated data. Run one or run all from the Demo Scenarios page after signing in with a responder or administrator account.</p>
            <div className="mt-6 flex flex-wrap gap-2">
              {SCENARIOS.map((s, i) => <span key={s} className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-slate-300"><span className="mr-1.5 text-slate-500">0{i + 1}</span>{s}</span>)}
            </div>
            <Link to={user ? (['admin', 'police', 'responder'].includes(user.role) ? '/demo' : home) : '/login'} className="btn btn-primary mt-7">{user && ['admin', 'police', 'responder'].includes(user.role) ? 'Open demo scenarios' : 'Sign in to run the demo'}<ArrowRight className="h-4 w-4" /></Link>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-[#081629]/80 p-6 sm:p-8">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-300"><LockKeyhole className="h-3.5 w-3.5" />Safety and privacy by design</div>
            <h3 className="mt-3 text-xl font-bold text-white">A human decides. Every time.</h3>
            <ul className="mt-5 space-y-3.5">
              {[
                ['No automatic emergency calls', 'The platform never dials public emergency numbers or alerts real agencies on its own.'],
                ['Human verification first', 'Suspected AI incidents stay pending until a responder verifies them. False alarms are easy to record.'],
                ['Consent-based capture', 'Location, microphone and camera are used only after an explicit user action. Nothing records in the background.'],
                ['No facial recognition', 'The system does not identify people or label anyone as a suspect.'],
                ['Honest about the AI', 'The default build uses explainable rule-based fallbacks, not validated AI models. Results are labelled.'],
              ].map(([title, text]) => (
                <li key={title} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /></span>
                  <span><span className="block text-sm font-semibold text-white">{title}</span><span className="mt-0.5 block text-[13px] leading-relaxed text-slate-400">{text}</span></span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#0d2340] via-[#0a1a30] to-[#1f1118] px-6 py-12 text-center sm:px-12">
          <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-red-500/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-sky-500/15 blur-3xl" />
          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3.5 py-1.5 text-[11px] font-semibold text-slate-300"><Wifi className="h-3.5 w-3.5 text-sky-300" />Ready for your engineering demonstration</span>
            <h2 className="mx-auto mt-5 max-w-2xl text-3xl font-bold tracking-tight text-white sm:text-4xl">See how weak signals become one clear emergency.</h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-300">Sign in with a demo account and open the operations dashboard. No setup is needed.</p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link to={home} className="btn btn-primary btn-lg">{user ? 'Open dashboard' : 'Sign in to the demo'}<ArrowRight className="h-4 w-4" /></Link>
              <Link to="/register" className="btn btn-dark btn-lg">Register as a citizen</Link>
            </div>
            <p className="mt-5 text-xs text-slate-500">Demo credentials are shown on the sign-in page. All sample events are simulated.</p>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/[0.07] px-4 py-8 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex items-center gap-2.5 text-sm font-bold tracking-[0.12em] text-white"><ShieldCheck className="h-4 w-4 text-red-400" />SENTINEL AI</div>
          <p className="text-center text-xs text-slate-500">Detect Early. Alert Smartly. Protect Lives. · Engineering demonstration platform · Simulated notifications only.</p>
          <div className="flex items-center gap-4 text-xs text-slate-500"><a href="#features" className="hover:text-slate-300">Platform</a><Link to="/login" className="hover:text-slate-300">Sign in</Link></div>
        </div>
      </footer>
    </div>
  );
}

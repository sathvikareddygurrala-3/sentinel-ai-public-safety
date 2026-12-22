import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BellRing, ClipboardList, FileClock, MapPin, Plus, RefreshCw, Save, Settings2, ShieldCheck, Trash2, UserCog, Users,
} from 'lucide-react';
import { useAuth, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { AuditLog, Contact, RoleInfo, SystemConfig, User } from '../lib/types';
import { ROLE_LABELS, SERVICE_LABELS } from '../lib/constants';
import { ErrorAlert, LoadingBlock, Modal, Notice, PageHeader, SectionHeading, Spinner, Toggle, cn } from '../components/ui';
import { fmtDateTime, titleCase } from '../lib/utils';

type Tab = 'rules' | 'templates' | 'users' | 'contacts' | 'audit';

interface RuleForm {
  windowSeconds: string;
  distanceMeters: string;
  critical: string;
  high: string;
  medium: string;
  cancelWindowSeconds: string;
  audio: string;
  video: string;
  sensor: string;
  text: string;
  sos: string;
  nonEvidenceUploadDays: string;
  notificationDays: string;
  sensorReadingHours: string;
}

const emptyContact = { serviceType: 'police', name: '', phone: '', alternatePhone: '', address: '', city: '', lat: '', lng: '', verified: false, isTest: true };

export default function Settings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('rules');

  // Config
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [form, setForm] = useState<RuleForm | null>(null);
  const [templates, setTemplates] = useState<SystemConfig['templates'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingRules, setSavingRules] = useState(false);
  const [savingTemplates, setSavingTemplates] = useState(false);

  // Users / roles
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);

  // Contacts
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [contactOpen, setContactOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [contactForm, setContactForm] = useState({ ...emptyContact });
  const [contactBusy, setContactBusy] = useState(false);

  // Audit
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const applyConfig = (c: SystemConfig) => {
    setConfig(c);
    setForm({
      windowSeconds: String(c.correlation.windowSeconds),
      distanceMeters: String(c.correlation.distanceMeters),
      critical: String(c.risk.critical), high: String(c.risk.high), medium: String(c.risk.medium),
      cancelWindowSeconds: String(c.sos.cancelWindowSeconds),
      audio: String(c.weights.audio), video: String(c.weights.video), sensor: String(c.weights.sensor), text: String(c.weights.text), sos: String(c.weights.sos),
      nonEvidenceUploadDays: String(c.retention.nonEvidenceUploadDays),
      notificationDays: String(c.retention.notificationDays),
      sensorReadingHours: String(c.retention.sensorReadingHours),
    });
    setTemplates(JSON.parse(JSON.stringify(c.templates)));
  };

  const loadConfig = useCallback(async () => {
    try {
      applyConfig(await api.get<SystemConfig>('/config'));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const [u, r] = await Promise.all([api.get<{ users: User[] }>('/users'), api.get<RoleInfo[]>('/roles')]);
      setUsers(u.users);
      setRoles(r);
    } catch (err) {
      toast({ kind: 'error', title: 'Could not load users', message: errorMessage(err) });
    } finally {
      setUsersLoading(false);
    }
  }, [toast]);

  const loadContacts = useCallback(async () => {
    setContactsLoading(true);
    try {
      setContacts(await api.get<Contact[]>('/contacts'));
    } catch (err) {
      toast({ kind: 'error', title: 'Could not load contacts', message: errorMessage(err) });
    } finally {
      setContactsLoading(false);
    }
  }, [toast]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      setLogs(await api.get<AuditLog[]>('/audit-logs?limit=150'));
      setAuditError(null);
    } catch (err) {
      setAuditError(errorMessage(err));
    } finally {
      setAuditLoading(false);
    }
  }, []);

  useEffect(() => { loadConfig(); loadUsers(); loadContacts(); }, [loadConfig, loadUsers, loadContacts]);
  useEffect(() => { if (tab === 'audit') loadAudit(); }, [tab, loadAudit]);

  const saveRules = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const nums = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v)])) as Record<keyof RuleForm, number>;
    const bad = Object.entries(nums).find(([, v]) => !Number.isFinite(v));
    if (bad) { toast({ kind: 'warning', title: 'All rule values must be numbers', message: `Check the field: ${bad[0]}` }); return; }
    if (form) {
      if (nums.cancelWindowSeconds < 0 || nums.cancelWindowSeconds > 60) { toast({ kind: 'warning', title: 'SOS window must be 0–60 seconds' }); return; }
      for (const k of ['audio', 'video', 'sensor', 'text', 'sos'] as const) {
        if (nums[k] < 0.1 || nums[k] > 1) { toast({ kind: 'warning', title: `Weight ${k} must be between 0.1 and 1.0` }); return; }
      }
    }
    setSavingRules(true);
    try {
      const updated = await api.put<SystemConfig>('/config', {
        correlation: { windowSeconds: nums.windowSeconds, distanceMeters: nums.distanceMeters },
        risk: { critical: nums.critical, high: nums.high, medium: nums.medium },
        sos: { cancelWindowSeconds: nums.cancelWindowSeconds },
        weights: { audio: nums.audio, video: nums.video, sensor: nums.sensor, text: nums.text, sos: nums.sos },
        retention: { nonEvidenceUploadDays: nums.nonEvidenceUploadDays, notificationDays: nums.notificationDays, sensorReadingHours: nums.sensorReadingHours },
      });
      applyConfig(updated);
      toast({ kind: 'success', title: 'Alert rules saved', message: 'New correlation windows, risk thresholds and weights apply to new signals.' });
    } catch (err) {
      toast({ kind: 'error', title: 'Could not save rules', message: errorMessage(err) });
    } finally {
      setSavingRules(false);
    }
  };

  const saveTemplates = async (e: FormEvent) => {
    e.preventDefault();
    if (!templates) return;
    setSavingTemplates(true);
    try {
      const updated = await api.put<SystemConfig>('/config', { templates });
      applyConfig(updated);
      toast({ kind: 'success', title: 'Notification templates saved', message: 'Templates are used for future simulated test notifications.' });
    } catch (err) {
      toast({ kind: 'error', title: 'Could not save templates', message: errorMessage(err) });
    } finally {
      setSavingTemplates(false);
    }
  };

  const openAddContact = () => {
    setEditingContact(null);
    setContactForm({ ...emptyContact });
    setContactOpen(true);
  };

  const openEditContact = (c: Contact) => {
    setEditingContact(c);
    setContactForm({
      serviceType: c.serviceType, name: c.name, phone: c.phone, alternatePhone: c.alternatePhone || '', address: c.address || '', city: c.city || '',
      lat: c.lat !== null && c.lat !== undefined ? String(c.lat) : '', lng: c.lng !== null && c.lng !== undefined ? String(c.lng) : '', verified: c.verified, isTest: c.isTest,
    });
    setContactOpen(true);
  };

  const saveContact = async (e: FormEvent) => {
    e.preventDefault();
    if (contactForm.name.trim().length < 2) { toast({ kind: 'warning', title: 'Enter a contact name' }); return; }
    if (!/^[0-9+\-() ]{3,30}$/.test(contactForm.phone.trim())) { toast({ kind: 'warning', title: 'Enter a valid phone number' }); return; }
    const lat = contactForm.lat.trim() === '' ? null : Number(contactForm.lat);
    const lng = contactForm.lng.trim() === '' ? null : Number(contactForm.lng);
    if ((lat !== null && !Number.isFinite(lat)) || (lng !== null && !Number.isFinite(lng))) { toast({ kind: 'warning', title: 'Coordinates must be numbers' }); return; }
    setContactBusy(true);
    try {
      const body = {
        serviceType: contactForm.serviceType, name: contactForm.name.trim(), phone: contactForm.phone.trim(),
        alternatePhone: contactForm.alternatePhone.trim() || undefined, address: contactForm.address.trim() || undefined, city: contactForm.city.trim() || undefined,
        lat, lng, verified: contactForm.verified, isTest: contactForm.isTest,
      };
      if (editingContact) {
        await api.patch(`/contacts/${editingContact.id}`, body);
        toast({ kind: 'success', title: 'Emergency contact updated' });
      } else {
        await api.post('/contacts', body);
        toast({ kind: 'success', title: 'Emergency contact added' });
      }
      setContactOpen(false);
      await loadContacts();
    } catch (err) {
      toast({ kind: 'error', title: 'Could not save contact', message: errorMessage(err) });
    } finally {
      setContactBusy(false);
    }
  };

  const deleteContact = async (c: Contact) => {
    if (!window.confirm(`Remove ${c.name} from the emergency directory?`)) return;
    try {
      await api.del(`/contacts/${c.id}`);
      toast({ kind: 'success', title: 'Emergency contact removed' });
      await loadContacts();
    } catch (err) {
      toast({ kind: 'error', title: 'Could not remove contact', message: errorMessage(err) });
    }
  };

  const tabs: { key: Tab; label: string; icon: typeof Settings2 }[] = [
    { key: 'rules', label: 'Alert rules', icon: Settings2 },
    { key: 'templates', label: 'Templates', icon: BellRing },
    { key: 'users', label: 'Users & roles', icon: Users },
    { key: 'contacts', label: 'Emergency contacts', icon: MapPin },
    { key: 'audit', label: 'Audit log', icon: FileClock },
  ];

  const verifiedCount = useMemo(() => contacts.filter((c) => c.verified).length, [contacts]);

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Admin Settings"
        subtitle="Tune correlation and risk rules, manage notification templates, users, the emergency directory and review the audit trail."
        actions={<button type="button" onClick={() => { loadConfig(); loadUsers(); loadContacts(); if (tab === 'audit') loadAudit(); }} className="btn btn-dark btn-sm"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>}
      />

      <Notice tone="warning" className="mb-6 border-amber-400/20 bg-amber-500/10 text-amber-100">
        Safety invariant: this build never sends real SMS, email, voice calls or agency alerts. Messaging providers stay disabled and every dispatch is a simulated test record.
      </Notice>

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
          {/* RULES */}
          {tab === 'rules' ? (
            loading ? <LoadingBlock label="Loading configuration…" /> : error ? <ErrorAlert message={error} onRetry={loadConfig} /> : form ? (
              <form onSubmit={saveRules} className="space-y-7">
                <div>
                  <SectionHeading title="Correlation engine" subtitle="Signals inside this time window and distance are merged into one incident." />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label" htmlFor="cfg-window">Correlation window (seconds · 10–3600)</label>
                      <input id="cfg-window" type="number" min={10} max={3600} className="input" value={form.windowSeconds} onChange={(e) => setForm({ ...form, windowSeconds: e.target.value })} />
                    </div>
                    <div>
                      <label className="label" htmlFor="cfg-distance">Correlation distance (metres · 25–10000)</label>
                      <input id="cfg-distance" type="number" min={25} max={10000} className="input" value={form.distanceMeters} onChange={(e) => setForm({ ...form, distanceMeters: e.target.value })} />
                    </div>
                  </div>
                </div>

                <div>
                  <SectionHeading title="Combined risk thresholds" subtitle="Scores at or above each value fall into that band. Must satisfy critical > high > medium ≥ 10." />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="label" htmlFor="cfg-critical">Critical (≥)</label>
                      <input id="cfg-critical" type="number" min={10} max={100} className="input" value={form.critical} onChange={(e) => setForm({ ...form, critical: e.target.value })} />
                    </div>
                    <div>
                      <label className="label" htmlFor="cfg-high">High (≥)</label>
                      <input id="cfg-high" type="number" min={10} max={100} className="input" value={form.high} onChange={(e) => setForm({ ...form, high: e.target.value })} />
                    </div>
                    <div>
                      <label className="label" htmlFor="cfg-medium">Medium (≥)</label>
                      <input id="cfg-medium" type="number" min={10} max={100} className="input" value={form.medium} onChange={(e) => setForm({ ...form, medium: e.target.value })} />
                    </div>
                  </div>
                </div>

                <div>
                  <SectionHeading title="Source weights" subtitle="Each source keeps its own confidence. Weight controls how much it adds to combined risk (0.1–1.0)." />
                  <div className="grid gap-3 sm:grid-cols-5">
                    {(['audio', 'video', 'sensor', 'text', 'sos'] as const).map((k) => (
                      <div key={k}>
                        <label className="label" htmlFor={`cfg-w-${k}`}>{titleCase(k)}</label>
                        <input id={`cfg-w-${k}`} type="number" step="0.05" min="0.1" max="1" className="input" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <SectionHeading title="SOS and retention" subtitle="Cancellation window lets a citizen stop an accidental SOS before confirmation." />
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="label" htmlFor="cfg-sos">SOS cancel window (seconds · 0–60)</label>
                      <input id="cfg-sos" type="number" min={0} max={60} className="input" value={form.cancelWindowSeconds} onChange={(e) => setForm({ ...form, cancelWindowSeconds: e.target.value })} />
                    </div>
                    <div>
                      <label className="label" htmlFor="cfg-ret1">Non-evidence upload retention (days)</label>
                      <input id="cfg-ret1" type="number" min={1} max={365} className="input" value={form.nonEvidenceUploadDays} onChange={(e) => setForm({ ...form, nonEvidenceUploadDays: e.target.value })} />
                    </div>
                    <div>
                      <label className="label" htmlFor="cfg-ret2">Notification retention (days)</label>
                      <input id="cfg-ret2" type="number" min={1} max={730} className="input" value={form.notificationDays} onChange={(e) => setForm({ ...form, notificationDays: e.target.value })} />
                    </div>
                    <div>
                      <label className="label" htmlFor="cfg-ret3">Sensor reading retention (hours)</label>
                      <input id="cfg-ret3" type="number" min={1} max={720} className="input" value={form.sensorReadingHours} onChange={(e) => setForm({ ...form, sensorReadingHours: e.target.value })} />
                    </div>
                  </div>
                </div>

                {config ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Notification providers (read-only)</p>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{config.providers.note}</p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <span className="chip chip-indigo">Simulation only: on</span>
                      <span className="chip chip-green">In-app alerts: on</span>
                      <span className="chip chip-slate">SMS: off</span>
                      <span className="chip chip-slate">Email: off</span>
                      <span className="chip chip-slate">Messaging: off</span>
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center gap-3">
                  <button type="submit" disabled={savingRules} className="btn btn-primary">{savingRules ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Save alert rules</button>
                  <button type="button" className="btn btn-secondary" onClick={() => config && applyConfig(config)}>Reset changes</button>
                </div>
              </form>
            ) : null
          ) : null}

          {/* TEMPLATES */}
          {tab === 'templates' ? (
            loading ? <LoadingBlock label="Loading templates…" /> : error ? <ErrorAlert message={error} onRetry={loadConfig} /> : templates ? (
              <form onSubmit={saveTemplates} className="space-y-6">
                <Notice tone="info">
                  Placeholders: <span className="font-mono">{'{{code}}'}</span>, <span className="font-mono">{'{{title}}'}</span>, <span className="font-mono">{'{{location}}'}</span>, <span className="font-mono">{'{{category}}'}</span>, <span className="font-mono">{'{{risk}}'}</span>, <span className="font-mono">{'{{score}}'}</span>. Every template should keep the word TEST or SIMULATED so recipients know it is not a real dispatch.
                </Notice>
                {(Object.keys(templates) as (keyof SystemConfig['templates'])[]).map((key) => (
                  <div key={key} className="rounded-xl border border-slate-200 p-4">
                    <p className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800"><BellRing className="h-4 w-4 text-slate-400" />{SERVICE_LABELS[key] || titleCase(key)} template</p>
                    <div className="space-y-3">
                      <div>
                        <label className="label" htmlFor={`tpl-${key}-subject`}>Subject</label>
                        <input
                          id={`tpl-${key}-subject`} className="input"
                          value={templates[key].subject}
                          onChange={(e) => setTemplates({ ...templates, [key]: { ...templates[key], subject: e.target.value } })}
                        />
                      </div>
                      <div>
                        <label className="label" htmlFor={`tpl-${key}-body`}>Body</label>
                        <textarea
                          id={`tpl-${key}-body`} className="input min-h-[110px]"
                          value={templates[key].body}
                          onChange={(e) => setTemplates({ ...templates, [key]: { ...templates[key], body: e.target.value } })}
                        />
                      </div>
                    </div>
                  </div>
                ))}
                <div className="flex items-center gap-3">
                  <button type="submit" disabled={savingTemplates} className="btn btn-primary">{savingTemplates ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Save templates</button>
                  <button type="button" className="btn btn-secondary" onClick={() => config && applyConfig(config)}>Reset changes</button>
                </div>
              </form>
            ) : null
          ) : null}

          {/* USERS */}
          {tab === 'users' ? (
            <>
              <SectionHeading title="Users and roles" subtitle="Change roles or deactivate accounts. You cannot change your own role or deactivate yourself." action={<UserCog className="h-4 w-4 text-slate-400" />} />
              {usersLoading ? <LoadingBlock label="Loading users…" /> : (
                <div className="overflow-x-auto">
                  <table className="table-base !min-w-[760px]">
                    <thead>
                      <tr><th>User</th><th>Role</th><th>Phone / city</th><th>Active</th><th>Joined</th><th className="text-right">Action</th></tr>
                    </thead>
                    <tbody>
                      {users.map((u) => <UserRow key={u.id} user={u} roles={roles} isSelf={u.id === user?.id} onSaved={loadUsers} />)}
                    </tbody>
                  </table>
                </div>
              )}
              {roles.length > 0 ? (
                <div className="mt-6">
                  <SectionHeading title="Role permissions" subtitle="What each role can do in this system" />
                  <div className="grid gap-3 sm:grid-cols-2">
                    {roles.map((r) => (
                      <div key={r.key} className="rounded-xl border border-slate-200 p-4">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-sky-600" />
                          <p className="text-sm font-bold text-slate-900">{r.label}</p>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500">{r.description}</p>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {r.permissions.map((p) => <span key={p} className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">{p}</span>)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {/* CONTACTS */}
          {tab === 'contacts' ? (
            <>
              <SectionHeading
                title="Emergency service directory"
                subtitle={`${contacts.length} contacts · ${verifiedCount} verified. Simulated test contacts are labelled and never called automatically.`}
                action={<button type="button" onClick={openAddContact} className="btn btn-primary btn-sm"><Plus className="h-3.5 w-3.5" />Add contact</button>}
              />
              {contactsLoading ? <LoadingBlock label="Loading contacts…" /> : contacts.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">No emergency contacts configured yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-base !min-w-[820px]">
                    <thead>
                      <tr><th>Service</th><th>Name</th><th>Phone</th><th>City / address</th><th>Flags</th><th className="text-right">Actions</th></tr>
                    </thead>
                    <tbody>
                      {contacts.map((c) => (
                        <tr key={c.id}>
                          <td><span className="chip chip-blue">{SERVICE_LABELS[c.serviceType] || c.serviceType}</span></td>
                          <td className="font-semibold text-slate-900">{c.name}</td>
                          <td className="whitespace-nowrap">{c.phone}{c.alternatePhone ? <span className="block text-[11px] text-slate-400">{c.alternatePhone}</span> : null}</td>
                          <td className="max-w-[220px]"><span className="block truncate">{c.city || '—'}</span><span className="block truncate text-[11px] text-slate-400">{c.address || (c.lat !== null && c.lng !== null ? `${c.lat}, ${c.lng}` : 'No address')}</span></td>
                          <td>
                            <div className="flex flex-wrap gap-1.5">
                              {c.verified ? <span className="chip chip-green">Verified</span> : <span className="chip chip-slate">Unverified</span>}
                              {c.isTest ? <span className="chip chip-indigo">Test contact</span> : null}
                            </div>
                          </td>
                          <td>
                            <div className="flex justify-end gap-1.5">
                              <button type="button" onClick={() => openEditContact(c)} className="btn btn-secondary btn-sm">Edit</button>
                              <button type="button" onClick={() => deleteContact(c)} className="btn btn-danger btn-sm" aria-label={`Delete ${c.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}

          {/* AUDIT */}
          {tab === 'audit' ? (
            <>
              <SectionHeading title="Audit log" subtitle="Latest 150 actions recorded by the backend" action={<button type="button" onClick={loadAudit} className="btn btn-secondary btn-sm"><RefreshCw className="h-3.5 w-3.5" />Reload</button>} />
              {auditLoading ? <LoadingBlock label="Loading audit log…" /> : null}
              {!auditLoading && auditError ? <ErrorAlert message={auditError} onRetry={loadAudit} /> : null}
              {!auditLoading && !auditError && logs.length === 0 ? <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">No audit records yet.</p> : null}
              {!auditLoading && !auditError && logs.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="table-base !min-w-[820px]">
                    <thead>
                      <tr><th>Time</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr>
                    </thead>
                    <tbody>
                      {logs.map((l) => (
                        <tr key={l.id}>
                          <td className="whitespace-nowrap text-xs">{fmtDateTime(l.createdAt)}</td>
                          <td className="whitespace-nowrap font-medium text-slate-800">{l.userName}</td>
                          <td><span className="chip chip-slate font-mono !text-[10px]">{l.action}</span></td>
                          <td className="whitespace-nowrap text-xs text-slate-500">{l.entityType || '—'}{l.entityId ? <span className="block font-mono text-[10px] text-slate-400">{l.entityId}</span> : null}</td>
                          <td className="max-w-[340px]"><span className="block break-words font-mono text-[10px] leading-relaxed text-slate-500">{JSON.stringify(l.details).slice(0, 220)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      <Modal
        open={contactOpen}
        onClose={() => { if (!contactBusy) setContactOpen(false); }}
        title={editingContact ? 'Edit emergency contact' : 'Add emergency contact'}
        subtitle="Directory entries are used for suggestions and simulated test notifications."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-secondary" disabled={contactBusy} onClick={() => setContactOpen(false)}>Cancel</button>
            <button type="submit" form="contact-form" className="btn btn-primary" disabled={contactBusy}>{contactBusy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Save contact</button>
          </>
        }
      >
        <form id="contact-form" onSubmit={saveContact} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="con-type">Service type</label>
              <select id="con-type" className="input" value={contactForm.serviceType} onChange={(e) => setContactForm({ ...contactForm, serviceType: e.target.value })}>
                {Object.entries(SERVICE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="con-name">Contact name</label>
              <input id="con-name" className="input" maxLength={120} placeholder="Example: Central Police Station" value={contactForm.name} onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="con-phone">Phone</label>
              <input id="con-phone" className="input" maxLength={30} placeholder="+91 40 1234 5678" value={contactForm.phone} onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="con-alt">Alternate phone (optional)</label>
              <input id="con-alt" className="input" maxLength={30} value={contactForm.alternatePhone} onChange={(e) => setContactForm({ ...contactForm, alternatePhone: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="con-address">Address (optional)</label>
              <input id="con-address" className="input" maxLength={200} value={contactForm.address} onChange={(e) => setContactForm({ ...contactForm, address: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="con-city">City (optional)</label>
              <input id="con-city" className="input" maxLength={80} value={contactForm.city} onChange={(e) => setContactForm({ ...contactForm, city: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="con-lat">Latitude</label>
                <input id="con-lat" className="input" inputMode="decimal" value={contactForm.lat} onChange={(e) => setContactForm({ ...contactForm, lat: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="con-lng">Longitude</label>
                <input id="con-lng" className="input" inputMode="decimal" value={contactForm.lng} onChange={(e) => setContactForm({ ...contactForm, lng: e.target.value })} />
              </div>
            </div>
          </div>
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
            <Toggle checked={contactForm.verified} onChange={(v) => setContactForm({ ...contactForm, verified: v })} label="Verified entry" hint="Mark when the contact details were checked by an administrator." />
            <Toggle checked={contactForm.isTest} onChange={(v) => setContactForm({ ...contactForm, isTest: v })} label="Test / simulated contact" hint="Labelled as a test contact in the directory." />
          </div>
        </form>
      </Modal>

      <div className="mt-6 flex items-center gap-2 text-xs text-slate-500">
        <ClipboardList className="h-3.5 w-3.5" />Every admin action here is written to the audit log with the acting user and time.
      </div>
    </div>
  );
}

function UserRow({ user, roles, isSelf, onSaved }: { user: User; roles: RoleInfo[]; isSelf: boolean; onSaved: () => void }) {
  const { toast } = useToast();
  const { user: me } = useAuth();
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState(user.role);
  const [active, setActive] = useState(user.isActive);
  const [phone, setPhone] = useState(user.phone || '');
  const [city, setCity] = useState(user.city || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setName(user.name); setRole(user.role); setActive(user.isActive); setPhone(user.phone || ''); setCity(user.city || '');
  }, [user]);

  const dirty = name !== user.name || role !== user.role || active !== user.isActive || phone !== (user.phone || '') || city !== (user.city || '');

  const save = async () => {
    if (name.trim().length < 2) { toast({ kind: 'warning', title: 'Name must be at least 2 characters' }); return; }
    setBusy(true);
    try {
      await api.patch(`/users/${user.id}`, { name: name.trim(), role, isActive: active, phone: phone.trim(), city: city.trim() });
      toast({ kind: 'success', title: 'User updated', message: `${name.trim()} · ${ROLE_LABELS[role] || role}${active ? '' : ' (inactive)'}` });
      onSaved();
    } catch (err) {
      toast({ kind: 'error', title: 'Could not update user', message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const roleOptions = roles.length ? roles.map((r) => ({ value: r.key, label: r.label })) : Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }));

  return (
    <tr>
      <td>
        <input className="input !py-1.5 !text-[13px]" aria-label={`Name for ${user.email}`} value={name} onChange={(e) => setName(e.target.value)} disabled={isSelf && !active} />
        <span className="mt-1 block text-[11px] text-slate-500">{user.email}</span>
      </td>
      <td>
        <select className="input !py-1.5 !text-[13px]" aria-label={`Role for ${user.email}`} value={role} onChange={(e) => setRole(e.target.value as User['role'])} disabled={isSelf}>
          {roleOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </td>
      <td>
        <div className="flex flex-col gap-1.5">
          <input className="input !py-1.5 !text-xs" placeholder="Phone" aria-label={`Phone for ${user.email}`} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
          <input className="input !py-1.5 !text-xs" placeholder="City" aria-label={`City for ${user.email}`} value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} />
        </div>
      </td>
      <td>
        <Toggle checked={active} onChange={setActive} label={active ? 'Active' : 'Inactive'} disabled={isSelf} />
      </td>
      <td className="whitespace-nowrap text-xs text-slate-500">{fmtDateTime(user.createdAt)}</td>
      <td className="text-right">
        <button type="button" onClick={save} disabled={busy || !dirty || (isSelf && me?.id !== user.id && false)} className="btn btn-primary btn-sm">
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}Save
        </button>
      </td>
    </tr>
  );
}

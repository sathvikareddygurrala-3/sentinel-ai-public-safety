import { all, run, uid, nowIso, parseJson } from './db.js';
import { getConfig } from './config.js';
import { CATEGORY_LABELS, servicesForIncident, serviceLabels } from './scoring.js';
import { sendToUser, sendToRoles } from './realtime.js';

export function mapNotification(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    incidentId: row.incident_id,
    incidentCode: row.incident_code || null,
    title: row.title,
    body: row.body,
    channel: row.channel,
    recipientRole: row.recipient_role,
    recipientLabel: row.recipient_label,
    template: row.template,
    priority: row.priority,
    read: !!row.read,
    deliveryStatus: row.delivery_status,
    isTest: !!row.is_test,
    createdAt: row.created_at,
  };
}

export function renderTemplate(template, incident) {
  const vars = {
    code: incident.code,
    id: incident.id,
    title: incident.title,
    risk: incident.riskLevel,
    score: incident.riskScore,
    location: incident.locationLabel || 'Location not provided',
    category: CATEGORY_LABELS[incident.category] || incident.category,
    services: incident.assignedService || '',
    confidence: Math.round(Number(incident.confidence || 0) * 100),
  };
  return String(template || '').replace(/\{\{(\w+)\}\}/g, (_, key) => (vars[key] === undefined || vars[key] === null ? '' : String(vars[key])));
}

function insertNotification(data, { broadcast = true } = {}) {
  const id = uid('ntf');
  const createdAt = data.createdAt || nowIso();
  run(
    `INSERT INTO notifications (id, user_id, incident_id, title, body, channel, recipient_role, recipient_label, template, priority, read, delivery_status, is_test, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    id, data.userId ?? null, data.incidentId ?? null, data.title, data.body, data.channel || 'in_app', data.recipientRole ?? null,
    data.recipientLabel ?? null, data.template ?? null, data.priority || 'normal', data.deliveryStatus || 'delivered', data.isTest === false ? 0 : 1, createdAt,
  );
  const mapped = mapNotification({ ...data, id, read: 0, created_at: createdAt, user_id: data.userId ?? null, incident_id: data.incidentId ?? null, recipient_role: data.recipientRole ?? null, recipient_label: data.recipientLabel ?? null, delivery_status: data.deliveryStatus || 'delivered', is_test: data.isTest === false ? 0 : 1 });
  if (broadcast) {
    if (data.userId) sendToUser(data.userId, 'notification:new', { notification: mapped });
    else if (data.recipientRole) sendToRoles(['admin'], 'notification:new', { notification: mapped });
  }
  return mapped;
}

export function createWelcomeNotification({ userId, role, incidentId = null, title, body, template = 'welcome', priority = 'normal', channel = 'in_app', deliveryStatus = 'delivered', createdAt = null }) {
  return insertNotification({ userId, recipientRole: role, incidentId, title, body, template, priority, channel, deliveryStatus, isTest: true, createdAt }, { broadcast: false });
}

/**
 * Record simulated test notifications for responders, administrators and configured test recipients.
 * No SMS, email, voice call or real emergency dispatch happens in this build.
 */
export function dispatchSimulatedNotifications(incident, { services = null, reason = 'verified', silent = false } = {}) {
  const config = getConfig();
  const svcs = services || servicesForIncident(incident.category, incident.subtype);
  const users = all('SELECT id, name, role FROM users WHERE is_active = 1');
  const recipients = [];
  const priority = incident.riskLevel === 'critical' ? 'critical' : incident.riskLevel === 'high' ? 'high' : 'normal';

  for (const svc of svcs) {
    const tpl = config.templates[svc] || config.templates.admin;
    const title = renderTemplate(tpl.subject, incident);
    const body = renderTemplate(tpl.body, incident);
    const targetRoles = svc === 'police' ? ['police'] : svc === 'medical' || svc === 'fire' ? ['responder'] : ['admin'];
    for (const user of users.filter((u) => targetRoles.includes(u.role))) {
      const n = insertNotification({
        userId: user.id, incidentId: incident.id, title, body, channel: 'in_app', recipientRole: user.role,
        recipientLabel: user.name, template: svc, priority, deliveryStatus: 'delivered', isTest: true,
      });
      recipients.push({ kind: 'in_app', id: n.id, name: user.name, role: user.role, service: svc });
    }
    if (config.providers.sms || config.providers.email) {
      // Integration points only. No provider adapter is configured in this build.
    }
    const testContacts = all('SELECT * FROM emergency_contacts WHERE is_test = 1 AND service_type = ?', svc);
    for (const contact of testContacts) {
      const extTitle = title;
      const extBody = `${body} [Test recipient: ${contact.name} · ${contact.phone}]`;
      const mapped = insertNotification({
        userId: null, incidentId: incident.id, title: extTitle, body: extBody, channel: 'simulated_test', recipientRole: 'external_test',
        recipientLabel: `${contact.name} (${contact.phone})`, template: svc, priority, deliveryStatus: 'simulated_test', isTest: true,
      });
      recipients.push({ kind: 'external_test', id: mapped.id, name: contact.name, phone: contact.phone, service: svc });
    }
    recipients.push({ kind: 'role_delivery', service: svc, label: serviceLabels([svc])[0], mode: silent ? 'silent_police_only_test' : 'simulated_test' });
  }

  // Administrators always receive the administrator summary.
  const adminTpl = config.templates.admin;
  for (const admin of users.filter((u) => u.role === 'admin')) {
    const n = insertNotification({
      userId: admin.id, incidentId: incident.id, title: renderTemplate(adminTpl.subject, incident), body: renderTemplate(adminTpl.body, incident),
      channel: 'in_app', recipientRole: 'admin', recipientLabel: admin.name, template: 'admin', priority, deliveryStatus: 'delivered', isTest: true,
    });
    recipients.push({ kind: 'in_app', id: n.id, name: admin.name, role: 'admin', service: 'admin' });
  }

  return {
    services: svcs,
    serviceLabels: serviceLabels(svcs),
    recipients,
    reason,
    silent,
    simulated: true,
    notice: 'Simulated test notifications recorded. No real agency, public emergency number or emergency service was contacted. Human verification is required before any real escalation.',
  };
}

/** Simulated alert to a citizen's configured trusted contacts. The alert is recorded in-app for the citizen. */
export function notifyTrustedContacts(incident, ownerId, { silent = false } = {}) {
  if (!ownerId) return [];
  const contacts = all('SELECT * FROM trusted_contacts WHERE user_id = ? ORDER BY created_at ASC', ownerId);
  const out = [];
  for (const c of contacts) {
    const title = silent ? 'Silent SOS location shared with trusted contact (simulated)' : 'Trusted contact alerted (simulated)';
    const body = `${c.name}${c.relationship ? ` (${c.relationship})` : ''} was marked as a trusted contact for ${incident.code}. Simulated message to ${c.phone}: "Emergency alert from your contact. Location: ${incident.locationLabel || 'shared GPS location'} (${incident.lat?.toFixed?.(5) ?? 'n/a'}, ${incident.lng?.toFixed?.(5) ?? 'n/a'}). Incident ${incident.code}." No real SMS was sent.`;
    const n = insertNotification({
      userId: ownerId, incidentId: incident.id, title, body, channel: 'trusted_contact', recipientRole: 'citizen',
      recipientLabel: c.name, template: 'trusted_contact', priority: silent ? 'high' : 'critical', deliveryStatus: 'simulated_test', isTest: true,
    });
    out.push({ id: n.id, name: c.name, phone: c.phone, relationship: c.relationship, simulated: true });
  }
  return out;
}

export function listNotificationsForUser(user, limit = 40) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 40));
  const rows = user.role === 'admin'
    ? all(
      `SELECT n.*, i.code AS incident_code FROM notifications n LEFT JOIN incidents i ON i.id = n.incident_id
       WHERE n.user_id = ? OR (n.user_id IS NULL AND n.recipient_role = 'external_test') ORDER BY n.created_at DESC LIMIT ?`,
      user.id, safeLimit,
    )
    : all(
      `SELECT n.*, i.code AS incident_code FROM notifications n LEFT JOIN incidents i ON i.id = n.incident_id
       WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT ?`,
      user.id, safeLimit,
    );
  return rows.map(mapNotification);
}

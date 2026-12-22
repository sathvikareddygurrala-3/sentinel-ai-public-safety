import { all, get, nowIso, parseJson, run } from './db.js';

export const ROLE_DEFINITIONS = {
  citizen: {
    label: 'Citizen',
    description: 'Reports emergencies, activates SOS, shares consented location and uploads evidence.',
    permissions: ['sos.create', 'report.create', 'analysis.upload', 'incident.view_own', 'location.share', 'hazard.report'],
  },
  police: {
    label: 'Police Officer',
    description: 'Reviews assigned incidents, verifies reports, updates response status and records actions.',
    permissions: ['incident.view_all', 'incident.verify', 'incident.status', 'evidence.view', 'sensor.view', 'analytics.view', 'demo.run'],
  },
  responder: {
    label: 'Emergency Response Team',
    description: 'Handles accident, medical and fire alerts, updates response progress and records resolution.',
    permissions: ['incident.view_all', 'incident.verify', 'incident.status', 'evidence.view', 'sensor.view', 'analytics.view', 'demo.run'],
  },
  admin: {
    label: 'Administrator',
    description: 'Monitors all incidents, manages users, contacts, alert rules, sensors and audit logs.',
    permissions: [
      'incident.view_all', 'incident.verify', 'incident.status', 'evidence.view', 'sensor.view', 'sensor.manage', 'analytics.view',
      'demo.run', 'users.manage', 'contacts.manage', 'config.manage', 'audit.view', 'feedback.manage', 'roles.manage',
    ],
  },
};

export const DEFAULT_CONFIG = {
  correlation: {
    windowSeconds: 180,
    distanceMeters: 300,
  },
  risk: {
    critical: 88,
    high: 65,
    medium: 40,
  },
  sos: {
    cancelWindowSeconds: 10,
  },
  weights: {
    audio: 0.8,
    video: 0.85,
    sensor: 0.9,
    text: 0.7,
    sos: 0.95,
  },
  providers: {
    simulationOnly: true,
    inApp: true,
    sms: false,
    email: false,
    messaging: false,
    note: 'No SMS, email, voice call or messaging provider is connected. Notifications are recorded and shown in-app as simulated test deliveries.',
  },
  templates: {
    police: {
      subject: '[TEST · SIMULATED] Police response requested — {{risk}} risk · {{code}}',
      body: '{{title}} was reported at {{location}}. Category: {{category}}. Combined risk: {{risk}} ({{score}}/100). Incident: {{code}}. Open the operations dashboard and verify before dispatch. This is a simulated test notification; no police station was contacted.',
    },
    medical: {
      subject: '[TEST · SIMULATED] Medical response requested — {{risk}} risk · {{code}}',
      body: '{{title}} at {{location}}. Category: {{category}}. Combined risk: {{risk}} ({{score}}/100). Incident: {{code}}. Verify the incident and assign a medical team in the dashboard. This is a simulated test notification; no ambulance service was contacted.',
    },
    fire: {
      subject: '[TEST · SIMULATED] Fire response requested — {{risk}} risk · {{code}}',
      body: '{{title}} at {{location}}. Category: {{category}}. Combined risk: {{risk}} ({{score}}/100). Incident: {{code}}. Verify the incident and assign a fire team in the dashboard. This is a simulated test notification; no fire station was contacted.',
    },
    admin: {
      subject: '[TEST · SIMULATED] Incident {{code}} verified — {{risk}} risk',
      body: '{{title}} at {{location}} was verified in Sentinel AI. Combined risk: {{risk}} ({{score}}/100). Simulation/test delivery only. Review the audit log for details.',
    },
  },
  retention: {
    nonEvidenceUploadDays: 30,
    notificationDays: 90,
    sensorReadingHours: 72,
  },
};

function mergeDeep(base, patch) {
  const out = { ...base };
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && base[key] && typeof base[key] === 'object' && !Array.isArray(base[key])) {
      out[key] = mergeDeep(base[key], value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

export function getConfig() {
  const rows = all('SELECT key, value_json FROM alert_config');
  let config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  for (const row of rows) {
    config = mergeDeep(config, { [row.key]: parseJson(row.value_json, {}) });
  }
  // Safety invariant: this build never sends real external alerts.
  config.providers = { ...config.providers, simulationOnly: true, sms: false, email: false, messaging: false };
  return config;
}

export function updateConfig(patch, userId) {
  const allowed = ['correlation', 'risk', 'sos', 'weights', 'providers', 'templates', 'retention'];
  const now = nowIso();
  for (const key of allowed) {
    if (patch[key] === undefined) continue;
    const value = { ...getConfig()[key], ...patch[key] };
    get('SELECT key FROM alert_config WHERE key = ?', key)
      ? run('UPDATE alert_config SET value_json = ?, updated_by = ?, updated_at = ? WHERE key = ?', JSON.stringify(value), userId ?? null, now, key)
      : run('INSERT INTO alert_config (key, value_json, updated_by, updated_at) VALUES (?, ?, ?, ?)', key, JSON.stringify(value), userId ?? null, now);
  }
  return getConfig();
}

export function validateConfigPatch(patch) {
  const errors = [];
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (patch.correlation) {
    const { windowSeconds, distanceMeters } = patch.correlation;
    if (windowSeconds !== undefined && (!num(windowSeconds) || windowSeconds < 10 || windowSeconds > 3600)) errors.push('Correlation window must be between 10 and 3600 seconds.');
    if (distanceMeters !== undefined && (!num(distanceMeters) || distanceMeters < 25 || distanceMeters > 10000)) errors.push('Correlation distance must be between 25 and 10000 metres.');
  }
  if (patch.sos && patch.sos.cancelWindowSeconds !== undefined) {
    if (!num(patch.sos.cancelWindowSeconds) || patch.sos.cancelWindowSeconds < 0 || patch.sos.cancelWindowSeconds > 60) errors.push('SOS cancellation window must be between 0 and 60 seconds.');
  }
  if (patch.risk) {
    const critical = patch.risk.critical ?? DEFAULT_CONFIG.risk.critical;
    const high = patch.risk.high ?? DEFAULT_CONFIG.risk.high;
    const medium = patch.risk.medium ?? DEFAULT_CONFIG.risk.medium;
    if (![critical, high, medium].every(num)) errors.push('Risk thresholds must be numbers.');
    else if (!(critical > high && high > medium && medium >= 10 && critical <= 100)) errors.push('Risk thresholds must satisfy 100 ≥ critical > high > medium ≥ 10.');
  }
  if (patch.weights) {
    for (const [key, value] of Object.entries(patch.weights)) {
      if (!['audio', 'video', 'sensor', 'text', 'sos'].includes(key)) errors.push(`Unknown source weight: ${key}`);
      else if (!num(value) || value < 0.1 || value > 1) errors.push(`Weight for ${key} must be between 0.1 and 1.0.`);
    }
  }
  if (patch.templates) {
    for (const key of Object.keys(patch.templates)) {
      if (!DEFAULT_CONFIG.templates[key]) {
        errors.push(`Unknown notification template: ${key}`);
        continue;
      }
      const tpl = patch.templates[key];
      if (typeof tpl?.subject !== 'string' || tpl.subject.length < 4 || tpl.subject.length > 160) errors.push(`${key} template subject must be 4–160 characters.`);
      if (typeof tpl?.body !== 'string' || tpl.body.length < 10 || tpl.body.length > 1200) errors.push(`${key} template body must be 10–1200 characters.`);
    }
  }
  if (patch.retention) {
    for (const [key, min, max] of [['nonEvidenceUploadDays', 1, 365], ['notificationDays', 1, 730], ['sensorReadingHours', 1, 720]]) {
      const value = patch.retention[key];
      if (value !== undefined && (!num(value) || value < min || value > max)) errors.push(`Retention value ${key} must be between ${min} and ${max}.`);
    }
  }
  if (patch.providers?.simulationOnly === false) errors.push('Simulation mode cannot be disabled in this build. Real dispatch requires an authorized provider integration.');
  return errors;
}

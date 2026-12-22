import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { all, get, run, uid, nowIso, UPLOAD_DIR } from './db.js';
import { hashPassword } from './auth.js';
import { ROLE_DEFINITIONS, DEFAULT_CONFIG, getConfig } from './config.js';
import { calculateRisk, servicesForIncident, serviceLabels, recommendedResponseFor, SUBTYPE_TITLES, titleFor } from './scoring.js';
import { createWelcomeNotification } from './notifications.js';
import { DEFAULT_THRESHOLDS } from './sensors.js';

const SEED_USERS = [
  { id: 'usr_admin_demo', name: 'Maya Sharma', email: 'admin@sentinel.demo', password: 'Admin@123', role: 'admin', phone: '+91-90000-00001', city: 'Hyderabad' },
  { id: 'usr_police_demo', name: 'Arjun Verma', email: 'police@sentinel.demo', password: 'Police@123', role: 'police', phone: '+91-90000-00002', city: 'Hyderabad' },
  { id: 'usr_responder_demo', name: 'Dr. Nisha Rao', email: 'responder@sentinel.demo', password: 'Responder@123', role: 'responder', phone: '+91-90000-00003', city: 'Hyderabad' },
  { id: 'usr_citizen_demo', name: 'Rohan Mehta', email: 'citizen@sentinel.demo', password: 'Citizen@123', role: 'citizen', phone: '+91-90000-00004', city: 'Hyderabad' },
  { id: 'usr_citizen2_demo', name: 'Priya Nair', email: 'priya@sentinel.demo', password: 'Citizen@123', role: 'citizen', phone: '+91-90000-00005', city: 'Hyderabad' },
];

const SEED_CONTACTS = [
  { id: 'con_police_official', service_type: 'police', name: 'Police Control Room (official helpline)', phone: '100', alternate_phone: '112', address: 'State Police Headquarters', city: 'Hyderabad', latitude: 17.4065, longitude: 78.4772, verified: 1, is_test: 0 },
  { id: 'con_medical_official', service_type: 'medical', name: 'Ambulance / Medical Helpline (official)', phone: '108', alternate_phone: '102', address: 'Emergency Medical Services HQ', city: 'Hyderabad', latitude: 17.3990, longitude: 78.4820, verified: 1, is_test: 0 },
  { id: 'con_fire_official', service_type: 'fire', name: 'Fire & Rescue Helpline (official)', phone: '101', alternate_phone: '112', address: 'State Fire & Rescue Headquarters', city: 'Hyderabad', latitude: 17.4180, longitude: 78.4650, verified: 1, is_test: 0 },
  { id: 'con_disaster_official', service_type: 'disaster', name: 'National Emergency Response (official)', phone: '112', alternate_phone: null, address: 'Emergency Operations Centre', city: 'Hyderabad', latitude: 17.3920, longitude: 78.4700, verified: 1, is_test: 0 },
  { id: 'con_police_test', service_type: 'police', name: 'Test Recipient – Police Desk', phone: '+91-00000-00001', alternate_phone: null, address: 'Simulated test endpoint (not a real police station)', city: 'Hyderabad', latitude: 17.4082, longitude: 78.4790, verified: 0, is_test: 1 },
  { id: 'con_medical_test', service_type: 'medical', name: 'Test Recipient – Medical Desk', phone: '+91-00000-00002', alternate_phone: null, address: 'Simulated test endpoint (not a real hospital)', city: 'Hyderabad', latitude: 17.4011, longitude: 78.4842, verified: 0, is_test: 1 },
  { id: 'con_fire_test', service_type: 'fire', name: 'Test Recipient – Fire Desk', phone: '+91-00000-00003', alternate_phone: null, address: 'Simulated test endpoint (not a real fire station)', city: 'Hyderabad', latitude: 17.4163, longitude: 78.4681, verified: 0, is_test: 1 },
];

const SEED_SENSORS = [
  { id: 'dev_road_a', name: 'ESP32 Roadside Unit A', key: 'esp32_sim_road_a', type: 'impact', location: 'MG Road Junction', lat: 17.4125, lng: 78.4712, firmware: 'sim-esp32-v1', thresholds: { impact_g: 2.8, vibration: 1.2, smoke_ppm: 300, gas_ppm: 400, temperature_c: 60 } },
  { id: 'dev_helmet_b', name: 'ESP32 Smart Helmet B', key: 'esp32_sim_helmet_b', type: 'impact', location: 'Ring Road Curve', lat: 17.4239, lng: 78.4921, firmware: 'sim-esp32-v1', thresholds: { impact_g: 3.2, vibration: 1.4, smoke_ppm: 300, gas_ppm: 400, temperature_c: 60 } },
  { id: 'dev_smoke_c', name: 'ESP32 Smoke Monitor C', key: 'esp32_sim_smoke_c', type: 'smoke', location: 'City Market Building', lat: 17.3712, lng: 78.4744, firmware: 'sim-esp32-v1', thresholds: { impact_g: 2.8, vibration: 1.2, smoke_ppm: 300, gas_ppm: 400, temperature_c: 60 } },
  { id: 'dev_gas_d', name: 'ESP32 Gas Monitor D', key: 'esp32_sim_gas_d', type: 'gas', location: 'Industrial Estate Sector 4', lat: 17.4512, lng: 78.4312, firmware: 'sim-esp32-v1', thresholds: { impact_g: 2.8, vibration: 1.2, smoke_ppm: 300, gas_ppm: 400, temperature_c: 60 } },
  { id: 'dev_vibe_e', name: 'ESP32 Bridge Vibration E', key: 'esp32_sim_vibe_e', type: 'vibration', location: 'Old Bridge North', lat: 17.3956, lng: 78.4588, firmware: 'sim-esp32-v1', thresholds: { impact_g: 2.8, vibration: 1.2, smoke_ppm: 300, gas_ppm: 400, temperature_c: 60 } },
  { id: 'dev_river_f', name: 'ESP32 Riverside Impact Sensor F', key: 'esp32_sim_river_f', type: 'impact', location: 'Riverside Market, Gate 2', lat: 17.4310, lng: 78.5120, firmware: 'sim-esp32-v1', thresholds: { impact_g: 2.8, vibration: 1.2, smoke_ppm: 300, gas_ppm: 400, temperature_c: 60 } },
];

const SEED_TEAMS = [
  { id: 'team_police_1', name: 'Police Patrol Unit 1', type: 'police', contact: '+91-00000-10001', status: 'available', latitude: 17.4070, longitude: 78.4800 },
  { id: 'team_medical_2', name: 'Medical Response Unit 2', type: 'medical', contact: '+91-00000-10002', status: 'available', latitude: 17.4000, longitude: 78.4850 },
  { id: 'team_fire_3', name: 'Fire & Rescue Unit 3', type: 'fire', contact: '+91-00000-10003', status: 'available', latitude: 17.4170, longitude: 78.4680 },
  { id: 'team_traffic_4', name: 'Traffic Response Unit 4', type: 'traffic', contact: '+91-00000-10004', status: 'on_call', latitude: 17.4110, longitude: 78.4730 },
];

function clearUploads() {
  try {
    for (const name of fs.readdirSync(UPLOAD_DIR)) {
      if (name === '.gitkeep') continue;
      fs.rmSync(path.join(UPLOAD_DIR, name), { force: true });
    }
  } catch { /* ignore cleanup errors */ }
}

function resetTables() {
  const tables = [
    'feedback', 'evidence', 'notifications', 'audit_logs', 'incident_status_history', 'incident_signals', 'analyses',
    'text_reports', 'uploads', 'location_records', 'sensor_events', 'sensor_readings', 'sensor_devices', 'incidents',
    'trusted_contacts', 'community_reports', 'emergency_contacts', 'response_teams', 'alert_config', 'users', 'roles',
  ];
  for (const t of tables) run(`DELETE FROM ${t}`);
  clearUploads();
}

function seedIncident(spec, ctx) {
  const { adminId, policeId, responderId, config } = ctx;
  const baseMs = Date.parse(spec.detectedAt);
  const plus = (minutes) => new Date(baseMs + minutes * 60000).toISOString();
  const signals = spec.signals.map((s, index) => ({
    id: uid('sig'),
    sourceType: s.sourceType,
    sourceId: s.sourceId || `seed-${spec.code}-${index}`,
    category: s.category || spec.category,
    subtype: s.subtype || spec.subtype,
    title: s.title || titleFor(s.category || spec.category, s.subtype || spec.subtype),
    summary: s.summary,
    confidence: s.confidence,
    recommendedAction: s.recommendedAction || recommendedResponseFor(s.category || spec.category, s.subtype || spec.subtype),
    isSimulated: true,
    details: { seededDemo: true, ...(s.details || {}) },
    createdAt: plus(0.15 + index * 0.05),
  }));
  const risk = calculateRisk(signals, config);
  const services = servicesForIncident(spec.category, spec.subtype);
  const assignedService = serviceLabels(services).join(', ');
  const primaryService = services[0];
  const defaultAssignee = primaryService === 'police' ? policeId : responderId;
  const riskFactors = {
    ...risk,
    correlation: {
      merged: signals.length > 1,
      windowSeconds: config.correlation.windowSeconds,
      distanceLimitMeters: config.correlation.distanceMeters,
      seeded: true,
      explanation: signals.length > 1
        ? 'Seeded demo record: multiple simulated signals from the same place and time window were fused by the weighted correlation rules.'
        : 'Seeded demo record: one simulated signal. Single-source incidents normally stay below Critical until corroborated.',
    },
  };
  riskFactors.rules = [...risk.rules, riskFactors.correlation.explanation];

  const events = spec.events || [{ status: 'pending_verification', plus: 0, note: 'Incident created. Awaiting human verification.', by: null }];
  const timestamps = { verified_at: null, dispatched_at: null, acknowledged_at: null, in_progress_at: null, resolved_at: null, cancelled_at: null };
  let verifiedBy = null;
  let historyAssignee = null;
  let resolutionNotes = null;
  for (const ev of events) {
    if (ev.status === 'verified') { timestamps.verified_at = timestamps.verified_at || plus(ev.plus); verifiedBy = verifiedBy || ev.by || null; }
    if (ev.status === 'dispatched') timestamps.dispatched_at = timestamps.dispatched_at || plus(ev.plus);
    if (ev.status === 'acknowledged') { timestamps.acknowledged_at = timestamps.acknowledged_at || plus(ev.plus); historyAssignee = historyAssignee || ev.by || null; }
    if (ev.status === 'in_progress') { timestamps.in_progress_at = timestamps.in_progress_at || plus(ev.plus); historyAssignee = historyAssignee || ev.by || null; }
    if (ev.status === 'resolved') { timestamps.resolved_at = timestamps.resolved_at || plus(ev.plus); resolutionNotes = ev.note; }
    if (ev.status === 'cancelled') timestamps.cancelled_at = timestamps.cancelled_at || plus(ev.plus);
  }
  const lastAt = plus(Math.max(...events.map((e) => e.plus)));
  const assignedTo = spec.assignedTo === null ? null : spec.assignedTo === undefined ? (historyAssignee || null) : spec.assignedTo;
  const incidentId = spec.id;
  const createdBy = spec.createdBy === undefined ? null : spec.createdBy;
  const ownerId = spec.ownerId === undefined ? null : spec.ownerId;

  run(
    `INSERT INTO incidents (id, code, title, description, category, subtype, risk_level, risk_score, confidence, status, verification_status,
      latitude, longitude, location_label, source_count, risk_factors_json, recommended_response, assigned_to, assigned_service, created_by, owner_id, verified_by,
      is_simulated, is_public, scenario_key, detected_at, verified_at, dispatched_at, acknowledged_at, in_progress_at, resolved_at, cancelled_at, resolution_notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    incidentId, spec.code, spec.title, spec.description, spec.category, spec.subtype, risk.level, risk.score, risk.confidence,
    spec.status, spec.verificationStatus, spec.lat, spec.lng, spec.locationLabel, signals.length, JSON.stringify(riskFactors),
    recommendedResponseFor(spec.category, spec.subtype), assignedTo, assignedService, createdBy, ownerId, verifiedBy,
    spec.isPublic ? 1 : 0, spec.detectedAt, timestamps.verified_at, timestamps.dispatched_at, timestamps.acknowledged_at,
    timestamps.in_progress_at, timestamps.resolved_at, timestamps.cancelled_at, resolutionNotes, spec.detectedAt, lastAt,
  );

  signals.forEach((s, index) => {
    const b = risk.breakdown[index];
    run(
      `INSERT INTO incident_signals (id, incident_id, source_type, source_id, category, subtype, title, summary, confidence, weight, contribution, recommended_action, is_simulated, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      s.id, incidentId, s.sourceType, s.sourceId, s.category, s.subtype, s.title, s.summary, s.confidence, b?.weight ?? 0,
      b?.contribution ?? 0, s.recommendedAction, JSON.stringify(s.details), s.createdAt,
    );
  });

  for (const ev of events) {
    run(
      'INSERT INTO incident_status_history (id, incident_id, status, note, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      uid('hist'), incidentId, ev.status, ev.note, ev.by || null, plus(ev.plus),
    );
  }

  if (spec.feedback) {
    run(
      'INSERT INTO feedback (id, incident_id, admin_id, verdict, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      uid('fb'), incidentId, adminId, spec.feedback.verdict, spec.feedback.notes, plus((events[events.length - 1]?.plus || 0) + 30),
    );
  }
}

export function seedDatabase({ reset = false } = {}) {
  if (reset) resetTables();
  const existing = get('SELECT COUNT(*) AS c FROM users');
  if (Number(existing.c) > 0) return false;

  const now = Date.now();
  const nowStr = nowIso();
  const agoMs = ({ days = 0, hours = 0, minutes = 0 }) => new Date(now - (((days * 24 + hours) * 60 + minutes) * 60000)).toISOString();
  const created14d = agoMs({ days: 14 });
  const config = getConfig();

  // Roles
  for (const [key, def] of Object.entries(ROLE_DEFINITIONS)) {
    run('INSERT INTO roles (key, label, description, permissions_json, created_at) VALUES (?, ?, ?, ?, ?)', key, def.label, def.description, JSON.stringify(def.permissions), created14d);
  }

  // Users
  for (const u of SEED_USERS) {
    run(
      'INSERT INTO users (id, name, email, password_hash, role, phone, city, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
      u.id, u.name, u.email, hashPassword(u.password), u.role, u.phone, u.city, created14d, created14d,
    );
  }
  const adminId = 'usr_admin_demo';
  const policeId = 'usr_police_demo';
  const responderId = 'usr_responder_demo';
  const citizenId = 'usr_citizen_demo';
  const citizen2Id = 'usr_citizen2_demo';

  // Trusted contacts
  run('INSERT INTO trusted_contacts (id, user_id, name, phone, relationship, created_at) VALUES (?, ?, ?, ?, ?, ?)', uid('tc'), citizenId, 'Asha Mehta', '+91-90000-11111', 'Sister', agoMs({ days: 10 }));
  run('INSERT INTO trusted_contacts (id, user_id, name, phone, relationship, created_at) VALUES (?, ?, ?, ?, ?, ?)', uid('tc'), citizenId, 'Vikram Mehta', '+91-90000-22222', 'Father', agoMs({ days: 10 }));
  run('INSERT INTO trusted_contacts (id, user_id, name, phone, relationship, created_at) VALUES (?, ?, ?, ?, ?, ?)', uid('tc'), citizen2Id, 'Kiran Nair', '+91-90000-33333', 'Brother', agoMs({ days: 9 }));

  // Emergency contacts
  for (const c of SEED_CONTACTS) {
    run(
      `INSERT INTO emergency_contacts (id, service_type, name, phone, alternate_phone, address, city, latitude, longitude, verified, is_test, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      c.id, c.service_type, c.name, c.phone, c.alternate_phone, c.address, c.city, c.latitude, c.longitude, c.verified, c.is_test, created14d, created14d,
    );
  }

  // Response teams
  for (const t of SEED_TEAMS) {
    run('INSERT INTO response_teams (id, name, type, contact, status, latitude, longitude, city, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', t.id, t.name, t.type, t.contact, t.status, t.latitude, t.longitude, 'Hyderabad', created14d);
  }

  // Simulated ESP32 devices + baseline readings
  for (const d of SEED_SENSORS) {
    run(
      `INSERT INTO sensor_devices (id, name, device_key, type, location_label, latitude, longitude, status, firmware, is_simulated, thresholds_json, last_seen, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'online', ?, 1, ?, ?, ?, ?, ?)`,
      d.id, d.name, d.key, d.type, d.location, d.lat, d.lng, d.firmware, JSON.stringify({ ...DEFAULT_THRESHOLDS, ...d.thresholds }), nowStr, adminId, agoMs({ days: 7 }), nowStr,
    );
    for (let i = 9; i >= 1; i -= 1) {
      const at = agoMs({ minutes: i * 6 });
      run(
        `INSERT INTO sensor_readings (id, device_id, accelerometer_x, accelerometer_y, accelerometer_z, gyro_x, gyro_y, gyro_z, vibration, smoke_ppm, gas_ppm, temperature, latitude, longitude, panic, is_simulated, alert_flag, created_at)
         VALUES (?, ?, 0.02, -0.01, 1.0, 0.0, 0.01, -0.01, 0.11, ?, ?, 29.4, ?, ?, 0, 1, 0, ?)`,
        uid('rdg'), d.id, d.type === 'smoke' ? 52 + i : 18 + i * 0.4, d.type === 'gas' ? 108 + i * 2 : 38 + i, d.lat, d.lng, at,
      );
    }
  }

  // Seeded demo incidents
  const codes = (iso, suffix) => `INC-${iso.slice(0, 10).replace(/-/g, '')}-${suffix}`;
  const seedSpecs = [
    {
      id: 'inc_seed_road', detectedAt: agoMs({ days: 6, hours: 2, minutes: 15 }), title: 'Road collision near flyover (demo)',
      description: 'Simulated demo record: an impact sensor and a traffic-camera signal were correlated at the flyover approach.',
      category: 'accident', subtype: 'road_collision', lat: 17.4562, lng: 78.5148, locationLabel: 'Flyover Approach, Sector 12',
      status: 'resolved', verificationStatus: 'verified', isPublic: true, assignedService: 'Police, Medical / Ambulance', assignedTo: responderId,
      events: [
        { status: 'pending_verification', plus: 0, note: 'Incident created from simulated impact sensor and video signals. Awaiting human verification.', by: null },
        { status: 'verified', plus: 2.2, note: 'Verified against camera view and sensor reading. Dispatched as a test notification.', by: policeId },
        { status: 'dispatched', plus: 2.6, note: 'Simulated test dispatch to police and medical desks.', by: null },
        { status: 'acknowledged', plus: 5.1, note: 'Medical unit acknowledged the simulated alert.', by: responderId },
        { status: 'in_progress', plus: 6.4, note: 'Unit on scene; assessing two people with minor injuries.', by: responderId },
        { status: 'resolved', plus: 38.2, note: 'Scene cleared; two people with minor injuries were treated by the medical team.', by: responderId },
      ],
      feedback: { verdict: 'genuine', notes: 'Demo review: corroborated by two sources and matched a simulated collision.' },
      signals: [
        { sourceType: 'sensor', title: 'Sudden impact detected — possible accident', summary: 'ESP32 Roadside Unit A (simulated) recorded a 4.6g impact, above the 2.8g threshold.', confidence: 0.87 },
        { sourceType: 'video', title: 'Possible vehicle collision', summary: 'Simulated traffic camera event near the flyover approach indicated a vehicle collision.', confidence: 0.81, details: { cameraLabel: 'CCTV Flyover Approach' } },
      ],
    },
    {
      id: 'inc_seed_fire', detectedAt: agoMs({ days: 5, hours: 1, minutes: 5 }), title: 'Warehouse fire alarm (demo)',
      description: 'Simulated demo record: smoke sensor, camera event and a text report correlated at a storage warehouse.',
      category: 'fire', subtype: 'smoke_fire', lat: 17.4720, lng: 78.4255, locationLabel: 'Warehouse Zone, Industrial Estate',
      status: 'resolved', verificationStatus: 'verified', isPublic: true, assignedService: 'Fire & Rescue', assignedTo: responderId,
      events: [
        { status: 'pending_verification', plus: 0, note: 'Incident created from simulated smoke, video and text signals. Awaiting human verification.', by: null },
        { status: 'verified', plus: 1.8, note: 'Smoke reading and camera event confirmed by the duty officer.', by: policeId },
        { status: 'dispatched', plus: 2.1, note: 'Simulated test dispatch to the fire desk.', by: null },
        { status: 'acknowledged', plus: 4.5, note: 'Fire unit acknowledged the simulated alert.', by: responderId },
        { status: 'in_progress', plus: 5.8, note: 'Fire team on scene; evacuating the storage bay.', by: responderId },
        { status: 'resolved', plus: 52.4, note: 'Fire contained to one storage bay. Area declared safe and ventilation completed.', by: responderId },
      ],
      feedback: { verdict: 'genuine', notes: 'Demo review: three independent simulated sources agreed on smoke or fire.' },
      signals: [
        { sourceType: 'sensor', title: 'Smoke threshold crossed', summary: 'ESP32 Smoke Monitor C (simulated) recorded 470 ppm smoke, above the 300 ppm threshold.', confidence: 0.91 },
        { sourceType: 'video', title: 'Possible fire or smoke visible', summary: 'Simulated warehouse camera event showed smoke near a loading bay.', confidence: 0.84, details: { cameraLabel: 'CCTV Warehouse Bay' } },
        { sourceType: 'text', title: 'Possible building fire', summary: 'Text report: "Smoke and flames coming from the warehouse near the loading bay."', confidence: 0.88 },
      ],
    },
    {
      id: 'inc_seed_medical', detectedAt: agoMs({ days: 4, hours: 3, minutes: 20 }), title: 'Medical emergency at metro station (demo)',
      description: 'Simulated demo record: a citizen SOS and a text report were correlated at the metro station concourse.',
      category: 'medical', subtype: 'medical_distress', lat: 17.4485, lng: 78.3915, locationLabel: 'Hitech City Metro Station',
      status: 'resolved', verificationStatus: 'verified', isPublic: true, assignedService: 'Medical / Ambulance', assignedTo: responderId,
      events: [
        { status: 'pending_verification', plus: 0, note: 'SOS and text report received. Awaiting confirmation.', by: null },
        { status: 'verified', plus: 1.2, note: 'Citizen confirmed the emergency and shared location.', by: policeId },
        { status: 'dispatched', plus: 1.4, note: 'Simulated test dispatch to the medical desk.', by: null },
        { status: 'acknowledged', plus: 3.1, note: 'Medical unit acknowledged the simulated alert.', by: responderId },
        { status: 'in_progress', plus: 4.0, note: 'Medical team with the patient.', by: responderId },
        { status: 'resolved', plus: 12.5, note: 'Patient stabilised and transported to hospital. Family informed.', by: responderId },
      ],
      feedback: { verdict: 'genuine', notes: 'Demo review: citizen-initiated SOS with a consistent text report.' },
      signals: [
        { sourceType: 'sos', title: 'Emergency SOS activation', summary: 'Citizen activated SOS and shared location at the metro station.', confidence: 0.96 },
        { sourceType: 'text', title: 'Medical emergency reported', summary: 'Text report: "Someone has fainted near the metro station gate and needs immediate medical assistance."', confidence: 0.94 },
      ],
    },
    {
      id: 'inc_seed_fight', detectedAt: agoMs({ days: 3, hours: 5, minutes: 40 }), title: 'Fight outside bus stop (demo)',
      description: 'Simulated demo record: an audio clip with shouting and a camera event were correlated at the bus stop.',
      category: 'violence', subtype: 'possible_fight', lat: 17.3905, lng: 78.5015, locationLabel: 'Bus Stop, Sector 7',
      status: 'resolved', verificationStatus: 'verified', isPublic: true, assignedService: 'Police', assignedTo: policeId,
      events: [
        { status: 'pending_verification', plus: 0, note: 'Incident created from simulated audio and video signals. Awaiting human verification.', by: null },
        { status: 'verified', plus: 2.6, note: 'Review of both clips indicated a physical altercation.', by: policeId },
        { status: 'dispatched', plus: 2.9, note: 'Simulated test dispatch to the police desk.', by: null },
        { status: 'acknowledged', plus: 4.8, note: 'Patrol acknowledged the simulated alert.', by: policeId },
        { status: 'in_progress', plus: 9.5, note: 'Patrol reached the bus stop and separated the group.', by: policeId },
        { status: 'resolved', plus: 22.0, note: 'Group dispersed; no serious injuries. Two people advised to file a complaint.', by: policeId },
      ],
      feedback: { verdict: 'genuine', notes: 'Demo review: audio and video evidence were consistent.' },
      signals: [
        { sourceType: 'audio', title: 'Aggressive shouting detected', summary: 'Simulated audio clip contained aggressive shouting and sounds of a scuffle.', confidence: 0.76 },
        { sourceType: 'video', title: 'Possible physical fight', summary: 'Simulated camera event at the bus stop indicated a possible physical fight.', confidence: 0.73, details: { cameraLabel: 'CCTV Bus Stop Sector 7' } },
      ],
    },
    {
      id: 'inc_seed_gas', detectedAt: agoMs({ days: 2, hours: 6, minutes: 10 }), title: 'Gas leak near industrial block (demo)',
      description: 'Simulated demo record: a gas sensor reading and a text report were correlated near an industrial block.',
      category: 'other', subtype: 'gas_leak', lat: 17.4512, lng: 78.4312, locationLabel: 'Industrial Estate Sector 4',
      status: 'resolved', verificationStatus: 'verified', isPublic: true, assignedService: 'Fire & Rescue, Police', assignedTo: responderId,
      events: [
        { status: 'pending_verification', plus: 0, note: 'Incident created from simulated gas sensor and text signals. Awaiting human verification.', by: null },
        { status: 'verified', plus: 2.0, note: 'Gas reading and smell report confirmed by the duty officer.', by: policeId },
        { status: 'dispatched', plus: 2.3, note: 'Simulated test dispatch to fire and police desks.', by: null },
        { status: 'acknowledged', plus: 5.4, note: 'Fire unit acknowledged the simulated alert.', by: responderId },
        { status: 'in_progress', plus: 8.1, note: 'Area cordoned; crew checking the pipeline joint.', by: responderId },
        { status: 'resolved', plus: 41.0, note: 'Leaking valve isolated and repaired by utility staff. Area declared safe.', by: responderId },
      ],
      feedback: { verdict: 'genuine', notes: 'Demo review: sensor threshold crossed and a matching report was received.' },
      signals: [
        { sourceType: 'sensor', title: 'Possible gas leakage', summary: 'ESP32 Gas Monitor D (simulated) recorded 610 ppm gas, above the 400 ppm threshold.', confidence: 0.89 },
        { sourceType: 'text', title: 'Possible gas leakage', summary: 'Text report: "Strong smell of gas near the industrial block, people are moving away."', confidence: 0.84 },
      ],
    },
    {
      id: 'inc_seed_crowd', detectedAt: agoMs({ days: 1, hours: 4, minutes: 5 }), title: 'Crowd surge at festival gate (demo)',
      description: 'Simulated demo record: unusual crowd movement from a camera event and abnormal vibration were flagged for human verification.',
      category: 'other', subtype: 'crowd_panic', lat: 17.4385, lng: 78.4695, locationLabel: 'Festival Grounds, Gate 3',
      status: 'resolved', verificationStatus: 'verified', isPublic: true, assignedService: 'Police, Medical / Ambulance', assignedTo: policeId,
      events: [
        { status: 'pending_verification', plus: 0, note: 'Simulated crowd-movement signal and vibration reading flagged for review.', by: null },
        { status: 'verified', plus: 1.6, note: 'Operators reviewed the simulated feed and confirmed crowd pressure at Gate 3.', by: policeId },
        { status: 'dispatched', plus: 1.9, note: 'Simulated test dispatch to police and medical desks.', by: null },
        { status: 'acknowledged', plus: 2.8, note: 'Crowd-control patrol acknowledged the simulated alert.', by: policeId },
        { status: 'in_progress', plus: 4.4, note: 'Gate 3 opened as an exit route; marshals redirecting the crowd.', by: policeId },
        { status: 'resolved', plus: 17.6, note: 'Crowd pressure reduced. Three people with minor bruises treated on site.', by: policeId },
      ],
      feedback: { verdict: 'genuine', notes: 'Demo review: camera event and vibration matched the same crowd surge.' },
      signals: [
        { sourceType: 'video', title: 'Possible crowd surge or panic', summary: 'Simulated camera event detected unusual crowd movement near Gate 3 of the festival grounds.', confidence: 0.79, details: { cameraLabel: 'CCTV Festival Gate 3' } },
        { sourceType: 'sensor', title: 'Abnormal vibration detected', summary: 'ESP32 vibration sensor (simulated) recorded sustained pressure-like vibration above threshold near Gate 3.', confidence: 0.72 },
      ],
    },
    {
      id: 'inc_seed_bag', detectedAt: agoMs({ hours: 20 }), title: 'Unattended bag near station entrance (demo)',
      description: 'Simulated demo record: a suspicious-activity camera event was reviewed and marked as a false alarm.',
      category: 'suspicious', subtype: 'suspicious_activity', lat: 17.3685, lng: 78.4855, locationLabel: 'Station Entrance, Old Town',
      status: 'false_alert', verificationStatus: 'false_alert', isPublic: false, assignedTo: null,
      events: [
        { status: 'pending_verification', plus: 0, note: 'Incident created from a simulated suspicious-activity camera event. Awaiting review.', by: null },
        { status: 'false_alert', plus: 7.5, note: 'Reviewed footage and on-site check: the bag belonged to a shop worker. Marked as a false alarm.', by: policeId },
      ],
      feedback: { verdict: 'false', notes: 'Demo review: unattended bag was benign. Keep as negative feedback; do not retrain or deploy automatically.' },
      signals: [
        { sourceType: 'video', title: 'Suspicious activity reported', summary: 'Simulated camera event flagged a bag left near the station entrance.', confidence: 0.66, details: { cameraLabel: 'CCTV Old Town Station' } },
      ],
    },
    {
      id: 'inc_seed_skid', detectedAt: agoMs({ days: 3, hours: 1, minutes: 30 }), title: 'Minor two-wheeler skid (demo)',
      description: 'Simulated demo record: a low-confidence text report about a minor skid near the college junction.',
      category: 'accident', subtype: 'minor_accident', lat: 17.4325, lng: 78.4890, locationLabel: 'College Junction',
      status: 'resolved', verificationStatus: 'verified', isPublic: true, assignedService: 'Police, Medical / Ambulance', assignedTo: responderId,
      events: [
        { status: 'pending_verification', plus: 0, note: 'Low-confidence text report received. Awaiting human verification.', by: null },
        { status: 'verified', plus: 1.5, note: 'Call-back and nearby patrol confirmed a minor skid with no traffic blockage.', by: policeId },
        { status: 'dispatched', plus: 1.8, note: 'Simulated test dispatch to the medical desk.', by: null },
        { status: 'acknowledged', plus: 4.2, note: 'Medical unit acknowledged the simulated alert.', by: responderId },
        { status: 'in_progress', plus: 5.1, note: 'Unit checking the rider at the roadside.', by: responderId },
        { status: 'resolved', plus: 14.3, note: 'Rider had minor bruises and declined hospital transport.', by: responderId },
      ],
      feedback: { verdict: 'inconclusive', notes: 'Demo review: genuine minor incident, but the report lacked detail. Inconclusive as training feedback.' },
      signals: [
        { sourceType: 'text', title: 'Minor road accident reported', summary: 'Text report: "A two-wheeler skidded near the college junction. The rider is sitting up and seems safe."', confidence: 0.52 },
      ],
    },
    {
      id: 'inc_seed_market', detectedAt: agoMs({ minutes: 28 }), title: 'Ongoing medical emergency at market (demo)',
      description: 'Simulated demo record: citizen SOS and a text report are being handled as an in-progress medical response.',
      category: 'medical', subtype: 'medical_distress', lat: 17.3945, lng: 78.4665, locationLabel: 'Market Road, Near Clock Tower',
      status: 'in_progress', verificationStatus: 'verified', isPublic: true, assignedService: 'Medical / Ambulance', assignedTo: responderId,
      ownerId: citizenId, createdBy: citizenId,
      events: [
        { status: 'pending_verification', plus: 0, note: 'Citizen SOS and text report received. Awaiting confirmation.', by: null },
        { status: 'verified', plus: 1.5, note: 'Citizen confirmed the emergency by pressing “Send now”.', by: responderId },
        { status: 'dispatched', plus: 1.7, note: 'Simulated test dispatch to the medical desk.', by: null },
        { status: 'acknowledged', plus: 4.0, note: 'Medical unit acknowledged the simulated alert.', by: responderId },
        { status: 'in_progress', plus: 5.7, note: 'Medical team reached the patient near the clock tower.', by: responderId },
      ],
      signals: [
        { sourceType: 'sos', title: 'Emergency SOS activation', summary: 'Citizen activated SOS at Market Road and shared location. Description: “My friend is having chest pain and difficulty breathing.”', confidence: 0.96 },
        { sourceType: 'text', title: 'Medical emergency reported', summary: 'Text report: "My friend is having chest pain and difficulty breathing near the clock tower. We need immediate medical assistance."', confidence: 0.92 },
      ],
    },
    {
      id: 'inc_seed_pending_fight', detectedAt: agoMs({ minutes: 11 }), title: 'Possible fight near parking lot (demo)',
      description: 'Simulated demo record awaiting human verification: audio and video signals indicate a possible fight near the parking lot.',
      category: 'violence', subtype: 'possible_fight', lat: 17.4550, lng: 78.5350, locationLabel: 'Parking Lot, Riverside Market',
      status: 'pending_verification', verificationStatus: 'pending_verification', isPublic: false,
      events: [{ status: 'pending_verification', plus: 0, note: 'Incident created from simulated audio and video signals. Awaiting human verification.', by: null }],
      signals: [
        { sourceType: 'audio', title: 'Aggressive shouting detected', summary: 'Simulated audio clip contained aggressive shouting and a distress call.', confidence: 0.75 },
        { sourceType: 'video', title: 'Possible physical fight', summary: 'Simulated camera event at the riverside parking lot indicated a possible physical fight.', confidence: 0.71, details: { cameraLabel: 'CCTV Riverside Parking' } },
      ],
    },
    {
      id: 'inc_seed_pending_smoke', detectedAt: agoMs({ minutes: 5 }), title: 'Smoke reported from apartment (demo)',
      description: 'Simulated demo record awaiting human verification: a citizen text report describes smoke from an apartment block.',
      category: 'fire', subtype: 'building_fire', lat: 17.3580, lng: 78.5120, locationLabel: 'Lakeview Apartments, Block C',
      status: 'pending_verification', verificationStatus: 'pending_verification', isPublic: false, ownerId: citizen2Id, createdBy: citizen2Id,
      events: [{ status: 'pending_verification', plus: 0, note: 'Incident created from a text report. Awaiting human verification.', by: null }],
      signals: [
        { sourceType: 'text', title: 'Possible building fire', summary: 'Text report: "Smoke is coming from the third floor of Block C at Lakeview Apartments. I can see it from the road."', confidence: 0.82 },
      ],
    },
    {
      id: 'inc_seed_pending_vibration', detectedAt: agoMs({ minutes: 16 }), title: 'Abnormal vibration on old bridge (demo)',
      description: 'Simulated demo record awaiting human verification: a bridge vibration sensor crossed its configured threshold.',
      category: 'other', subtype: 'abnormal_vibration', lat: 17.3600, lng: 78.4200, locationLabel: 'Old Bridge North',
      status: 'pending_verification', verificationStatus: 'pending_verification', isPublic: false,
      events: [{ status: 'pending_verification', plus: 0, note: 'Incident created from a simulated vibration sensor threshold. Awaiting human verification.', by: null }],
      signals: [
        { sourceType: 'sensor', title: 'Abnormal vibration detected', summary: 'ESP32 vibration sensor (simulated) recorded sustained vibration above threshold on the old bridge.', confidence: 0.69 },
      ],
    },
  ];

  for (const spec of seedSpecs) {
    const suffix = { inc_seed_road: 'D001', inc_seed_fire: 'D002', inc_seed_medical: 'D003', inc_seed_fight: 'D004', inc_seed_gas: 'D005', inc_seed_crowd: 'D006', inc_seed_bag: 'D007', inc_seed_skid: 'D008', inc_seed_market: 'D009', inc_seed_pending_fight: 'D010', inc_seed_pending_smoke: 'D011', inc_seed_pending_vibration: 'D012' }[spec.id];
    seedIncident({ ...spec, code: codes(spec.detectedAt, suffix) }, { adminId, policeId, responderId, config });
  }

  // Welcome / demo notifications
  createWelcomeNotification({ userId: adminId, role: 'admin', title: 'Demo environment ready', body: '12 sample incidents, 6 simulated ESP32 devices and 8 demo scenarios are loaded. Simulated records are clearly labelled. No real agencies will be contacted.', template: 'welcome', createdAt: agoMs({ minutes: 6 }) });
  createWelcomeNotification({ userId: policeId, role: 'police', title: '2 simulated incidents need verification', body: 'A possible fight near Riverside Market and smoke at Lakeview Apartments are waiting for human verification. Review the signals before any escalation.', template: 'incident_review', priority: 'high', createdAt: agoMs({ minutes: 5 }) });
  createWelcomeNotification({ userId: responderId, role: 'responder', title: 'Medical response in progress (demo)', body: 'Incident at Market Road, Near Clock Tower is in progress. Update the response status when the simulated scene is resolved.', template: 'incident_status', priority: 'high', createdAt: agoMs({ minutes: 4 }) });
  createWelcomeNotification({ userId: citizenId, role: 'citizen', title: 'Trusted contacts ready (simulated)', body: 'Asha Mehta and Vikram Mehta are configured as trusted contacts. Silent SOS records a simulated alert for them in your notification centre. No real SMS is sent.', template: 'trusted_contact', createdAt: agoMs({ minutes: 3 }) });
  createWelcomeNotification({ userId: citizen2Id, role: 'citizen', title: 'Welcome to Sentinel AI', body: 'You can send an SOS, submit emergency reports and upload media from the AI Detection Centre. Simulated demo data is labelled throughout the app.', template: 'welcome', createdAt: agoMs({ minutes: 2 }) });

  // Seed a few audit entries
  run('INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', uid('aud'), adminId, 'demo.seed', 'system', 'seed', JSON.stringify({ incidents: seedSpecs.length, sensors: SEED_SENSORS.length, users: SEED_USERS.length, note: 'Demo data loaded. All seeded events are simulated.' }), '127.0.0.1', nowStr);
  return true;
}

export function seedIfNeeded() {
  const count = Number(get('SELECT COUNT(*) AS c FROM users').c);
  if (count === 0) {
    const ok = seedDatabase({ reset: false });
    if (ok) console.log('[seed] Demo database initialised with sample users, incidents, sensors and contacts.');
    return ok;
  }
  return false;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const reset = process.argv.includes('--reset');
  const seeded = seedDatabase({ reset });
  if (seeded) console.log(`[seed] Database seeded${reset ? ' (reset first)' : ''}. Demo accounts: admin@sentinel.demo / Admin@123, police@sentinel.demo / Police@123, responder@sentinel.demo / Responder@123, citizen@sentinel.demo / Citizen@123`);
  else console.log('[seed] Users already exist. Run with --reset to recreate demo data.');
}

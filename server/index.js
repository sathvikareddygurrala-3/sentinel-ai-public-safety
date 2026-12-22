import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { all, get, run, uid, nowIso, parseJson, DB_PATH, UPLOAD_DIR, ROOT_DIR } from './db.js';
import { auth, allow, signToken, publicUser, hashPassword, checkPassword, ensureAccountFields, audit, JWT_SECRET } from './auth.js';
import { ROLE_DEFINITIONS, getConfig, updateConfig, validateConfigPatch } from './config.js';
import { ingestSignal, getIncidentFull, listIncidents, addHistory, getHistory, getEvidenceForIncident, mapEvidenceRow, mapSignalRow } from './correlation.js';
import { analyzeText, analyzeAudio, analyzeVideo, buildPreset, validateMediaFile, mediaKindFor, AI_DISCLAIMER } from './ai.js';
import { CATEGORY_LABELS, servicesForIncident, serviceLabels, recommendedResponseFor, haversineMeters } from './scoring.js';
import { dispatchSimulatedNotifications, notifyTrustedContacts, listNotificationsForUser, mapNotification } from './notifications.js';
import { initRealtime, sendIncidentEvent, sendToUser, sendToRoles, onlineCount } from './realtime.js';
import { seedIfNeeded } from './seed.js';
import { listDevices, getDeviceRow, mapDevice, getLatestReading, listReadings, listEvents, ingestTelemetry, simulateSensorEvent, registerDevice, updateDevice, startSensorSimulator } from './sensors.js';
import { startMqttBridge } from './mqttBridge.js';

const parsedPort = Number(process.env.PORT);
const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 4000;
const DEMO_CITIZEN_ID = 'usr_citizen_demo';
const CITY_FALLBACK = { lat: 17.3850, lng: 78.4867 };

// Ensure schema/seed exist before the server starts handling requests.
seedIfNeeded();

const app = express();
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors());
app.use(express.json({ limit: '2mb' }));

const httpError = (status, message) => Object.assign(new Error(message), { status });
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const round = (v, d = 2) => { const m = 10 ** d; return Math.round(v * m) / m; };

/* ------------------------------------------------------------------ */
/* UPLOAD STORAGE                                                      */
/* ------------------------------------------------------------------ */

function safeExt(name) {
  const m = String(name || '').toLowerCase().match(/\.([a-z0-9]{1,6})$/);
  return m ? `.${m[1]}` : '';
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, `${randomUUID()}${safeExt(file.originalname)}`),
});
const upload = multer({ storage, limits: { fileSize: 30 * 1024 * 1024, files: 1 } });

function safeUnlink(filePath) {
  try { fs.unlinkSync(filePath); } catch { /* noop */ }
}

function hashFile(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function cleanText(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

function strictBool(value) {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function parseCoords(body) {
  const rawLat = body?.lat ?? body?.latitude;
  const rawLng = body?.lng ?? body?.longitude;
  const hasLat = rawLat !== undefined && rawLat !== null && rawLat !== '';
  const hasLng = rawLng !== undefined && rawLng !== null && rawLng !== '';
  if (!hasLat && !hasLng) return { lat: null, lng: null };
  if (!hasLat || !hasLng) throw httpError(400, 'Provide both latitude and longitude, or neither.');
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw httpError(400, 'Latitude must be between -90 and 90 and longitude between -180 and 180.');
  }
  return { lat, lng };
}

function labelFor(lat, lng, provided, fallback = 'Location not provided') {
  const label = cleanText(provided, 140);
  if (label) return label;
  if (lat !== null && lng !== null) return `Shared location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  return fallback;
}

function recordLocation(userId, incidentId, lat, lng, label, accuracy, source) {
  if (lat === null || lng === null) return;
  run(
    'INSERT INTO location_records (id, user_id, incident_id, latitude, longitude, label, accuracy, source, consent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
    uid('loc'), userId ?? null, incidentId ?? null, lat, lng, label ?? null, accuracy ?? null, source ?? 'manual_or_browser_consent', nowIso(),
  );
}

/* ------------------------------------------------------------------ */
/* SHARED MAPPERS                                                      */
/* ------------------------------------------------------------------ */

function mapContact(row) {
  if (!row) return null;
  return {
    id: row.id, serviceType: row.service_type, name: row.name, phone: row.phone, alternatePhone: row.alternate_phone,
    address: row.address, city: row.city,
    lat: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    lng: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    verified: !!row.verified, isTest: !!row.is_test, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function mapTrustedContact(row) {
  return { id: row.id, userId: row.user_id, name: row.name, phone: row.phone, relationship: row.relationship, createdAt: row.created_at };
}

function mapCommunityReport(row) {
  return {
    id: row.id, userId: row.user_id, userName: row.user_name || null, hazardType: row.hazard_type, description: row.description,
    lat: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    lng: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    locationLabel: row.location_label, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function mapAnalysis(row) {
  if (!row) return null;
  const details = parseJson(row.details_json, {});
  return {
    id: row.id, uploadId: row.upload_id, userId: row.user_id, sourceType: row.source_type, category: row.category, subtype: row.subtype,
    confidence: Number(row.confidence || 0), emergencyType: row.emergency_type, urgency: row.urgency, recommendedAction: row.recommended_action,
    modelName: row.model_name, engine: row.engine, engineNote: details.engineNote || null, extraNote: details.extraNote || null,
    isSimulated: !!row.is_simulated, labels: parseJson(row.labels_json, []), extracted: parseJson(row.extracted_json, {}), details,
    incidentId: row.incident_id, incidentCode: row.incident_code || null, fileName: row.file_name || details.fileName || null, createdAt: row.created_at,
  };
}

function getAnalysisById(id) {
  return mapAnalysis(get('SELECT a.*, i.code AS incident_code, up.original_name AS file_name FROM analyses a LEFT JOIN incidents i ON i.id = a.incident_id LEFT JOIN uploads up ON up.id = a.upload_id WHERE a.id = ?', id));
}

function insertAnalysisRecord({ uploadId = null, userId, analysis, extracted = {}, incidentId = null, createdAt, extraDetails = {} }) {
  const id = uid('anl');
  const details = { ...(analysis.details || {}), engineNote: analysis.engineNote || null, extraNote: analysis.extraNote || null, ...extraDetails };
  run(
    `INSERT INTO analyses (id, upload_id, user_id, source_type, category, subtype, confidence, emergency_type, urgency, recommended_action, model_name, engine, is_simulated, labels_json, extracted_json, details_json, incident_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, uploadId, userId ?? null, analysis.sourceType, analysis.category, analysis.subtype, analysis.confidence, analysis.emergencyType,
    analysis.urgency, analysis.recommendedAction, analysis.modelName, analysis.engine, analysis.isSimulated ? 1 : 0,
    JSON.stringify(analysis.labels || []), JSON.stringify(extracted || {}), JSON.stringify(details), incidentId, createdAt,
  );
  return id;
}

function ingestOptsForUser(user, extra = {}) {
  return { createdBy: user?.id ?? null, ownerId: user?.role === 'citizen' ? user.id : null, ...extra };
}

/* ------------------------------------------------------------------ */
/* HEALTH                                                              */
/* ------------------------------------------------------------------ */

app.get('/api/health', (req, res) => {
  res.json({
    ok: true, name: 'Sentinel AI API', time: nowIso(), database: 'sqlite', onlineClients: onlineCount(),
    modes: { ai: 'rule-based fallback (not a validated model)', notifications: 'simulated test delivery only', sensors: 'ESP32 HTTP (+ optional MQTT bridge)' },
    disclaimer: AI_DISCLAIMER,
  });
});

/* ------------------------------------------------------------------ */
/* AUTH                                                                */
/* ------------------------------------------------------------------ */

app.post('/api/auth/register', (req, res) => {
  const name = cleanText(req.body?.name, 80);
  const email = cleanText(req.body?.email, 160).toLowerCase();
  const password = String(req.body?.password || '');
  const errors = ensureAccountFields(email, password);
  if (name.length < 2) errors.unshift('Name must be at least 2 characters.');
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  if (get('SELECT id FROM users WHERE email = ?', email)) return res.status(409).json({ error: 'An account with this email already exists.' });
  const now = nowIso();
  const id = uid('usr');
  run(
    'INSERT INTO users (id, name, email, password_hash, role, phone, city, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
    id, name, email, hashPassword(password), 'citizen', cleanText(req.body?.phone, 30) || null, cleanText(req.body?.city, 80) || null, now, now,
  );
  const row = get('SELECT * FROM users WHERE id = ?', id);
  const user = publicUser(row);
  audit(req, 'auth.register', 'user', id, { role: 'citizen' });
  return res.status(201).json({ token: signToken(user), user });
});

app.post('/api/auth/login', (req, res) => {
  const email = cleanText(req.body?.email, 160).toLowerCase();
  const password = String(req.body?.password || '');
  const row = get('SELECT * FROM users WHERE email = ?', email);
  if (!row || !checkPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (!row.is_active) return res.status(403).json({ error: 'This account is deactivated. Contact an administrator.' });
  audit({ user: { id: row.id }, ip: req.ip }, 'auth.login', 'user', row.id, { role: row.role });
  return res.json({ token: signToken(row), user: publicUser(row) });
});

app.get('/api/auth/me', auth, (req, res) => res.json({ user: req.user }));

/* ------------------------------------------------------------------ */
/* USERS AND ROLES (ADMIN)                                             */
/* ------------------------------------------------------------------ */

app.get('/api/users', auth, allow('admin'), (req, res) => {
  const users = all('SELECT * FROM users ORDER BY created_at ASC').map(publicUser);
  res.json({ users });
});

app.get('/api/roles', auth, allow('admin'), (req, res) => {
  const roles = all('SELECT * FROM roles ORDER BY key ASC').map((r) => ({
    key: r.key, label: r.label, description: r.description, permissions: parseJson(r.permissions_json, []),
  }));
  res.json(roles);
});

app.patch('/api/users/:id', auth, allow('admin'), (req, res) => {
  const row = get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!row) return res.status(404).json({ error: 'User not found.' });
  const patch = req.body || {};
  const errors = [];
  let name = row.name;
  let role = row.role;
  let isActive = row.is_active;
  let phone = row.phone;
  let city = row.city;
  if (patch.name !== undefined) {
    name = cleanText(patch.name, 80);
    if (name.length < 2) errors.push('Name must be at least 2 characters.');
  }
  if (patch.role !== undefined) {
    if (!ROLE_DEFINITIONS[patch.role]) errors.push('Unknown role.');
    else if (row.id === req.user.id && patch.role !== row.role) errors.push('You cannot change your own administrator role.');
    else role = patch.role;
  }
  if (patch.isActive !== undefined) {
    const next = strictBool(patch.isActive);
    if (row.id === req.user.id && !next) errors.push('You cannot deactivate your own account.');
    else isActive = next ? 1 : 0;
  }
  if (patch.phone !== undefined) phone = cleanText(patch.phone, 30) || null;
  if (patch.city !== undefined) city = cleanText(patch.city, 80) || null;
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  run('UPDATE users SET name = ?, role = ?, is_active = ?, phone = ?, city = ?, updated_at = ? WHERE id = ?', name, role, isActive, phone, city, nowIso(), row.id);
  audit(req, 'user.update', 'user', row.id, { name, role, isActive: !!isActive });
  res.json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', row.id)) });
});

/* ------------------------------------------------------------------ */
/* EMERGENCY CONTACTS AND NEARBY FACILITIES                            */
/* ------------------------------------------------------------------ */

const CONTACT_TYPES = ['police', 'medical', 'fire', 'disaster', 'admin_ops', 'other'];

function contactPayload(body, existing = null) {
  const errors = [];
  const out = existing ? {
    service_type: existing.service_type, name: existing.name, phone: existing.phone, alternate_phone: existing.alternate_phone,
    address: existing.address, city: existing.city, latitude: existing.latitude, longitude: existing.longitude,
    verified: existing.verified, is_test: existing.is_test,
  } : { service_type: null, name: null, phone: null, alternate_phone: null, address: null, city: null, latitude: null, longitude: null, verified: 0, is_test: 0 };
  if (!existing || body.serviceType !== undefined) {
    if (!CONTACT_TYPES.includes(body.serviceType)) errors.push('Service type is invalid.');
    else out.service_type = body.serviceType;
  }
  if (!existing || body.name !== undefined) {
    out.name = cleanText(body.name, 120);
    if (out.name.length < 2) errors.push('Contact name must be at least 2 characters.');
  }
  if (!existing || body.phone !== undefined) {
    out.phone = cleanText(body.phone, 30);
    if (!/^[0-9+\-() ]{3,30}$/.test(out.phone)) errors.push('Enter a valid phone number (digits, spaces, +, -, parentheses).');
  }
  if (body.alternatePhone !== undefined) out.alternate_phone = cleanText(body.alternatePhone, 30) || null;
  if (body.address !== undefined) out.address = cleanText(body.address, 200) || null;
  if (body.city !== undefined) out.city = cleanText(body.city, 80) || null;
  if (body.lat !== undefined || body.lng !== undefined) {
    const coords = parseCoords({ lat: body.lat ?? null, lng: body.lng ?? null });
    out.latitude = coords.lat;
    out.longitude = coords.lng;
  }
  if (body.verified !== undefined) out.verified = strictBool(body.verified) ? 1 : 0;
  if (body.isTest !== undefined) out.is_test = strictBool(body.isTest) ? 1 : 0;
  return { out, errors };
}

app.get('/api/contacts', auth, (req, res) => {
  let contacts = all('SELECT * FROM emergency_contacts ORDER BY service_type ASC, is_test ASC, name ASC').map(mapContact);
  if (req.query.lat !== undefined && req.query.lng !== undefined) {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      contacts = contacts.map((c) => ({ ...c, distanceKm: c.lat !== null && c.lng !== null ? round(haversineMeters(lat, lng, c.lat, c.lng) / 1000, 1) : null }));
    }
  }
  res.json(contacts);
});

app.post('/api/contacts', auth, allow('admin'), (req, res) => {
  const { out, errors } = contactPayload(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  const id = uid('con');
  const now = nowIso();
  run(
    `INSERT INTO emergency_contacts (id, service_type, name, phone, alternate_phone, address, city, latitude, longitude, verified, is_test, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, out.service_type, out.name, out.phone, out.alternate_phone, out.address, out.city, out.latitude, out.longitude, out.verified, out.is_test, req.user.id, now, now,
  );
  audit(req, 'contact.create', 'emergency_contact', id, { name: out.name, serviceType: out.service_type, isTest: !!out.is_test });
  res.status(201).json(mapContact(get('SELECT * FROM emergency_contacts WHERE id = ?', id)));
});

app.patch('/api/contacts/:id', auth, allow('admin'), (req, res) => {
  const row = get('SELECT * FROM emergency_contacts WHERE id = ?', req.params.id);
  if (!row) return res.status(404).json({ error: 'Emergency contact not found.' });
  const { out, errors } = contactPayload(req.body || {}, row);
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  run(
    `UPDATE emergency_contacts SET service_type = ?, name = ?, phone = ?, alternate_phone = ?, address = ?, city = ?, latitude = ?, longitude = ?, verified = ?, is_test = ?, updated_at = ? WHERE id = ?`,
    out.service_type, out.name, out.phone, out.alternate_phone, out.address, out.city, out.latitude, out.longitude, out.verified, out.is_test, nowIso(), row.id,
  );
  audit(req, 'contact.update', 'emergency_contact', row.id, { name: out.name, verified: !!out.verified, isTest: !!out.is_test });
  res.json(mapContact(get('SELECT * FROM emergency_contacts WHERE id = ?', row.id)));
});

app.delete('/api/contacts/:id', auth, allow('admin'), (req, res) => {
  const row = get('SELECT * FROM emergency_contacts WHERE id = ?', req.params.id);
  if (!row) return res.status(404).json({ error: 'Emergency contact not found.' });
  run('DELETE FROM emergency_contacts WHERE id = ?', row.id);
  audit(req, 'contact.delete', 'emergency_contact', row.id, { name: row.name });
  res.json({ ok: true });
});

const facilityCache = new Map();

async function fetchOverpassFacilities(lat, lng, radius) {
  const query = `[out:json][timeout:8];(nwr["amenity"="hospital"](around:${radius},${lat},${lng});nwr["amenity"="police"](around:${radius},${lat},${lng});nwr["amenity"="fire_station"](around:${radius},${lat},${lng}););out center tags 30;`;
  const url = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': 'SentinelAI-PublicSafety-Demo/1.0' },
      body: new URLSearchParams({ data: query }).toString(),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Overpass returned HTTP ${response.status}`);
    const json = await response.json();
    const typeMap = { hospital: 'medical', police: 'police', fire_station: 'fire' };
    const seen = new Set();
    const facilities = [];
    for (const el of json.elements || []) {
      const tags = el.tags || {};
      const type = typeMap[tags.amenity];
      const flat = el.lat ?? el.center?.lat;
      const flng = el.lon ?? el.center?.lon;
      if (!type || !Number.isFinite(flat) || !Number.isFinite(flng)) continue;
      const name = tags.name || (type === 'medical' ? 'Hospital (unnamed on map)' : type === 'police' ? 'Police station (unnamed on map)' : 'Fire station (unnamed on map)');
      const key = `${type}:${name}:${Number(flat).toFixed(3)}:${Number(flng).toFixed(3)}`;
      if (seen.has(key)) continue;
      const dist = haversineMeters(lat, lng, Number(flat), Number(flng));
      if (dist > radius + 250) continue;
      seen.add(key);
      const address = [tags['addr:housenumber'], tags['addr:street'], tags['addr:suburb'], tags['addr:city']].filter(Boolean).join(', ');
      facilities.push({ id: key, type, name, lat: Number(flat), lng: Number(flng), address: address || null, phone: tags.phone || tags['contact:phone'] || null, distanceKm: round(dist / 1000, 1), source: 'openstreetmap' });
    }
    facilities.sort((a, b) => a.distanceKm - b.distanceKm);
    return facilities.slice(0, 24);
  } finally {
    clearTimeout(timer);
  }
}

function fallbackFacilities(lat, lng, radius) {
  const minRadiusKm = Math.max(radius / 1000, 8);
  return all("SELECT * FROM emergency_contacts WHERE verified = 1 AND is_test = 0 AND latitude IS NOT NULL AND longitude IS NOT NULL AND service_type IN ('police','medical','fire')")
    .map((c) => {
      const distanceKm = haversineMeters(lat, lng, Number(c.latitude), Number(c.longitude)) / 1000;
      return { id: c.id, type: c.service_type, name: c.name, lat: Number(c.latitude), lng: Number(c.longitude), address: [c.address, c.city].filter(Boolean).join(', ') || null, phone: c.phone, distanceKm: round(distanceKm, 1), source: 'configured' };
    })
    .filter((f) => f.distanceKm <= minRadiusKm * 2)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 12);
}

app.get('/api/facilities/nearby', auth, ah(async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }
  const radius = Math.max(500, Math.min(10000, Number(req.query.radius || 4000)));
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)},${radius}`;
  const cached = facilityCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
    return res.json({ ...cached.data, cached: true });
  }
  try {
    const facilities = await fetchOverpassFacilities(lat, lng, radius);
    const data = {
      source: 'openstreetmap', facilities, radiusMeters: radius,
      notice: 'Facilities are from OpenStreetMap and may be incomplete. The nearest facility is not necessarily open, available or able to respond. Contact details are shown only when present in verified sources.',
      fetchedAt: nowIso(),
    };
    facilityCache.set(cacheKey, { at: Date.now(), data });
    return res.json({ ...data, cached: false });
  } catch (err) {
    console.warn('[facilities] OpenStreetMap lookup failed:', err.name === 'AbortError' ? 'timeout' : err.message);
    const facilities = fallbackFacilities(lat, lng, radius);
    return res.json({
      source: 'configured_fallback', facilities, radiusMeters: radius, cached: false, fetchedAt: nowIso(),
      notice: 'OpenStreetMap facility search is unavailable right now. Showing configured verified contacts instead. Availability is not confirmed — never assume the nearest facility is open or able to respond.',
    });
  }
}));

/* ------------------------------------------------------------------ */
/* INCIDENTS                                                           */
/* ------------------------------------------------------------------ */

function canAccessIncident(user, incident) {
  if (!incident) return false;
  if (user.role !== 'citizen') return true;
  return incident.ownerId === user.id || incident.createdBy === user.id || incident.isPublic;
}

function canManageEvidence(user, incident, evidence = null) {
  if (!incident) return false;
  if (evidence?.accessLevel === 'restricted') return user.role === 'admin' || incident.ownerId === user.id || evidence.uploadedBy === user.id;
  if (user.role !== 'citizen') return true;
  return incident.ownerId === user.id || incident.createdBy === user.id;
}

app.get('/api/incidents', auth, (req, res) => {
  const user = req.user;
  const where = [];
  const params = [];
  const q = req.query;
  const mapScope = q.scope === 'map';

  if (user.role === 'citizen' && mapScope) {
    where.push('i.is_public = 1');
  } else if (user.role === 'citizen' && q.mine !== '0') {
    where.push('(i.owner_id = ? OR i.created_by = ?)');
    params.push(user.id, user.id);
  } else if (q.mine === '1') {
    where.push('(i.owner_id = ? OR i.created_by = ?)');
    params.push(user.id, user.id);
  }
  if (q.assigned === 'me') { where.push('i.assigned_to = ?'); params.push(user.id); }
  if (q.category) { where.push('i.category = ?'); params.push(String(q.category)); }
  if (q.risk) { where.push('i.risk_level = ?'); params.push(String(q.risk)); }
  if (q.status) { where.push('i.status = ?'); params.push(String(q.status)); }
  if (q.verification) { where.push('i.verification_status = ?'); params.push(String(q.verification)); }
  if (q.from) { where.push('i.detected_at >= ?'); params.push(`${String(q.from).slice(0, 10)}T00:00:00.000Z`); }
  if (q.to) { where.push('i.detected_at <= ?'); params.push(`${String(q.to).slice(0, 10)}T23:59:59.999Z`); }
  if (q.q) {
    const like = `%${String(q.q).slice(0, 80)}%`;
    where.push('(i.title LIKE ? OR i.description LIKE ? OR i.code LIKE ? OR i.location_label LIKE ? OR i.subtype LIKE ?)');
    params.push(like, like, like, like, like);
  }
  const limit = mapScope ? Math.min(500, Number(q.limit) || 500) : Math.min(500, Number(q.limit) || 250);
  res.json(listIncidents({ where, params, limit }));
});

app.get('/api/incidents/:id', auth, (req, res) => {
  const incident = getIncidentFull(req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found.' });
  if (!canAccessIncident(req.user, incident)) return res.status(403).json({ error: 'You do not have access to this incident.' });
  const isOwner = req.user.role !== 'citizen' || incident.ownerId === req.user.id || incident.createdBy === req.user.id;
  const evidence = isOwner ? getEvidenceForIncident(incident.id) : [];
  const feedback = all('SELECT f.*, u.name AS admin_name FROM feedback f LEFT JOIN users u ON u.id = f.admin_id WHERE f.incident_id = ? ORDER BY f.created_at DESC', incident.id).map((f) => ({ id: f.id, incidentId: f.incident_id, adminId: f.admin_id, adminName: f.admin_name || null, verdict: f.verdict, notes: f.notes, createdAt: f.created_at }));
  res.json({ incident, history: getHistory(incident.id), evidence, feedback, canManage: req.user.role !== 'citizen', canViewEvidence: isOwner });
});

const RISK_LEVELS = ['critical', 'high', 'medium', 'low'];

app.patch('/api/incidents/:id/verify', auth, allow('admin', 'police', 'responder'), (req, res) => {
  const incident = getIncidentFull(req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found.' });
  const decision = String(req.body?.decision || '');
  const notes = cleanText(req.body?.notes, 600);
  if (!['verify', 'reject', 'false_alarm'].includes(decision)) return res.status(400).json({ error: 'Decision must be verify, reject or false_alarm.' });

  const closed = ['resolved', 'cancelled', 'false_alert', 'rejected'].includes(incident.status) || ['rejected', 'false_alert', 'cancelled'].includes(incident.verificationStatus);
  if (closed) return res.status(409).json({ error: 'This incident is already closed, rejected or cancelled.' });
  if (incident.status === 'pending_verification' && ['sos', 'silent_sos'].includes(incident.subtype) && incident.cancelDeadline && Date.parse(incident.cancelDeadline) > Date.now()) {
    return res.status(409).json({ error: 'This SOS is still inside its cancellation window. Wait for the citizen to confirm or cancel it.' });
  }
  const now = nowIso();
  const historyNotes = notes || (decision === 'verify' ? 'Verified by a human reviewer.' : decision === 'reject' ? 'Rejected by a human reviewer.' : 'Marked as a false alarm by a human reviewer.');

  if (decision === 'verify') {
    if (incident.verificationStatus === 'verified') return res.status(409).json({ error: 'This incident is already verified and dispatched.' });
    if (incident.status !== 'pending_verification') return res.status(409).json({ error: 'Only incidents pending verification can be verified.' });
    const services = incident.subtype === 'silent_sos' ? ['police'] : servicesForIncident(incident.category, incident.subtype);
    const riskOverride = req.body?.riskOverride;
    let riskLevel = incident.riskLevel;
    let riskScore = incident.riskScore;
    const riskFactors = { ...incident.riskFactors };
    if (riskOverride) {
      if (!RISK_LEVELS.includes(riskOverride)) return res.status(400).json({ error: 'Risk override must be critical, high, medium or low.' });
      riskFactors.override = { from: incident.riskLevel, to: riskOverride, by: req.user.id, byName: req.user.name, at: now, note: notes || 'Risk band adjusted during human verification.' };
      riskLevel = riskOverride;
    }
    const assignedService = serviceLabels(services).join(', ');
    run(
      `UPDATE incidents SET verification_status = 'verified', status = 'dispatched', risk_level = ?, risk_score = ?, verified_at = ?, verified_by = ?, dispatched_at = ?, is_public = ?, assigned_service = ?, risk_factors_json = ?, updated_at = ? WHERE id = ?`,
      riskLevel, riskScore, now, req.user.id, now, incident.subtype === 'silent_sos' ? 0 : 1, assignedService, JSON.stringify(riskFactors), now, incident.id,
    );
    addHistory(incident.id, 'verified', historyNotes, req.user.id, now);
    addHistory(incident.id, 'dispatched', `Simulated test notification queued for ${assignedService}. No real agency was contacted.`, null, now);
    const updated = getIncidentFull(incident.id);
    const dispatch = dispatchSimulatedNotifications(updated, { services, reason: 'human_verified' });
    let trustedContacts = [];
    if (['sos', 'silent_sos'].includes(updated.subtype)) {
      trustedContacts = notifyTrustedContacts(updated, updated.ownerId, { silent: updated.subtype === 'silent_sos' });
    }
    audit(req, 'incident.verify', 'incident', incident.id, { decision, code: incident.code, services, simulated: true, riskOverride: riskOverride || null });
    sendIncidentEvent('incident:update', updated, { correlated: false, verified: true });
    return res.json({ incident: updated, dispatch, trustedContacts });
  }

  if (decision === 'reject') {
    if (incident.status !== 'pending_verification') return res.status(409).json({ error: 'Only pending incidents can be rejected.' });
    run("UPDATE incidents SET verification_status = 'rejected', status = 'cancelled', cancelled_at = ?, is_public = 0, updated_at = ? WHERE id = ?", now, now, incident.id);
    addHistory(incident.id, 'rejected', historyNotes, req.user.id, now);
    audit(req, 'incident.verify', 'incident', incident.id, { decision: 'reject', code: incident.code });
    const updated = getIncidentFull(incident.id);
    sendIncidentEvent('incident:update', updated, { correlated: false });
    return res.json({ incident: updated });
  }

  // false_alarm
  run("UPDATE incidents SET verification_status = 'false_alert', status = 'false_alert', is_public = 0, updated_at = ? WHERE id = ?", now, incident.id);
  addHistory(incident.id, 'false_alert', historyNotes, req.user.id, now);
  audit(req, 'incident.verify', 'incident', incident.id, { decision: 'false_alarm', code: incident.code });
  const updated = getIncidentFull(incident.id);
  sendIncidentEvent('incident:update', updated, { correlated: false });
  return res.json({ incident: updated });
});

const STATUS_TRANSITIONS = {
  dispatched: ['verified'],
  acknowledged: ['verified', 'dispatched'],
  in_progress: ['dispatched', 'acknowledged'],
  resolved: ['dispatched', 'acknowledged', 'in_progress'],
};
const STATUS_LABELS = { pending_verification: 'Pending verification', verified: 'Verified', dispatched: 'Dispatched', acknowledged: 'Acknowledged', in_progress: 'In progress', resolved: 'Resolved', cancelled: 'Cancelled', false_alert: 'False alarm', rejected: 'Rejected' };

app.patch('/api/incidents/:id/status', auth, allow('admin', 'police', 'responder'), (req, res) => {
  const incident = getIncidentFull(req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found.' });
  const status = String(req.body?.status || '');
  const note = cleanText(req.body?.note, 800);
  if (!Object.keys(STATUS_TRANSITIONS).includes(status)) return res.status(400).json({ error: 'Status must be dispatched, acknowledged, in_progress or resolved.' });
  if (['resolved', 'cancelled', 'false_alert', 'rejected'].includes(incident.status)) return res.status(409).json({ error: 'Closed incidents cannot be updated.' });
  if (incident.verificationStatus !== 'verified') return res.status(409).json({ error: 'Verify the incident before changing its response status.' });
  if (incident.status === status) return res.status(409).json({ error: `This incident is already marked as ${STATUS_LABELS[status]}.` });
  if (!STATUS_TRANSITIONS[status].includes(incident.status)) {
    return res.status(409).json({ error: `Cannot move from ${STATUS_LABELS[incident.status] || incident.status} to ${STATUS_LABELS[status]}.` });
  }
  if (status === 'resolved' && note.length < 3) return res.status(400).json({ error: 'Add a short resolution note before resolving the incident.' });

  const now = nowIso();
  const noteText = note || {
    dispatched: 'Dispatched to the configured response service (simulated).',
    acknowledged: 'Responder acknowledged the alert.',
    in_progress: 'Responder is working on the incident.',
    resolved: 'Incident resolved.',
  }[status];
  const sets = ['status = ?', 'updated_at = ?'];
  const params = [status, now];
  if (!incident.assignedTo) { sets.push('assigned_to = ?'); params.push(req.user.id); }
  if (status === 'dispatched' && !incident.dispatchedAt) { sets.push('dispatched_at = ?'); params.push(now); }
  if (['acknowledged', 'in_progress', 'resolved'].includes(status) && !incident.acknowledgedAt) { sets.push('acknowledged_at = ?'); params.push(now); }
  if (['in_progress', 'resolved'].includes(status) && !incident.inProgressAt) { sets.push('in_progress_at = ?'); params.push(now); }
  if (status === 'resolved') { sets.push('resolved_at = ?', 'resolution_notes = ?'); params.push(now, noteText); }
  if (status === 'dispatched' && !incident.assignedService) { sets.push('assigned_service = ?'); params.push(serviceLabels(servicesForIncident(incident.category, incident.subtype)).join(', ')); }
  params.push(incident.id);
  run(`UPDATE incidents SET ${sets.join(', ')} WHERE id = ?`, ...params);
  addHistory(incident.id, status, noteText, req.user.id, now);
  audit(req, 'incident.status', 'incident', incident.id, { code: incident.code, from: incident.status, to: status, note: noteText });
  const updated = getIncidentFull(incident.id);
  sendIncidentEvent('incident:update', updated, { correlated: false });
  res.json({ incident: updated });
});

app.post('/api/incidents/:id/feedback', auth, allow('admin'), (req, res) => {
  const incident = getIncidentFull(req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found.' });
  const verdict = String(req.body?.verdict || '');
  const notes = cleanText(req.body?.notes, 800);
  if (!['genuine', 'false', 'inconclusive'].includes(verdict)) return res.status(400).json({ error: 'Verdict must be genuine, false or inconclusive.' });
  const now = nowIso();
  run('INSERT INTO feedback (id, incident_id, admin_id, verdict, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)', uid('fb'), incident.id, req.user.id, verdict, notes || null, now);
  if (verdict === 'false' && !['resolved', 'cancelled', 'false_alert', 'rejected'].includes(incident.status)) {
    run("UPDATE incidents SET verification_status = 'false_alert', status = 'false_alert', is_public = 0, updated_at = ? WHERE id = ?", now, incident.id);
    addHistory(incident.id, 'false_alert', `Administrator feedback: marked as false alert. ${notes || 'No automatic model retraining or deployment is performed.'}`, req.user.id, now);
    sendIncidentEvent('incident:update', getIncidentFull(incident.id), { correlated: false });
  }
  audit(req, 'incident.feedback', 'incident', incident.id, { code: incident.code, verdict, note: 'Stored for evaluation only. No automatic retraining.' });
  const feedback = all('SELECT f.*, u.name AS admin_name FROM feedback f LEFT JOIN users u ON u.id = f.admin_id WHERE f.incident_id = ? ORDER BY f.created_at DESC', incident.id).map((f) => ({ id: f.id, incidentId: f.incident_id, adminId: f.admin_id, adminName: f.admin_name || null, verdict: f.verdict, notes: f.notes, createdAt: f.created_at }));
  res.status(201).json({ incident: getIncidentFull(incident.id), feedback });
});

/* Evidence vault */
app.post('/api/incidents/:id/evidence', auth, upload.single('file'), ah((req, res) => {
  const cleanup = () => { if (req.file?.path) safeUnlink(req.file.path); };
  const incident = getIncidentFull(req.params.id);
  if (!incident) { cleanup(); return res.status(404).json({ error: 'Incident not found.' }); }
  const isOwner = req.user.role !== 'citizen' || incident.ownerId === req.user.id || incident.createdBy === req.user.id;
  if (!isOwner) { cleanup(); return res.status(403).json({ error: 'Only the incident owner or authorized responders can add evidence.' }); }
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'Choose an audio, video or image file to upload.' });
  const kind = mediaKindFor(file.originalname, file.mimetype);
  const allowed = (kind === 'audio' && validateMediaFile('audio', file.originalname, file.mimetype)) || ((kind === 'video' || kind === 'image') && validateMediaFile('video', file.originalname, file.mimetype));
  if (!allowed) { cleanup(); return res.status(400).json({ error: 'Evidence must be an audio (MP3, WAV, OGG, M4A, WebM, AAC, FLAC) or video/image (MP4, WebM, MOV, JPG, PNG, WebP) file.' }); }
  const accessLevel = req.body?.accessLevel === 'restricted' ? 'restricted' : 'responders';
  const label = cleanText(req.body?.label, 140) || `Evidence: ${file.originalname}`;
  const sha256 = hashFile(file.path);
  const uploadId = uid('upl');
  const evidenceId = uid('evd');
  const now = nowIso();
  run('INSERT INTO uploads (id, user_id, kind, original_name, stored_name, mime_type, size_bytes, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', uploadId, req.user.id, kind, file.originalname, file.filename, file.mimetype || null, file.size, sha256, now);
  run('INSERT INTO evidence (id, incident_id, upload_id, uploaded_by, label, classification, access_level, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', evidenceId, incident.id, uploadId, req.user.id, label, kind, accessLevel, sha256, now);
  audit(req, 'evidence.upload', 'incident', incident.id, { evidenceId, kind, accessLevel, label, sha256: sha256.slice(0, 16), originalName: file.originalname });
  const row = get('SELECT e.*, u.name AS uploaded_by_name, up.original_name, up.mime_type, up.size_bytes, up.kind FROM evidence e LEFT JOIN users u ON u.id = e.uploaded_by LEFT JOIN uploads up ON up.id = e.upload_id WHERE e.id = ?', evidenceId);
  res.status(201).json(mapEvidenceRow(row));
}));

app.get('/api/evidence/:id/download', auth, (req, res) => {
  const row = get('SELECT e.*, up.stored_name, up.original_name, up.mime_type, up.size_bytes, up.kind FROM evidence e JOIN uploads up ON up.id = e.upload_id WHERE e.id = ?', req.params.id);
  if (!row) return res.status(404).json({ error: 'Evidence not found.' });
  const incident = getIncidentFull(row.incident_id);
  const mapped = { accessLevel: row.access_level, uploadedBy: row.uploaded_by };
  if (!canManageEvidence(req.user, incident, mapped)) return res.status(403).json({ error: 'You do not have permission to open this evidence file.' });
  const filePath = path.join(UPLOAD_DIR, row.stored_name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'The stored evidence file is missing.' });
  audit(req, 'evidence.download', 'incident', row.incident_id, { evidenceId: row.id, sha256: row.sha256?.slice(0, 16) });
  const safeName = (row.original_name || 'evidence').replace(/[^\w.\-() ]/g, '_');
  res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(filePath).pipe(res);
});

app.get('/api/uploads/:id/download', auth, (req, res) => {
  const up = get('SELECT * FROM uploads WHERE id = ?', req.params.id);
  if (!up) return res.status(404).json({ error: 'Upload not found.' });
  if (req.user.role === 'citizen' && up.user_id !== req.user.id) return res.status(403).json({ error: 'You do not have permission to open this upload.' });
  const filePath = path.join(UPLOAD_DIR, up.stored_name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'The stored upload file is missing.' });
  const safeName = (up.original_name || 'upload').replace(/[^\w.\-() ]/g, '_');
  res.setHeader('Content-Type', up.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(filePath).pipe(res);
});

/* ------------------------------------------------------------------ */
/* MULTIMODAL ANALYSIS                                                 */
/* ------------------------------------------------------------------ */

app.post('/api/analysis/text', auth, (req, res) => {
  const message = cleanText(req.body?.message, 2000);
  if (message.length < 3) return res.status(400).json({ error: 'Enter a short description of the emergency (at least 3 characters).' });
  const { lat, lng } = parseCoords(req.body || {});
  const now = nowIso();
  const analysis = analyzeText(message);
  const reportId = uid('txt');
  const locationLabel = labelFor(lat, lng, req.body?.locationLabel);
  run(
    `INSERT INTO text_reports (id, user_id, message, category, subtype, urgency, confidence, location_text, latitude, longitude, extracted_json, incident_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    reportId, req.user.id, message, analysis.category, analysis.subtype, analysis.urgency, analysis.confidence, analysis.extracted.locationText, lat, lng, JSON.stringify(analysis.extracted), now,
  );
  const analysisId = insertAnalysisRecord({ userId: req.user.id, analysis, extracted: analysis.extracted, createdAt: now, extraDetails: { reportId } });
  let result = null;
  if (analysis.shouldCreateIncident) {
    const signalResult = ingestSignal({
      sourceType: 'text', sourceId: reportId, category: analysis.category, subtype: analysis.subtype, title: analysis.title, summary: analysis.summary,
      confidence: analysis.confidence, recommendedAction: analysis.recommendedAction, lat, lng, locationLabel, isSimulated: false,
      details: { engine: analysis.engine, modelName: analysis.modelName, urgency: analysis.urgency, extracted: analysis.extracted, reportId, analysisId },
      createdAt: now,
    }, ingestOptsForUser(req.user));
    run('UPDATE analyses SET incident_id = ? WHERE id = ?', signalResult.incident.id, analysisId);
    run('UPDATE text_reports SET incident_id = ? WHERE id = ?', signalResult.incident.id, reportId);
    recordLocation(req.user.id, signalResult.incident.id, lat, lng, locationLabel, null, 'text_report_coordinates');
    result = { ...signalResult, incident: getIncidentFull(signalResult.incident.id) };
    audit(req, 'report.create', 'incident', result.incident.id, { code: result.incident.code, source: 'text', category: analysis.category });
    sendIncidentEvent(result.merged ? 'incident:update' : 'incident:new', result.incident, { correlated: result.merged, latestSignal: result.signal });
  }
  return res.status(201).json({ analysis: getAnalysisById(analysisId), incident: result?.incident || null, merged: !!result?.merged, signal: result?.signal || null, reportId });
});

function handleMediaUpload(req, res, kind) {
  const file = req.file;
  const cleanup = () => { if (file?.path) safeUnlink(file.path); };
  if (!file) return res.status(400).json({ error: `Choose a${kind === 'audio' ? 'n audio' : ' video or image'} file to upload.` });
  if (!validateMediaFile(kind, file.originalname, file.mimetype)) {
    cleanup();
    return res.status(400).json({ error: kind === 'audio' ? 'Unsupported audio file. Use MP3, WAV, OGG, M4A, WebM, AAC or FLAC.' : 'Unsupported media file. Use MP4, WebM, MOV, MKV, JPG, PNG, WebP or GIF.' });
  }
  let coords;
  try { coords = parseCoords(req.body || {}); } catch (err) { cleanup(); throw err; }
  const buffer = fs.readFileSync(file.path);
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const ext = path.extname(file.filename).toLowerCase();
  const isWav = kind === 'audio' && (ext === '.wav' || String(file.mimetype).includes('wav'));
  const analysis = kind === 'audio'
    ? analyzeAudio({ fileName: file.originalname, mimeType: file.mimetype, buffer: isWav ? buffer : null, isSimulated: false })
    : analyzeVideo({ fileName: file.originalname, mimeType: file.mimetype, isSimulated: false });
  const storedKind = mediaKindFor(file.originalname, file.mimetype);
  const now = nowIso();
  const uploadId = uid('upl');
  const locationLabel = labelFor(coords.lat, coords.lng, req.body?.locationLabel);
  run('INSERT INTO uploads (id, user_id, kind, original_name, stored_name, mime_type, size_bytes, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', uploadId, req.user.id, storedKind, file.originalname, file.filename, file.mimetype || null, file.size, sha256, now);
  const analysisId = insertAnalysisRecord({
    uploadId, userId: req.user.id, analysis, extracted: {}, createdAt: now,
    extraDetails: { uploadId, originalName: file.originalname, fileSize: file.size, storageKind: storedKind },
  });
  let result = null;
  let evidenceId = null;
  if (analysis.shouldCreateIncident) {
    const signalResult = ingestSignal({
      sourceType: kind, sourceId: analysisId, category: analysis.category, subtype: analysis.subtype, title: analysis.title, summary: analysis.summary,
      confidence: analysis.confidence, recommendedAction: analysis.recommendedAction, lat: coords.lat, lng: coords.lng, locationLabel, isSimulated: false,
      details: { ...analysis.details, engine: analysis.engine, modelName: analysis.modelName, engineNote: analysis.engineNote, extraNote: analysis.extraNote, uploadId, analysisId, originalName: file.originalname },
      createdAt: now,
    }, ingestOptsForUser(req.user));
    run('UPDATE analyses SET incident_id = ? WHERE id = ?', signalResult.incident.id, analysisId);
    evidenceId = uid('evd');
    run('INSERT INTO evidence (id, incident_id, upload_id, uploaded_by, label, classification, access_level, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', evidenceId, signalResult.incident.id, uploadId, req.user.id, `${kind === 'audio' ? 'Audio' : 'Video / image'} upload: ${file.originalname}`, storedKind, 'responders', sha256, now);
    recordLocation(req.user.id, signalResult.incident.id, coords.lat, coords.lng, locationLabel, null, 'media_upload_coordinates');
    result = { ...signalResult, incident: getIncidentFull(signalResult.incident.id) };
    audit(req, 'analysis.upload', 'incident', result.incident.id, { code: result.incident.code, sourceType: kind, uploadId, analysisId, simulated: false, model: analysis.modelName });
    sendIncidentEvent(result.merged ? 'incident:update' : 'incident:new', result.incident, { correlated: result.merged, latestSignal: result.signal });
  } else {
    audit(req, 'analysis.upload', 'analysis', analysisId, { sourceType: kind, uploadId, incidentCreated: false, model: analysis.modelName });
  }
  return res.status(201).json({ analysis: getAnalysisById(analysisId), incident: result?.incident || null, merged: !!result?.merged, signal: result?.signal || null, evidenceId });
}

app.post('/api/analysis/audio', auth, upload.single('file'), ah((req, res) => { handleMediaUpload(req, res, 'audio'); }));
app.post('/api/analysis/video', auth, upload.single('file'), ah((req, res) => { handleMediaUpload(req, res, 'video'); }));

function analyzePreset({ sourceType, preset, cameraLabel, lat, lng, locationLabel, user, scenarioKey = null }) {
  const now = nowIso();
  const analysis = buildPreset(sourceType, preset, { cameraLabel: cameraLabel || null });
  const analysisId = insertAnalysisRecord({
    uploadId: null, userId: user.id, analysis, extracted: {}, createdAt: now,
    extraDetails: { samplePreset: preset, simulatedSample: true, cameraLabel: cameraLabel || null },
  });
  let result = null;
  if (analysis.shouldCreateIncident) {
    const resultRaw = ingestSignal({
      sourceType, sourceId: analysisId, category: analysis.category, subtype: analysis.subtype, title: analysis.title, summary: analysis.summary,
      confidence: analysis.confidence, recommendedAction: analysis.recommendedAction, lat, lng, locationLabel, isSimulated: true,
      details: { ...analysis.details, engineNote: analysis.engineNote, extraNote: analysis.extraNote, samplePreset: preset, analysisId, cameraLabel: cameraLabel || null },
      createdAt: now,
    }, ingestOptsForUser(user, { scenarioKey }));
    result = { ...resultRaw, incident: getIncidentFull(resultRaw.incident.id) };
    run('UPDATE analyses SET incident_id = ? WHERE id = ?', result.incident.id, analysisId);
    sendIncidentEvent(result.merged ? 'incident:update' : 'incident:new', result.incident, { correlated: result.merged, latestSignal: result.signal });
  }
  return { analysis: getAnalysisById(analysisId), incident: result?.incident || null, merged: !!result?.merged, signal: result?.signal || null };
}

app.post('/api/analysis/sample', auth, (req, res) => {
  const sourceType = String(req.body?.sourceType || '');
  const preset = String(req.body?.preset || '');
  if (!['audio', 'video'].includes(sourceType)) return res.status(400).json({ error: 'sourceType must be audio or video.' });
  const validKeys = sourceType === 'audio' ? ['screaming', 'shouting', 'glass_break', 'collision', 'explosion', 'unusual'] : ['fight', 'accident', 'fall', 'fire', 'crowd', 'suspicious'];
  if (!validKeys.includes(preset)) return res.status(400).json({ error: `Unknown ${sourceType} sample preset.` });
  const { lat, lng } = parseCoords(req.body || {});
  const cameraLabel = cleanText(req.body?.cameraLabel, 90) || null;
  const locationLabel = labelFor(lat, lng, req.body?.locationLabel, `Simulated ${sourceType === 'video' ? 'camera' : 'audio'} sample location`);
  const out = analyzePreset({ sourceType, preset, cameraLabel, lat, lng, locationLabel, user: req.user });
  audit(req, 'analysis.sample', 'analysis', out.analysis.id, { sourceType, preset, simulated: true, incidentId: out.incident?.id || null, merged: out.merged });
  res.status(201).json(out);
});

app.get('/api/analyses', auth, (req, res) => {
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 40));
  const rows = req.user.role === 'citizen'
    ? all('SELECT a.*, i.code AS incident_code, up.original_name AS file_name FROM analyses a LEFT JOIN incidents i ON i.id = a.incident_id LEFT JOIN uploads up ON up.id = a.upload_id WHERE a.user_id = ? ORDER BY a.created_at DESC LIMIT ?', req.user.id, limit)
    : all('SELECT a.*, i.code AS incident_code, up.original_name AS file_name FROM analyses a LEFT JOIN incidents i ON i.id = a.incident_id LEFT JOIN uploads up ON up.id = a.upload_id ORDER BY a.created_at DESC LIMIT ?', limit);
  res.json(rows.map(mapAnalysis));
});

/* ------------------------------------------------------------------ */
/* SOS                                                                 */
/* ------------------------------------------------------------------ */

const sosTimers = new Map();

function confirmSosIncident(id, actorId = null, automatic = false) {
  const incident = getIncidentFull(id);
  if (!incident) throw httpError(404, 'Incident not found.');
  if (!['sos', 'silent_sos'].includes(incident.subtype)) throw httpError(400, 'This incident is not an SOS.');
  if (incident.status !== 'pending_verification') return { incident, dispatch: null, trustedContacts: [], alreadyConfirmed: true };
  const timer = sosTimers.get(id);
  if (timer) { clearTimeout(timer); sosTimers.delete(id); }
  const now = nowIso();
  const silent = incident.subtype === 'silent_sos';
  const services = silent ? ['police'] : servicesForIncident(incident.category, incident.subtype);
  const assignedService = serviceLabels(services).join(', ');
  run(
    `UPDATE incidents SET verification_status = 'verified', status = 'dispatched', verified_at = ?, verified_by = ?, dispatched_at = ?, is_public = ?, assigned_service = ?, cancel_deadline = NULL, updated_at = ? WHERE id = ?`,
    now, actorId, now, silent ? 0 : 1, assignedService, now, id,
  );
  addHistory(id, 'verified', automatic ? 'SOS auto-confirmed after the cancellation window closed without a cancellation.' : 'SOS explicitly confirmed by the user for immediate emergency response.', actorId, now);
  addHistory(id, 'dispatched', `Simulated test notification queued for ${assignedService}.${silent ? ' Silent mode: location is not shown on the public map.' : ''}`, null, now);
  const updated = getIncidentFull(id);
  const dispatch = dispatchSimulatedNotifications(updated, { services, reason: silent ? 'silent_sos_confirmed' : 'sos_confirmed', silent });
  const trustedContacts = notifyTrustedContacts(updated, updated.ownerId, { silent });
  audit({ user: actorId ? { id: actorId } : null, ip: null }, 'sos.confirmed', 'incident', id, { automatic, silent, services, simulated: true, trustedContacts: trustedContacts.length, code: updated.code });
  sendIncidentEvent('incident:update', updated, { correlated: false, sosConfirmed: true, trustedContacts: trustedContacts.length });
  return { incident: updated, dispatch, trustedContacts };
}

function scheduleSosConfirm(id, deadlineMs) {
  const existing = sosTimers.get(id);
  if (existing) clearTimeout(existing);
  const delay = Math.max(0, deadlineMs - Date.now()) + 120;
  const timer = setTimeout(() => {
    sosTimers.delete(id);
    try { confirmSosIncident(id, null, true); } catch (err) { console.error(`[sos] auto-confirm failed for ${id}:`, err.message); }
  }, delay);
  timer.unref?.();
  sosTimers.set(id, timer);
}

function createSosFlow({ ownerId, actorId, lat, lng, locationLabel, accuracy = null, description = '', silent = false, category = 'medical', immediate = false, cancelWindowSeconds = null }) {
  const config = getConfig();
  const allowedCategories = ['medical', 'violence', 'accident', 'fire', 'other'];
  if (!allowedCategories.includes(category)) throw httpError(400, 'Choose a valid SOS emergency type.');
  if (lat === null || lng === null) throw httpError(400, 'Share your location before sending an SOS. Location is required so responders can find you.');
  const windowRaw = immediate ? 0 : (cancelWindowSeconds === null || cancelWindowSeconds === undefined ? config.sos.cancelWindowSeconds : Number(cancelWindowSeconds));
  if (!Number.isFinite(windowRaw) || windowRaw < 0 || windowRaw > 60) throw httpError(400, 'Cancellation window must be between 0 and 60 seconds.');
  const cancelWindow = Math.round(windowRaw);
  const now = nowIso();
  const nowMs = Date.now();
  const subtype = silent ? 'silent_sos' : 'sos';
  const title = silent ? `Silent SOS — ${CATEGORY_LABELS[category]}` : `Emergency SOS — ${CATEGORY_LABELS[category]}`;
  const finalLabel = locationLabel || `Shared GPS location (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
  const finalDescription = description || (silent ? 'Silent SOS activation. User cannot speak.' : 'Emergency SOS activation with shared location.');
  const result = ingestSignal({
    sourceType: 'sos', category, subtype, title, summary: finalDescription, confidence: 0.97, recommendedAction: recommendedResponseFor(category, subtype),
    lat, lng, locationLabel: finalLabel, isSimulated: false,
    details: { silent, description: finalDescription, accuracy, immediate: !!immediate, source: 'citizen_sos', category }, createdAt: now,
  }, { forceNew: true, createdBy: ownerId, ownerId });
  const id = result.incident.id;
  const deadline = new Date(nowMs + cancelWindow * 1000).toISOString();
  run('UPDATE incidents SET description = ?, cancel_deadline = ?, updated_at = ? WHERE id = ?', finalDescription, cancelWindow > 0 ? deadline : null, now, id);
  recordLocation(ownerId, id, lat, lng, finalLabel, accuracy, 'sos_browser_or_manual_consent');
  addHistory(id, 'pending_verification', cancelWindow > 0
    ? (silent ? 'Silent SOS created. Cancellation window is active; location stays off the public map.' : 'SOS created. Cancellation window is active before any simulated notification is sent.')
    : 'SOS created and explicitly confirmed for immediate simulated response.', actorId || ownerId, now);
  audit({ user: { id: actorId || ownerId }, ip: null }, 'sos.create', 'incident', id, { code: result.incident.code, silent, category, cancelWindow, immediate: !!immediate, simulatedDispatch: true });

  if (cancelWindow === 0) {
    const confirmed = confirmSosIncident(id, actorId || ownerId, false);
    return { incident: confirmed.incident, cancelWindowSeconds: 0, cancelDeadline: deadline, requiresConfirmation: false, dispatch: confirmed.dispatch, trustedContacts: confirmed.trustedContacts };
  }
  const pending = getIncidentFull(id);
  scheduleSosConfirm(id, nowMs + cancelWindow * 1000);
  sendIncidentEvent('incident:new', pending, { correlated: false, sosPending: true });
  return { incident: pending, cancelWindowSeconds: cancelWindow, cancelDeadline: deadline, requiresConfirmation: true, dispatch: null, trustedContacts: [] };
}

app.post('/api/sos', auth, (req, res) => {
  const { lat, lng } = parseCoords(req.body || {});
  const out = createSosFlow({
    ownerId: req.user.id, actorId: req.user.id, lat, lng, locationLabel: cleanText(req.body?.locationLabel, 140) || null,
    accuracy: Number.isFinite(Number(req.body?.accuracy)) ? Number(req.body.accuracy) : null,
    description: cleanText(req.body?.description, 1000), silent: strictBool(req.body?.silent), category: String(req.body?.category || 'medical'),
    immediate: strictBool(req.body?.immediate),
  });
  res.status(201).json(out);
});

app.post('/api/sos/:id/confirm', auth, (req, res) => {
  const incident = getIncidentFull(req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found.' });
  if (incident.ownerId !== req.user.id) return res.status(403).json({ error: 'Only the person who raised this SOS can confirm it.' });
  if (!['sos', 'silent_sos'].includes(incident.subtype)) return res.status(400).json({ error: 'This incident is not an SOS.' });
  if (incident.status !== 'pending_verification') return res.json({ incident, dispatch: null, trustedContacts: [], alreadyConfirmed: true });
  const result = confirmSosIncident(incident.id, req.user.id, false);
  res.json(result);
});

app.post('/api/sos/:id/cancel', auth, (req, res) => {
  const incident = getIncidentFull(req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found.' });
  if (incident.ownerId !== req.user.id) return res.status(403).json({ error: 'Only the person who raised this SOS can cancel it.' });
  if (incident.status !== 'pending_verification') return res.status(409).json({ error: 'This SOS is already confirmed. It can no longer be cancelled here.' });
  if (incident.cancelDeadline && Date.parse(incident.cancelDeadline) <= Date.now()) return res.status(409).json({ error: 'The confirmation window has closed, so this SOS is now being confirmed.' });
  const timer = sosTimers.get(incident.id);
  if (timer) { clearTimeout(timer); sosTimers.delete(incident.id); }
  const now = nowIso();
  run("UPDATE incidents SET status = 'cancelled', verification_status = 'cancelled', cancelled_at = ?, cancel_deadline = NULL, is_public = 0, updated_at = ? WHERE id = ?", now, now, incident.id);
  addHistory(incident.id, 'cancelled', 'SOS cancelled by the user during the verification window. No responders were notified.', req.user.id, now);
  audit(req, 'sos.cancel', 'incident', incident.id, { code: incident.code });
  const updated = getIncidentFull(incident.id);
  sendIncidentEvent('incident:update', updated, { correlated: false, sosCancelled: true });
  res.json({ incident: updated });
});

function resumePendingSos() {
  const pending = all("SELECT id, cancel_deadline FROM incidents WHERE subtype IN ('sos','silent_sos') AND status = 'pending_verification'");
  for (const row of pending) {
    const deadline = row.cancel_deadline ? Date.parse(row.cancel_deadline) : 0;
    if (!deadline || deadline <= Date.now()) {
      try { confirmSosIncident(row.id, null, true); } catch (err) { console.error(`[sos] resume failed for ${row.id}:`, err.message); }
    } else {
      scheduleSosConfirm(row.id, deadline);
    }
  }
}

/* ------------------------------------------------------------------ */
/* SENSORS / IOT                                                       */
/* ------------------------------------------------------------------ */

const SENSOR_ROLES = ['admin', 'police', 'responder'];

app.get('/api/sensors', auth, allow(...SENSOR_ROLES), (req, res) => {
  res.json(listDevices({ includeKeys: req.user.role === 'admin' }));
});

app.get('/api/sensors/:id/readings', auth, allow(...SENSOR_ROLES), (req, res) => {
  if (!getDeviceRow(req.params.id)) return res.status(404).json({ error: 'Sensor device not found.' });
  res.json(listReadings(req.params.id, Number(req.query.limit) || 30));
});

app.get('/api/sensors/:id/events', auth, allow(...SENSOR_ROLES), (req, res) => {
  if (!getDeviceRow(req.params.id)) return res.status(404).json({ error: 'Sensor device not found.' });
  res.json(listEvents(req.params.id, Number(req.query.limit) || 30));
});

app.get('/api/sensors/:id', auth, allow(...SENSOR_ROLES), (req, res) => {
  const row = getDeviceRow(req.params.id);
  if (!row) return res.status(404).json({ error: 'Sensor device not found.' });
  res.json({
    device: mapDevice(row, { includeKey: req.user.role === 'admin', latest: getLatestReading(row.id) }),
    readings: listReadings(row.id, Number(req.query.readings) || 30),
    events: listEvents(row.id, Number(req.query.events) || 30),
  });
});

app.post('/api/sensors', auth, allow('admin'), (req, res) => {
  const device = registerDevice(req.body || {}, req.user.id);
  audit(req, 'sensor.register', 'sensor_device', device.id, { name: device.name, type: device.type, isSimulated: device.isSimulated, thresholdKeys: Object.keys(device.thresholds) });
  res.status(201).json(device);
});

app.patch('/api/sensors/:id', auth, allow('admin'), (req, res) => {
  const device = updateDevice(req.params.id, req.body || {});
  audit(req, 'sensor.update', 'sensor_device', device.id, { name: device.name, status: device.status, thresholds: device.thresholds });
  res.json(device);
});

app.post('/api/sensors/:id/simulate', auth, allow(...SENSOR_ROLES), (req, res) => {
  const eventType = String(req.body?.eventType || req.body?.event || '');
  const value = req.body?.value;
  const result = simulateSensorEvent(req.params.id, eventType, value, req.user.id);
  audit(req, 'sensor.simulate', 'sensor_device', req.params.id, { eventType, simulated: true, alerts: result.events.length, incidents: result.events.map((e) => e.incident.code) });
  res.status(201).json(result);
});

app.post('/api/iot/telemetry', (req, res) => {
  const key = req.headers['x-device-key'];
  if (typeof key !== 'string' || !key) return res.status(401).json({ error: 'Missing X-Device-Key header.' });
  const device = get('SELECT * FROM sensor_devices WHERE device_key = ?', key);
  if (!device) return res.status(401).json({ error: 'Unknown device key.' });
  const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  const accepted = ['accelerometer', 'gyro', 'accelerometer_x', 'accelerometer_y', 'accelerometer_z', 'gyro_x', 'gyro_y', 'gyro_z', 'vibration', 'vibration_level', 'smoke_ppm', 'smoke', 'gas_ppm', 'gas', 'temperature', 'temperature_c', 'latitude', 'longitude', 'lat', 'lng', 'panic'];
  if (!payload || !accepted.some((k) => payload[k] !== undefined)) {
    return res.status(400).json({ error: 'Send a JSON body with at least one sensor field (accelerometer, vibration, smoke_ppm, gas_ppm, panic, ...).' });
  }
  const result = ingestTelemetry(device, payload, { simulated: false, createdBy: null });
  res.status(201).json({
    ok: true, deviceId: device.id, readingId: result.reading.id, simulated: false, alertFlag: result.reading.alertFlag,
    alerts: result.events.map((e) => ({ eventId: e.event.id, eventType: e.event.eventType, value: e.event.value, incidentId: e.incident.id, incidentCode: e.incident.code, merged: e.merged })),
  });
});

/* ------------------------------------------------------------------ */
/* DEMO SCENARIOS                                                      */
/* ------------------------------------------------------------------ */

const DEMO_SCENARIOS = {
  road_accident: {
    title: 'Road Accident', description: 'A simulated impact sensor triggers at MG Road Junction, then a simulated traffic-camera event indicates a collision. The correlation engine merges both signals into one accident incident.',
    expected: 'One accident incident with sensor + video signals; combined risk rises to Critical after corroboration.', icon: 'car',
  },
  physical_fight: {
    title: 'Possible Physical Fight', description: 'A simulated audio clip with aggressive shouting and a simulated camera event indicating a fight are submitted from the same bus stop. Both are flagged for human verification.',
    expected: 'One violence incident with audio + video signals at High risk; status stays Pending verification.', icon: 'shield',
  },
  fire_detection: {
    title: 'Fire Detection', description: 'A simulated smoke sensor at City Market Building crosses its 300 ppm threshold and raises a fire alert.',
    expected: 'One fire incident with a simulated sensor signal; status stays Pending verification until a human verifies it.', icon: 'flame',
  },
  medical_sos: {
    title: 'Medical Emergency (SOS)', description: 'A demo citizen activates SOS for a medical emergency and shares their location. Because the SOS is explicitly confirmed, it is verified and a simulated medical dispatch is recorded.',
    expected: 'One Critical medical incident, verified and dispatched, with simulated test notifications to the medical desk and administrators.', icon: 'heart',
  },
  crowd_panic: {
    title: 'Crowd Panic', description: 'A simulated camera event at City Center Plaza indicates unusual crowd movement. The system creates a high-priority review alert.',
    expected: 'One High-risk crowd-surge incident (category Other), pending human verification.', icon: 'users',
  },
  gas_leak: {
    title: 'Gas Leakage', description: 'A simulated gas sensor at Industrial Estate Sector 4 records an abnormal reading above its 400 ppm threshold and generates a safety notification.',
    expected: 'One High-risk gas-leak incident (category Other), pending human verification, mapped to fire and police response.', icon: 'wind',
  },
  silent_sos: {
    title: 'Silent Emergency', description: 'A demo citizen activates silent SOS from a parking area. The incident is verified immediately, kept off the public map, and its location is shared with the citizen’s trusted contacts in simulated mode.',
    expected: 'One Critical violence-risk incident (silent SOS), verified and dispatched to police, with simulated trusted-contact messages recorded for the citizen.', icon: 'volume',
  },
  multi_signal: {
    title: 'Multiple Signal Correlation', description: 'Simulated audio, video and an impact sensor event are generated at Riverside Market, Gate 2, within the correlation window. The engine merges all three into a single incident.',
    expected: 'One incident with three independent source types (audio, video, sensor) and a Critical combined risk score.', icon: 'git',
  },
};

function runDemoScenario(key, user) {
  const actor = user;
  const base = DEMO_SCENARIOS[key];
  if (!base) throw httpError(404, 'Unknown demo scenario.');
  const steps = [];
  let incident = null;
  let dispatch = null;
  let trustedContacts = [];
  let merged = false;

  if (key === 'road_accident') {
    const device = getDeviceRow('dev_road_a');
    const sensor = simulateSensorEvent(device.id, 'impact', 4.6, actor.id);
    steps.push(`Simulated ESP32 impact sensor "${device.name}" recorded 4.6g at ${device.location_label}. Incident ${sensor.events[0]?.incident.code} created.`);
    const video = analyzePreset({ sourceType: 'video', preset: 'accident', cameraLabel: 'CCTV MG Road Junction', lat: Number(device.latitude), lng: Number(device.longitude), locationLabel: device.location_label, user: actor, scenarioKey: key });
    merged = !!video.merged;
    steps.push(`Simulated traffic-camera event "Possible vehicle collision" was within ${getConfig().correlation.distanceMeters} m and ${getConfig().correlation.windowSeconds} s, so it was merged into ${video.incident?.code}.`);
    incident = video.incident;
  } else if (key === 'physical_fight') {
    const loc = { lat: 17.3905, lng: 78.5015, label: 'Bus Stop, Sector 7' };
    const audio = analyzePreset({ sourceType: 'audio', preset: 'shouting', lat: loc.lat, lng: loc.lng, locationLabel: loc.label, user: actor, scenarioKey: key });
    steps.push(`Simulated audio clip with aggressive shouting created incident ${audio.incident?.code}.`);
    const video = analyzePreset({ sourceType: 'video', preset: 'fight', cameraLabel: 'CCTV Bus Stop Sector 7', lat: loc.lat, lng: loc.lng, locationLabel: loc.label, user: actor, scenarioKey: key });
    merged = !!video.merged;
    steps.push(`Simulated camera event "Possible physical fight" was correlated into ${video.incident?.code}. Both signals stay pending human verification.`);
    incident = video.incident;
  } else if (key === 'fire_detection') {
    const device = getDeviceRow('dev_smoke_c');
    const smoke = simulateSensorEvent(device.id, 'smoke', null, actor.id);
    if (!smoke.events.length) throw httpError(500, 'Smoke simulation did not cross the threshold.');
    steps.push(`Simulated smoke sensor "${device.name}" crossed its threshold and created fire incident ${smoke.events[0].incident.code}. No firefighters were contacted automatically.`);
    incident = smoke.events[0].incident;
  } else if (key === 'medical_sos') {
    const sos = createSosFlow({
      ownerId: DEMO_CITIZEN_ID, actorId: actor.id, lat: 17.4485, lng: 78.3915, locationLabel: 'Hitech City Metro Station', accuracy: 10,
      description: 'Demo: severe chest pain and difficulty breathing. Immediate medical help needed.', silent: false, category: 'medical', immediate: true,
    });
    incident = sos.incident; dispatch = sos.dispatch; trustedContacts = sos.trustedContacts;
    steps.push(`Demo citizen SOS was explicitly confirmed and verified as ${incident.code}.`);
    steps.push(`Simulated test notifications recorded for ${dispatch?.serviceLabels?.join(' and ') || 'medical desk'} and administrators. No ambulance service was contacted.`);
  } else if (key === 'crowd_panic') {
    const out = analyzePreset({ sourceType: 'video', preset: 'crowd', cameraLabel: 'CCTV City Center Plaza', lat: 17.4020, lng: 78.4780, locationLabel: 'City Center Plaza', user: actor, scenarioKey: key });
    incident = out.incident;
    steps.push(`Simulated camera event at City Center Plaza flagged unusual crowd movement in ${incident?.code}. The incident is High risk and awaits human verification.`);
  } else if (key === 'gas_leak') {
    const device = getDeviceRow('dev_gas_d');
    const gas = simulateSensorEvent(device.id, 'gas', null, actor.id);
    if (!gas.events.length) throw httpError(500, 'Gas simulation did not cross the threshold.');
    steps.push(`Simulated gas sensor "${device.name}" crossed its threshold and created incident ${gas.events[0].incident.code}. Suggested response: fire and police after human verification.`);
    incident = gas.events[0].incident;
  } else if (key === 'silent_sos') {
    const sos = createSosFlow({
      ownerId: DEMO_CITIZEN_ID, actorId: actor.id, lat: 17.3820, lng: 78.4510, locationLabel: 'Lakeview Apartments, Parking Area', accuracy: 14,
      description: 'Demo: Silent SOS. I am being followed and cannot speak. Please share my location with my trusted contacts.', silent: true, category: 'violence', immediate: true,
    });
    incident = sos.incident; dispatch = sos.dispatch; trustedContacts = sos.trustedContacts;
    steps.push(`Demo citizen activated silent SOS (${incident.code}). It was verified without any sound or call and hidden from the public map.`);
    steps.push(`${trustedContacts.length} trusted contact alert(s) recorded as simulated for the citizen, plus simulated police test notifications. No real SMS or police call was made.`);
  } else if (key === 'multi_signal') {
    const loc = { lat: 17.4310, lng: 78.5120, label: 'Riverside Market, Gate 2' };
    const audio = analyzePreset({ sourceType: 'audio', preset: 'screaming', lat: loc.lat, lng: loc.lng, locationLabel: loc.label, user: actor, scenarioKey: key });
    steps.push(`Simulated audio signal "screaming / distress" created incident ${audio.incident?.code}.`);
    const video = analyzePreset({ sourceType: 'video', preset: 'fight', cameraLabel: 'CCTV Riverside Market Gate 2', lat: loc.lat, lng: loc.lng, locationLabel: loc.label, user: actor, scenarioKey: key });
    steps.push(`Simulated camera signal "possible physical fight" was correlated into ${video.incident?.code} (source types now include audio and video).`);
    const device = getDeviceRow('dev_river_f');
    const sensor = simulateSensorEvent(device.id, 'impact', 4.2, actor.id);
    const sensorEvent = sensor.events[0];
    merged = true;
    steps.push(`Simulated impact sensor "${device.name}" recorded 4.2g at the same location and was merged into ${sensorEvent?.incident.code}. One incident now carries three independent source types.`);
    incident = sensorEvent?.incident || getIncidentFull(video.incident.id);
  }

  const finalIncident = incident ? getIncidentFull(incident.id) : null;
  audit({ user: { id: actor.id }, ip: null }, 'demo.scenario', 'incident', finalIncident?.id || null, { scenario: key, simulated: true, merged, sourceCount: finalIncident?.sourceCount || 0, code: finalIncident?.code || null });
  return { scenario: { key, ...base, simulated: true }, incident: finalIncident, steps, merged, dispatch, trustedContacts };
}

app.get('/api/demo/scenarios', auth, allow('admin', 'police', 'responder'), (req, res) => {
  res.json({ scenarios: Object.entries(DEMO_SCENARIOS).map(([key, s]) => ({ key, ...s, simulated: true })), notice: 'All demo scenarios create clearly labelled simulated data. No real emergency service is contacted.' });
});

app.post('/api/demo/scenarios/:key', auth, allow('admin', 'police', 'responder'), (req, res) => {
  const out = runDemoScenario(String(req.params.key), req.user);
  res.status(201).json(out);
});

/* ------------------------------------------------------------------ */
/* CITIZEN SERVICES: TRUSTED CONTACTS + COMMUNITY REPORTS              */
/* ------------------------------------------------------------------ */

app.get('/api/trusted-contacts', auth, (req, res) => {
  res.json(all('SELECT * FROM trusted_contacts WHERE user_id = ? ORDER BY created_at ASC', req.user.id).map(mapTrustedContact));
});

app.post('/api/trusted-contacts', auth, (req, res) => {
  const name = cleanText(req.body?.name, 80);
  const phone = cleanText(req.body?.phone, 30);
  const relationship = cleanText(req.body?.relationship, 50) || null;
  const errors = [];
  if (name.length < 2) errors.push('Contact name must be at least 2 characters.');
  if (!/^[0-9+\-() ]{3,30}$/.test(phone)) errors.push('Enter a valid phone number.');
  const count = Number(get('SELECT COUNT(*) AS c FROM trusted_contacts WHERE user_id = ?', req.user.id).c);
  if (count >= 5) errors.push('You can save up to 5 trusted contacts.');
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  const id = uid('tc');
  run('INSERT INTO trusted_contacts (id, user_id, name, phone, relationship, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, req.user.id, name, phone, relationship, nowIso());
  audit(req, 'trusted_contact.create', 'trusted_contact', id, { name });
  res.status(201).json(mapTrustedContact(get('SELECT * FROM trusted_contacts WHERE id = ?', id)));
});

app.delete('/api/trusted-contacts/:id', auth, (req, res) => {
  const row = get('SELECT * FROM trusted_contacts WHERE id = ?', req.params.id);
  if (!row) return res.status(404).json({ error: 'Trusted contact not found.' });
  if (row.user_id !== req.user.id) return res.status(403).json({ error: 'You can only remove your own trusted contacts.' });
  run('DELETE FROM trusted_contacts WHERE id = ?', row.id);
  audit(req, 'trusted_contact.delete', 'trusted_contact', row.id, { name: row.name });
  res.json({ ok: true });
});

const HAZARD_TYPES = ['unsafe_area', 'damaged_road', 'streetlight', 'garbage', 'waterlogging', 'other'];

app.get('/api/community-reports', auth, (req, res) => {
  const scopeAll = req.query.scope === 'all' && req.user.role !== 'citizen';
  const rows = scopeAll
    ? all('SELECT c.*, u.name AS user_name FROM community_reports c LEFT JOIN users u ON u.id = c.user_id ORDER BY c.created_at DESC LIMIT 300')
    : all('SELECT c.*, u.name AS user_name FROM community_reports c LEFT JOIN users u ON u.id = c.user_id WHERE c.user_id = ? ORDER BY c.created_at DESC LIMIT 100', req.user.id);
  res.json(rows.map(mapCommunityReport));
});

app.post('/api/community-reports', auth, (req, res) => {
  const hazardType = String(req.body?.hazardType || '');
  const description = cleanText(req.body?.description, 1000);
  const errors = [];
  if (!HAZARD_TYPES.includes(hazardType)) errors.push('Choose a valid hazard type.');
  if (description.length < 5) errors.push('Describe the hazard in at least 5 characters.');
  let coords = { lat: null, lng: null };
  try { coords = parseCoords(req.body || {}); } catch (err) { errors.push(err.message); }
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  const id = uid('haz');
  const now = nowIso();
  const label = labelFor(coords.lat, coords.lng, req.body?.locationLabel);
  run('INSERT INTO community_reports (id, user_id, hazard_type, description, latitude, longitude, location_label, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, req.user.id, hazardType, description, coords.lat, coords.lng, label, 'open', now, now);
  audit(req, 'hazard.create', 'community_report', id, { hazardType });
  sendToRoles(['admin', 'police', 'responder'], 'community:new', { report: mapCommunityReport(get('SELECT c.*, u.name AS user_name FROM community_reports c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?', id)) });
  res.status(201).json(mapCommunityReport(get('SELECT c.*, u.name AS user_name FROM community_reports c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?', id)));
});

app.patch('/api/community-reports/:id', auth, allow('admin', 'police', 'responder'), (req, res) => {
  const row = get('SELECT * FROM community_reports WHERE id = ?', req.params.id);
  if (!row) return res.status(404).json({ error: 'Community report not found.' });
  const status = String(req.body?.status || '');
  if (!['open', 'reviewing', 'resolved'].includes(status)) return res.status(400).json({ error: 'Status must be open, reviewing or resolved.' });
  run('UPDATE community_reports SET status = ?, updated_at = ? WHERE id = ?', status, nowIso(), row.id);
  audit(req, 'hazard.status', 'community_report', row.id, { from: row.status, to: status });
  res.json(mapCommunityReport(get('SELECT c.*, u.name AS user_name FROM community_reports c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?', row.id)));
});

/* ------------------------------------------------------------------ */
/* NOTIFICATIONS                                                       */
/* ------------------------------------------------------------------ */

app.get('/api/notifications', auth, (req, res) => {
  const notifications = listNotificationsForUser(req.user, Number(req.query.limit) || 40);
  const unread = req.user.role === 'admin'
    ? Number(get("SELECT COUNT(*) AS c FROM notifications WHERE read = 0 AND (user_id = ? OR (user_id IS NULL AND recipient_role = 'external_test'))", req.user.id).c)
    : Number(get('SELECT COUNT(*) AS c FROM notifications WHERE read = 0 AND user_id = ?', req.user.id).c);
  res.json({ notifications, unread });
});

app.patch('/api/notifications/:id/read', auth, (req, res) => {
  const row = get('SELECT * FROM notifications WHERE id = ?', req.params.id);
  if (!row) return res.status(404).json({ error: 'Notification not found.' });
  const canRead = row.user_id === req.user.id || (req.user.role === 'admin' && row.user_id === null && row.recipient_role === 'external_test');
  if (!canRead) return res.status(403).json({ error: 'You cannot change this notification.' });
  run('UPDATE notifications SET read = 1 WHERE id = ?', row.id);
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', auth, (req, res) => {
  if (req.user.role === 'admin') {
    run("UPDATE notifications SET read = 1 WHERE user_id = ? OR (user_id IS NULL AND recipient_role = 'external_test')", req.user.id);
  } else {
    run('UPDATE notifications SET read = 1 WHERE user_id = ?', req.user.id);
  }
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* ANALYTICS                                                           */
/* ------------------------------------------------------------------ */

app.get('/api/analytics/overview', auth, allow('admin', 'police', 'responder'), (req, res) => {
  const incidents = listIncidents({ limit: 1000 });
  const ACTIVE = ['pending_verification', 'verified', 'dispatched', 'acknowledged', 'in_progress'];
  const today = new Date().toISOString().slice(0, 10);
  const activeIncidents = incidents.filter((i) => ACTIVE.includes(i.status));
  const categoryCounts = {};
  const riskCounts = { critical: 0, high: 0, medium: 0, low: 0 };
  const statusCounts = {};
  for (const inc of incidents) {
    categoryCounts[inc.category] = (categoryCounts[inc.category] || 0) + 1;
    riskCounts[inc.riskLevel] = (riskCounts[inc.riskLevel] || 0) + 1;
    statusCounts[inc.status] = (statusCounts[inc.status] || 0) + 1;
  }
  const days = [];
  for (let d = 13; d >= 0; d -= 1) {
    const date = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    const dayIncs = incidents.filter((i) => i.detectedAt.slice(0, 10) === date);
    days.push({ date, count: dayIncs.length, critical: dayIncs.filter((i) => i.riskLevel === 'critical').length, resolved: dayIncs.filter((i) => i.status === 'resolved').length });
  }
  const duration = (a, b) => (a && b && Date.parse(b) > Date.parse(a) ? (Date.parse(b) - Date.parse(a)) / 1000 : null);
  const collect = (pairs) => {
    const values = pairs.map(([, v]) => v).filter((v) => v !== null && v !== undefined);
    return { avgSeconds: values.length ? Math.round(values.reduce((s, v) => s + v, 0) / values.length) : null, samples: values.length };
  };
  const verified = incidents.filter((i) => i.verifiedAt);
  const acked = incidents.filter((i) => i.acknowledgedAt);
  const resolved = incidents.filter((i) => i.resolvedAt);
  const responseTimes = {
    detectionToVerification: collect(verified.map((i) => [i.id, duration(i.detectedAt, i.verifiedAt)])),
    verificationToAcknowledgement: collect(acked.filter((i) => i.verifiedAt).map((i) => [i.id, duration(i.verifiedAt, i.acknowledgedAt)])),
    acknowledgementToResolution: collect(resolved.filter((i) => i.acknowledgedAt).map((i) => [i.id, duration(i.acknowledgedAt, i.resolvedAt)])),
    detectionToResolution: collect(resolved.map((i) => [i.id, duration(i.detectedAt, i.resolvedAt)])),
  };
  const feedbackRows = all('SELECT verdict, COUNT(*) AS c FROM feedback GROUP BY verdict');
  const feedback = { genuine: 0, false: 0, inconclusive: 0 };
  for (const row of feedbackRows) feedback[row.verdict] = Number(row.c);

  const cells = new Map();
  for (const inc of incidents) {
    if (inc.lat === null || inc.lng === null) continue;
    if (['cancelled', 'rejected', 'false_alert'].includes(inc.status) || ['cancelled', 'rejected', 'false_alert'].includes(inc.verificationStatus)) continue;
    const cellKey = `${inc.lat.toFixed(2)},${inc.lng.toFixed(2)}`;
    const cell = cells.get(cellKey) || { key: cellKey, latSum: 0, lngSum: 0, count: 0, categories: {}, lastAt: inc.detectedAt };
    cell.latSum += inc.lat; cell.lngSum += inc.lng; cell.count += 1;
    cell.categories[inc.category] = (cell.categories[inc.category] || 0) + 1;
    if (inc.detectedAt > cell.lastAt) cell.lastAt = inc.detectedAt;
    cells.set(cellKey, cell);
  }
  const heatmap = [...cells.values()].map((c) => {
    const topCategory = Object.entries(c.categories).sort((a, b) => b[1] - a[1])[0]?.[0] || 'other';
    return {
      id: c.key, lat: round(c.latSum / c.count, 3), lng: round(c.lngSum / c.count, 3), count: c.count, topCategory,
      label: `${CATEGORY_LABELS[topCategory] || topCategory} reports · approx. ${c.key} (privacy-protected 1.1 km cell)`, lastAt: c.lastAt,
    };
  }).sort((a, b) => b.count - a.count).slice(0, 80);

  const sensors = listDevices();
  const sensorSummary = { total: sensors.length, online: sensors.filter((s) => s.status === 'online').length, simulated: sensors.filter((s) => s.isSimulated).length, hardware: sensors.filter((s) => !s.isSimulated).length };

  res.json({
    summary: {
      total: incidents.length, active: activeIncidents.length, criticalActive: activeIncidents.filter((i) => i.riskLevel === 'critical').length,
      pendingVerification: incidents.filter((i) => i.status === 'pending_verification').length, resolved: incidents.filter((i) => i.status === 'resolved').length,
      today: incidents.filter((i) => i.detectedAt.slice(0, 10) === today).length, simulated: incidents.filter((i) => i.isSimulated).length,
      realInput: incidents.filter((i) => !i.isSimulated).length, falseAlerts: incidents.filter((i) => i.status === 'false_alert').length,
      highActive: activeIncidents.filter((i) => i.riskLevel === 'high').length,
    },
    byCategory: Object.keys(CATEGORY_LABELS).map((key) => ({ key, label: CATEGORY_LABELS[key], count: categoryCounts[key] || 0 })),
    byRisk: RISK_LEVELS.map((key) => ({ key, count: riskCounts[key] || 0 })),
    byStatus: Object.entries(statusCounts).map(([key, count]) => ({ key, label: STATUS_LABELS[key] || key, count })),
    daily: days,
    responseTimes,
    feedback,
    sensorSummary,
    heatmap,
    generatedAt: nowIso(),
  });
});

app.get('/api/audit-logs', auth, allow('admin'), (req, res) => {
  const limit = Math.max(1, Math.min(300, Number(req.query.limit) || 100));
  const rows = all('SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT ?', limit);
  res.json(rows.map((r) => ({ id: r.id, userId: r.user_id, userName: r.user_name || 'System', action: r.action, entityType: r.entity_type, entityId: r.entity_id, details: parseJson(r.details_json, {}), ipAddress: r.ip_address, createdAt: r.created_at })));
});

/* ------------------------------------------------------------------ */
/* CONFIG                                                              */
/* ------------------------------------------------------------------ */

app.get('/api/config', auth, (req, res) => res.json(getConfig()));

app.put('/api/config', auth, allow('admin'), (req, res) => {
  const patch = req.body && typeof req.body === 'object' ? req.body : {};
  const errors = validateConfigPatch(patch);
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  const before = getConfig();
  const updated = updateConfig(patch, req.user.id);
  audit(req, 'config.update', 'alert_config', 'system', { keys: Object.keys(patch), before: { correlation: before.correlation, risk: before.risk, sos: before.sos }, after: { correlation: updated.correlation, risk: updated.risk, sos: updated.sos } });
  res.json(updated);
});

/* ------------------------------------------------------------------ */
/* API 404 + STATIC CLIENT                                             */
/* ------------------------------------------------------------------ */

app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));

const distDir = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir, { index: false }));
  app.get('*', (req, res) => res.sendFile(path.join(distDir, 'index.html')));
} else {
  app.get('/', (req, res) => res.json({ name: 'Sentinel AI API', message: 'Frontend build not found. Run "npm run build" or start the Vite dev server with "npm run dev".', health: '/api/health' }));
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large. The maximum upload size is 30 MB.' : `Upload error: ${err.message}`;
    return res.status(400).json({ error: msg });
  }
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON request body.' });
  const status = Number(err.status || err.statusCode || 500);
  if (status >= 500) console.error('[error]', err);
  return res.status(status).json({ error: status >= 500 ? 'Unexpected server error. Check the server logs.' : err.message });
});

/* ------------------------------------------------------------------ */
/* RETENTION CLEANUP                                                   */
/* ------------------------------------------------------------------ */

function retentionCleanup() {
  try {
    const cfg = getConfig();
    const readingCutoff = new Date(Date.now() - cfg.retention.sensorReadingHours * 3600 * 1000).toISOString();
    run('DELETE FROM sensor_readings WHERE created_at < ? AND alert_flag = 0 AND is_simulated = 1', readingCutoff);
    const notifCutoff = new Date(Date.now() - cfg.retention.notificationDays * 86400 * 1000).toISOString();
    run('DELETE FROM notifications WHERE created_at < ? AND read = 1 AND incident_id IS NULL', notifCutoff);
    const uploadCutoff = new Date(Date.now() - cfg.retention.nonEvidenceUploadDays * 86400 * 1000).toISOString();
    const oldUploads = all('SELECT u.* FROM uploads u WHERE u.created_at < ? AND NOT EXISTS (SELECT 1 FROM evidence e WHERE e.upload_id = u.id) LIMIT 200', uploadCutoff);
    for (const up of oldUploads) {
      safeUnlink(path.join(UPLOAD_DIR, up.stored_name));
      run('DELETE FROM uploads WHERE id = ?', up.id);
    }
    if (oldUploads.length) console.log(`[retention] Removed ${oldUploads.length} expired non-evidence upload(s).`);
  } catch (err) {
    console.error('[retention] cleanup failed:', err.message);
  }
}

/* ------------------------------------------------------------------ */
/* START                                                               */
/* ------------------------------------------------------------------ */

const server = createServer(app);
initRealtime(server);
startSensorSimulator();
startMqttBridge();
resumePendingSos();
const retentionTimer = setInterval(retentionCleanup, 6 * 3600 * 1000);
retentionTimer.unref?.();
const initialCleanup = setTimeout(retentionCleanup, 45000);
initialCleanup.unref?.();

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\nSentinel AI server running at http://127.0.0.1:${PORT}`);
  console.log(`  Database: ${DB_PATH}`);
  console.log(`  Mode: rule-based AI fallback · simulated test notifications · JWT ${JWT_SECRET === 'sentinel-ai-development-secret-change-me' ? '(development default — set JWT_SECRET in production)' : '(from environment)'}`);
  console.log('  Demo accounts: admin@sentinel.demo / Admin@123 · police@sentinel.demo / Police@123 · responder@sentinel.demo / Responder@123 · citizen@sentinel.demo / Citizen@123\n');
});

process.on('unhandledRejection', (reason) => console.error('[unhandledRejection]', reason));

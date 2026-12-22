import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.join(__dirname, '..');

const configuredDb = process.env.DB_PATH || './data/sentinel.db';
export const DB_PATH = path.isAbsolute(configuredDb) ? configuredDb : path.join(ROOT_DIR, configuredDb);
export const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS roles (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT,
  permissions_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL REFERENCES roles(key),
  phone TEXT,
  city TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS emergency_contacts (
  id TEXT PRIMARY KEY,
  service_type TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  alternate_phone TEXT,
  address TEXT,
  city TEXT,
  latitude REAL,
  longitude REAL,
  verified INTEGER NOT NULL DEFAULT 0,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  subtype TEXT,
  risk_level TEXT NOT NULL,
  risk_score INTEGER NOT NULL DEFAULT 0,
  confidence REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  verification_status TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  location_label TEXT,
  address TEXT,
  source_count INTEGER NOT NULL DEFAULT 0,
  risk_factors_json TEXT NOT NULL DEFAULT '{}',
  recommended_response TEXT,
  assigned_to TEXT REFERENCES users(id),
  assigned_service TEXT,
  created_by TEXT REFERENCES users(id),
  owner_id TEXT REFERENCES users(id),
  verified_by TEXT REFERENCES users(id),
  is_simulated INTEGER NOT NULL DEFAULT 0,
  is_public INTEGER NOT NULL DEFAULT 0,
  scenario_key TEXT,
  cancel_deadline TEXT,
  detected_at TEXT NOT NULL,
  verified_at TEXT,
  dispatched_at TEXT,
  acknowledged_at TEXT,
  in_progress_at TEXT,
  resolved_at TEXT,
  cancelled_at TEXT,
  resolution_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS incident_signals (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  source_id TEXT,
  category TEXT,
  subtype TEXT,
  title TEXT,
  summary TEXT,
  confidence REAL NOT NULL,
  weight REAL NOT NULL,
  contribution REAL NOT NULL DEFAULT 0,
  recommended_action TEXT,
  is_simulated INTEGER NOT NULL DEFAULT 0,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analyses (
  id TEXT PRIMARY KEY,
  upload_id TEXT REFERENCES uploads(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES users(id),
  source_type TEXT NOT NULL,
  category TEXT,
  subtype TEXT,
  confidence REAL NOT NULL DEFAULT 0,
  emergency_type TEXT,
  urgency TEXT,
  recommended_action TEXT,
  model_name TEXT,
  engine TEXT,
  is_simulated INTEGER NOT NULL DEFAULT 0,
  labels_json TEXT NOT NULL DEFAULT '[]',
  extracted_json TEXT NOT NULL DEFAULT '{}',
  details_json TEXT NOT NULL DEFAULT '{}',
  incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS text_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  message TEXT NOT NULL,
  category TEXT,
  subtype TEXT,
  urgency TEXT,
  confidence REAL NOT NULL DEFAULT 0,
  location_text TEXT,
  latitude REAL,
  longitude REAL,
  extracted_json TEXT NOT NULL DEFAULT '{}',
  incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS location_records (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  label TEXT,
  accuracy REAL,
  source TEXT,
  consent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sensor_devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  device_key TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  location_label TEXT,
  latitude REAL,
  longitude REAL,
  status TEXT NOT NULL DEFAULT 'offline',
  firmware TEXT,
  is_simulated INTEGER NOT NULL DEFAULT 1,
  thresholds_json TEXT NOT NULL DEFAULT '{}',
  last_seen TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sensor_readings (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES sensor_devices(id) ON DELETE CASCADE,
  accelerometer_x REAL NOT NULL DEFAULT 0,
  accelerometer_y REAL NOT NULL DEFAULT 0,
  accelerometer_z REAL NOT NULL DEFAULT 1,
  gyro_x REAL NOT NULL DEFAULT 0,
  gyro_y REAL NOT NULL DEFAULT 0,
  gyro_z REAL NOT NULL DEFAULT 0,
  vibration REAL NOT NULL DEFAULT 0,
  smoke_ppm REAL NOT NULL DEFAULT 0,
  gas_ppm REAL NOT NULL DEFAULT 0,
  temperature REAL NOT NULL DEFAULT 0,
  latitude REAL,
  longitude REAL,
  panic INTEGER NOT NULL DEFAULT 0,
  is_simulated INTEGER NOT NULL DEFAULT 1,
  alert_flag INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sensor_events (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES sensor_devices(id) ON DELETE CASCADE,
  incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  value REAL,
  unit TEXT,
  threshold REAL,
  message TEXT,
  is_simulated INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app',
  recipient_role TEXT,
  recipient_label TEXT,
  template TEXT,
  priority TEXT NOT NULL DEFAULT 'normal',
  read INTEGER NOT NULL DEFAULT 0,
  delivery_status TEXT NOT NULL DEFAULT 'delivered',
  is_test INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS response_teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  contact TEXT,
  status TEXT NOT NULL DEFAULT 'available',
  latitude REAL,
  longitude REAL,
  city TEXT,
  current_incident_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS incident_status_history (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  note TEXT,
  changed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  upload_id TEXT NOT NULL REFERENCES uploads(id) ON DELETE CASCADE,
  uploaded_by TEXT REFERENCES users(id),
  label TEXT,
  classification TEXT,
  access_level TEXT NOT NULL DEFAULT 'responders',
  sha256 TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trusted_contacts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  relationship TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  admin_id TEXT REFERENCES users(id),
  verdict TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS community_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  hazard_type TEXT NOT NULL,
  description TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  location_label TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_config (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_incidents_created ON incidents(created_at);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_signals_incident ON incident_signals(incident_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_readings_device ON sensor_readings(device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_device ON sensor_events(device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_history_incident ON incident_status_history(incident_id, created_at);
`);

export const nowIso = () => new Date().toISOString();
export const uid = (prefix = 'id') => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
export const newDeviceKey = () => `esp32_${randomBytes(12).toString('hex')}`;

export function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}
export function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}
export function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
export function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

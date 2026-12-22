import { all, get, run, uid, nowIso, parseJson, newDeviceKey } from './db.js';
import { ingestSignal } from './correlation.js';
import { sendIncidentEvent, sendToRoles } from './realtime.js';

export const DEFAULT_THRESHOLDS = {
  impact_g: 2.8,
  vibration: 1.2,
  smoke_ppm: 300,
  gas_ppm: 400,
  temperature_c: 60,
};

export const DEVICE_TYPES = ['impact', 'smoke', 'gas', 'vibration', 'panic', 'multi'];
export const SIMULATE_EVENTS = ['impact', 'vibration', 'smoke', 'gas', 'panic', 'normal'];

const EVENT_SIGNAL = {
  impact: {
    category: 'accident', subtype: 'sudden_impact', confidence: 0.86,
    title: 'Sudden impact detected — possible accident',
    recommendedAction: 'Check the sensor location and nearby camera or audio sources. If a collision is confirmed, notify police and medical responders.',
  },
  vibration: {
    category: 'other', subtype: 'abnormal_vibration', confidence: 0.68,
    title: 'Abnormal vibration detected',
    recommendedAction: 'Review the sensor trend and look for corroborating audio, video or text signals before sending a patrol.',
  },
  smoke: {
    category: 'fire', subtype: 'smoke_detected', confidence: 0.91,
    title: 'Smoke threshold crossed',
    recommendedAction: 'Verify the smoke reading and check the building or area. If smoke or fire is confirmed, notify fire and rescue and start evacuation.',
  },
  gas: {
    category: 'other', subtype: 'gas_leak', confidence: 0.89,
    title: 'Possible gas leakage',
    recommendedAction: 'Verify the gas reading. If confirmed, notify fire and hazmat responders, keep people away from flames and sparks, and ventilate only if safe.',
  },
  panic: {
    category: 'other', subtype: 'panic_button', confidence: 0.95,
    title: 'Sensor panic button activated',
    recommendedAction: 'Treat as a request for help. Confirm with the person on site and send the nearest appropriate responder after human verification.',
  },
};

function round(value, digits = 2) {
  const m = 10 ** digits;
  return Math.round(value * m) / m;
}

function numeric(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function mapReading(row) {
  if (!row) return null;
  const x = Number(row.accelerometer_x || 0);
  const y = Number(row.accelerometer_y || 0);
  const z = Number(row.accelerometer_z || 0);
  return {
    id: row.id,
    deviceId: row.device_id,
    accelerometer: { x: round(x, 3), y: round(y, 3), z: round(z, 3) },
    gyro: { x: round(Number(row.gyro_x || 0), 3), y: round(Number(row.gyro_y || 0), 3), z: round(Number(row.gyro_z || 0), 3) },
    impactG: round(Math.sqrt(x * x + y * y + z * z), 2),
    vibration: round(Number(row.vibration || 0), 2),
    smokePpm: round(Number(row.smoke_ppm || 0), 1),
    gasPpm: round(Number(row.gas_ppm || 0), 1),
    temperature: round(Number(row.temperature || 0), 1),
    lat: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    lng: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    panic: !!row.panic,
    isSimulated: !!row.is_simulated,
    alertFlag: !!row.alert_flag,
    createdAt: row.created_at,
  };
}

export function getDeviceRow(id) {
  return get('SELECT * FROM sensor_devices WHERE id = ?', id);
}

export function mapDevice(row, { includeKey = false, latest = null } = {}) {
  if (!row) return null;
  let status = row.status;
  if (!row.is_simulated && status === 'online' && row.last_seen && Date.now() - Date.parse(row.last_seen) > 60000) status = 'offline';
  return {
    id: row.id,
    name: row.name,
    ...(includeKey ? { deviceKey: row.device_key } : {}),
    type: row.type,
    locationLabel: row.location_label,
    lat: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    lng: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    status,
    firmware: row.firmware,
    isSimulated: !!row.is_simulated,
    thresholds: { ...DEFAULT_THRESHOLDS, ...parseJson(row.thresholds_json, {}) },
    lastSeen: row.last_seen,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    latestReading: latest ? mapReading(latest) : undefined,
  };
}

export function getLatestReading(deviceId) {
  return get('SELECT * FROM sensor_readings WHERE device_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', deviceId);
}

export function listDevices({ includeKeys = false } = {}) {
  return all('SELECT * FROM sensor_devices ORDER BY created_at ASC').map((row) => mapDevice(row, { includeKey: includeKeys, latest: getLatestReading(row.id) }));
}

export function listReadings(deviceId, limit = 30) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 30));
  return all('SELECT * FROM sensor_readings WHERE device_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?', deviceId, safeLimit).map(mapReading);
}

export function listEvents(deviceId, limit = 30) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
  return all(
    `SELECT e.*, i.code AS incident_code FROM sensor_events e LEFT JOIN incidents i ON i.id = e.incident_id
     WHERE e.device_id = ? ORDER BY e.created_at DESC, e.rowid DESC LIMIT ?`,
    deviceId, safeLimit,
  ).map((e) => ({
    id: e.id, deviceId: e.device_id, incidentId: e.incident_id, incidentCode: e.incident_code || null,
    eventType: e.event_type, value: e.value, unit: e.unit, threshold: e.threshold, message: e.message,
    isSimulated: !!e.is_simulated, createdAt: e.created_at,
  }));
}

function baselinePayload(device) {
  const jitter = () => (Math.random() - 0.5) * 0.04;
  return {
    accelerometer_x: round(0.02 + jitter(), 3),
    accelerometer_y: round(-0.01 + jitter(), 3),
    accelerometer_z: round(0.995 + jitter(), 3),
    gyro_x: round(jitter() * 2, 3),
    gyro_y: round(jitter() * 2, 3),
    gyro_z: round(jitter() * 2, 3),
    vibration: round(0.08 + Math.random() * 0.08, 2),
    smoke_ppm: round(device.type === 'smoke' ? 48 + Math.random() * 22 : 16 + Math.random() * 10, 1),
    gas_ppm: round(device.type === 'gas' ? 95 + Math.random() * 35 : 32 + Math.random() * 18, 1),
    temperature: round(28 + Math.random() * 3, 1),
    latitude: device.latitude ?? null,
    longitude: device.longitude ?? null,
    panic: 0,
    locationLabel: device.location_label ?? null,
  };
}

function eventSignalFor(type, device, value, unit, threshold, simulated, reading) {
  const meta = EVENT_SIGNAL[type];
  const sourceLabel = simulated ? 'simulated sensor' : 'live hardware';
  return {
    sourceType: 'sensor',
    category: meta.category,
    subtype: meta.subtype,
    confidence: meta.confidence,
    title: meta.title,
    summary: `${device.name} (${sourceLabel}) recorded ${value}${unit} (threshold ${threshold}${unit}). ${type === 'impact' ? 'Sudden impact rule triggered.' : type === 'smoke' ? 'Smoke threshold rule triggered.' : type === 'gas' ? 'Gas threshold rule triggered.' : type === 'vibration' ? 'Vibration threshold rule triggered.' : 'Panic input was active.'}`,
    recommendedAction: meta.recommendedAction,
    lat: reading.lat ?? device.latitude ?? null,
    lng: reading.lng ?? device.longitude ?? null,
    locationLabel: reading.locationLabel || device.location_label || 'Sensor location',
    isSimulated: simulated,
    details: {
      eventType: type, deviceId: device.id, deviceName: device.name, value, unit, threshold, readingId: reading.id,
      sensorSource: simulated ? 'simulator' : 'hardware_http_or_mqtt',
      accelerometer: reading.accelerometer, impactG: reading.impactG, vibration: reading.vibration,
      smokePpm: reading.smokePpm, gasPpm: reading.gasPpm, panic: reading.panic,
    },
  };
}

/**
 * Store one reading and run threshold rules. Triggered events become sensor signals
 * and go through the multimodal correlation engine.
 */
export function ingestTelemetry(device, payload = {}, { simulated = false, createdBy = null } = {}) {
  if (!device) throw Object.assign(new Error('Sensor device not found.'), { status: 404 });
  if (device.status === 'disabled') throw Object.assign(new Error('This sensor device is disabled.'), { status: 409 });
  const thresholds = { ...DEFAULT_THRESHOLDS, ...parseJson(device.thresholds_json, {}) };
  const now = nowIso();
  const accel = payload.accelerometer || {};
  const gyro = payload.gyro || {};
  const lat = payload.latitude ?? payload.lat ?? device.latitude ?? null;
  const lng = payload.longitude ?? payload.lng ?? device.longitude ?? null;
  const reading = {
    id: uid('rdg'),
    device_id: device.id,
    accelerometer_x: numeric(payload.accelerometer_x ?? accel.x, 0),
    accelerometer_y: numeric(payload.accelerometer_y ?? accel.y, 0),
    accelerometer_z: numeric(payload.accelerometer_z ?? accel.z, 1),
    gyro_x: numeric(payload.gyro_x ?? gyro.x, 0),
    gyro_y: numeric(payload.gyro_y ?? gyro.y, 0),
    gyro_z: numeric(payload.gyro_z ?? gyro.z, 0),
    vibration: numeric(payload.vibration ?? payload.vibration_level, 0),
    smoke_ppm: numeric(payload.smoke_ppm ?? payload.smoke, 0),
    gas_ppm: numeric(payload.gas_ppm ?? payload.gas, 0),
    temperature: numeric(payload.temperature ?? payload.temperature_c, 0),
    latitude: lat === null || lat === undefined || !Number.isFinite(Number(lat)) ? null : Number(lat),
    longitude: lng === null || lng === undefined || !Number.isFinite(Number(lng)) ? null : Number(lng),
    panic: payload.panic === true || payload.panic === 1 || payload.panic === '1' || payload.panic === 'true' ? 1 : 0,
    is_simulated: simulated ? 1 : 0,
    created_at: now,
  };
  const mappedForRules = mapReading(reading);
  mappedForRules.locationLabel = payload.locationLabel || payload.location_label || device.location_label || null;

  const events = [];
  const impactThreshold = numeric(thresholds.impact_g, DEFAULT_THRESHOLDS.impact_g);
  if (mappedForRules.impactG >= impactThreshold) {
    events.push({ type: 'impact', value: mappedForRules.impactG, unit: 'g', threshold: impactThreshold, message: `Impact of ${mappedForRules.impactG}g crossed the ${impactThreshold}g threshold.` });
  } else if (mappedForRules.vibration >= numeric(thresholds.vibration, DEFAULT_THRESHOLDS.vibration)) {
    const th = numeric(thresholds.vibration, DEFAULT_THRESHOLDS.vibration);
    events.push({ type: 'vibration', value: mappedForRules.vibration, unit: 'index', threshold: th, message: `Vibration ${mappedForRules.vibration} crossed the ${th} threshold.` });
  }
  const smokeThreshold = numeric(thresholds.smoke_ppm, DEFAULT_THRESHOLDS.smoke_ppm);
  if (mappedForRules.smokePpm >= smokeThreshold) {
    events.push({ type: 'smoke', value: mappedForRules.smokePpm, unit: 'ppm', threshold: smokeThreshold, message: `Smoke ${mappedForRules.smokePpm} ppm crossed the ${smokeThreshold} ppm threshold.` });
  }
  const gasThreshold = numeric(thresholds.gas_ppm, DEFAULT_THRESHOLDS.gas_ppm);
  if (mappedForRules.gasPpm >= gasThreshold) {
    events.push({ type: 'gas', value: mappedForRules.gasPpm, unit: 'ppm', threshold: gasThreshold, message: `Gas ${mappedForRules.gasPpm} ppm crossed the ${gasThreshold} ppm threshold.` });
  }
  if (reading.panic) {
    events.push({ type: 'panic', value: 1, unit: 'pressed', threshold: 1, message: 'Panic button input is active.' });
  }

  reading.alert_flag = events.length ? 1 : 0;
  run(
    `INSERT INTO sensor_readings (id, device_id, accelerometer_x, accelerometer_y, accelerometer_z, gyro_x, gyro_y, gyro_z, vibration, smoke_ppm, gas_ppm, temperature, latitude, longitude, panic, is_simulated, alert_flag, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    reading.id, reading.device_id, reading.accelerometer_x, reading.accelerometer_y, reading.accelerometer_z, reading.gyro_x, reading.gyro_y, reading.gyro_z,
    reading.vibration, reading.smoke_ppm, reading.gas_ppm, reading.temperature, reading.latitude, reading.longitude, reading.panic,
    reading.is_simulated, reading.alert_flag, reading.created_at,
  );
  run("UPDATE sensor_devices SET last_seen = ?, status = 'online', updated_at = ? WHERE id = ?", now, now, device.id);

  const mappedReading = mapReading({ ...reading, alert_flag: reading.alert_flag });
  sendToRoles(['admin', 'police', 'responder'], 'sensor:update', { deviceId: device.id, reading: mappedReading });

  const triggered = [];
  for (const ev of events) {
    const eventId = uid('sev');
    run(
      `INSERT INTO sensor_events (id, device_id, incident_id, event_type, value, unit, threshold, message, is_simulated, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      eventId, device.id, ev.type, ev.value, ev.unit, ev.threshold, ev.message, simulated ? 1 : 0, now,
    );
    const signal = eventSignalFor(ev.type, device, ev.value, ev.unit, ev.threshold, simulated, mappedForRules);
    signal.sourceId = eventId;
    signal.createdAt = now;
    const result = ingestSignal(signal, { createdBy });
    run('UPDATE sensor_events SET incident_id = ? WHERE id = ?', result.incident.id, eventId);
    sendIncidentEvent(result.merged ? 'incident:update' : 'incident:new', result.incident, { correlated: result.merged, latestSignal: result.signal });
    triggered.push({
      event: { id: eventId, deviceId: device.id, incidentId: result.incident.id, incidentCode: result.incident.code, eventType: ev.type, value: ev.value, unit: ev.unit, threshold: ev.threshold, message: ev.message, isSimulated: simulated, createdAt: now },
      incident: result.incident,
      merged: result.merged,
    });
  }

  return { reading: mappedReading, events: triggered, device: mapDevice({ ...device, status: 'online', last_seen: now }, { latest: getLatestReading(device.id) }) };
}

/** Trigger a simulated reading for a device. All generated values are clearly marked as simulated. */
export function simulateSensorEvent(deviceId, eventType, value, actorId = null) {
  const device = getDeviceRow(deviceId);
  if (!device) throw Object.assign(new Error('Sensor device not found.'), { status: 404 });
  if (device.status === 'disabled') throw Object.assign(new Error('Enable the device before simulating an event.'), { status: 409 });
  if (!SIMULATE_EVENTS.includes(eventType)) throw Object.assign(new Error('Unknown sensor event type.'), { status: 400 });
  const thresholds = { ...DEFAULT_THRESHOLDS, ...parseJson(device.thresholds_json, {}) };
  const payload = baselinePayload(device);
  const hasValue = value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value));
  const requested = hasValue ? Number(value) : null;

  if (eventType === 'impact') {
    const target = requested && requested > 0 ? requested : thresholds.impact_g + 1.7;
    const x = round(target * 0.55, 3);
    const y = round(-target * 0.35, 3);
    const z = round(Math.sqrt(Math.max(target * target - x * x - y * y, 0.25)), 3);
    payload.accelerometer_x = x;
    payload.accelerometer_y = y;
    payload.accelerometer_z = z;
    payload.gyro_x = 1.8;
    payload.gyro_y = -1.2;
    payload.gyro_z = 0.9;
    payload.vibration = round(thresholds.vibration + 0.75, 2);
  } else if (eventType === 'vibration') {
    payload.vibration = round(requested ?? thresholds.vibration + 0.9, 2);
  } else if (eventType === 'smoke') {
    payload.smoke_ppm = round(requested ?? Math.max(thresholds.smoke_ppm + 140, thresholds.smoke_ppm * 1.55), 1);
  } else if (eventType === 'gas') {
    payload.gas_ppm = round(requested ?? Math.max(thresholds.gas_ppm + 180, thresholds.gas_ppm * 1.5), 1);
  } else if (eventType === 'panic') {
    payload.panic = 1;
  }
  const result = ingestTelemetry(device, payload, { simulated: true, createdBy: actorId });
  return { ...result, eventType, simulated: true };
}

function validateDeviceFields(fields, partial = false) {
  const errors = [];
  if (!partial || fields.name !== undefined) {
    if (typeof fields.name !== 'string' || fields.name.trim().length < 2 || fields.name.trim().length > 80) errors.push('Device name must be 2–80 characters.');
  }
  if (!partial || fields.type !== undefined) {
    if (!DEVICE_TYPES.includes(fields.type)) errors.push(`Device type must be one of: ${DEVICE_TYPES.join(', ')}.`);
  }
  for (const key of ['latitude', 'longitude']) {
    if ((!partial || fields[key] !== undefined) && fields[key] !== null && fields[key] !== undefined) {
      const n = Number(fields[key]);
      if (!Number.isFinite(n)) errors.push(`${key} must be a number.`);
    }
  }
  if (fields.latitude !== undefined && fields.latitude !== null && (Number(fields.latitude) < -90 || Number(fields.latitude) > 90)) errors.push('Latitude must be between -90 and 90.');
  if (fields.longitude !== undefined && fields.longitude !== null && (Number(fields.longitude) < -180 || Number(fields.longitude) > 180)) errors.push('Longitude must be between -180 and 180.');
  if (fields.thresholds !== undefined) {
    if (!fields.thresholds || typeof fields.thresholds !== 'object' || Array.isArray(fields.thresholds)) errors.push('Thresholds must be an object.');
    else {
      for (const [k, v] of Object.entries(fields.thresholds)) {
        if (!(k in DEFAULT_THRESHOLDS)) errors.push(`Unknown threshold: ${k}`);
        else if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 100000) errors.push(`Threshold ${k} must be a positive number.`);
      }
    }
  }
  return errors;
}

export function registerDevice(fields, createdBy) {
  const errors = validateDeviceFields(fields, false);
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { status: 400 });
  const now = nowIso();
  const isSimulated = fields.isSimulated === true;
  const thresholds = { ...DEFAULT_THRESHOLDS, ...(fields.thresholds || {}) };
  const id = uid('dev');
  run(
    `INSERT INTO sensor_devices (id, name, device_key, type, location_label, latitude, longitude, status, firmware, is_simulated, thresholds_json, last_seen, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, fields.name.trim(), newDeviceKey(), fields.type, (fields.locationLabel || 'Unassigned location').trim(),
    fields.latitude === null || fields.latitude === undefined || fields.latitude === '' ? null : Number(fields.latitude),
    fields.longitude === null || fields.longitude === undefined || fields.longitude === '' ? null : Number(fields.longitude),
    isSimulated ? 'online' : 'offline', isSimulated ? 'sim-esp32-v1' : 'esp32-http-v1', isSimulated ? 1 : 0,
    JSON.stringify(thresholds), isSimulated ? now : null, createdBy ?? null, now, now,
  );
  return mapDevice(getDeviceRow(id), { includeKey: true, latest: getLatestReading(id) });
}

export function updateDevice(id, patch) {
  const row = getDeviceRow(id);
  if (!row) throw Object.assign(new Error('Sensor device not found.'), { status: 404 });
  const errors = validateDeviceFields(patch, true);
  if (patch.status !== undefined && !['online', 'offline', 'disabled'].includes(patch.status)) errors.push('Status must be online, offline or disabled.');
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { status: 400 });
  const thresholds = { ...parseJson(row.thresholds_json, {}), ...(patch.thresholds || {}) };
  const next = {
    name: patch.name !== undefined ? patch.name.trim() : row.name,
    type: patch.type !== undefined ? patch.type : row.type,
    location_label: patch.locationLabel !== undefined ? patch.locationLabel : row.location_label,
    latitude: patch.latitude !== undefined ? (patch.latitude === null || patch.latitude === '' ? null : Number(patch.latitude)) : row.latitude,
    longitude: patch.longitude !== undefined ? (patch.longitude === null || patch.longitude === '' ? null : Number(patch.longitude)) : row.longitude,
    status: patch.status !== undefined ? patch.status : row.status,
    thresholds_json: JSON.stringify(thresholds),
  };
  run(
    'UPDATE sensor_devices SET name = ?, type = ?, location_label = ?, latitude = ?, longitude = ?, status = ?, thresholds_json = ?, updated_at = ? WHERE id = ?',
    next.name, next.type, next.location_label, next.latitude, next.longitude, next.status, next.thresholds_json, nowIso(), id,
  );
  return mapDevice({ ...getDeviceRow(id), device_key: row.device_key }, { includeKey: true, latest: getLatestReading(id) });
}

let simulatorTimer = null;
let connectivityTimer = null;

export function startSensorSimulator() {
  if (simulatorTimer) return;
  const tick = () => {
    const devices = all("SELECT * FROM sensor_devices WHERE is_simulated = 1 AND status != 'disabled'");
    for (const device of devices) {
      try {
        ingestTelemetry(device, baselinePayload(device), { simulated: true });
      } catch (err) {
        console.error(`[sensor-sim] ${device.name}: ${err.message}`);
      }
    }
  };
  const initial = setTimeout(tick, 1200);
  initial.unref?.();
  simulatorTimer = setInterval(tick, 6000);
  simulatorTimer.unref?.();

  connectivityTimer = setInterval(() => {
    const cutoff = new Date(Date.now() - 60000).toISOString();
    const stale = all("SELECT id FROM sensor_devices WHERE is_simulated = 0 AND status = 'online' AND (last_seen IS NULL OR last_seen < ?)", cutoff);
    for (const d of stale) {
      run("UPDATE sensor_devices SET status = 'offline', updated_at = ? WHERE id = ?", nowIso(), d.id);
      sendToRoles(['admin', 'police', 'responder'], 'sensor:status', { deviceId: d.id, status: 'offline' });
    }
  }, 15000);
  connectivityTimer.unref?.();
}

export function stopSensorSimulator() {
  if (simulatorTimer) clearInterval(simulatorTimer);
  if (connectivityTimer) clearInterval(connectivityTimer);
  simulatorTimer = null;
  connectivityTimer = null;
}

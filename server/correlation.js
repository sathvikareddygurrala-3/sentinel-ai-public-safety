import { randomBytes } from 'node:crypto';
import { all, get, run, tx, uid, nowIso, parseJson } from './db.js';
import { getConfig } from './config.js';
import { calculateRisk, titleFor, recommendedResponseFor, haversineMeters } from './scoring.js';

const INCIDENT_SELECT = `
  SELECT i.*,
    au.name AS assigned_to_name,
    cu.name AS created_by_name,
    ou.name AS owner_name,
    vu.name AS verified_by_name
  FROM incidents i
  LEFT JOIN users au ON au.id = i.assigned_to
  LEFT JOIN users cu ON cu.id = i.created_by
  LEFT JOIN users ou ON ou.id = i.owner_id
  LEFT JOIN users vu ON vu.id = i.verified_by
`;

const ACTIVE_EXCLUDED = ['resolved', 'cancelled', 'false_alert', 'rejected'];
const ACTIVE_STATUS_SQL = ACTIVE_EXCLUDED.map((s) => `'${s}'`).join(', ');

export function mapSignalRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    incidentId: row.incident_id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    category: row.category,
    subtype: row.subtype,
    title: row.title,
    summary: row.summary,
    confidence: Number(row.confidence || 0),
    weight: Number(row.weight || 0),
    contribution: Number(row.contribution || 0),
    recommendedAction: row.recommended_action,
    isSimulated: !!row.is_simulated,
    details: parseJson(row.details_json, {}),
    createdAt: row.created_at,
  };
}

export function mapIncidentRow(row, signals = []) {
  if (!row) return null;
  const sourceTypes = [...new Set(signals.map((s) => s.sourceType))];
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    category: row.category,
    subtype: row.subtype,
    riskLevel: row.risk_level,
    riskScore: Number(row.risk_score || 0),
    confidence: Number(row.confidence || 0),
    status: row.status,
    verificationStatus: row.verification_status,
    lat: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    lng: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    locationLabel: row.location_label,
    address: row.address,
    sourceCount: Number(row.source_count || signals.length || 0),
    sources: sourceTypes,
    riskFactors: parseJson(row.risk_factors_json, {}),
    recommendedResponse: row.recommended_response,
    assignedTo: row.assigned_to,
    assignedToName: row.assigned_to_name || null,
    assignedService: row.assigned_service,
    createdBy: row.created_by,
    createdByName: row.created_by_name || null,
    ownerId: row.owner_id,
    ownerName: row.owner_name || null,
    verifiedBy: row.verified_by,
    verifiedByName: row.verified_by_name || null,
    isSimulated: !!row.is_simulated,
    isPublic: !!row.is_public,
    scenarioKey: row.scenario_key,
    cancelDeadline: row.cancel_deadline,
    detectedAt: row.detected_at,
    verifiedAt: row.verified_at,
    dispatchedAt: row.dispatched_at,
    acknowledgedAt: row.acknowledged_at,
    inProgressAt: row.in_progress_at,
    resolvedAt: row.resolved_at,
    cancelledAt: row.cancelled_at,
    resolutionNotes: row.resolution_notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    signals,
  };
}

export function getIncidentFull(id) {
  const row = get(`${INCIDENT_SELECT} WHERE i.id = ?`, id);
  if (!row) return null;
  const signals = all('SELECT * FROM incident_signals WHERE incident_id = ? ORDER BY created_at ASC, rowid ASC', id).map(mapSignalRow);
  return mapIncidentRow(row, signals);
}

export function listIncidents({ where = [], params = [], limit = 200 } = {}) {
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 200));
  const rows = all(`${INCIDENT_SELECT} ${whereSql} ORDER BY i.created_at DESC LIMIT ?`, ...params, safeLimit);
  return rows.map((row) => {
    const signals = all('SELECT * FROM incident_signals WHERE incident_id = ? ORDER BY created_at ASC, rowid ASC', row.id).map(mapSignalRow);
    return mapIncidentRow(row, signals);
  });
}

export function generateIncidentCode(when = new Date()) {
  const d = when instanceof Date ? when : new Date(when);
  const day = d.toISOString().slice(0, 10).replace(/-/g, '');
  for (let i = 0; i < 12; i += 1) {
    const code = `INC-${day}-${randomBytes(2).toString('hex').toUpperCase()}`;
    if (!get('SELECT id FROM incidents WHERE code = ?', code)) return code;
  }
  return `INC-${day}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

function categoriesCompatible(candidateSignals, signal) {
  const candidateCategory = candidateSignals[0]?.category;
  const candidateType = candidateSignals[0]?.sourceType;
  if (candidateCategory === signal.category) return true;
  if (candidateCategory === 'other' || signal.category === 'other') return true;
  // Different source types at almost the same place and time may describe one event (for example a fight and its impact).
  const sourceTypes = new Set(candidateSignals.map((s) => s.sourceType));
  return !sourceTypes.has(signal.sourceType) && candidateType !== 'sos';
}

function findCorrelatedIncident(signal, config) {
  if (signal.lat === null || signal.lng === null || !Number.isFinite(signal.lat) || !Number.isFinite(signal.lng)) return null;
  const nowMs = Date.parse(signal.createdAt);
  const windowMs = Number(config.correlation.windowSeconds) * 1000;
  const maxDistance = Number(config.correlation.distanceMeters);
  const sinceIso = new Date(nowMs - windowMs).toISOString();
  const candidates = all(
    `${INCIDENT_SELECT} WHERE i.created_at >= ? AND i.latitude IS NOT NULL AND i.longitude IS NOT NULL AND i.status NOT IN (${ACTIVE_STATUS_SQL}) ORDER BY i.created_at DESC`,
    sinceIso,
  );
  for (const candidate of candidates) {
    // Do not merge signals into an SOS that is still inside its cancellation window.
    if (candidate.status === 'pending_verification' && ['sos', 'silent_sos'].includes(candidate.subtype) && candidate.cancel_deadline && Date.parse(candidate.cancel_deadline) > nowMs) continue;
    const distance = haversineMeters(signal.lat, signal.lng, Number(candidate.latitude), Number(candidate.longitude));
    if (distance > maxDistance) continue;
    const candidateSignals = all('SELECT * FROM incident_signals WHERE incident_id = ? ORDER BY created_at ASC, rowid ASC', candidate.id).map(mapSignalRow);
    if (!candidateSignals.length) continue;
    if (!categoriesCompatible(candidateSignals, signal)) continue;
    return { candidate, candidateSignals, distance };
  }
  return null;
}

/**
 * Ingest one detection signal and either create a new incident or correlate it
 * with a compatible active incident near the same place and time.
 */
export function ingestSignal(input, opts = {}) {
  const config = getConfig();
  const createdAt = input.createdAt || nowIso();
  const source = {
    id: input.id || uid('sig'),
    incidentId: null,
    sourceType: input.sourceType,
    sourceId: input.sourceId ?? null,
    category: input.category || 'other',
    subtype: input.subtype || 'general_emergency',
    title: input.title || titleFor(input.category, input.subtype),
    summary: String(input.summary || '').slice(0, 700),
    confidence: Math.max(0, Math.min(1, Number(input.confidence || 0))),
    recommendedAction: input.recommendedAction || recommendedResponseFor(input.category, input.subtype),
    isSimulated: !!input.isSimulated,
    details: input.details || {},
    createdAt,
    lat: typeof input.lat === 'number' && Number.isFinite(input.lat) ? input.lat : null,
    lng: typeof input.lng === 'number' && Number.isFinite(input.lng) ? input.lng : null,
    locationLabel: input.locationLabel || null,
  };

  return tx(() => {
    const match = opts.forceNew ? null : findCorrelatedIncident(source, config);
    if (match) {
      const { candidate, candidateSignals, distance } = match;
      const combined = [...candidateSignals, source];
      const risk = calculateRisk(combined, config);
      const riskFactors = {
        ...risk,
        correlation: {
          merged: true,
          matchedIncidentCode: candidate.code,
          distanceMeters: Math.round(distance),
          windowSeconds: config.correlation.windowSeconds,
          distanceLimitMeters: config.correlation.distanceMeters,
          explanation: `Signal was within ${Math.round(distance)} m and ${config.correlation.windowSeconds} s window of ${candidate.code}, so it was added as corroborating evidence to the same incident.`,
        },
      };
      risk.rules = [...risk.rules, riskFactors.correlation.explanation];
      riskFactors.rules = risk.rules;
      const newBreakdown = risk.breakdown[risk.breakdown.length - 1];
      run(
        `INSERT INTO incident_signals (id, incident_id, source_type, source_id, category, subtype, title, summary, confidence, weight, contribution, recommended_action, is_simulated, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        source.id, candidate.id, source.sourceType, source.sourceId, source.category, source.subtype, source.title, source.summary,
        source.confidence, newBreakdown?.weight ?? 0, newBreakdown?.contribution ?? 0, source.recommendedAction, source.isSimulated ? 1 : 0,
        JSON.stringify(source.details), source.createdAt,
      );
      const isSimulated = candidate.is_simulated === 1 && source.isSimulated ? 1 : 0;
      run(
        `UPDATE incidents SET source_count = ?, confidence = ?, risk_level = ?, risk_score = ?, risk_factors_json = ?, recommended_response = ?, is_simulated = ?, updated_at = ? WHERE id = ?`,
        combined.length, risk.confidence, risk.level, risk.score, JSON.stringify(riskFactors),
        candidate.recommended_response || recommendedResponseFor(candidate.category, candidate.subtype), isSimulated, nowIso(), candidate.id,
      );
      return { incident: getIncidentFull(candidate.id), signal: mapSignalRow(get('SELECT * FROM incident_signals WHERE id = ?', source.id)), merged: true, risk: riskFactors, distanceMeters: Math.round(distance) };
    }

    const risk = calculateRisk([source], config);
    const incidentId = uid('inc');
    const code = generateIncidentCode(new Date(createdAt));
    const incidentRiskFactors = {
      ...risk,
      correlation: {
        merged: false,
        windowSeconds: config.correlation.windowSeconds,
        distanceLimitMeters: config.correlation.distanceMeters,
        explanation: `No compatible active incident was found within ${config.correlation.distanceMeters} m and ${config.correlation.windowSeconds} s, so a new incident was created.`,
      },
    };
    incidentRiskFactors.rules = [...risk.rules, incidentRiskFactors.correlation.explanation];
    const title = source.title || titleFor(source.category, source.subtype);
    const recommended = source.recommendedAction || recommendedResponseFor(source.category, source.subtype);
    const now = nowIso();
    run(
      `INSERT INTO incidents (id, code, title, description, category, subtype, risk_level, risk_score, confidence, status, verification_status,
        latitude, longitude, location_label, source_count, risk_factors_json, recommended_response, created_by, owner_id, is_simulated, is_public, scenario_key,
        detected_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_verification', 'pending_verification', ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      incidentId, code, title, source.summary, source.category, source.subtype, risk.level, risk.score, risk.confidence,
      source.lat, source.lng, source.locationLabel, JSON.stringify(incidentRiskFactors), recommended,
      opts.createdBy ?? null, opts.ownerId ?? opts.createdBy ?? null, source.isSimulated ? 1 : 0, opts.isPublic ? 1 : 0,
      opts.scenarioKey ?? null, createdAt, createdAt, now,
    );
    const firstBreakdown = risk.breakdown[0];
    run(
      `INSERT INTO incident_signals (id, incident_id, source_type, source_id, category, subtype, title, summary, confidence, weight, contribution, recommended_action, is_simulated, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      source.id, incidentId, source.sourceType, source.sourceId, source.category, source.subtype, title, source.summary,
      source.confidence, firstBreakdown?.weight ?? 0, firstBreakdown?.contribution ?? 0, recommended, source.isSimulated ? 1 : 0,
      JSON.stringify(source.details), source.createdAt,
    );
    return { incident: getIncidentFull(incidentId), signal: mapSignalRow(get('SELECT * FROM incident_signals WHERE id = ?', source.id)), merged: false, risk: incidentRiskFactors };
  });
}

export function addHistory(incidentId, status, note = null, changedBy = null, at = nowIso()) {
  run(
    'INSERT INTO incident_status_history (id, incident_id, status, note, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    uid('hist'), incidentId, status, note, changedBy ?? null, at,
  );
}

export function getHistory(incidentId) {
  return all(
    `SELECT h.*, u.name AS changed_by_name FROM incident_status_history h LEFT JOIN users u ON u.id = h.changed_by WHERE h.incident_id = ? ORDER BY h.created_at ASC, h.rowid ASC`,
    incidentId,
  ).map((h) => ({ id: h.id, incidentId: h.incident_id, status: h.status, note: h.note, changedBy: h.changed_by, changedByName: h.changed_by_name || null, createdAt: h.created_at }));
}

export function mapEvidenceRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    incidentId: r.incident_id,
    uploadId: r.upload_id,
    uploadedBy: r.uploaded_by,
    uploadedByName: r.uploaded_by_name || null,
    label: r.label,
    classification: r.classification,
    accessLevel: r.access_level,
    sha256: r.sha256,
    createdAt: r.created_at,
    originalName: r.original_name || null,
    mimeType: r.mime_type || null,
    sizeBytes: r.size_bytes || 0,
    kind: r.kind || r.classification || 'file',
  };
}

export function getEvidenceForIncident(incidentId) {
  return all(
    `SELECT e.*, u.name AS uploaded_by_name, up.original_name, up.mime_type, up.size_bytes, up.kind
     FROM evidence e LEFT JOIN users u ON u.id = e.uploaded_by LEFT JOIN uploads up ON up.id = e.upload_id
     WHERE e.incident_id = ? ORDER BY e.created_at DESC`,
    incidentId,
  ).map(mapEvidenceRow);
}

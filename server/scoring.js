export const CATEGORY_META = {
  accident: { label: 'Accident', service: 'Accident' },
  violence: { label: 'Violence', service: 'Violence' },
  medical: { label: 'Medical', service: 'Medical' },
  fire: { label: 'Fire', service: 'Fire' },
  suspicious: { label: 'Suspicious activity', service: 'Suspicious activity' },
  other: { label: 'Other emergency', service: 'Other emergency' },
};

export const CATEGORY_LABELS = Object.fromEntries(Object.entries(CATEGORY_META).map(([k, v]) => [k, v.label]));

export const SUBTYPE_TITLES = {
  road_collision: 'Possible road collision',
  possible_vehicle_accident: 'Possible vehicle accident',
  sudden_impact: 'Sudden impact detected — possible accident',
  loud_collision: 'Loud collision sound detected',
  minor_accident: 'Minor road accident reported',
  possible_fight: 'Possible physical fight',
  aggressive_shouting: 'Aggressive shouting detected',
  screaming: 'Possible screaming or distress call',
  possible_weapon: 'Possible weapon or assault',
  possible_fall: 'Possible fall detected',
  medical_distress: 'Medical emergency reported',
  medical_sos: 'Medical emergency — SOS activation',
  visible_fire_smoke: 'Possible fire or smoke visible',
  smoke_detected: 'Smoke threshold crossed',
  smoke_fire: 'Smoke or fire reported',
  building_fire: 'Possible building fire',
  explosion_like: 'Explosion-like sound detected',
  gas_leak: 'Possible gas leakage',
  crowd_panic: 'Possible crowd surge or panic',
  glass_break: 'Possible glass break',
  abnormal_vibration: 'Abnormal vibration detected',
  suspicious_activity: 'Suspicious activity reported',
  panic_button: 'Sensor panic button activated',
  sos: 'Emergency SOS activation',
  silent_sos: 'Silent SOS activation',
  general_emergency: 'Emergency reported',
  unusual_sound: 'Unusual sound — manual review needed',
};

export function titleFor(category, subtype) {
  return SUBTYPE_TITLES[subtype] || CATEGORY_META[category]?.label || 'Emergency reported';
}

export function riskFromScore(score, thresholds) {
  if (score >= thresholds.critical) return 'critical';
  if (score >= thresholds.high) return 'high';
  if (score >= thresholds.medium) return 'medium';
  return 'low';
}

/**
 * Explainable weighted-risk calculation.
 * Individual model confidence stays separate. Each signal is weighted by source,
 * then independent signals are combined by multiplying the remaining uncertainty.
 */
export function calculateRisk(signals, config) {
  const weights = config.weights || {};
  const thresholds = config.risk || { critical: 88, high: 65, medium: 40 };
  const breakdown = signals.map((signal) => {
    const weight = Number(weights[signal.sourceType] ?? 0.7);
    const weighted = Math.min(0.97, Math.max(0, Number(signal.confidence || 0)) * weight);
    return {
      signalId: signal.id || null,
      sourceType: signal.sourceType,
      title: signal.title || titleFor(signal.category, signal.subtype),
      confidence: Number(signal.confidence || 0),
      weight,
      weighted: Number(weighted.toFixed(4)),
      contribution: Math.round(weighted * 100),
    };
  });
  const survival = breakdown.reduce((acc, item) => acc * (1 - item.weighted), 1);
  const score = Math.max(0, Math.min(100, Math.round((1 - survival) * 100)));
  const level = riskFromScore(score, thresholds);
  const uniqueSources = [...new Set(signals.map((s) => s.sourceType))];
  const strongest = breakdown.reduce((max, b) => Math.max(max, b.contribution), 0);
  const rules = [
    'Each model confidence is multiplied by its source weight. Individual model confidence is kept separate from the combined risk index.',
    `Independent corroboration: ${signals.length} signal(s) from ${uniqueSources.length} source type(s) (${uniqueSources.join(', ') || 'none'}) within the correlation window.`,
    `The strongest single weighted signal contributes ${strongest}%. Combined risk is ${score}/100 because independent signals multiply the remaining uncertainty: 1 − Π(1 − confidence × weight).`,
    `Risk band uses configured thresholds: Critical ≥ ${thresholds.critical}, High ≥ ${thresholds.high}, Medium ≥ ${thresholds.medium}, Low below ${thresholds.medium}.`,
    'This is an explainable weighted index, not a validated AI probability or a confirmed emergency.',
  ];
  return {
    score,
    level,
    confidence: Math.max(0, ...signals.map((s) => Number(s.confidence || 0))),
    breakdown,
    rules,
    thresholds: { ...thresholds },
    weightsUsed: weights,
    sourceTypes: uniqueSources,
    calculatedAt: new Date().toISOString(),
  };
}

export function servicesForIncident(category, subtype) {
  if (subtype === 'gas_leak') return ['fire', 'police'];
  if (subtype === 'crowd_panic') return ['police', 'medical'];
  if (subtype === 'glass_break' || subtype === 'abnormal_vibration') return ['police'];
  switch (category) {
    case 'accident':
      return ['police', 'medical'];
    case 'violence':
    case 'suspicious':
      return ['police'];
    case 'medical':
      return ['medical'];
    case 'fire':
      return ['fire'];
    default:
      return ['police'];
  }
}

export function serviceLabels(services) {
  return services.map((s) => ({ police: 'Police', medical: 'Medical / Ambulance', fire: 'Fire & Rescue', admin: 'Administrators' }[s] || s));
}

export function recommendedResponseFor(category, subtype) {
  if (subtype === 'gas_leak') return 'Verify the reading. If confirmed, notify fire and hazmat responders, ask people to avoid flames and sparks, and evacuate the immediate area.';
  if (subtype === 'crowd_panic') return 'Flag for human verification. Review the camera feed and nearby sensor data. Alert police crowd-control units and medical standby if a surge is confirmed.';
  if (subtype === 'glass_break' || subtype === 'abnormal_vibration') return 'Review the clip or sensor trend and check for a second source. Send a patrol only after human verification.';
  if (subtype === 'possible_fall') return 'Verify whether the person needs medical help. Dispatch medical responders if the person cannot get up or is unresponsive.';
  switch (category) {
    case 'accident':
      return 'Verify the location and scene safety. Notify police and medical responders; warn nearby road users if the incident blocks traffic.';
    case 'violence':
      return 'Escalate for human verification. If confirmed, notify police. Tell the reporter to move to a safe place and avoid confronting anyone.';
    case 'medical':
      return 'Verify the patient’s condition. Notify medical responders and share the exact location and any accessibility notes.';
    case 'fire':
      return 'Verify smoke or flames. If confirmed, notify fire and rescue, ask people to evacuate and keep access routes clear.';
    case 'suspicious':
      return 'Review the report and available footage. Send a patrol to check only after human verification; do not approach if a weapon is suspected.';
    default:
      return 'Review the signals and verify with the reporter or another source before escalating.';
  }
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

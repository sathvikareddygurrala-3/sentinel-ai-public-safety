import { CATEGORY_LABELS, recommendedResponseFor, titleFor } from './scoring.js';

const round2 = (n) => Math.round(n * 100) / 100;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export const AI_DISCLAIMER =
  'Detection modules use explainable rule-based fallbacks in this build. They are not validated AI models. Results are decision support only and need human verification.';

/* ------------------------------------------------------------------ */
/* TEXT ANALYSIS                                                       */
/* ------------------------------------------------------------------ */

const TEXT_RULES = {
  accident: [
    ['road accident', 0.95], ['car accident', 0.94], ['bike accident', 0.92], ['hit and run', 0.92],
    ['accident', 0.86], ['car crash', 0.95], ['crash', 0.84], ['collision', 0.86], ['collided', 0.86],
    ['hit by', 0.84], ['overturned', 0.86], ['pileup', 0.9], ['pile-up', 0.9], ['vehicle', 0.5],
    ['truck', 0.48], ['two-wheeler', 0.55], ['skid', 0.62], ['ran over', 0.88],
  ],
  violence: [
    ['fight', 0.9], ['fighting', 0.9], ['shouting for help', 0.86], ['screaming', 0.84],
    ['attack', 0.86], ['attacking', 0.88], ['stab', 0.93], ['knife', 0.86], ['gun', 0.92],
    ['weapon', 0.86], ['assault', 0.9], ['beating', 0.88], ['robbery', 0.85], ['robber', 0.82],
    ['threat', 0.74], ['hostage', 0.95], ['shouting', 0.62], ['punch', 0.82], ['abuse', 0.72],
    ['domestic', 0.68], ['kidnap', 0.92], ['someone is following', 0.62],
  ],
  medical: [
    ['needs immediate medical', 0.94], ['immediate medical', 0.9], ['medical assistance', 0.88],
    ['medical emergency', 0.92], ['medical', 0.7], ['chest pain', 0.92], ['heart attack', 0.94],
    ["can't breathe", 0.94], ['cannot breathe', 0.94], ['not breathing', 0.97],
    ['unconscious', 0.94], ['collapsed', 0.86], ['seizure', 0.92], ['bleeding', 0.86],
    ['bleeding heavily', 0.94], ['overdose', 0.93], ['ambulance', 0.88], ['pregnant', 0.7],
    ['fainted', 0.84], ['stroke', 0.9], ['injured', 0.64], ['broken leg', 0.74], ['breathing problem', 0.86],
  ],
  fire: [
    ['fire has started', 0.93], ['building on fire', 0.94], ['house on fire', 0.94], ['fire', 0.9],
    ['burning', 0.9], ['smoke', 0.84], ['flames', 0.92], ['blast', 0.9], ['explosion', 0.92], ['burnt', 0.8],
  ],
  suspicious: [
    ['unattended bag', 0.88], ['unattended package', 0.88], ['suspicious', 0.78], ['following me', 0.8],
    ['stalker', 0.8], ['break in', 0.82], ['break-in', 0.82], ['burglary', 0.82], ['trespass', 0.76],
    ['loitering', 0.62], ['strange person', 0.68], ['suspicious person', 0.82], ['suspicious activity', 0.82],
  ],
  other: [
    ['gas leak', 0.93], ['gas leakage', 0.93], ['smell of gas', 0.9], ['lpg leak', 0.92], ['chemical leak', 0.9],
    ['emergency', 0.6], ['danger', 0.58], ['help me', 0.66], ['help', 0.45], ['save me', 0.72],
  ],
};

const CRITICAL_TEXT_TERMS = [
  'not breathing', "can't breathe", 'cannot breathe', 'unconscious', 'chest pain', 'heart attack',
  'bleeding heavily', 'heavy bleeding', 'gun', 'knife', 'stab', 'explosion', 'blast', 'trapped',
  'gas leak', 'gas leakage', 'lpg leak', 'immediate medical', 'overdose', 'hostage', 'fire has started',
  'building on fire', 'house on fire', 'collapsed', 'seizure', 'unattended bag', 'chemical leak',
];

function normalizeText(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function scoreText(text, rules) {
  const matched = [];
  let remaining = 1;
  for (const [term, weight] of rules) {
    if (text.includes(term)) {
      matched.push({ term, weight });
      remaining *= (1 - weight);
    }
  }
  return { confidence: matched.length ? Math.min(0.96, 1 - remaining) : 0, matched };
}

function extractLocationHint(message, text) {
  if (/\b(?:near|at|around)\s+my\s+(?:current\s+)?location\b/.test(text)) {
    return "Near the reporter's shared location";
  }
  const m = message.match(/\b(?:near|at|outside|inside|opposite|behind|beside|next to|in front of)\s+(?:the\s+)?([^.,;!?]{3,60})/i);
  if (m) {
    const value = m[1].split(/\s+(?:and|but|please|someone|there)\b/i)[0].trim();
    if (value.length >= 3) return value.charAt(0).toUpperCase() + value.slice(1);
  }
  return null;
}

function extractTimeHint(text) {
  if (/\b(right now|just now|currently|happening now|at this moment|immediately)\b/.test(text)) return 'Happening now';
  const mins = text.match(/\b(\d{1,3})\s*(?:min|mins|minutes)\s+ago\b/);
  if (mins) return `${mins[1]} minutes ago`;
  if (/\b(a few|couple of|few)\s+minutes\s+ago\b/.test(text)) return 'A few minutes ago';
  if (/\byesterday\b/.test(text)) return 'Yesterday';
  if (/\b(this morning|this evening|tonight|today)\b/.test(text)) return text.match(/\b(this morning|this evening|tonight|today)\b/)[0];
  return 'Not specified';
}

function textUrgency(matchedCritical, topConfidence) {
  if (matchedCritical.length > 0) return 'critical';
  if (topConfidence >= 0.78) return 'high';
  if (topConfidence >= 0.55) return 'medium';
  return 'low';
}

export function analyzeText(message) {
  const raw = String(message || '').trim();
  const text = normalizeText(raw);
  const scores = Object.entries(TEXT_RULES).map(([category, rules]) => {
    const { confidence, matched } = scoreText(text, rules);
    return { category, confidence, matched };
  });
  scores.sort((a, b) => b.confidence - a.confidence);
  const top = scores[0];
  const confidence = round2(top.confidence);
  const labels = scores.filter((s) => s.confidence > 0).map((s) => ({
    category: s.category,
    label: CATEGORY_LABELS[s.category],
    confidence: round2(s.confidence),
    terms: s.matched.map((m) => m.term),
  }));

  let category = top.confidence > 0 ? top.category : 'other';
  let subtype = 'general_emergency';
  if (top.confidence === 0) subtype = 'unclassified_text';
  else if (category === 'other' && /gas leak|gas leakage|lpg leak|smell of gas|chemical leak/.test(text)) subtype = 'gas_leak';
  else if (category === 'accident') subtype = /skid/.test(text) && !/crash|collision|hit|accident/.test(text) ? 'minor_accident' : 'road_collision';
  else if (category === 'violence') subtype = 'possible_fight';
  else if (category === 'medical') subtype = 'medical_distress';
  else if (category === 'fire') subtype = 'building_fire';
  else if (category === 'suspicious') subtype = 'suspicious_activity';
  else if (category === 'other' && !/emergency|danger|help|save/.test(text)) subtype = 'unclassified_text';

  const criticalMatches = CRITICAL_TEXT_TERMS.filter((term) => text.includes(term));
  const urgency = confidence === 0 ? 'low' : textUrgency(criticalMatches, top.confidence);
  const shouldCreateIncident = confidence >= 0.45 && subtype !== 'unclassified_text' && top.matched.length > 0;
  const emergencyType = confidence === 0 ? 'No emergency pattern detected' : `${CATEGORY_LABELS[category]}${subtype === 'gas_leak' ? ' — possible gas leak' : ''}`;
  const recommendedAction = shouldCreateIncident
    ? recommendedResponseFor(category, subtype)
    : 'No clear emergency pattern was found. If this is a real emergency, press SOS or call your local emergency number.';

  return {
    sourceType: 'text',
    category: shouldCreateIncident ? category : 'other',
    subtype: shouldCreateIncident ? subtype : 'no_emergency',
    confidence,
    emergencyType,
    urgency,
    recommendedAction,
    title: shouldCreateIncident ? titleFor(category, subtype) : 'Text report — no emergency pattern detected',
    summary: raw.slice(0, 280),
    labels,
    extracted: {
      description: raw,
      locationText: extractLocationHint(raw, text),
      timeHint: extractTimeHint(text),
      urgencySignals: criticalMatches,
      matchedTerms: top.matched.map((m) => m.term),
    },
    details: {
      method: 'Explainable keyword scoring with phrase weights, then urgency rules.',
      wordCount: raw.split(/\s+/).filter(Boolean).length,
    },
    modelName: 'emergency-text-rules-v1',
    engine: 'rule_based',
    engineNote: 'Rule-based text classifier. It is not a validated NLP or LLM model.',
    isSimulated: false,
    shouldCreateIncident,
  };
}

/* ------------------------------------------------------------------ */
/* SHARED AUDIO / VIDEO HELPERS                                        */
/* ------------------------------------------------------------------ */

function urgencyFor(category, subtype, confidence) {
  if (subtype === 'gas_leak' || subtype === 'crowd_panic' || subtype === 'explosion_like') return 'critical';
  if (category === 'accident' || category === 'fire' || category === 'violence') return confidence >= 0.7 ? 'high' : 'medium';
  if (category === 'medical') return confidence >= 0.7 ? 'high' : 'medium';
  if (category === 'suspicious') return confidence >= 0.75 ? 'medium' : 'low';
  return confidence >= 0.65 ? 'medium' : 'low';
}

function cleanName(fileName) {
  return String(fileName || 'unnamed')
    .replace(/\.[a-z0-9]{1,6}$/i, '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
}

function wavStats(buffer) {
  const empty = {
    format: 'not_pcm_wav',
    peak: null,
    rms: null,
    zeroCrossingRate: null,
    highEnergy: false,
    loudnessNote: 'No PCM loudness estimate is available for this compressed or unknown audio format.',
  };
  if (!buffer || buffer.length < 44) return empty;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return empty;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (id === 'data' && offset + 8 < buffer.length) {
      const start = offset + 8;
      const end = Math.min(buffer.length, start + size);
      let peak = 0;
      let sum = 0;
      let count = 0;
      let crossings = 0;
      let prev = 0;
      for (let i = start; i + 1 < end && count < 300000; i += 2) {
        const sample = buffer.readInt16LE(i) / 32768;
        peak = Math.max(peak, Math.abs(sample));
        sum += sample * sample;
        if (count > 0 && ((sample >= 0) !== (prev >= 0))) crossings += 1;
        prev = sample;
        count += 1;
      }
      if (count === 0) return { ...empty, format: 'pcm_wav', loudnessNote: 'The WAV data chunk is empty.' };
      const rms = Math.sqrt(sum / count);
      const highEnergy = peak > 0.85 && rms > 0.2;
      return {
        format: 'pcm_wav',
        peak: round2(peak),
        rms: round2(rms),
        zeroCrossingRate: round2(crossings / count),
        highEnergy,
        loudnessNote: highEnergy
          ? 'High acoustic energy detected, but loudness alone is not proof of violence or an emergency.'
          : 'Acoustic energy estimate is available. Loudness alone is not treated as an emergency signal.',
      };
    }
    if (size <= 0 || id === 'data') break;
    offset += 8 + size + (size % 2);
  }
  return empty;
}

function finalizeMedia(base, { isSimulated }) {
  const shouldCreateIncident = base.confidence >= 0.4 && base.subtype !== 'no_emergency_audio' && base.subtype !== 'no_emergency_video';
  return {
    ...base,
    confidence: round2(base.confidence),
    urgency: urgencyFor(base.category, base.subtype, base.confidence),
    recommendedAction: shouldCreateIncident
      ? recommendedResponseFor(base.category, base.subtype)
      : 'No clear emergency pattern was found in this clip. Review it manually if you have other reasons to suspect danger.',
    title: shouldCreateIncident ? titleFor(base.category, base.subtype) : 'No clear emergency pattern detected',
    emergencyType: base.emergencyType,
    labels: base.labels || [],
    engine: isSimulated ? 'rule_based_simulation' : 'rule_based',
    isSimulated,
    shouldCreateIncident,
    engineNote: base.engineNote,
  };
}

/* ------------------------------------------------------------------ */
/* AUDIO ANALYSIS                                                      */
/* ------------------------------------------------------------------ */

const AUDIO_RULES = [
  {
    key: 'explosion', rx: /explos|blast|detonat|boom/, category: 'fire', subtype: 'explosion_like', confidence: 0.84,
    emergencyType: 'Possible explosion or blast', label: 'Explosion-like sound',
  },
  {
    key: 'collision', rx: /collision|crash|impact|bang|thud|smash|car hit|metal crash/, category: 'accident', subtype: 'loud_collision', confidence: 0.82,
    emergencyType: 'Possible vehicle collision', label: 'Loud collision-like sound',
  },
  {
    key: 'glass_break', rx: /glass|shatter|shattering/, category: 'other', subtype: 'glass_break', confidence: 0.72,
    emergencyType: 'Possible break-in or property damage', label: 'Glass breaking',
  },
  {
    key: 'screaming', rx: /scream|distress|sobbing|help voice|help call|crying for help/, category: 'violence', subtype: 'screaming', confidence: 0.8,
    emergencyType: 'Possible distress or violence', label: 'Screaming or distress call',
  },
  {
    key: 'shouting', rx: /shout|shouting|argu|aggressive|yelling|angry|rage/, category: 'violence', subtype: 'aggressive_shouting', confidence: 0.74,
    emergencyType: 'Possible aggressive confrontation', label: 'Aggressive shouting',
  },
  {
    key: 'benign', rx: /music|concert|party|cheering|applause|traffic|white noise|rain|wind|normal ambience/, category: 'other', subtype: 'no_emergency_audio', confidence: 0.22,
    emergencyType: 'No emergency pattern detected', label: 'Ambient or entertainment sound',
  },
];

export const AUDIO_PRESETS = {
  screaming: { eventKey: 'screaming', label: 'Screaming / distress call', confidence: 0.8 },
  shouting: { eventKey: 'shouting', label: 'Aggressive shouting', confidence: 0.74 },
  glass_break: { eventKey: 'glass_break', label: 'Glass breaking', confidence: 0.72 },
  collision: { eventKey: 'collision', label: 'Loud collision sound', confidence: 0.84 },
  explosion: { eventKey: 'explosion', label: 'Explosion-like sound', confidence: 0.83 },
  unusual: { eventKey: 'unusual', label: 'Unusual loud / unidentified sound', confidence: 0.58 },
};

export function analyzeAudio({ fileName, mimeType, buffer, sampleKey = null, confidenceOverride = null, isSimulated = false, presetLabel = null }) {
  const haystack = `${sampleKey || ''} ${cleanName(fileName)}`;
  const stats = wavStats(buffer);
  const rule = AUDIO_RULES.find((r) => r.rx.test(haystack));
  const audioDetails = {
    fileName: fileName || null,
    mimeType: mimeType || null,
    mediaKind: 'audio',
    acousticStats: stats,
    method: 'Filename / event label keywords scored by an explainable sound-event rule table. PCM WAV files also get a basic peak/RMS energy estimate.',
    presetLabel,
  };
  let result;

  if (rule) {
    const confidence = confidenceOverride ?? rule.confidence;
    const basename = cleanName(fileName);
    result = {
      sourceType: 'audio',
      category: rule.category,
      subtype: rule.subtype,
      confidence,
      emergencyType: rule.emergencyType,
      label: rule.label,
      summary: `Sound clip "${fileName || rule.label}" matched the "${rule.label}" pattern.`,
      labels: [{ key: rule.key, label: rule.label, category: rule.category, confidence: round2(confidence) }],
      details: audioDetails,
      modelName: 'acoustic-rules-v1 (fallback)',
      engineNote: 'Sound classification uses rule matching on the file name or event label, plus a basic acoustic-energy estimate. It is not a validated audio classifier. Loudness alone is never treated as proof of an emergency.',
      extraNote: /\bloud\b/.test(basename) && !/scream|shout|fight|collision|explos|glass/.test(basename)
        ? 'The clip name mentions loudness only. Loudness alone is not treated as an emergency signal.'
        : null,
    };
    if (sampleKey === 'unusual') {
      result.summary = 'Simulated sample: an unusual, unidentified loud sound was flagged for manual review. Loudness alone is not evidence of an emergency.';
      result.details.acousticStats = { ...stats, loudnessNote: 'Simulated event. Loudness alone is not proof of danger, violence or an emergency.' };
    }
  } else {
    const confidence = confidenceOverride ?? (stats.highEnergy ? 0.46 : 0.34);
    const label = 'Unusual or unidentified sound';
    result = {
      sourceType: 'audio',
      category: 'other',
      subtype: confidence >= 0.4 ? 'unusual_sound' : 'no_emergency_audio',
      confidence,
      emergencyType: confidence >= 0.4 ? 'Unusual sound — manual review needed' : 'No clear emergency pattern detected',
      label,
      summary: stats.highEnergy
        ? 'No known emergency sound pattern matched. The clip has high acoustic energy, so it is flagged for manual review. Loudness alone is not proof of an emergency.'
        : 'No known emergency sound pattern matched in this rule-based fallback pass.',
      labels: [{ key: 'unusual', label, category: 'other', confidence: round2(confidence) }],
      details: audioDetails,
      modelName: 'acoustic-rules-v1 (fallback)',
      engineNote: 'No trained sound classifier is connected. This fallback uses file-name / event-label rules and a simple WAV energy estimate. It can miss real emergencies and can raise false flags.',
      extraNote: stats.loudnessNote,
    };
  }
  return finalizeMedia(result, { isSimulated });
}

/* ------------------------------------------------------------------ */
/* VIDEO / IMAGE ANALYSIS                                              */
/* ------------------------------------------------------------------ */

const VIDEO_RULES = [
  {
    key: 'weapon', rx: /weapon|knife|gun|assault|stabbing|shooting|armed/, category: 'violence', subtype: 'possible_weapon', confidence: 0.82,
    emergencyType: 'Possible weapon-related violence', label: 'Possible weapon or assault',
  },
  {
    key: 'fight', rx: /fight|brawl|punch|scuffle|beating|violence|altercation/, category: 'violence', subtype: 'possible_fight', confidence: 0.74,
    emergencyType: 'Possible physical fight', label: 'Possible physical fight',
  },
  {
    key: 'accident', rx: /accident|crash|collision|car hit|vehicle hit|pileup|road collision|hit and run/, category: 'accident', subtype: 'possible_vehicle_accident', confidence: 0.8,
    emergencyType: 'Possible vehicle accident', label: 'Possible vehicle collision',
  },
  {
    key: 'fall', rx: /fall|fell|fallen|collapse|collapsed|trip/, category: 'medical', subtype: 'possible_fall', confidence: 0.7,
    emergencyType: 'Possible fall — medical assistance may be needed', label: 'Person fallen',
  },
  {
    key: 'fire', rx: /fire|smoke|flame|burning|blaze/, category: 'fire', subtype: 'visible_fire_smoke', confidence: 0.84,
    emergencyType: 'Possible fire or smoke', label: 'Smoke or fire visible',
  },
  {
    key: 'crowd', rx: /crowd|surge|stampede|panic|rush|overcrowd|unusual movement/, category: 'other', subtype: 'crowd_panic', confidence: 0.78,
    emergencyType: 'Possible crowd surge or panic — needs human verification', label: 'Unusual crowd movement',
  },
  {
    key: 'suspicious', rx: /suspicious|loiter|unattended|trespass|break.?in|burglar|strange/, category: 'suspicious', subtype: 'suspicious_activity', confidence: 0.64,
    emergencyType: 'Suspicious activity — needs human verification', label: 'Suspicious activity',
  },
  {
    key: 'benign', rx: /empty|park|normal|calm|traffic flow|clear road|no incident/, category: 'other', subtype: 'no_emergency_video', confidence: 0.22,
    emergencyType: 'No emergency pattern detected', label: 'Routine scene',
  },
];

export const VIDEO_PRESETS = {
  fight: { eventKey: 'fight', label: 'Possible physical fight', confidence: 0.7 },
  accident: { eventKey: 'accident', label: 'Possible vehicle collision', confidence: 0.8 },
  fall: { eventKey: 'fall', label: 'Possible person fallen', confidence: 0.68 },
  fire: { eventKey: 'fire', label: 'Smoke or fire visible', confidence: 0.84 },
  crowd: { eventKey: 'crowd', label: 'Unusual crowd movement / surge', confidence: 0.78 },
  suspicious: { eventKey: 'suspicious', label: 'Suspicious activity', confidence: 0.64 },
};

export function analyzeVideo({ fileName, mimeType, sampleKey = null, confidenceOverride = null, isSimulated = false, presetLabel = null, cameraLabel = null }) {
  const mediaKind = String(mimeType || '').startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(fileName || '') ? 'image' : 'video';
  const haystack = `${sampleKey || ''} ${cleanName(fileName)}`;
  const rule = VIDEO_RULES.find((r) => r.rx.test(haystack));
  const engineNote = 'Vision analysis uses rule matching on the file name, event label or simulated camera event. No frame-level computer-vision model is connected in this build. Treat results as a fallback simulation, not a validated detection.';
  const details = {
    fileName: fileName || null,
    mimeType: mimeType || null,
    mediaKind,
    cameraLabel: cameraLabel || null,
    analysisMode: 'event-label rules; no frame-level model configured',
    framesAnalyzed: 0,
    framesSampled: 0,
    method: 'Explainable event-label rules. A production build can replace this module with an open-source vision model and keep the same signal contract.',
    presetLabel,
  };
  let result;
  if (rule) {
    const confidence = confidenceOverride ?? rule.confidence;
    result = {
      sourceType: 'video',
      category: rule.category,
      subtype: rule.subtype,
      confidence,
      emergencyType: rule.emergencyType,
      label: rule.label,
      summary: cameraLabel
        ? `Simulated camera "${cameraLabel}" generated a "${rule.label}" event.`
        : `Media "${fileName || rule.label}" matched the "${rule.label}" pattern.`,
      labels: [{ key: rule.key, label: rule.label, category: rule.category, confidence: round2(confidence) }],
      details,
      modelName: 'vision-event-rules-v1 (fallback)',
      engineNote,
      extraNote: null,
    };
  } else {
    const confidence = confidenceOverride ?? 0.36;
    const label = 'No clear emergency pattern';
    result = {
      sourceType: 'video',
      category: 'other',
      subtype: 'no_emergency_video',
      confidence,
      emergencyType: 'No clear emergency pattern detected',
      label,
      summary: 'No emergency pattern matched in this rule-based fallback pass. A human can still review the upload if other signals exist.',
      labels: [{ key: 'unclear', label, category: 'other', confidence: round2(confidence) }],
      details,
      modelName: 'vision-event-rules-v1 (fallback)',
      engineNote,
      extraNote: 'Frame-level analysis is not available in the default build. The file name and metadata did not identify a known emergency pattern.',
    };
  }
  return finalizeMedia(result, { isSimulated });
}

export function buildPreset(sourceType, presetKey, { cameraLabel = null } = {}) {
  if (sourceType === 'audio') {
    const p = AUDIO_PRESETS[presetKey];
    if (!p) throw new Error('Unknown audio sample preset.');
    const fileName = `simulated_${presetKey}_sample.wav`;
    return analyzeAudio({ fileName, mimeType: 'audio/wav', buffer: null, sampleKey: p.eventKey, confidenceOverride: p.confidence, isSimulated: true, presetLabel: p.label });
  }
  if (sourceType === 'video') {
    const p = VIDEO_PRESETS[presetKey];
    if (!p) throw new Error('Unknown video sample preset.');
    const fileName = cameraLabel ? `${cleanName(cameraLabel).replace(/\s+/g, '_')}_${presetKey}.mp4` : `simulated_${presetKey}_camera_event.mp4`;
    return analyzeVideo({ fileName, mimeType: 'video/mp4', sampleKey: p.eventKey, confidenceOverride: p.confidence, isSimulated: true, presetLabel: p.label, cameraLabel });
  }
  throw new Error('sourceType must be audio or video.');
}

export function validateMediaFile(kind, originalName, mimeType) {
  const ext = String(originalName || '').toLowerCase().split('.').pop() || '';
  const audioExt = ['mp3', 'wav', 'ogg', 'm4a', 'webm', 'aac', 'flac', 'oga', 'opus'];
  const videoExt = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'ogv'];
  const imageExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
  const mime = String(mimeType || '').toLowerCase();
  if (kind === 'audio') return (mime.startsWith('audio/') || audioExt.includes(ext)) && ext !== 'exe';
  if (kind === 'video') return mime.startsWith('video/') || mime.startsWith('image/') || videoExt.includes(ext) || imageExt.includes(ext);
  return false;
}

export function mediaKindFor(originalName, mimeType) {
  const ext = String(originalName || '').toLowerCase().split('.').pop() || '';
  const mime = String(mimeType || '').toLowerCase();
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'webm', 'aac', 'flac'].includes(ext)) return 'audio';
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) return 'image';
  return 'video';
}

export { clamp };

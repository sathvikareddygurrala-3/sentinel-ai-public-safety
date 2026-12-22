import type { RiskLevel, Role } from './types';

export const DEMO_ACCOUNTS: { role: Role; label: string; name: string; email: string; password: string }[] = [
  { role: 'admin', label: 'Administrator', name: 'Maya Sharma', email: 'admin@sentinel.demo', password: 'Admin@123' },
  { role: 'police', label: 'Police Officer', name: 'Arjun Verma', email: 'police@sentinel.demo', password: 'Police@123' },
  { role: 'responder', label: 'Response Team', name: 'Dr. Nisha Rao', email: 'responder@sentinel.demo', password: 'Responder@123' },
  { role: 'citizen', label: 'Citizen', name: 'Rohan Mehta', email: 'citizen@sentinel.demo', password: 'Citizen@123' },
];

export const ROLE_LABELS: Record<string, string> = {
  citizen: 'Citizen',
  police: 'Police Officer',
  responder: 'Emergency Response Team',
  admin: 'Administrator',
};

export const ROLE_HOME: Record<string, string> = {
  citizen: '/citizen',
  police: '/responder',
  responder: '/responder',
  admin: '/dashboard',
};

export const CITY_CENTER = { lat: 17.3850, lng: 78.4867, label: 'Hyderabad city centre (demo)' };

export const CATEGORY_META: Record<string, { label: string; short: string; color: string; chip: string; marker: string }> = {
  accident: { label: 'Accident', short: 'A', color: '#f97316', chip: 'chip-orange', marker: 'pin-accident' },
  violence: { label: 'Violence', short: 'V', color: '#e11d48', chip: 'chip-red', marker: 'pin-violence' },
  medical: { label: 'Medical', short: '+', color: '#0ea5e9', chip: 'chip-blue', marker: 'pin-medical' },
  fire: { label: 'Fire', short: 'F', color: '#dc2626', chip: 'chip-red', marker: 'pin-fire' },
  suspicious: { label: 'Suspicious', short: '?', color: '#8b5cf6', chip: 'chip-violet', marker: 'pin-suspicious' },
  other: { label: 'Other', short: '!', color: '#64748b', chip: 'chip-slate', marker: 'pin-other' },
};

export function categoryMeta(category: string) {
  return CATEGORY_META[category] || CATEGORY_META.other;
}

export const RISK_META: Record<RiskLevel | string, { label: string; chip: string; color: string; text: string; bg: string }> = {
  critical: { label: 'Critical', chip: 'chip-red', color: '#ef4444', text: 'text-red-700', bg: 'bg-red-50' },
  high: { label: 'High', chip: 'chip-orange', color: '#f97316', text: 'text-orange-700', bg: 'bg-orange-50' },
  medium: { label: 'Medium', chip: 'chip-amber', color: '#eab308', text: 'text-amber-700', bg: 'bg-amber-50' },
  low: { label: 'Low', chip: 'chip-green', color: '#10b981', text: 'text-emerald-700', bg: 'bg-emerald-50' },
};

export const STATUS_META: Record<string, { label: string; chip: string }> = {
  pending_verification: { label: 'Pending verification', chip: 'chip-amber' },
  verified: { label: 'Verified', chip: 'chip-blue' },
  dispatched: { label: 'Dispatched (test)', chip: 'chip-orange' },
  acknowledged: { label: 'Acknowledged', chip: 'chip-blue' },
  in_progress: { label: 'In progress', chip: 'chip-violet' },
  resolved: { label: 'Resolved', chip: 'chip-green' },
  cancelled: { label: 'Cancelled', chip: 'chip-slate' },
  false_alert: { label: 'False alarm', chip: 'chip-slate' },
  rejected: { label: 'Rejected', chip: 'chip-slate' },
};

export const VERIFICATION_META: Record<string, { label: string; chip: string }> = {
  pending_verification: { label: 'Pending verification', chip: 'chip-amber' },
  verified: { label: 'Verified', chip: 'chip-green' },
  rejected: { label: 'Rejected', chip: 'chip-slate' },
  false_alert: { label: 'False alarm', chip: 'chip-slate' },
  cancelled: { label: 'Cancelled', chip: 'chip-slate' },
};

export const SOURCE_META: Record<string, { label: string; chip: string }> = {
  audio: { label: 'Audio', chip: 'chip-violet' },
  video: { label: 'Video / image', chip: 'chip-blue' },
  sensor: { label: 'IoT sensor', chip: 'chip-orange' },
  text: { label: 'Text report', chip: 'chip-cyan' },
  sos: { label: 'SOS', chip: 'chip-red' },
};

export const SERVICE_LABELS: Record<string, string> = {
  police: 'Police',
  medical: 'Medical / Ambulance',
  fire: 'Fire & Rescue',
  disaster: 'Disaster response',
  admin_ops: 'Operations admin',
  other: 'Other',
};

export const HAZARD_LABELS: Record<string, string> = {
  unsafe_area: 'Unsafe area',
  damaged_road: 'Damaged road',
  streetlight: 'Missing / broken streetlight',
  garbage: 'Garbage accumulation',
  waterlogging: 'Waterlogging',
  other: 'Other public hazard',
};

export const SENSOR_TYPE_OPTIONS = [
  { value: 'impact', label: 'Impact / accelerometer' },
  { value: 'smoke', label: 'Smoke' },
  { value: 'gas', label: 'Gas' },
  { value: 'vibration', label: 'Vibration' },
  { value: 'panic', label: 'Panic button' },
  { value: 'multi', label: 'Multi-sensor' },
];

export const CATEGORY_OPTIONS = [
  { value: 'accident', label: 'Accident' },
  { value: 'violence', label: 'Violence' },
  { value: 'medical', label: 'Medical emergency' },
  { value: 'fire', label: 'Fire' },
  { value: 'suspicious', label: 'Suspicious activity' },
  { value: 'other', label: 'Other emergency' },
];

export const DEMO_NOTICE =
  'Simulated/test mode: rule-based detection signals, simulated sensors and test notifications only. No real emergency service is contacted automatically.';

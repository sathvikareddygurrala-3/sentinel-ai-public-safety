export type Role = 'citizen' | 'police' | 'responder' | 'admin';
export type RiskLevel = 'critical' | 'high' | 'medium' | 'low';
export type SourceType = 'audio' | 'video' | 'sensor' | 'text' | 'sos';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone?: string | null;
  city?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RoleInfo {
  key: Role;
  label: string;
  description: string;
  permissions: string[];
}

export interface Signal {
  id: string;
  incidentId: string;
  sourceType: SourceType;
  sourceId?: string | null;
  category: string;
  subtype?: string | null;
  title: string;
  summary?: string | null;
  confidence: number;
  weight: number;
  contribution: number;
  recommendedAction?: string | null;
  isSimulated: boolean;
  details: Record<string, any>;
  createdAt: string;
}

export interface RiskBreakdownItem {
  signalId?: string | null;
  sourceType: string;
  title: string;
  confidence: number;
  weight: number;
  weighted: number;
  contribution: number;
}

export interface RiskFactors {
  score?: number;
  level?: string;
  confidence?: number;
  breakdown?: RiskBreakdownItem[];
  rules?: string[];
  correlation?: {
    merged?: boolean;
    explanation?: string;
    distanceMeters?: number;
    matchedIncidentCode?: string;
    windowSeconds?: number;
    distanceLimitMeters?: number;
    seeded?: boolean;
    [key: string]: any;
  };
  override?: { from: string; to: string; by?: string; byName?: string; at?: string; note?: string };
  weightsUsed?: Record<string, number>;
  thresholds?: { critical: number; high: number; medium: number };
  [key: string]: any;
}

export interface Incident {
  id: string;
  code: string;
  title: string;
  description?: string | null;
  category: string;
  subtype?: string | null;
  riskLevel: RiskLevel;
  riskScore: number;
  confidence: number;
  status: string;
  verificationStatus: string;
  lat: number | null;
  lng: number | null;
  locationLabel?: string | null;
  address?: string | null;
  sourceCount: number;
  sources: string[];
  riskFactors: RiskFactors;
  recommendedResponse?: string | null;
  assignedTo?: string | null;
  assignedToName?: string | null;
  assignedService?: string | null;
  createdBy?: string | null;
  createdByName?: string | null;
  ownerId?: string | null;
  ownerName?: string | null;
  verifiedBy?: string | null;
  verifiedByName?: string | null;
  isSimulated: boolean;
  isPublic: boolean;
  scenarioKey?: string | null;
  cancelDeadline?: string | null;
  detectedAt: string;
  verifiedAt?: string | null;
  dispatchedAt?: string | null;
  acknowledgedAt?: string | null;
  inProgressAt?: string | null;
  resolvedAt?: string | null;
  cancelledAt?: string | null;
  resolutionNotes?: string | null;
  createdAt: string;
  updatedAt: string;
  signals: Signal[];
}

export interface HistoryItem {
  id: string;
  incidentId: string;
  status: string;
  note?: string | null;
  changedBy?: string | null;
  changedByName?: string | null;
  createdAt: string;
}

export interface EvidenceItem {
  id: string;
  incidentId: string;
  uploadId: string;
  uploadedBy?: string | null;
  uploadedByName?: string | null;
  label?: string | null;
  classification?: string | null;
  accessLevel: string;
  sha256?: string | null;
  createdAt: string;
  originalName?: string | null;
  mimeType?: string | null;
  sizeBytes: number;
  kind: string;
}

export interface FeedbackItem {
  id: string;
  incidentId?: string;
  adminId?: string | null;
  adminName?: string | null;
  verdict: 'genuine' | 'false' | 'inconclusive';
  notes?: string | null;
  createdAt: string;
}

export interface IncidentDetailResponse {
  incident: Incident;
  history: HistoryItem[];
  evidence: EvidenceItem[];
  feedback: FeedbackItem[];
  canManage: boolean;
  canViewEvidence: boolean;
}

export interface DispatchRecipient {
  kind: string;
  id?: string;
  name?: string;
  phone?: string;
  role?: string;
  service?: string;
  label?: string;
  mode?: string;
}

export interface DispatchSummary {
  services: string[];
  serviceLabels: string[];
  recipients: DispatchRecipient[];
  reason?: string;
  silent?: boolean;
  simulated: boolean;
  notice: string;
}

export interface SosResponse {
  incident: Incident;
  cancelWindowSeconds: number;
  cancelDeadline: string;
  requiresConfirmation?: boolean;
  dispatch?: DispatchSummary | null;
  trustedContacts?: { id: string; name: string; phone: string; simulated: boolean }[];
  alreadyConfirmed?: boolean;
}

export interface NotificationItem {
  id: string;
  userId?: string | null;
  incidentId?: string | null;
  incidentCode?: string | null;
  title: string;
  body: string;
  channel: string;
  recipientRole?: string | null;
  recipientLabel?: string | null;
  template?: string | null;
  priority: string;
  read: boolean;
  deliveryStatus: string;
  isTest: boolean;
  createdAt: string;
}

export interface AnalysisLabel {
  key?: string;
  category?: string;
  label?: string;
  confidence?: number;
  terms?: string[];
}

export interface AnalysisResult {
  id: string;
  uploadId?: string | null;
  userId?: string | null;
  sourceType: 'text' | 'audio' | 'video';
  category: string;
  subtype?: string | null;
  confidence: number;
  emergencyType?: string | null;
  urgency?: string | null;
  recommendedAction?: string | null;
  modelName?: string | null;
  engine?: string | null;
  engineNote?: string | null;
  extraNote?: string | null;
  isSimulated: boolean;
  labels: AnalysisLabel[];
  extracted: Record<string, any>;
  details: Record<string, any>;
  incidentId?: string | null;
  incidentCode?: string | null;
  fileName?: string | null;
  createdAt: string;
}

export interface AnalysisResponse {
  analysis: AnalysisResult;
  incident: Incident | null;
  merged: boolean;
  signal?: Signal | null;
  evidenceId?: string | null;
  reportId?: string;
}

export interface Contact {
  id: string;
  serviceType: string;
  name: string;
  phone: string;
  alternatePhone?: string | null;
  address?: string | null;
  city?: string | null;
  lat: number | null;
  lng: number | null;
  verified: boolean;
  isTest: boolean;
  distanceKm?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Facility {
  id: string;
  type: 'police' | 'medical' | 'fire' | string;
  name: string;
  lat: number;
  lng: number;
  address?: string | null;
  phone?: string | null;
  distanceKm?: number;
  source: string;
}

export interface FacilityResponse {
  source: 'openstreetmap' | 'configured_fallback' | string;
  facilities: Facility[];
  radiusMeters: number;
  notice: string;
  fetchedAt: string;
  cached?: boolean;
}

export interface TrustedContact {
  id: string;
  userId?: string;
  name: string;
  phone: string;
  relationship?: string | null;
  createdAt: string;
}

export interface CommunityReport {
  id: string;
  userId?: string | null;
  userName?: string | null;
  hazardType: string;
  description: string;
  lat: number | null;
  lng: number | null;
  locationLabel?: string | null;
  status: 'open' | 'reviewing' | 'resolved' | string;
  createdAt: string;
  updatedAt: string;
}

export interface SensorReading {
  id: string;
  deviceId: string;
  accelerometer: { x: number; y: number; z: number };
  gyro: { x: number; y: number; z: number };
  impactG: number;
  vibration: number;
  smokePpm: number;
  gasPpm: number;
  temperature: number;
  lat: number | null;
  lng: number | null;
  panic: boolean;
  isSimulated: boolean;
  alertFlag: boolean;
  createdAt: string;
}

export interface SensorEvent {
  id: string;
  deviceId: string;
  incidentId?: string | null;
  incidentCode?: string | null;
  eventType: string;
  value?: number | null;
  unit?: string | null;
  threshold?: number | null;
  message?: string | null;
  isSimulated: boolean;
  createdAt: string;
}

export interface SensorThresholds {
  impact_g: number;
  vibration: number;
  smoke_ppm: number;
  gas_ppm: number;
  temperature_c: number;
}

export interface SensorDevice {
  id: string;
  name: string;
  deviceKey?: string;
  type: string;
  locationLabel?: string | null;
  lat: number | null;
  lng: number | null;
  status: string;
  firmware?: string | null;
  isSimulated: boolean;
  thresholds: SensorThresholds;
  lastSeen?: string | null;
  createdAt: string;
  updatedAt?: string;
  latestReading?: SensorReading | null;
}

export interface SensorDetail {
  device: SensorDevice;
  readings: SensorReading[];
  events: SensorEvent[];
}

export interface SimulateSensorResponse {
  reading: SensorReading;
  events: { event: SensorEvent; incident: Incident; merged: boolean }[];
  device: SensorDevice;
  eventType: string;
  simulated: boolean;
}

export interface NotificationTemplate {
  subject: string;
  body: string;
}

export interface SystemConfig {
  correlation: { windowSeconds: number; distanceMeters: number };
  risk: { critical: number; high: number; medium: number };
  sos: { cancelWindowSeconds: number };
  weights: { audio: number; video: number; sensor: number; text: number; sos: number };
  providers: { simulationOnly: boolean; inApp: boolean; sms: boolean; email: boolean; messaging: boolean; note: string };
  templates: { police: NotificationTemplate; medical: NotificationTemplate; fire: NotificationTemplate; admin: NotificationTemplate };
  retention: { nonEvidenceUploadDays: number; notificationDays: number; sensorReadingHours: number };
}

export interface AnalyticsOverview {
  summary: {
    total: number; active: number; criticalActive: number; highActive: number; pendingVerification: number;
    resolved: number; today: number; simulated: number; realInput: number; falseAlerts: number;
  };
  byCategory: { key: string; label: string; count: number }[];
  byRisk: { key: string; count: number }[];
  byStatus: { key: string; label: string; count: number }[];
  daily: { date: string; count: number; critical: number; resolved: number }[];
  responseTimes: Record<string, { avgSeconds: number | null; samples: number }>;
  feedback: { genuine: number; false: number; inconclusive: number };
  sensorSummary: { total: number; online: number; simulated: number; hardware: number };
  heatmap: { id: string; lat: number; lng: number; count: number; topCategory: string; label: string; lastAt: string }[];
  generatedAt: string;
}

export interface AuditLog {
  id: string;
  userId?: string | null;
  userName: string;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  details: Record<string, any>;
  ipAddress?: string | null;
  createdAt: string;
}

export interface ScenarioInfo {
  key: string;
  title: string;
  description: string;
  expected: string;
  icon: string;
  simulated: boolean;
}

export interface DemoResult {
  scenario: ScenarioInfo;
  incident: Incident | null;
  steps: string[];
  merged: boolean;
  dispatch?: DispatchSummary | null;
  trustedContacts?: { id: string; name: string; phone: string; simulated: boolean }[];
}

export interface RealtimeEvent {
  type: string;
  data: any;
  ts: string;
  seq: number;
}

export interface GeoPoint {
  lat: number;
  lng: number;
  label?: string;
  source?: string;
  accuracy?: number | null;
}

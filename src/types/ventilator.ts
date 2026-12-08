export type ScenarioId = 'rds_initial' | 'ett_obstruction' | 'pneumothorax_leak';

export type VentilationMode = 'PC' | 'PRVC';

export type LearningMode = 'SEE' | 'HIDE';

export type PneumothoraxSide = 'none' | 'left' | 'right';

export type EttPosition = 'optimal' | 'shallow' | 'right_mainstem';

export type ClinicalActionType =
  | 'ett_suction'
  | 'check_ett_tube'
  | 'needle_decompression'
  | 'reintubate'
  | 'sedation_sync';

export type AlarmType =
  | 'HIGH_PIP'
  | 'LOW_VTE_LEAK'
  | 'HIGH_VTE'
  | 'LOW_SPO2'
  | 'BRADYCARDIA'
  | 'ABNORMAL_ETCO2'
  | 'PRVC_PRESSURE_LIMITED';

export type AlarmPriority = 'high' | 'medium' | 'none';

export type HighPriorityAlarmKey =
  | 'BRADYCARDIA_SEVERE'
  | 'SPO2_SEVERE'
  | 'HIGH_PIP_CRITICAL'
  | 'CIRCUIT_DISCONNECT';

export type MediumPriorityAlarmKey =
  | 'SPO2_LOW'
  | 'HIGH_PIP_WARN'
  | 'HIGH_VTE'
  | 'ETCO2_ABNORMAL'
  | 'PRVC_PRESSURE_LIMITED';

export interface EvaluatedAlarms {
  activeAlarms: AlarmType[];
  highPriorityKeys: HighPriorityAlarmKey[];
  mediumPriorityKeys: MediumPriorityAlarmKey[];
  alarmPriorities: Partial<Record<AlarmType, 'high' | 'medium'>>;
  priority: AlarmPriority;
}

export type SuctionSupportPhase = 'idle' | 'pre_o2' | 'suction' | 'post_o2';

export type CameraPreset = 'overview' | 'ventilator' | 'incubator';

export interface VentilatorSettings {
  /** Pressure Control above PEEP / Driving Pressure ΔP (5 ~ 32 cmH2O) */
  pcAbovePeep: number;
  /** Positive End-Expiratory Pressure (3 ~ 12 cmH2O) */
  peep: number;
  /** Respiratory Rate (15 ~ 80 /min) */
  rr: number;
  /** Inspiratory Time (0.20 ~ 0.80 sec) */
  ti: number;
  /** Fraction of Inspired Oxygen (0.21 ~ 1.00) */
  fio2: number;
  /** PRVC Target Tidal Volume (2.0 ~ 40.0 mL, 0.5 mL step) */
  targetVtMl: number;
  /** Upper Pressure Limit / Pmax (20 ~ 40 cmH2O, default 35; PRVC max PIP = Pmax - 5) */
  upperPressureLimit: number;
}

export interface PathologyState {
  weightKg: number;
  /** Dynamic compliance (mL/cmH2O/kg) */
  compliance: number;
  /** Airway resistance (cmH2O/L/s) */
  resistance: number;
  /** ETT leak ratio (0 ~ 1) */
  leakRatio: number;
  /** Intrapulmonary shunt fraction (0 ~ 1) */
  shuntFraction: number;
  /** ETT mucus / kinking obstruction (0 ~ 1) */
  ettObstruction: number;
  pneumothoraxSide: PneumothoraxSide;
  /** ETT tip anatomical position */
  ettPosition: EttPosition;
  /** Sedation depth (0 ~ 1, default 0.3) */
  sedationLevel: number;
  /** Chest wall retraction severity (0 ~ 1) */
  retractionSeverity: number;
}

export interface PhysiologyVitals {
  measuredPip: number;
  /** Expiratory tidal volume (mL) */
  vte: number;
  /** Expiratory tidal volume per kg (mL/kg) */
  vtePerKg: number;
  /** Mean airway pressure (cmH2O) */
  map: number;
  paco2: number;
  etco2: number;
  pao2: number;
  spo2: number;
  hr: number;
  ph: number;
  hco3: number;
  be: number;
  /** Patient-ventilator asynchrony intensity (0 ~ 1) */
  asynchronyIntensity: number;
  /** Dynamic compliance: VTe / max(1, measuredPip - peep) (mL/cmH2O) */
  dynamicCompliance: number;
  /** PRVC auto-regulated inspiratory pressure currently applied (cmH2O) */
  regulatedPip: number;
  /** Whether PRVC hit upper pressure limit while VTe remained below target VT */
  isPrvcPressureLimited: boolean;
}

export interface ClinicalLogEntry {
  id: string;
  timestampSec: number;
  category: 'action' | 'setting' | 'alarm' | 'abga' | 'xray' | 'system' | 'event';
  message: string;
}

export type ClinicalEventId = 'surfactant_surge' | 'mucus_reocclusion' | 'ett_dislodgement';

export interface ClinicalEventRecord {
  id: ClinicalEventId;
  title: string;
  description: string;
  seeModeHint: string;
  triggeredAtSec: number;
  resolvedAtSec: number | null;
  resolutionNote?: string;
}

export interface SessionVitalSample {
  timestampSec: number;
  spo2: number;
  vtePerKg: number;
  measuredPip: number;
  etco2: number;
  hr: number;
  ph: number;
  fio2: number;
  pipSetting: number;
  pcAbovePeepSetting: number;
  peepSetting: number;
  ventMode: VentilationMode;
  targetVtMlPerKg: number;
  regulatedPip: number;
  activeAlarms: AlarmType[];
  hasAnyPriorityAlarm: boolean;
}

export interface SessionSettingChange {
  timestampSec: number;
  key: keyof VentilatorSettings;
  oldValue: number;
  newValue: number;
  label: string;
}

export interface SessionActionRecord {
  id: string;
  action: ClinicalActionType;
  timestampSec: number;
  label: string;
  detail: string;
  wasAppropriate: boolean;
  reactionTimeSec?: number;
  clinicalComment: string;
  /** Set when sedation_sync is administered prior to correcting hypoxia or mechanical obstruction */
  unsafeSedationContext?: boolean;
}

export interface SessionAbgaRecord {
  timestampSec: number;
  ph: number;
  paco2: number;
  pao2: number;
}

export interface SessionXrayRecord {
  timestampSec: number;
  ettPosition: EttPosition;
  pneumothoraxSide: PneumothoraxSide;
  compliance: number;
}

export interface SessionHistory {
  samples: SessionVitalSample[];
  events: ClinicalEventRecord[];
  actions: SessionActionRecord[];
  settingChanges: SessionSettingChange[];
  abgaChecks: SessionAbgaRecord[];
  xrayChecks: SessionXrayRecord[];
}

export interface ScenarioTargets {
  spo2Range: [number, number];
  vtePerKgRange: [number, number];
  maxPip: number;
  expectedPeepRange?: [number, number];
  expectedPcAbovePeepRange?: [number, number];
  expectedPipRange?: [number, number];
  requiredActions: ClinicalActionType[];
}

export interface ScenarioSuddenEventSpec {
  id: ClinicalEventId;
  title: string;
  triggerDescription: string;
  seeModeCause: string;
  seeModeRecommendation: string;
}

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortLabel: string;
  gestationalAge: string;
  clinicalSummary: string;
  initialSettings: VentilatorSettings;
  initialPathology: PathologyState;
  targets: ScenarioTargets;
  suddenEvent: ScenarioSuddenEventSpec;
  clinicalRationale: string;
}

export interface AlarmCauseHint {
  alarm: AlarmType;
  label: string;
  cause: string;
  recommendation: string;
}

export interface AarChecklistItem {
  label: string;
  passed: boolean;
  actual: string;
  target: string;
}

export interface AarDomainScore {
  id: 'responsiveness' | 'lungProtection' | 'clinicalSafety' | 'monitoringAlarms';
  label: string;
  score: number;
  maxScore: number;
  summary: string;
}

export interface AarPenaltyItem {
  id: string;
  title: string;
  points: number;
  durationSec?: number;
  rationale: string;
}

export interface AarTimelineEntry {
  id: string;
  timestampSec: number;
  kind: 'start' | 'event' | 'action' | 'setting' | 'abga' | 'xray' | 'end';
  title: string;
  detail: string;
  badge?: string;
  status: 'good' | 'warn' | 'bad' | 'info';
}

export interface AarEvaluation {
  score: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'F';
  elapsedSec: number;
  domains: AarDomainScore[];
  avgReactionTimeSec: number | null;
  lungProtectiveRatioPct: number;
  penalties: AarPenaltyItem[];
  timeline: AarTimelineEntry[];
  vitalChecklist: AarChecklistItem[];
  actionChecklist: AarChecklistItem[];
  clinicalFeedback: string[];
}

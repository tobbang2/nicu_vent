import { create } from 'zustand';
import { SCENARIOS } from '../data/scenarios';
import {
  AarEvaluation,
  AlarmPriority,
  AlarmType,
  CameraPreset,
  ClinicalActionType,
  ClinicalEventRecord,
  ClinicalLogEntry,
  HighPriorityAlarmKey,
  LearningMode,
  PathologyState,
  PhysiologyVitals,
  ScenarioId,
  SessionActionRecord,
  SessionHistory,
  SessionVitalSample,
  SuctionSupportPhase,
  VentilationMode,
  VentilatorSettings,
} from '../types/ventilator';
import { evaluateAarSession } from '../utils/aarEvaluator';
import { nicuAudioEngine } from '../utils/nicuAudioEngine';
import {
  clamp,
  computeAsynchronyIntensity,
  computePrvcNextBreath,
  computeRetractionSeverity,
  computeTargetVitals,
  evaluateDetailedAlarms,
  getEffectiveSetPip,
  lerp,
  stepPhysiology,
} from '../utils/physiologyEngine';

interface PerformedActionRecord {
  action: ClinicalActionType;
  timestampSec: number;
}

const MAX_SESSION_SAMPLES = 1800; // 30 minutes at 1 Hz sliding window

interface VentilatorStore {
  scenarioId: ScenarioId;
  ventMode: VentilationMode;
  learningMode: LearningMode;
  sessionEpoch: number;
  isRunning: boolean;
  elapsedSec: number;
  settings: VentilatorSettings;
  pathology: PathologyState;
  vitals: PhysiologyVitals;
  prvcBreathElapsedSec: number;
  prvcLimitedConsecutiveBreaths: number;
  prvcAutoWeanedSurfactant: boolean;
  activeDialKey: keyof VentilatorSettings | null;
  pendingDialDisplay: number | null;
  isModeSelectorOpen: boolean;
  activeAlarms: AlarmType[];
  alarmPriorities: Partial<Record<AlarmType, 'high' | 'medium'>>;
  highPriorityKeys: HighPriorityAlarmKey[];
  alarmPriority: AlarmPriority;
  pulseToneEnabled: boolean;
  audioPauseRemainingSec: number;
  o2BoostRemainingSec: number;
  suctionPhase: SuctionSupportPhase;
  suctionPhaseRemainingSec: number;
  instantApplyMode: boolean;
  cameraPreset: CameraPreset;
  isLowPower2DMode: boolean;
  webglContextLost: boolean;
  actionCooldownUntilMs: number;
  activeActionLabel: string | null;
  performedActions: PerformedActionRecord[];
  logs: ClinicalLogEntry[];
  showAbgaModal: boolean;
  showXrayModal: boolean;
  aarEvaluation: AarEvaluation | null;

  // Sudden clinical event state
  rdsStabilizedAtSec: number | null;
  initialSuctionAtSec: number | null;
  needleDecompressionAtSec: number | null;
  suddenEventTriggered: boolean;
  activeClinicalEvent: ClinicalEventRecord | null;

  // 1Hz session history for precision AAR evaluation
  lastSampledSec: number;
  sessionHistory: SessionHistory;

  selectScenario: (id: ScenarioId) => void;
  resetScenario: () => void;
  setVentMode: (mode: VentilationMode) => void;
  openModeSelector: () => void;
  closeModeSelector: () => void;
  setActiveDialSelection: (key: keyof VentilatorSettings | null, pendingDisplay: number | null) => void;
  setPendingDialDisplay: (pendingDisplay: number | null) => void;
  setLearningMode: (mode: LearningMode) => void;
  togglePulseTone: () => void;
  toggleAudioPause: () => void;
  toggleO2Boost: () => void;
  startSuctionSupport: () => void;
  advanceToSuctionPhase: () => void;
  executeSuctionCatheter: () => void;
  reconnectSuctionCircuit: () => void;
  cancelSuctionSupport: () => void;
  setInstantApplyMode: (enabled: boolean) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  setLowPower2DMode: (enabled: boolean) => void;
  toggleLowPower2DMode: () => void;
  setWebglContextLost: (lost: boolean) => void;
  updateSetting: (key: keyof VentilatorSettings, value: number) => void;
  tickSimulation: (dt: number) => void;
  performClinicalAction: (action: ClinicalActionType) => void;
  openAbgaModal: () => void;
  closeAbgaModal: () => void;
  openXrayModal: () => void;
  closeXrayModal: () => void;
  finishAndEvaluateAar: () => void;
  closeAarModal: () => void;
}

function makeSample(
  timestampSec: number,
  vitals: PhysiologyVitals,
  settings: VentilatorSettings,
  weightKg: number,
  ventMode: VentilationMode,
  activeAlarms: AlarmType[],
  priority: AlarmPriority
): SessionVitalSample {
  return {
    timestampSec,
    spo2: vitals.spo2,
    vtePerKg: vitals.vtePerKg,
    measuredPip: vitals.measuredPip,
    etco2: vitals.etco2,
    hr: vitals.hr,
    ph: vitals.ph,
    fio2: settings.fio2,
    pipSetting: getEffectiveSetPip(settings, ventMode, vitals.regulatedPip),
    pcAbovePeepSetting: settings.pcAbovePeep,
    peepSetting: settings.peep,
    ventMode,
    targetVtMlPerKg: Number((settings.targetVtMl / Math.max(0.1, weightKg)).toFixed(2)),
    regulatedPip: vitals.regulatedPip,
    activeAlarms: [...activeAlarms],
    hasAnyPriorityAlarm: priority !== 'none',
  };
}

function makeLog(
  timestampSec: number,
  category: ClinicalLogEntry['category'],
  message: string
): ClinicalLogEntry {
  return {
    id: `${category}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestampSec,
    category,
    message,
  };
}

export function computeEffectiveFio2(
  baseFio2: number,
  o2BoostRemainingSec: number,
  suctionPhase: SuctionSupportPhase
): number {
  const boostActive =
    o2BoostRemainingSec > 0 || suctionPhase === 'pre_o2' || suctionPhase === 'post_o2';
  return boostActive ? Number(clamp(baseFio2 + 0.2, 0.21, 1.0).toFixed(2)) : baseFio2;
}

function createInitialState(scenarioId: ScenarioId, learningMode: LearningMode = 'SEE') {
  const scenario = SCENARIOS[scenarioId];
  const initialTargetVtMl = Number(
    clamp(Math.round(scenario.initialPathology.weightKg * 5.0 * 2) / 2, 2.0, 40.0).toFixed(1)
  );
  const settings: VentilatorSettings = {
    ...scenario.initialSettings,
    targetVtMl: initialTargetVtMl,
    upperPressureLimit: scenario.initialSettings.upperPressureLimit ?? 35,
  };
  const pathology: PathologyState = {
    ...scenario.initialPathology,
    retractionSeverity: computeRetractionSeverity(
      settings,
      scenario.initialPathology
    ),
  };
  const vitals = computeTargetVitals(settings, pathology, { ventMode: 'PC' });
  const evaluated = evaluateDetailedAlarms(vitals, pathology, false);

  const initialSample = makeSample(
    0,
    vitals,
    settings,
    pathology.weightKg,
    'PC',
    evaluated.activeAlarms,
    evaluated.priority
  );

  return {
    scenarioId,
    ventMode: 'PC' as VentilationMode,
    learningMode,
    isRunning: true,
    elapsedSec: 0,
    settings,
    pathology,
    vitals,
    prvcBreathElapsedSec: 0,
    prvcLimitedConsecutiveBreaths: 0,
    prvcAutoWeanedSurfactant: false,
    activeDialKey: null as keyof VentilatorSettings | null,
    pendingDialDisplay: null as number | null,
    isModeSelectorOpen: false,
    activeAlarms: evaluated.activeAlarms,
    alarmPriorities: evaluated.alarmPriorities,
    highPriorityKeys: evaluated.highPriorityKeys,
    alarmPriority: evaluated.priority,
    audioPauseRemainingSec: 0,
    o2BoostRemainingSec: 0,
    suctionPhase: 'idle' as SuctionSupportPhase,
    suctionPhaseRemainingSec: 0,
    actionCooldownUntilMs: 0,
    activeActionLabel: null as string | null,
    performedActions: [] as PerformedActionRecord[],
    logs: [makeLog(0, 'system', `${scenario.name} 시작 — ${scenario.gestationalAge}`)],
    showAbgaModal: false,
    showXrayModal: false,
    aarEvaluation: null as AarEvaluation | null,
    rdsStabilizedAtSec: null as number | null,
    initialSuctionAtSec: null as number | null,
    needleDecompressionAtSec: null as number | null,
    suddenEventTriggered: false,
    activeClinicalEvent: null as ClinicalEventRecord | null,
    lastSampledSec: 0,
    sessionHistory: {
      samples: [initialSample],
      events: [],
      actions: [],
      settingChanges: [],
      abgaChecks: [],
      xrayChecks: [],
    } as SessionHistory,
  };
}

export const useVentilatorStore = create<VentilatorStore>((set, get) => ({
  ...createInitialState('rds_initial', 'SEE'),
  sessionEpoch: 0,
  pulseToneEnabled: true,
  instantApplyMode: false,
  cameraPreset: 'overview',
  isLowPower2DMode: false,
  webglContextLost: false,

  selectScenario: (id) => {
    nicuAudioEngine.unlock();
    nicuAudioEngine.silenceAlarms();
    nicuAudioEngine.resetAlarmCadence();
    const { learningMode, sessionEpoch } = get();
    set({
      ...createInitialState(id, learningMode),
      sessionEpoch: sessionEpoch + 1,
    });
  },

  resetScenario: () => {
    nicuAudioEngine.unlock();
    nicuAudioEngine.silenceAlarms();
    nicuAudioEngine.resetAlarmCadence();
    const { scenarioId, learningMode, sessionEpoch } = get();
    set({
      ...createInitialState(scenarioId, learningMode),
      sessionEpoch: sessionEpoch + 1,
    });
  },

  openModeSelector: () => {
    nicuAudioEngine.unlock();
    set({ isModeSelectorOpen: true });
  },

  closeModeSelector: () => {
    set({ isModeSelectorOpen: false });
  },

  setActiveDialSelection: (key, pendingDisplay) => {
    set({ activeDialKey: key, pendingDialDisplay: pendingDisplay });
  },

  setPendingDialDisplay: (pendingDisplay) => {
    set({ pendingDialDisplay: pendingDisplay });
  },

  setVentMode: (mode) => {
    nicuAudioEngine.unlock();
    set((state) => {
      if (state.ventMode === mode) {
        return { isModeSelectorOpen: false };
      }

      if (mode === 'PRVC') {
        const minAllowed = state.settings.peep + 3;
        const maxAllowed = Math.max(minAllowed, state.settings.upperPressureLimit - 5);
        // Safe Test Breath at PEEP + 5 cmH2O
        const testBreathPip = Number(clamp(state.settings.peep + 5, minAllowed, maxAllowed).toFixed(1));
        const clearPcKey = state.activeDialKey === 'pcAbovePeep';
        return {
          ventMode: 'PRVC',
          isModeSelectorOpen: false,
          prvcBreathElapsedSec: 0,
          prvcLimitedConsecutiveBreaths: 0,
          ...(clearPcKey ? { activeDialKey: null, pendingDialDisplay: null } : {}),
          vitals: {
            ...state.vitals,
            regulatedPip: testBreathPip,
            isPrvcPressureLimited: false,
          },
          logs: [
            makeLog(
              state.elapsedSec,
              'setting',
              `환기 모드 전환: PRVC (Test Breath ${testBreathPip.toFixed(1)} cmH2O · 목표 VT ${state.settings.targetVtMl.toFixed(1)} mL · Pmax ${state.settings.upperPressureLimit})`
            ),
            ...state.logs.slice(0, 49),
          ],
        };
      }

      const pcPip = getEffectiveSetPip(state.settings, 'PC');
      const clearPrvcKey =
        state.activeDialKey === 'targetVtMl' || state.activeDialKey === 'upperPressureLimit';
      return {
        ventMode: 'PC',
        isModeSelectorOpen: false,
        prvcBreathElapsedSec: 0,
        prvcLimitedConsecutiveBreaths: 0,
        ...(clearPrvcKey ? { activeDialKey: null, pendingDialDisplay: null } : {}),
        vitals: {
          ...state.vitals,
          regulatedPip: pcPip,
          isPrvcPressureLimited: false,
        },
        logs: [
          makeLog(
            state.elapsedSec,
            'setting',
            `환기 모드 전환: PC (PEEP ${state.settings.peep} + PC above PEEP ${state.settings.pcAbovePeep} = ${pcPip} cmH2O)`
          ),
          ...state.logs.slice(0, 49),
        ],
      };
    });
  },

  setLearningMode: (mode) => {
    nicuAudioEngine.unlock();
    set((state) => ({
      learningMode: mode,
      logs: [
        makeLog(state.elapsedSec, 'system', `학습 모드 전환: ${mode} MODE`),
        ...state.logs.slice(0, 49),
      ],
    }));
  },

  togglePulseTone: () => {
    nicuAudioEngine.unlock();
    nicuAudioEngine.resetPulseCadence();
    set((state) => ({ pulseToneEnabled: !state.pulseToneEnabled }));
  },

  toggleAudioPause: () => {
    nicuAudioEngine.unlock();
    set((state) => {
      if (state.audioPauseRemainingSec > 0) {
        nicuAudioEngine.resetAlarmCadence();
        return {
          audioPauseRemainingSec: 0,
          logs: [
            makeLog(state.elapsedSec, 'alarm', '알람 일시정지 해제 — 경보음 재개'),
            ...state.logs.slice(0, 49),
          ],
        };
      }
      nicuAudioEngine.silenceAlarms();
      return {
        audioPauseRemainingSec: 120,
        logs: [
          makeLog(state.elapsedSec, 'alarm', '알람 일시정지(120s) 활성화 — 시각 알람 유지'),
          ...state.logs.slice(0, 49),
        ],
      };
    });
  },

  setInstantApplyMode: (enabled) => {
    set((state) => ({
      instantApplyMode: enabled,
      logs: [
        makeLog(
          state.elapsedSec,
          'system',
          enabled ? '조작 방식 전환: 즉시 적용 모드' : '조작 방식 전환: Servo-n 2단계 다이얼 확정 모드'
        ),
        ...state.logs.slice(0, 49),
      ],
    }));
  },

  toggleO2Boost: () => {
    nicuAudioEngine.unlock();
    set((state) => {
      if (state.o2BoostRemainingSec > 0) {
        return {
          o2BoostRemainingSec: 0,
          logs: [
            makeLog(state.elapsedSec, 'setting', `O₂ Boost 취소 — 설정 FiO2(${Math.round(state.settings.fio2 * 100)}%) 복귀`),
            ...state.logs.slice(0, 49),
          ],
        };
      }
      const boosted = Math.round(clamp(state.settings.fio2 + 0.2, 0.21, 1.0) * 100);
      return {
        o2BoostRemainingSec: 60,
        logs: [
          makeLog(state.elapsedSec, 'setting', `O₂ Boost 60s 시작 — 전달 산소 ${boosted}% (+20%)`),
          ...state.logs.slice(0, 49),
        ],
      };
    });
  },

  startSuctionSupport: () => {
    nicuAudioEngine.unlock();
    set((state) => {
      if (state.suctionPhase !== 'idle') {
        return {
          suctionPhase: 'idle',
          suctionPhaseRemainingSec: 0,
          logs: [
            makeLog(state.elapsedSec, 'action', 'Suction Support 시퀀스 종료/취소'),
            ...state.logs.slice(0, 49),
          ],
        };
      }
      const boosted = Math.round(clamp(state.settings.fio2 + 0.2, 0.21, 1.0) * 100);
      return {
        suctionPhase: 'pre_o2',
        suctionPhaseRemainingSec: 30,
        logs: [
          makeLog(state.elapsedSec, 'action', `Suction Support 1단계(Pre-O₂ 30s) 시작 — 전달 산소 ${boosted}%`),
          ...state.logs.slice(0, 49),
        ],
      };
    });
  },

  advanceToSuctionPhase: () => {
    nicuAudioEngine.unlock();
    nicuAudioEngine.silenceAlarms();
    set((state) => {
      if (state.suctionPhase !== 'pre_o2') return state;
      return {
        suctionPhase: 'suction',
        suctionPhaseRemainingSec: 30,
        logs: [
          makeLog(state.elapsedSec, 'action', 'Suction Support 2단계(흡인 개방 30s) — 회로 분리 및 알람 일시 억제'),
          ...state.logs.slice(0, 49),
        ],
      };
    });
  },

  executeSuctionCatheter: () => {
    const state = get();
    if (state.suctionPhase !== 'suction') return;
    get().performClinicalAction('ett_suction');
    nicuAudioEngine.resetAlarmCadence();
    set((s) => ({
      suctionPhase: 'post_o2',
      suctionPhaseRemainingSec: 30,
      logs: [
        makeLog(s.elapsedSec, 'action', 'Suction Support 3단계(Post-O₂ 30s) — 회로 재연결 및 고농도 산소 회복'),
        ...s.logs.slice(0, 49),
      ],
    }));
  },

  reconnectSuctionCircuit: () => {
    nicuAudioEngine.unlock();
    nicuAudioEngine.resetAlarmCadence();
    set((state) => {
      if (state.suctionPhase === 'suction') {
        return {
          suctionPhase: 'post_o2',
          suctionPhaseRemainingSec: 30,
          logs: [
            makeLog(state.elapsedSec, 'action', '회로 재연결 — Suction Support 3단계(Post-O₂ 30s) 시작'),
            ...state.logs.slice(0, 49),
          ],
        };
      }
      if (state.suctionPhase === 'post_o2') {
        return {
          suctionPhase: 'idle',
          suctionPhaseRemainingSec: 0,
          logs: [
            makeLog(state.elapsedSec, 'action', 'Post-O₂ 완료 — 기본 FiO2 설정으로 복귀'),
            ...state.logs.slice(0, 49),
          ],
        };
      }
      return state;
    });
  },

  cancelSuctionSupport: () => {
    nicuAudioEngine.unlock();
    nicuAudioEngine.resetAlarmCadence();
    set((state) => {
      if (state.suctionPhase === 'idle') return state;
      return {
        suctionPhase: 'idle',
        suctionPhaseRemainingSec: 0,
        logs: [
          makeLog(state.elapsedSec, 'action', 'Suction Support 중단 — 기본 환기 복귀'),
          ...state.logs.slice(0, 49),
        ],
      };
    });
  },

  setCameraPreset: (preset) => {
    set({ cameraPreset: preset });
  },

  setLowPower2DMode: (enabled) => {
    set((state) => ({
      isLowPower2DMode: enabled,
      ...(enabled ? { webglContextLost: false } : {}),
      logs: [
        makeLog(
          state.elapsedSec,
          'system',
          enabled ? '2D 절전 모드로 전환 (WebGL 캔버스 언마운트)' : '3D 시진 모드로 복귀'
        ),
        ...state.logs.slice(0, 49),
      ],
    }));
  },

  toggleLowPower2DMode: () => {
    const next = !get().isLowPower2DMode;
    get().setLowPower2DMode(next);
  },

  setWebglContextLost: (lost) => {
    set({ webglContextLost: lost });
  },

  updateSetting: (key, rawValue) => {
    nicuAudioEngine.unlock();
    set((state) => {
      let value = rawValue;
      switch (key) {
        case 'pcAbovePeep':
          value = Math.round(clamp(rawValue, 5, 32));
          break;
        case 'peep':
          value = Math.round(clamp(rawValue, 3, 12));
          break;
        case 'rr':
          value = Math.round(clamp(rawValue, 15, 80));
          break;
        case 'ti':
          value = Number(clamp(rawValue, 0.2, 0.8).toFixed(2));
          break;
        case 'fio2':
          value = Number(clamp(rawValue, 0.21, 1.0).toFixed(2));
          break;
        case 'targetVtMl':
          value = Number((Math.round(clamp(rawValue, 2.0, 40.0) * 2) / 2).toFixed(1));
          break;
        case 'upperPressureLimit':
          value = Math.round(clamp(rawValue, 20, 40));
          break;
      }

      const oldValue = state.settings[key];
      if (oldValue === value) return state;

      const nextSettings = { ...state.settings, [key]: value };
      const effectiveSetPip = getEffectiveSetPip(
        nextSettings,
        state.ventMode,
        state.vitals.regulatedPip
      );
      const labelMap: Record<keyof VentilatorSettings, string> = {
        pcAbovePeep: `PC above PEEP ${value} cmH2O (Ppeak ${effectiveSetPip})`,
        peep: `PEEP ${value} cmH2O (Ppeak ${effectiveSetPip.toFixed(1)})`,
        rr: `RR ${value} /min`,
        ti: `Ti ${value.toFixed(2)} s`,
        fio2: `O₂ conc. ${Math.round(value * 100)}%`,
        targetVtMl: `VT ${value.toFixed(1)} mL (${(value / state.pathology.weightKg).toFixed(1)} mL/kg)`,
        upperPressureLimit: `Pmax ${value} cmH2O (PRVC 상한 ${value - 5} cmH2O)`,
      };

      let nextVitals = state.vitals;
      if (state.ventMode === 'PRVC' && (key === 'peep' || key === 'upperPressureLimit')) {
        const minAllowed = nextSettings.peep + 3;
        const maxAllowed = Math.max(minAllowed, nextSettings.upperPressureLimit - 5);
        const clampedPip = Number(clamp(state.vitals.regulatedPip, minAllowed, maxAllowed).toFixed(1));
        if (clampedPip !== state.vitals.regulatedPip) {
          nextVitals = {
            ...state.vitals,
            regulatedPip: clampedPip,
          };
        }
      }

      const nextHistory: SessionHistory = {
        ...state.sessionHistory,
        settingChanges: [
          ...state.sessionHistory.settingChanges,
          {
            timestampSec: state.elapsedSec,
            key,
            oldValue,
            newValue: value,
            label: labelMap[key],
          },
        ],
      };

      // Check if PC above PEEP weaning resolved the RDS surfactant surge event
      let nextActiveEvent = state.activeClinicalEvent;
      if (
        state.ventMode === 'PC' &&
        state.scenarioId === 'rds_initial' &&
        (key === 'pcAbovePeep' || key === 'peep') &&
        effectiveSetPip < getEffectiveSetPip(state.settings, state.ventMode, state.vitals.regulatedPip) &&
        state.activeClinicalEvent?.id === 'surfactant_surge' &&
        state.activeClinicalEvent.resolvedAtSec === null
      ) {
        const projected = computeTargetVitals(nextSettings, state.pathology);
        if (projected.vtePerKg <= 6.5 || effectiveSetPip <= 16) {
          const resolvedEvent: ClinicalEventRecord = {
            ...state.activeClinicalEvent,
            resolvedAtSec: state.elapsedSec,
            resolutionNote: `PC above PEEP ${nextSettings.pcAbovePeep} (Ppeak ${effectiveSetPip} cmH2O) 감량으로 VTe 정상화`,
          };
          nextActiveEvent = resolvedEvent;
          nextHistory.events = nextHistory.events.map((ev) =>
            ev.id === resolvedEvent.id ? resolvedEvent : ev
          );
        }
      }

      return {
        settings: nextSettings,
        vitals: nextVitals,
        activeClinicalEvent: nextActiveEvent,
        sessionHistory: nextHistory,
        logs: [
          makeLog(state.elapsedSec, 'setting', `설정 확정: ${labelMap[key]}`),
          ...state.logs.slice(0, 49),
        ],
      };
    });
  },

  tickSimulation: (rawDt) => {
    const state = get();
    if (!state.isRunning || state.aarEvaluation) return;

    const dt = Math.min(Math.max(rawDt, 0), 0.1);
    const nextElapsed = state.elapsedSec + dt;

    let nextPathology = { ...state.pathology };
    let nextRdsStabilizedAtSec = state.rdsStabilizedAtSec;
    let nextSuddenEventTriggered = state.suddenEventTriggered;
    let nextActiveEvent = state.activeClinicalEvent;
    let nextEvents = state.sessionHistory.events;
    let extraLogs: ClinicalLogEntry[] = [];

    // 1. Sudden Clinical Event Engine
    if (!state.suddenEventTriggered) {
      const scenario = SCENARIOS[state.scenarioId];

      if (state.scenarioId === 'rds_initial') {
        if (state.vitals.spo2 >= 90 && nextRdsStabilizedAtSec === null) {
          nextRdsStabilizedAtSec = nextElapsed;
        } else if (state.vitals.spo2 < 88 && nextRdsStabilizedAtSec !== null) {
          nextRdsStabilizedAtSec = null;
        }

        const stabilizedElapsed =
          nextRdsStabilizedAtSec !== null && nextElapsed - nextRdsStabilizedAtSec >= 15;
        if (nextElapsed >= 45 || stabilizedElapsed) {
          nextSuddenEventTriggered = true;
          nextPathology.compliance = 1.15;
          const ev: ClinicalEventRecord = {
            id: scenario.suddenEvent.id,
            title: scenario.suddenEvent.title,
            description: scenario.suddenEvent.seeModeCause,
            seeModeHint: scenario.suddenEvent.seeModeRecommendation,
            triggeredAtSec: nextElapsed,
            resolvedAtSec: null,
          };
          nextActiveEvent = ev;
          nextEvents = [...nextEvents, ev];
          if (state.learningMode === 'SEE') {
            extraLogs.push(makeLog(nextElapsed, 'event', `돌발 이벤트: ${ev.title}`));
          }
        }
      } else if (state.scenarioId === 'ett_obstruction') {
        if (
          state.initialSuctionAtSec !== null &&
          nextElapsed >= 40 &&
          nextElapsed - state.initialSuctionAtSec >= 10
        ) {
          nextSuddenEventTriggered = true;
          nextPathology.ettObstruction = 0.9;
          nextPathology.resistance = 340;
          nextPathology.retractionSeverity = Math.max(nextPathology.retractionSeverity, 0.72);
          const ev: ClinicalEventRecord = {
            id: scenario.suddenEvent.id,
            title: scenario.suddenEvent.title,
            description: scenario.suddenEvent.seeModeCause,
            seeModeHint: scenario.suddenEvent.seeModeRecommendation,
            triggeredAtSec: nextElapsed,
            resolvedAtSec: null,
          };
          nextActiveEvent = ev;
          nextEvents = [...nextEvents, ev];
          if (state.learningMode === 'SEE') {
            extraLogs.push(makeLog(nextElapsed, 'event', `돌발 이벤트: ${ev.title}`));
          }
        }
      } else if (state.scenarioId === 'pneumothorax_leak') {
        if (
          state.needleDecompressionAtSec !== null &&
          nextElapsed - state.needleDecompressionAtSec >= 20
        ) {
          nextSuddenEventTriggered = true;
          nextPathology.leakRatio = 0.55;
          nextPathology.ettPosition = 'shallow';
          nextPathology.retractionSeverity = Math.max(nextPathology.retractionSeverity, 0.45);
          const ev: ClinicalEventRecord = {
            id: scenario.suddenEvent.id,
            title: scenario.suddenEvent.title,
            description: scenario.suddenEvent.seeModeCause,
            seeModeHint: scenario.suddenEvent.seeModeRecommendation,
            triggeredAtSec: nextElapsed,
            resolvedAtSec: null,
          };
          nextActiveEvent = ev;
          nextEvents = [...nextEvents, ev];
          if (state.learningMode === 'SEE') {
            extraLogs.push(makeLog(nextElapsed, 'event', `돌발 이벤트: ${ev.title}`));
          }
        }
      }
    }

    // Smooth chest wall retraction progression
    const targetRetraction = computeRetractionSeverity(state.settings, nextPathology);
    const nextRetraction = lerp(
      nextPathology.retractionSeverity,
      targetRetraction,
      Math.min(1, dt * 2.5)
    );
    if (Math.abs(nextRetraction - nextPathology.retractionSeverity) > 1e-4) {
      nextPathology.retractionSeverity = nextRetraction;
    }

    // 1.5 O2 Boost & Suction Support 3-phase sequence timers
    let nextO2BoostRemaining = Math.max(0, state.o2BoostRemainingSec - dt);
    if (state.o2BoostRemainingSec > 0 && nextO2BoostRemaining === 0) {
      extraLogs.push(
        makeLog(nextElapsed, 'setting', `O₂ Boost 60s 완료 — 설정 FiO2(${Math.round(state.settings.fio2 * 100)}%) 복귀`)
      );
    }

    let nextSuctionPhase = state.suctionPhase;
    let nextSuctionRemaining = Math.max(0, state.suctionPhaseRemainingSec - dt);
    if (nextSuctionPhase !== 'idle' && nextSuctionRemaining === 0) {
      if (nextSuctionPhase === 'pre_o2') {
        nextSuctionPhase = 'suction';
        nextSuctionRemaining = 30;
        nicuAudioEngine.silenceAlarms();
        extraLogs.push(
          makeLog(nextElapsed, 'action', 'Pre-O₂ 완료 → 2단계(흡인 개방 30s) 자동 전환 (알람 일시 억제)')
        );
      } else if (nextSuctionPhase === 'suction') {
        nextSuctionPhase = 'post_o2';
        nextSuctionRemaining = 30;
        nicuAudioEngine.resetAlarmCadence();
        extraLogs.push(
          makeLog(nextElapsed, 'action', '흡인 개방 30s 만료 → 3단계(Post-O₂ 30s) 회로 자동 재연결')
        );
      } else if (nextSuctionPhase === 'post_o2') {
        nextSuctionPhase = 'idle';
        nextSuctionRemaining = 0;
        extraLogs.push(
          makeLog(nextElapsed, 'action', `Post-O₂ 30s 완료 — 원래 FiO2(${Math.round(state.settings.fio2 * 100)}%) 복귀`)
        );
      }
    }

    const effectiveDeliveredFio2 = computeEffectiveFio2(
      state.settings.fio2,
      nextO2BoostRemaining,
      nextSuctionPhase
    );
    const effectiveSettings: VentilatorSettings = {
      ...state.settings,
      fio2: effectiveDeliveredFio2,
    };

    // 2. Breath-by-breath PRVC closed-loop pressure regulation
    let nextPrvcBreathElapsed = state.prvcBreathElapsedSec;
    let nextRegulatedPip =
      state.ventMode === 'PRVC'
        ? state.vitals.regulatedPip
        : getEffectiveSetPip(effectiveSettings, 'PC');
    let nextIsPrvcLimited = state.ventMode === 'PRVC' ? state.vitals.isPrvcPressureLimited : false;
    let nextPrvcLimitedBreaths =
      state.ventMode === 'PRVC' ? state.prvcLimitedConsecutiveBreaths : 0;
    let nextPrvcAutoWeaned = state.prvcAutoWeanedSurfactant;

    if (state.ventMode === 'PRVC') {
      const breathDuration = 60 / Math.max(15, effectiveSettings.rr);
      nextPrvcBreathElapsed += dt;

      while (nextPrvcBreathElapsed >= breathDuration) {
        nextPrvcBreathElapsed -= breathDuration;
        const prevPip = nextRegulatedPip;
        const prvcResult = computePrvcNextBreath({
          prevRegulatedPip: prevPip,
          settings: effectiveSettings,
          pathology: nextPathology,
        });
        nextRegulatedPip = prvcResult.regulatedPip;
        nextIsPrvcLimited = prvcResult.isPrvcPressureLimited;
        nextPrvcLimitedBreaths = prvcResult.isPrvcPressureLimited ? nextPrvcLimitedBreaths + 1 : 0;

        if (nextPrvcLimitedBreaths === 2) {
          extraLogs.push(
            makeLog(
              nextElapsed,
              'alarm',
              `PRVC: Pressure Limited (VT target ${effectiveSettings.targetVtMl.toFixed(1)} mL not achieved, Max ${prvcResult.maxAllowedPip} cmH2O)`
            )
          );
        }

        // Auto-resolve RDS surfactant surge when PRVC automatically weans PIP down to safe VTe
        if (
          state.scenarioId === 'rds_initial' &&
          nextActiveEvent?.id === 'surfactant_surge' &&
          nextActiveEvent.resolvedAtSec === null &&
          prvcResult.regulatedPip < prevPip &&
          prvcResult.expectedVte / Math.max(0.1, nextPathology.weightKg) <= 6.2
        ) {
          const resolvedEvent: ClinicalEventRecord = {
            ...nextActiveEvent,
            resolvedAtSec: nextElapsed,
            resolutionNote: `PRVC 자동 압력 감량(Auto-weaning)으로 흡기압 ${nextRegulatedPip.toFixed(1)} cmH2O · VTe ${(prvcResult.expectedVte / nextPathology.weightKg).toFixed(1)} mL/kg 안정화`,
          };
          nextActiveEvent = resolvedEvent;
          nextEvents = nextEvents.map((ev) => (ev.id === resolvedEvent.id ? resolvedEvent : ev));
          nextPrvcAutoWeaned = true;
          extraLogs.push(makeLog(nextElapsed, 'system', resolvedEvent.resolutionNote!));
        }
      }
    } else {
      nextPrvcBreathElapsed = 0;
      nextPrvcLimitedBreaths = 0;
      nextIsPrvcLimited = false;
    }

    // 3. Step physiology & evaluate IEC 60601-1-8 alarms
    const prvcAlarmActive =
      state.ventMode === 'PRVC' && nextIsPrvcLimited && nextPrvcLimitedBreaths >= 2;
    const nextVitals = stepPhysiology(state.vitals, effectiveSettings, nextPathology, dt, {
      ventMode: state.ventMode,
      regulatedPip: nextRegulatedPip,
      isPrvcPressureLimited: nextIsPrvcLimited,
    });
    const evaluated = evaluateDetailedAlarms(nextVitals, nextPathology, prvcAlarmActive);

    // 3. Audio Pause 120s countdown & auto-cancel if a NEW 1st-priority alarm appears
    let nextPauseRemaining = Math.max(0, state.audioPauseRemainingSec - dt);
    if (state.audioPauseRemainingSec > 0 && nextSuctionPhase !== 'suction') {
      const hasNewHighAlarm = evaluated.highPriorityKeys.some(
        (key) => !state.highPriorityKeys.includes(key)
      );
      if (hasNewHighAlarm) {
        nextPauseRemaining = 0;
        nicuAudioEngine.resetAlarmCadence();
        extraLogs.push(
          makeLog(nextElapsed, 'alarm', '신규 1순위 긴급 알람 발생 — 알람 일시정지 자동 해제!')
        );
      }
    }

    // 4. Drive Web Audio Engine (alarms suppressed during open suction phase)
    nicuAudioEngine.update({
      vitals: nextVitals,
      priority: evaluated.priority,
      alarmsPaused: nextPauseRemaining > 0 || nextSuctionPhase === 'suction',
      pulseToneEnabled: state.pulseToneEnabled,
      isRunning: true,
    });

    // 5. 1-second sampling for AAR evaluation (sliding window capped at 1,800 samples / 30 min)
    const flooredSec = Math.floor(nextElapsed);
    let nextLastSampledSec = state.lastSampledSec;
    let nextSamples = state.sessionHistory.samples;
    if (flooredSec > state.lastSampledSec) {
      nextLastSampledSec = flooredSec;
      const newSample = makeSample(
        flooredSec,
        nextVitals,
        effectiveSettings,
        nextPathology.weightKg,
        state.ventMode,
        evaluated.activeAlarms,
        evaluated.priority
      );
      if (nextSamples.length >= MAX_SESSION_SAMPLES) {
        nextSamples = [
          ...nextSamples.slice(nextSamples.length - MAX_SESSION_SAMPLES + 1),
          newSample,
        ];
      } else {
        nextSamples = [...nextSamples, newSample];
      }
    }

    const nowMs = Date.now();
    const clearCooldown =
      state.activeActionLabel !== null && nowMs >= state.actionCooldownUntilMs;

    set({
      elapsedSec: nextElapsed,
      pathology: nextPathology,
      vitals: nextVitals,
      prvcBreathElapsedSec: nextPrvcBreathElapsed,
      prvcLimitedConsecutiveBreaths: nextPrvcLimitedBreaths,
      prvcAutoWeanedSurfactant: nextPrvcAutoWeaned,
      activeAlarms: evaluated.activeAlarms,
      alarmPriorities: evaluated.alarmPriorities,
      highPriorityKeys: evaluated.highPriorityKeys,
      alarmPriority: evaluated.priority,
      audioPauseRemainingSec: nextPauseRemaining,
      o2BoostRemainingSec: nextO2BoostRemaining,
      suctionPhase: nextSuctionPhase,
      suctionPhaseRemainingSec: nextSuctionRemaining,
      rdsStabilizedAtSec: nextRdsStabilizedAtSec,
      suddenEventTriggered: nextSuddenEventTriggered,
      activeClinicalEvent: nextActiveEvent,
      lastSampledSec: nextLastSampledSec,
      sessionHistory: {
        ...state.sessionHistory,
        samples: nextSamples,
        events: nextEvents,
      },
      ...(extraLogs.length > 0 ? { logs: [...extraLogs, ...state.logs].slice(0, 50) } : {}),
      ...(clearCooldown ? { activeActionLabel: null } : {}),
    });
  },

  performClinicalAction: (action) => {
    nicuAudioEngine.unlock();
    const state = get();
    const nowMs = Date.now();
    if (nowMs < state.actionCooldownUntilMs) return;

    const nextPathology: PathologyState = { ...state.pathology };
    let nextVitals: PhysiologyVitals = state.vitals;
    let actionTitle = '';
    let detailMessage = '';
    let wasAppropriate = true;
    let reactionTimeSec: number | undefined;
    let clinicalComment = '';
    let unsafeSedationContext: boolean | undefined;

    let nextInitialSuctionAtSec = state.initialSuctionAtSec;
    let nextNeedleDecompressionAtSec = state.needleDecompressionAtSec;
    let nextActiveEvent = state.activeClinicalEvent;
    let nextEvents = state.sessionHistory.events;

    switch (action) {
      case 'ett_suction': {
        actionTitle = 'ETT 흡인';
        if (nextPathology.ettObstruction > 0.2 || nextPathology.resistance > 120) {
          nextPathology.ettObstruction = 0.05;
          nextPathology.resistance = 70;
          nextPathology.retractionSeverity = Math.max(0.2, nextPathology.retractionSeverity - 0.25);
          nextPathology.shuntFraction = Math.max(0.14, nextPathology.shuntFraction - 0.04);
          detailMessage =
            'ETT 흡인 시행 — 다량의 점액 분비물 제거됨. 기도저항(70 cmH2O/L/s) 및 폐쇄 정상화.';
          wasAppropriate = true;

          if (state.scenarioId === 'ett_obstruction') {
            if (nextInitialSuctionAtSec === null) {
              nextInitialSuctionAtSec = state.elapsedSec;
              reactionTimeSec = state.elapsedSec;
              clinicalComment = '초기 ETT 점액 폐쇄를 적시에 흡인하여 기도 개통을 회복함.';
            } else if (
              state.activeClinicalEvent?.id === 'mucus_reocclusion' &&
              state.activeClinicalEvent.resolvedAtSec === null
            ) {
              reactionTimeSec = state.elapsedSec - state.activeClinicalEvent.triggeredAtSec;
              const resolved: ClinicalEventRecord = {
                ...state.activeClinicalEvent,
                resolvedAtSec: state.elapsedSec,
                resolutionNote: '재발한 점액전을 신속히 재흡인하여 기도저항 정상화',
              };
              nextActiveEvent = resolved;
              nextEvents = nextEvents.map((ev) => (ev.id === resolved.id ? resolved : ev));
              clinicalComment = '돌발 재폐쇄(Mucus Plug)에 대해 신속히 재흡인을 시행함.';
            } else {
              clinicalComment = '기도 분비물 제거를 위한 적절한 흡인 시행.';
            }
          } else {
            clinicalComment = '분비물 제거 및 기도 개통 확보.';
          }
        } else {
          nextPathology.ettObstruction = Math.min(nextPathology.ettObstruction, 0.05);
          detailMessage = 'ETT 흡인 시행 — 특이 분비물 적음, 기도 개통 유지 확인.';
          wasAppropriate = true;
          clinicalComment = '기도 폐쇄 소견은 뚜렷하지 않았으나 개통 여부를 확인함.';
        }
        break;
      }

      case 'check_ett_tube': {
        actionTitle = '튜브 위치·꼬임 확인';
        const isDislodged = nextPathology.leakRatio > 0.4;
        const hadMildLeak = nextPathology.leakRatio > 0.15 && nextPathology.leakRatio <= 0.4;
        const hadKink = nextPathology.resistance > 150;

        if (isDislodged) {
          detailMessage =
            '튜브 위치·꼬임 확인 — ETT가 입술 밖으로 미끄러져 심한 누출(Leak 55%) 확인됨! 즉시 [재삽관/고정] 필요.';
          wasAppropriate = true;
          clinicalComment = 'ETT 이탈 및 심한 누출을 정확히 감별함 (후속 재삽관/고정 필요).';
        } else {
          if (hadMildLeak) {
            nextPathology.leakRatio = 0.05;
          }
          if (hadKink) {
            nextPathology.resistance = Math.max(150, Math.round(nextPathology.resistance * 0.65));
          }
          detailMessage = hadKink
            ? '튜브 위치·꼬임 확인 — 회로 꼬임 교정 및 누출 감소, 내강 분비물 의심(흡인 권고).'
            : hadMildLeak
              ? '튜브 위치·꼬임 확인 — ETT 고정 깊이 재조정으로 누출(Leak 5%) 개선됨.'
              : '튜브 위치·꼬임 확인 — 입술 기준 깊이 정상, 꼬임 없음.';
          wasAppropriate = hadKink || hadMildLeak;
          clinicalComment = hadKink
            ? '외부 꼬임을 교정하고 잔여 내강 폐쇄(흡인 필요)를 감별함.'
            : hadMildLeak
              ? '튜브 위치 미세 조정으로 누출을 감소시킴.'
              : '튜브 이상 여부를 점검함.';
        }
        break;
      }

      case 'needle_decompression': {
        actionTitle = '바늘/흉관 감압';
        if (nextPathology.pneumothoraxSide !== 'none') {
          const sideLabel = nextPathology.pneumothoraxSide === 'right' ? '우측' : '좌측';
          nextPathology.pneumothoraxSide = 'none';
          nextPathology.compliance = 1.05;
          nextPathology.shuntFraction = 0.14;
          nextPathology.retractionSeverity = 0.25;
          detailMessage = `${sideLabel} 바늘/흉관 감압 성공 — 공기 배출 후 폐순응도(1.05) 및 단락률 정상화!`;
          wasAppropriate = true;
          if (nextNeedleDecompressionAtSec === null) {
            nextNeedleDecompressionAtSec = state.elapsedSec;
            reactionTimeSec = state.elapsedSec;
          }
          clinicalComment = '긴장성 기흉에 대해 즉각적 바늘 감압을 시행해 혈역학·산소화를 구제함.';
        } else {
          detailMessage = '바늘/흉관 감압 시행 — 기흉 소견 없음 (불필요한 침습 처치 주의).';
          wasAppropriate = false;
          clinicalComment = '기흉 증거가 없는 상태에서 불필요한 침습적 바늘 감압이 시행됨.';
        }
        break;
      }

      case 'reintubate': {
        actionTitle = '재삽관/고정';
        const neededReintubate =
          nextPathology.leakRatio > 0.3 ||
          nextPathology.ettObstruction > 0.3 ||
          nextPathology.ettPosition !== 'optimal';
        nextPathology.leakRatio = 0.04;
        nextPathology.ettObstruction = 0.05;
        nextPathology.ettPosition = 'optimal';
        nextPathology.resistance = Math.min(nextPathology.resistance, 75);

        if (
          state.activeClinicalEvent?.id === 'ett_dislodgement' &&
          state.activeClinicalEvent.resolvedAtSec === null
        ) {
          reactionTimeSec = state.elapsedSec - state.activeClinicalEvent.triggeredAtSec;
          const resolved: ClinicalEventRecord = {
            ...state.activeClinicalEvent,
            resolvedAtSec: state.elapsedSec,
            resolutionNote: 'ETT 재삽관 및 고정 테이핑으로 튜브 위치(T1~T2) 및 누출 정상화(4%)',
          };
          nextActiveEvent = resolved;
          nextEvents = nextEvents.map((ev) => (ev.id === resolved.id ? resolved : ev));
          detailMessage = '기관내 재삽관 및 테이핑 고정 완료 — 튜브 위치(T1~T2) 복구 및 누출 해소(Leak 4%).';
          wasAppropriate = true;
          clinicalComment = '이탈된 ETT를 적시에 재삽관·고정하여 환기량과 etCO2를 회복함.';
        } else if (neededReintubate) {
          detailMessage = '기관내 재삽관 및 테이핑 고정 완료 — 튜브 위치·누출 및 폐쇄 해소.';
          wasAppropriate = true;
          clinicalComment = '심한 튜브 누출 또는 폐쇄 교정을 위해 재삽관·고정을 시행함.';
        } else {
          detailMessage = '재삽관/고정 시행 — 기존 튜브 위치·개통 양호 상태였음 (불필요한 재삽관 주의).';
          wasAppropriate = false;
          clinicalComment = '명확한 튜브 이탈·누출이나 난치성 폐쇄 없이 재삽관이 시행됨.';
        }
        break;
      }

      case 'sedation_sync': {
        actionTitle = '진정/동조화 조절';
        const hasUncorrectedCause =
          state.vitals.spo2 < 85 ||
          nextPathology.pneumothoraxSide !== 'none' ||
          nextPathology.ettObstruction > 0.5;
        nextPathology.sedationLevel = 0.85;
        const easedAsynchrony = computeAsynchronyIntensity(
          state.vitals.spo2,
          state.vitals.paco2,
          nextPathology
        );
        nextVitals = {
          ...state.vitals,
          asynchronyIntensity: easedAsynchrony,
        };
        unsafeSedationContext = hasUncorrectedCause;

        if (hasUncorrectedCause) {
          wasAppropriate = false;
          detailMessage = `진정/동조화 조절 투여 (진정 깊이 0.85) — 비동조화 지수 ${easedAsynchrony.toFixed(2)}로 완화되었으나 저산소증/기계적 원인 미교정 상태!`;
          clinicalComment =
            '저산소증(SpO2 < 85%), 미감압 기흉 또는 심한 ETT 폐쇄 교정 전에 진정제를 먼저 투여함.';
        } else {
          wasAppropriate = true;
          detailMessage = `진정/동조화 조절 시행 (진정 깊이 0.85) — 환아 보챔 완화 및 인공호흡기 동조화 개선(비동조화 ${easedAsynchrony.toFixed(2)}).`;
          clinicalComment =
            '가역적 저산소·기계적 폐쇄가 배제된 상태에서 진정/동조화를 적절히 조절함.';
        }
        break;
      }
    }

    nicuAudioEngine.playActionConfirm();

    const actionRecord: SessionActionRecord = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      action,
      timestampSec: state.elapsedSec,
      label: actionTitle,
      detail: detailMessage,
      wasAppropriate,
      reactionTimeSec,
      clinicalComment,
      ...(unsafeSedationContext !== undefined ? { unsafeSedationContext } : {}),
    };

    set({
      pathology: nextPathology,
      vitals: nextVitals,
      actionCooldownUntilMs: nowMs + 2000,
      activeActionLabel: actionTitle,
      initialSuctionAtSec: nextInitialSuctionAtSec,
      needleDecompressionAtSec: nextNeedleDecompressionAtSec,
      activeClinicalEvent: nextActiveEvent,
      performedActions: [
        ...state.performedActions,
        { action, timestampSec: state.elapsedSec },
      ],
      sessionHistory: {
        ...state.sessionHistory,
        events: nextEvents,
        actions: [...state.sessionHistory.actions, actionRecord],
      },
      logs: [makeLog(state.elapsedSec, 'action', detailMessage), ...state.logs.slice(0, 49)],
    });

    nicuAudioEngine.scheduleTimer(() => {
      const latest = get();
      if (latest.activeActionLabel === actionTitle && Date.now() >= latest.actionCooldownUntilMs) {
        set({ activeActionLabel: null });
      }
    }, 2050);
  },

  openAbgaModal: () => {
    nicuAudioEngine.unlock();
    set((state) => ({
      showAbgaModal: true,
      sessionHistory: {
        ...state.sessionHistory,
        abgaChecks: [
          ...state.sessionHistory.abgaChecks,
          {
            timestampSec: state.elapsedSec,
            ph: state.vitals.ph,
            paco2: state.vitals.paco2,
            pao2: state.vitals.pao2,
          },
        ],
      },
      logs: [
        makeLog(
          state.elapsedSec,
          'abga',
          `ABGA 채혈 확인 (pH ${state.vitals.ph.toFixed(2)}, PaCO2 ${state.vitals.paco2.toFixed(0)}, PaO2 ${state.vitals.pao2.toFixed(0)})`
        ),
        ...state.logs.slice(0, 49),
      ],
    }));
  },

  closeAbgaModal: () => set({ showAbgaModal: false }),

  openXrayModal: () => {
    nicuAudioEngine.unlock();
    set((state) => ({
      showXrayModal: true,
      sessionHistory: {
        ...state.sessionHistory,
        xrayChecks: [
          ...state.sessionHistory.xrayChecks,
          {
            timestampSec: state.elapsedSec,
            ettPosition: state.pathology.ettPosition,
            pneumothoraxSide: state.pathology.pneumothoraxSide,
            compliance: state.pathology.compliance,
          },
        ],
      },
      logs: [
        makeLog(state.elapsedSec, 'xray', '흉부 X-ray (Chest AP) 촬영 및 판독 창 열기'),
        ...state.logs.slice(0, 49),
      ],
    }));
  },

  closeXrayModal: () => set({ showXrayModal: false }),

  finishAndEvaluateAar: () => {
    nicuAudioEngine.unlock();
    nicuAudioEngine.silenceAlarms();
    const state = get();
    const scenario = SCENARIOS[state.scenarioId];
    const evaluation = evaluateAarSession({
      scenario,
      ventMode: state.ventMode,
      prvcAutoWeanedSurfactant: state.prvcAutoWeanedSurfactant,
      settings: state.settings,
      pathology: state.pathology,
      vitals: state.vitals,
      performedActions: state.performedActions,
      sessionHistory: state.sessionHistory,
      elapsedSec: state.elapsedSec,
      finalPriority: state.alarmPriority,
    });
    set({
      isRunning: false,
      aarEvaluation: evaluation,
    });
  },

  closeAarModal: () => {
    nicuAudioEngine.unlock();
    nicuAudioEngine.resetAlarmCadence();
    set({
      aarEvaluation: null,
      isRunning: true,
    });
  },
}));

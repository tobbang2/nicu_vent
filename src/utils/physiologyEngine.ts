import {
  AlarmCauseHint,
  AlarmType,
  EvaluatedAlarms,
  HighPriorityAlarmKey,
  MediumPriorityAlarmKey,
  PathologyState,
  PhysiologyVitals,
  VentilationMode,
  VentilatorSettings,
} from '../types/ventilator';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
}

/**
 * Computes real-time chest wall retraction severity (0 ~ 1) from
 * lung compliance, airway resistance, and PEEP adequacy.
 */
export function computeRetractionSeverity(
  settings: VentilatorSettings,
  pathology: Pick<PathologyState, 'compliance' | 'resistance'>
): number {
  const complianceContrib = Math.max(0, (1.2 - pathology.compliance) / 0.8) * 0.55;
  const resistanceContrib = Math.max(0, (pathology.resistance - 90) / 260) * 0.45;
  const peepContrib = Math.max(0, (6 - settings.peep) * 0.12);
  return clamp(complianceContrib + resistanceContrib + peepContrib, 0, 1);
}

/**
 * Computes real-time patient-ventilator asynchrony intensity (0 ~ 1) from
 * hypoxia, hypercapnia, acute mechanical lesions, and sedation depth.
 */
export function computeAsynchronyIntensity(
  spo2: number,
  paco2: number,
  pathology: Pick<PathologyState, 'ettObstruction' | 'pneumothoraxSide' | 'sedationLevel'>
): number {
  const hypoxiaDrive = Math.max(0, (88 - spo2) / 18);
  const hypercapniaDrive = Math.max(0, (paco2 - 52) / 25);
  const acuteLesionDrive =
    pathology.ettObstruction * 0.65 + (pathology.pneumothoraxSide !== 'none' ? 0.5 : 0);
  return clamp(
    hypoxiaDrive + hypercapniaDrive + acuteLesionDrive - pathology.sedationLevel * 0.6,
    0,
    1
  );
}

export function getEffectiveSetPip(
  settings: Pick<VentilatorSettings, 'peep' | 'pcAbovePeep'>,
  ventMode: VentilationMode = 'PC',
  regulatedPip?: number
): number {
  if (ventMode === 'PRVC' && regulatedPip !== undefined) {
    return regulatedPip;
  }
  return settings.peep + settings.pcAbovePeep;
}

export function getPrvcMaxAllowedPip(upperPressureLimit: number): number {
  return Math.max(8, upperPressureLimit - 5);
}

export interface PrvcBreathRegulationResult {
  regulatedPip: number;
  desiredPip: number;
  maxAllowedPip: number;
  expectedVte: number;
  isPrvcPressureLimited: boolean;
}

/**
 * Servo-n PRVC breath-by-breath closed-loop inspiratory pressure regulator.
 * Updates regulatedPip once per respiratory cycle with ±3 cmH2O step clamping
 * and [PEEP + 3, upperPressureLimit - 5] safety bounds.
 */
export function computePrvcNextBreath(params: {
  prevRegulatedPip: number;
  settings: VentilatorSettings;
  pathology: PathologyState;
}): PrvcBreathRegulationResult {
  const { prevRegulatedPip, settings, pathology } = params;
  const { peep, ti, targetVtMl, upperPressureLimit } = settings;
  const { weightKg, compliance, resistance, leakRatio } = pathology;

  const tau = compliance * weightKg * 0.001 * resistance;
  const fillFactor = 1 - Math.exp(-ti / Math.max(0.03, tau));
  const effectiveCompliance = Math.max(
    0.05,
    compliance * weightKg * fillFactor * (1 - leakRatio * 0.5)
  );
  const requiredDeltaP = targetVtMl / effectiveCompliance;
  const desiredPip = peep + requiredDeltaP;

  // Limit pressure change per breath to [-3, +3] cmH2O
  const stepDelta = clamp(desiredPip - prevRegulatedPip, -3, 3);
  const minAllowedPip = peep + 3;
  const maxAllowedPip = Math.max(minAllowedPip, upperPressureLimit - 5);
  const regulatedPip = Number(
    clamp(prevRegulatedPip + stepDelta, minAllowedPip, maxAllowedPip).toFixed(1)
  );

  // Expected VTe at the newly regulated inspiratory pressure
  const drivingPressure = Math.max(0, regulatedPip - peep);
  const expectedVti = drivingPressure * (compliance * weightKg) * fillFactor;
  const expectedVte = expectedVti * (1 - leakRatio);

  const hitUpperLimit =
    regulatedPip >= maxAllowedPip - 0.05 && desiredPip > maxAllowedPip - 0.05;
  const settledShort = Math.abs(desiredPip - regulatedPip) < 0.1;
  const isPrvcPressureLimited =
    expectedVte < targetVtMl * 0.85 && (hitUpperLimit || settledShort);

  return {
    regulatedPip,
    desiredPip,
    maxAllowedPip,
    expectedVte,
    isPrvcPressureLimited,
  };
}

/**
 * Computes I:E ratio display string (e.g., "1 : 2.2") from RR and Ti.
 */
export function formatIeRatio(rr: number, ti: number): string {
  const cycleTime = 60 / Math.max(15, rr);
  const effectiveTi = Math.min(ti, cycleTime * 0.85);
  const te = Math.max(0.05, cycleTime - effectiveTi);
  if (te >= effectiveTi) {
    return `1 : ${(te / effectiveTi).toFixed(1)}`;
  }
  return `${(effectiveTi / te).toFixed(1)} : 1`;
}

/**
 * Computes real-time dynamic compliance: VTe / max(1, measuredPip - peep) (mL/cmH2O).
 */
export function computeDynamicCompliance(vte: number, measuredPip: number, peep: number): number {
  return vte / Math.max(1, measuredPip - peep);
}

export interface PhysiologyStepOptions {
  ventMode?: VentilationMode;
  regulatedPip?: number;
  isPrvcPressureLimited?: boolean;
}

/**
 * Computes target steady-state neonatal physiology from current ventilator
 * settings and lung pathology using time-cycled pressure-limited (PC / PRVC) mechanics.
 * In PC mode, set peak inspiratory pressure is PEEP + PC above PEEP.
 * In PRVC mode, set peak inspiratory pressure is the closed-loop regulatedPip.
 */
export function computeTargetVitals(
  settings: VentilatorSettings,
  pathology: PathologyState,
  options?: PhysiologyStepOptions
): PhysiologyVitals {
  const { peep, rr, ti, fio2 } = settings;
  const { weightKg, compliance, resistance, leakRatio, shuntFraction, ettObstruction } = pathology;

  const ventMode = options?.ventMode ?? 'PC';
  const effectiveSetPip = getEffectiveSetPip(settings, ventMode, options?.regulatedPip);
  const drivingPressure = Math.max(0, effectiveSetPip - peep);
  const tau = compliance * weightKg * 0.001 * resistance;
  const fillFactor = 1 - Math.exp(-ti / Math.max(0.03, tau));
  const vti = drivingPressure * (compliance * weightKg) * fillFactor;
  const vte = vti * (1 - leakRatio);
  const vtePerKg = vte / weightKg;

  const measuredPip = effectiveSetPip + ettObstruction * 17;

  const va = Math.max(0, vtePerKg - 2.2) * rr;
  const paco2 = clamp(6400 / Math.max(25, va), 22, 110);
  const etco2 = paco2 * (0.88 - 0.5 * leakRatio);

  const cycleTime = 60 / rr;
  const map = peep + (measuredPip - peep) * (ti / cycleTime);

  const effectiveShunt = clamp(shuntFraction + Math.max(0, (6 - peep) * 0.05), 0, 0.95);
  const pao2Alv = fio2 * 713 - paco2 / 0.8;
  const pao2 = clamp(
    pao2Alv * (1 - effectiveShunt) * Math.min(1.15, map / 8.5),
    25,
    350
  );

  // Fetal hemoglobin (HbF) oxygen dissociation curve approximation (P50 ≈ 25 mmHg)
  const pao2Pow = Math.pow(pao2, 2.7);
  const p50Pow = Math.pow(25, 2.7);
  const spo2 = clamp(100 * (pao2Pow / (pao2Pow + p50Pow)), 45, 100);

  let hr: number;
  if (spo2 >= 88) {
    // Normal neonatal HR 135~150 bpm
    hr = clamp(148 - (spo2 - 88) * 0.8, 135, 150);
  } else if (spo2 >= 80) {
    // Hypoxic compensatory tachycardia
    hr = 165;
  } else {
    // Neonatal hypoxic bradycardia (70~105 bpm)
    hr = clamp(70 + ((spo2 - 45) / 35) * 35, 70, 105);
  }

  const ph = clamp(7.4 - 0.008 * (paco2 - 40), 6.85, 7.65);
  const hco3 = clamp(24 + 0.1 * (paco2 - 40), 14, 34);
  const be = Number((0.93 * (hco3 - 24.4 + 14.83 * (ph - 7.4))).toFixed(1));
  const asynchronyIntensity = computeAsynchronyIntensity(spo2, paco2, pathology);
  const dynamicCompliance = computeDynamicCompliance(vte, measuredPip, peep);

  return {
    measuredPip,
    vte,
    vtePerKg,
    map,
    paco2,
    etco2,
    pao2,
    spo2,
    hr,
    ph,
    hco3,
    be,
    asynchronyIntensity,
    dynamicCompliance,
    regulatedPip: effectiveSetPip,
    isPrvcPressureLimited: ventMode === 'PRVC' ? Boolean(options?.isPrvcPressureLimited) : false,
  };
}

/**
 * Advances physiology vitals toward target values with exponential convergence.
 * Frame delta dt is clamped to max 0.1s to prevent instability after tab switches.
 */
export function stepPhysiology(
  current: PhysiologyVitals,
  settings: VentilatorSettings,
  pathology: PathologyState,
  rawDt: number,
  options?: PhysiologyStepOptions
): PhysiologyVitals {
  const dt = Math.min(Math.max(rawDt, 0), 0.1);
  const alpha = Math.min(1, dt * 0.6);
  const mechAlpha = options?.ventMode === 'PRVC' ? Math.min(1, dt * 1.8) : alpha;
  const target = computeTargetVitals(settings, pathology, options);

  const measuredPip = lerp(current.measuredPip, target.measuredPip, mechAlpha);
  const vte = lerp(current.vte, target.vte, mechAlpha);
  const paco2 = lerp(current.paco2, target.paco2, alpha);
  const spo2 = lerp(current.spo2, target.spo2, alpha);

  return {
    measuredPip,
    vte,
    vtePerKg: lerp(current.vtePerKg, target.vtePerKg, mechAlpha),
    map: lerp(current.map, target.map, mechAlpha),
    paco2,
    etco2: lerp(current.etco2, target.etco2, alpha),
    pao2: lerp(current.pao2, target.pao2, alpha),
    spo2,
    hr: lerp(current.hr, target.hr, alpha),
    ph: lerp(current.ph, target.ph, alpha),
    hco3: lerp(current.hco3, target.hco3, alpha),
    be: lerp(current.be, target.be, alpha),
    asynchronyIntensity: computeAsynchronyIntensity(spo2, paco2, pathology),
    dynamicCompliance: computeDynamicCompliance(vte, measuredPip, settings.peep),
    regulatedPip: target.regulatedPip,
    isPrvcPressureLimited: target.isPrvcPressureLimited,
  };
}

/**
 * Evaluates IEC 60601-1-8 prioritized alarms from current physiology & pathology.
 */
export function evaluateDetailedAlarms(
  vitals: PhysiologyVitals,
  pathology: PathologyState,
  prvcLimitedAlarmActive = false
): EvaluatedAlarms {
  const highPriorityKeys: HighPriorityAlarmKey[] = [];
  const mediumPriorityKeys: MediumPriorityAlarmKey[] = [];
  const activeAlarms: AlarmType[] = [];
  const alarmPriorities: Partial<Record<AlarmType, 'high' | 'medium'>> = {};

  // 1st Priority (High - Red)
  if (vitals.hr < 90) {
    highPriorityKeys.push('BRADYCARDIA_SEVERE');
  }
  if (vitals.spo2 < 82) {
    highPriorityKeys.push('SPO2_SEVERE');
  }
  if (vitals.measuredPip > 32) {
    highPriorityKeys.push('HIGH_PIP_CRITICAL');
  }
  if (vitals.vtePerKg < 2.0) {
    highPriorityKeys.push('CIRCUIT_DISCONNECT');
  }

  // 2nd Priority (Medium - Yellow)
  if (vitals.spo2 >= 82 && vitals.spo2 <= 88) {
    mediumPriorityKeys.push('SPO2_LOW');
  }
  if (vitals.measuredPip >= 28 && vitals.measuredPip <= 32) {
    mediumPriorityKeys.push('HIGH_PIP_WARN');
  }
  if (vitals.vtePerKg > 7.5) {
    mediumPriorityKeys.push('HIGH_VTE');
  }
  if (vitals.etco2 < 30 || vitals.etco2 > 60) {
    mediumPriorityKeys.push('ETCO2_ABNORMAL');
  }
  if (prvcLimitedAlarmActive) {
    mediumPriorityKeys.push('PRVC_PRESSURE_LIMITED');
  }

  // Visual alarm badges mapped cleanly to priority colors
  if (vitals.measuredPip > 32) {
    activeAlarms.push('HIGH_PIP');
    alarmPriorities.HIGH_PIP = 'high';
  } else if (vitals.measuredPip >= 28) {
    activeAlarms.push('HIGH_PIP');
    alarmPriorities.HIGH_PIP = 'medium';
  }

  if (vitals.vtePerKg > 7.5) {
    activeAlarms.push('HIGH_VTE');
    alarmPriorities.HIGH_VTE = 'medium';
  }

  if (vitals.vtePerKg < 2.0) {
    activeAlarms.push('LOW_VTE_LEAK');
    alarmPriorities.LOW_VTE_LEAK = 'high';
  } else if (vitals.vtePerKg < 3.5 || pathology.leakRatio > 0.3) {
    activeAlarms.push('LOW_VTE_LEAK');
    alarmPriorities.LOW_VTE_LEAK = 'medium';
  }

  if (vitals.spo2 < 82) {
    activeAlarms.push('LOW_SPO2');
    alarmPriorities.LOW_SPO2 = 'high';
  } else if (vitals.spo2 <= 88) {
    activeAlarms.push('LOW_SPO2');
    alarmPriorities.LOW_SPO2 = 'medium';
  }

  if (vitals.hr < 90) {
    activeAlarms.push('BRADYCARDIA');
    alarmPriorities.BRADYCARDIA = 'high';
  } else if (vitals.hr < 100) {
    activeAlarms.push('BRADYCARDIA');
    alarmPriorities.BRADYCARDIA = 'medium';
  }

  if (vitals.etco2 < 30 || vitals.etco2 > 60) {
    activeAlarms.push('ABNORMAL_ETCO2');
    alarmPriorities.ABNORMAL_ETCO2 = 'medium';
  }

  if (prvcLimitedAlarmActive) {
    activeAlarms.push('PRVC_PRESSURE_LIMITED');
    alarmPriorities.PRVC_PRESSURE_LIMITED = 'medium';
  }

  const priority =
    highPriorityKeys.length > 0 ? 'high' : mediumPriorityKeys.length > 0 ? 'medium' : 'none';

  return {
    activeAlarms,
    highPriorityKeys,
    mediumPriorityKeys,
    alarmPriorities,
    priority,
  };
}

export function evaluateAlarms(vitals: PhysiologyVitals, pathology: PathologyState): AlarmType[] {
  return evaluateDetailedAlarms(vitals, pathology).activeAlarms;
}

/**
 * Generates contextual SEE-mode diagnostic hints for active alarms and pathology.
 */
export function getSeeModeHints(
  alarms: AlarmType[],
  settings: VentilatorSettings,
  pathology: PathologyState,
  vitals: PhysiologyVitals,
  ventMode: VentilationMode = 'PC'
): AlarmCauseHint[] {
  const hints: AlarmCauseHint[] = [];
  const effectiveSetPip = getEffectiveSetPip(settings, ventMode, vitals.regulatedPip);

  if (alarms.includes('PRVC_PRESSURE_LIMITED')) {
    const maxAllowed = getPrvcMaxAllowedPip(settings.upperPressureLimit);
    const cause =
      pathology.ettObstruction > 0.3
        ? `ETT 점액 폐쇄(${Math.round(pathology.ettObstruction * 100)}%)로 기도저항이 급증하여 PRVC가 상한(${maxAllowed} cmH2O)에 걸렸으나 목표 VT(${settings.targetVtMl.toFixed(1)} mL)에 도달하지 못했습니다.`
        : pathology.pneumothoraxSide !== 'none'
          ? `긴장성 기흉으로 폐순응도가 급감하여 PRVC가 상한(${maxAllowed} cmH2O)까지 압력을 올렸으나 목표 VT를 달성하지 못했습니다.`
          : pathology.leakRatio > 0.25
            ? `ETT 누출(${Math.round(pathology.leakRatio * 100)}%)이 심해 목표 호기량 VT(${settings.targetVtMl.toFixed(1)} mL)가 전달되지 않고 있습니다.`
            : `PRVC가 허용 상한(Pmax - 5 = ${maxAllowed} cmH2O)에 도달했으나 목표 VT(${settings.targetVtMl.toFixed(1)} mL)가 부족합니다.`;
    const recommendation =
      pathology.ettObstruction > 0.3
        ? '[튜브 위치·꼬임 확인] 후 [Suction Support]로 ETT 흡인을 시행하세요.'
        : pathology.pneumothoraxSide !== 'none'
          ? '즉시 [병동 처치 → 바늘/흉관 감압]으로 기흉을 해소하세요.'
          : pathology.leakRatio > 0.25
            ? '[병동 처치 → 튜브 위치·꼬임 확인] 및 [재삽관/고정]으로 ETT 누출을 교정하세요.'
            : '원인(기도저항·순응도)을 점검하거나 필요 시 우측 Ppeak 상단의 [Pmax] 제한값을 상향하세요.';

    hints.push({
      alarm: 'PRVC_PRESSURE_LIMITED',
      label: 'PRVC: Pressure Limited (목표 VT 미달)',
      cause,
      recommendation,
    });
  }

  if (alarms.includes('HIGH_PIP')) {
    hints.push({
      alarm: 'HIGH_PIP',
      label: vitals.measuredPip > 32 ? 'HIGH PIP 긴급 (> 32 cmH2O)' : 'HIGH PIP 주의 (28~32 cmH2O)',
      cause:
        pathology.ettObstruction > 0.3
          ? `ETT 분비물 폐쇄(${Math.round(pathology.ettObstruction * 100)}%) 및 기도저항 증가(${Math.round(pathology.resistance)} cmH2O/L/s)로 최고 흡기압이 급상승했습니다.`
          : ventMode === 'PRVC'
            ? `PRVC 자동 조절 압력(${vitals.regulatedPip.toFixed(1)} cmH2O)과 폐순응도 저하로 Ppeak가 상승했습니다.`
            : `설정 PEEP(${settings.peep}) + PC above PEEP(${settings.pcAbovePeep}) = ${effectiveSetPip} cmH2O가 높거나 폐순응도가 낮아 Ppeak가 상승했습니다.`,
      recommendation:
        pathology.ettObstruction > 0.3
          ? '[튜브 위치·꼬임 확인] 후 [Suction Support]로 ETT 카테터 흡인을 시행해 기도저항을 낮추세요.'
          : ventMode === 'PRVC'
            ? '목표 VT(4~6 mL/kg)와 Pmax(Upper Limit) 설정 및 기도 개통 상태를 확인하세요.'
            : 'PC above PEEP를 낮추어 Ppeak를 28 cmH2O 미만으로 유지하고 VTe(4~6 mL/kg)를 확인하세요.',
    });
  }

  if (alarms.includes('HIGH_VTE')) {
    hints.push({
      alarm: 'HIGH_VTE',
      label: 'HIGH VTe · 용적손상 위험 (> 7.5 mL/kg)',
      cause:
        ventMode === 'PRVC'
          ? `목표 VT(${(settings.targetVtMl / pathology.weightKg).toFixed(1)} mL/kg) 또는 순응도 급상승 직후 과도한 VTe(${vitals.vtePerKg.toFixed(1)} mL/kg)가 측정되고 있습니다.`
          : `폐순응도(${pathology.compliance.toFixed(2)}) 상승에 비해 구동압 PC above PEEP(${settings.pcAbovePeep} cmH2O, Ppeak ${effectiveSetPip})가 높아 VTe가 ${vitals.vtePerKg.toFixed(1)} mL/kg까지 과팽창되고 있습니다.`,
      recommendation:
        ventMode === 'PRVC'
          ? '목표 VT를 4.0~6.0 mL/kg 범위로 확인하세요. PRVC가 매 호흡 -3 cmH2O씩 압력을 자동 감량 중입니다.'
          : '즉시 PC above PEEP를 10~12 cmH2O 수준(Ppeak 14~18)으로 하향(Weaning)하여 VTe 4~6 mL/kg를 맞추세요.',
    });
  }

  if (alarms.includes('LOW_VTE_LEAK')) {
    const isDislodged = pathology.leakRatio > 0.4;
    hints.push({
      alarm: 'LOW_VTE_LEAK',
      label: vitals.vtePerKg < 2.0 ? '회로 분리 / 심한 누출 (< 2.0 mL/kg)' : 'LOW VTe / LEAK',
      cause:
        pathology.ettObstruction > 0.3
          ? `기도저항 증가(${Math.round(pathology.resistance)})로 흡기 시간(Ti) 내 폐포 충만이 제한되어 VTe(${vitals.vtePerKg.toFixed(1)} mL/kg)가 급감했습니다.`
          : isDislodged
            ? `ETT가 입술 밖으로 미끄러져 심한 누출(${Math.round(pathology.leakRatio * 100)}%)과 VTe·etCO2 급락이 발생했습니다.`
            : pathology.leakRatio > 0.2
              ? `ETT 주변 누출률(${Math.round(pathology.leakRatio * 100)}%)이 높아 호기 일회호흡량이 감소했습니다.`
              : ventMode === 'PRVC'
                ? `PRVC 압력 상승 단계이거나 목표 VT(${(settings.targetVtMl / pathology.weightKg).toFixed(1)} mL/kg) / 상한 압력 제한으로 환기량이 부족합니다.`
                : `구동압(PC above PEEP = ${settings.pcAbovePeep} cmH2O) 또는 폐순응도 저하로 환기량이 부족합니다.`,
      recommendation:
        pathology.ettObstruction > 0.3
          ? '[Suction Support]로 ETT 흡인을 시행해 폐쇄를 해소하고, 필요 시 Ti(0.25~0.35s)를 확보하세요.'
          : isDislodged
            ? '먼저 [병동 처치 → 튜브 위치·꼬임 확인]으로 이탈을 확인한 뒤 [튜브 재고정/재삽관]을 시행하세요.'
            : pathology.leakRatio > 0.2
              ? '[병동 처치 → 튜브 위치·꼬임 확인] 또는 [튜브 재고정/재삽관]으로 누출을 줄이세요.'
              : ventMode === 'PRVC'
                ? '목표 VT(4~6 mL/kg)와 Pmax 설정을 확인하고 호흡 주기마다 압력이 자동 상승하는지 관찰하세요.'
                : 'PC above PEEP를 단계적으로 올려 VTe 4~6 mL/kg를 확보하세요.',
    });
  }

  if (alarms.includes('LOW_SPO2') || alarms.includes('BRADYCARDIA')) {
    const isPneumo = pathology.pneumothoraxSide !== 'none';
    hints.push({
      alarm: alarms.includes('BRADYCARDIA') ? 'BRADYCARDIA' : 'LOW_SPO2',
      label:
        vitals.spo2 < 82 || vitals.hr < 90
          ? '중증 저산소증 / 서맥 (1순위 긴급)'
          : 'LOW SpO2 (82~88%)',
      cause: isPneumo
        ? `${pathology.pneumothoraxSide === 'right' ? '우측' : '좌측'} 긴장성 기흉으로 인한 폐 허탈 및 우-좌 단락(${Math.round(pathology.shuntFraction * 100)}%)이 저산소성 서맥을 유발하고 있습니다.`
        : `PEEP(${settings.peep} cmH2O) 부족으로 폐포 허탈·단락이 지속되거나 O₂ conc.(${Math.round(settings.fio2 * 100)}%)가 부족합니다.`,
      recommendation: isPneumo
        ? '즉시 [병동 처치 → 바늘/흉관 감압]을 시행한 후, 순응도 회복에 맞춰 호흡기 설정·O₂ conc.를 재조정하세요.'
        : ventMode === 'PRVC'
          ? 'PEEP을 6~7 cmH2O로 올려 폐포를 열고, SpO2 90~95%가 되도록 O₂ conc.·VT(4~6 mL/kg)를 조절하세요.'
          : 'PEEP을 6~7 cmH2O로 올려 폐포를 열고(Recruitment), SpO2 90~95%가 되도록 PC above PEEP·O₂ conc.를 조절하세요.',
    });
  }

  if (alarms.includes('ABNORMAL_ETCO2') && !alarms.includes('LOW_VTE_LEAK')) {
    hints.push({
      alarm: 'ABNORMAL_ETCO2',
      label: vitals.etco2 < 30 ? '저탄산혈증 / etCO2 저하 (< 30)' : '고탄산혈증 / etCO2 상승 (> 60)',
      cause:
        vitals.etco2 < 30
          ? `etCO2(${vitals.etco2.toFixed(0)} mmHg)가 낮습니다. 과환기 또는 ETT 누출을 의심하세요.`
          : `etCO2(${vitals.etco2.toFixed(0)} mmHg)가 상승했습니다. 폐포 환기량(VTe × RR) 부족 상태입니다.`,
      recommendation:
        vitals.etco2 < 30
          ? ventMode === 'PRVC'
            ? '누출 여부 확인 및 목표 VT(4~6 mL/kg) 또는 RR 감량을 고려하세요.'
            : '누출 여부 확인 및 과도한 PC above PEEP/RR 감량을 고려하세요.'
          : ventMode === 'PRVC'
            ? '기도 개통 확인 후 목표 VT(4~6 mL/kg) 또는 RR을 조정해 환기량을 확보하세요.'
            : '기도 개통 확인 후 PC above PEEP 또는 RR을 조정해 환기량을 확보하세요.',
    });
  }

  if (hints.length === 0 && (vitals.vtePerKg > 6.2 || vitals.vtePerKg < 4.0)) {
    hints.push({
      alarm: vitals.vtePerKg > 6.2 ? 'HIGH_VTE' : 'LOW_VTE_LEAK',
      label: vitals.vtePerKg > 6.2 ? '과환기 주의 (VTe > 6.2 mL/kg)' : '저환기 주의 (VTe < 4.0 mL/kg)',
      cause:
        vitals.vtePerKg > 6.2
          ? `현재 VTe가 ${vitals.vtePerKg.toFixed(1)} mL/kg로 폐 과팽창(Volutrauma) 위험이 있습니다.`
          : `현재 VTe가 ${vitals.vtePerKg.toFixed(1)} mL/kg로 목표치(4~6 mL/kg)보다 낮습니다.`,
      recommendation:
        vitals.vtePerKg > 6.2
          ? ventMode === 'PRVC'
            ? '목표 VT를 4.0~6.0 mL/kg로 맞추세요. PRVC가 자동으로 흡기압을 감량합니다.'
            : 'PC above PEEP를 1~2 cmH2O 낮추어 VTe 4~6 mL/kg 범위로 맞추세요.'
          : ventMode === 'PRVC'
            ? '목표 VT(5.0 mL/kg) 및 Pmax 설정을 확인하세요.'
            : 'PC above PEEP를 올려 VTe 4~6 mL/kg 범위로 맞추세요.',
    });
  }

  return hints;
}

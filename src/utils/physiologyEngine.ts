import {
  AlarmCauseHint,
  AlarmType,
  EvaluatedAlarms,
  HighPriorityAlarmKey,
  MediumPriorityAlarmKey,
  PathologyState,
  PhysiologyVitals,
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

/**
 * Computes real-time dynamic compliance: VTe / max(1, measuredPip - peep) (mL/cmH2O).
 */
export function computeDynamicCompliance(vte: number, measuredPip: number, peep: number): number {
  return vte / Math.max(1, measuredPip - peep);
}

/**
 * Computes target steady-state neonatal physiology from current ventilator
 * settings and lung pathology using time-cycled pressure-limited (PCV) mechanics.
 */
export function computeTargetVitals(
  settings: VentilatorSettings,
  pathology: PathologyState
): PhysiologyVitals {
  const { pip, peep, rr, ti, fio2 } = settings;
  const { weightKg, compliance, resistance, leakRatio, shuntFraction, ettObstruction } = pathology;

  const drivingPressure = Math.max(0, pip - peep);
  const tau = compliance * weightKg * 0.001 * resistance;
  const fillFactor = 1 - Math.exp(-ti / Math.max(0.03, tau));
  const vti = drivingPressure * (compliance * weightKg) * fillFactor;
  const vte = vti * (1 - leakRatio);
  const vtePerKg = vte / weightKg;

  const measuredPip = pip + ettObstruction * 17;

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
  };
}

/**
 * Advances physiology vitals toward target values with exponential convergence (lerp at dt * 0.6).
 * Frame delta dt is clamped to max 0.1s to prevent instability after tab switches.
 */
export function stepPhysiology(
  current: PhysiologyVitals,
  settings: VentilatorSettings,
  pathology: PathologyState,
  rawDt: number
): PhysiologyVitals {
  const dt = Math.min(Math.max(rawDt, 0), 0.1);
  const alpha = Math.min(1, dt * 0.6);
  const target = computeTargetVitals(settings, pathology);

  const measuredPip = lerp(current.measuredPip, target.measuredPip, alpha);
  const vte = lerp(current.vte, target.vte, alpha);
  const paco2 = lerp(current.paco2, target.paco2, alpha);
  const spo2 = lerp(current.spo2, target.spo2, alpha);

  return {
    measuredPip,
    vte,
    vtePerKg: lerp(current.vtePerKg, target.vtePerKg, alpha),
    map: lerp(current.map, target.map, alpha),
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
  };
}

/**
 * Evaluates IEC 60601-1-8 prioritized alarms from current physiology & pathology.
 */
export function evaluateDetailedAlarms(
  vitals: PhysiologyVitals,
  pathology: PathologyState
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
  vitals: PhysiologyVitals
): AlarmCauseHint[] {
  const hints: AlarmCauseHint[] = [];

  if (alarms.includes('HIGH_PIP')) {
    hints.push({
      alarm: 'HIGH_PIP',
      label: vitals.measuredPip > 32 ? 'HIGH PIP 긴급 (> 32 cmH2O)' : 'HIGH PIP 주의 (28~32 cmH2O)',
      cause:
        pathology.ettObstruction > 0.3
          ? `ETT 분비물 폐쇄(${Math.round(pathology.ettObstruction * 100)}%) 및 기도저항 증가(${Math.round(pathology.resistance)} cmH2O/L/s)로 최고 흡기압이 급상승했습니다.`
          : '설정 PIP가 높거나 폐순응도가 낮아 최고 흡기압이 상승했습니다.',
      recommendation:
        pathology.ettObstruction > 0.3
          ? '[튜브 위치·꼬임 확인] 후 즉시 [ETT 흡인]을 시행해 기도저항을 낮추세요.'
          : 'PIP를 28 cmH2O 미만으로 낮추고 VTe(4~6 mL/kg)를 확인하세요.',
    });
  }

  if (alarms.includes('HIGH_VTE')) {
    hints.push({
      alarm: 'HIGH_VTE',
      label: 'HIGH VTe · 용적손상 위험 (> 7.5 mL/kg)',
      cause: `폐순응도(${pathology.compliance.toFixed(2)}) 상승에 비해 설정 PIP(${settings.pip} cmH2O)가 높아 VTe가 ${vitals.vtePerKg.toFixed(1)} mL/kg까지 과팽창되고 있습니다.`,
      recommendation: '즉시 PIP를 14~18 cmH2O 수준으로 하향(Weaning)하여 VTe 4~6 mL/kg를 맞추세요.',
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
              : `구동압(PIP - PEEP = ${(settings.pip - settings.peep).toFixed(0)} cmH2O) 또는 폐순응도 저하로 환기량이 부족합니다.`,
      recommendation:
        pathology.ettObstruction > 0.3
          ? '[ETT 흡인]으로 폐쇄를 해소하고, 필요 시 Ti(0.25~0.35s)를 확보하세요.'
          : isDislodged
            ? '먼저 [튜브 위치·꼬임 확인]으로 이탈을 확인한 뒤 [재삽관/고정]을 시행하세요.'
            : pathology.leakRatio > 0.2
              ? '[튜브 위치·꼬임 확인] 또는 [재삽관/고정]으로 누출을 줄이세요.'
              : 'PIP를 단계적으로 올려 VTe 4~6 mL/kg를 확보하세요.',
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
        : `PEEP(${settings.peep} cmH2O) 부족으로 폐포 허탈·단락이 지속되거나 FiO2(${Math.round(settings.fio2 * 100)}%)가 부족합니다.`,
      recommendation: isPneumo
        ? '즉시 [바늘/흉관 감압]을 시행한 후, 순응도 회복에 맞춰 PIP·FiO2를 재조정하세요.'
        : 'PEEP을 6~7 cmH2O로 올려 폐포를 열고(Recruitment), SpO2 90~95%가 되도록 FiO2·PIP를 조절하세요.',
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
          ? '누출 여부 확인 및 과도한 PIP/RR 감량을 고려하세요.'
          : '기도 개통 확인 후 PIP 또는 RR을 조정해 환기량을 확보하세요.',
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
          ? 'PIP를 1~2 cmH2O 낮추어 VTe 4~6 mL/kg 범위로 맞추세요.'
          : 'PIP를 올려 VTe 4~6 mL/kg 범위로 맞추세요.',
    });
  }

  return hints;
}

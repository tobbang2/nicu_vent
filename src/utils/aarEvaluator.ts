import { getEffectiveSetPip } from './physiologyEngine';
import {
  AarChecklistItem,
  AarDomainScore,
  AarEvaluation,
  AarPenaltyItem,
  AarTimelineEntry,
  AlarmPriority,
  ClinicalActionType,
  PathologyState,
  PhysiologyVitals,
  ScenarioDefinition,
  SessionHistory,
  SessionSettingChange,
  SessionVitalSample,
  VentilationMode,
  VentilatorSettings,
} from '../types/ventilator';

const ACTION_LABELS: Record<ClinicalActionType, string> = {
  ett_suction: 'ETT 흡인 (Suction)',
  check_ett_tube: '튜브 위치·꼬임 확인',
  needle_decompression: '바늘/흉관 감압',
  reintubate: '재삽관 / 튜브 고정',
  sedation_sync: '진정/동조화 조절',
};

function scoreReactionSeconds(sec: number | null): number {
  if (sec === null) return 0;
  if (sec <= 15) return 30;
  if (sec <= 30) return 22;
  if (sec <= 45) return 14;
  return 5;
}

function getReactionBadge(sec: number): { label: string; status: 'good' | 'warn' | 'bad' } {
  const rounded = Math.round(sec);
  if (sec <= 15) return { label: `반응시간 ${rounded}초, 우수`, status: 'good' };
  if (sec <= 30) return { label: `반응시간 ${rounded}초, 양호`, status: 'good' };
  if (sec <= 45) return { label: `반응시간 ${rounded}초, 지연`, status: 'warn' };
  return { label: `반응시간 ${rounded}초, 매우 지연`, status: 'bad' };
}

function maxConsecutiveSeconds(
  samples: SessionVitalSample[],
  predicate: (s: SessionVitalSample) => boolean
): number {
  let maxRun = 0;
  let currentRun = 0;
  for (const sample of samples) {
    if (predicate(sample)) {
      currentRun += 1;
      if (currentRun > maxRun) maxRun = currentRun;
    } else {
      currentRun = 0;
    }
  }
  return maxRun;
}

/**
 * Coalesces rapid slider adjustments to the same parameter within 2 seconds
 * so the AAR timeline remains clean and readable.
 */
function coalesceSettingChanges(changes: SessionSettingChange[]): SessionSettingChange[] {
  const result: SessionSettingChange[] = [];
  for (const ch of changes) {
    const prev = result[result.length - 1];
    if (prev && prev.key === ch.key && ch.timestampSec - prev.timestampSec <= 2.0) {
      result[result.length - 1] = {
        ...ch,
        oldValue: prev.oldValue,
      };
    } else {
      result.push(ch);
    }
  }
  return result;
}

export function evaluateAarSession(params: {
  scenario: ScenarioDefinition;
  ventMode: VentilationMode;
  prvcAutoWeanedSurfactant?: boolean;
  settings: VentilatorSettings;
  pathology: PathologyState;
  vitals: PhysiologyVitals;
  performedActions: { action: ClinicalActionType; timestampSec: number }[];
  sessionHistory: SessionHistory;
  elapsedSec: number;
  finalPriority: AlarmPriority;
}): AarEvaluation {
  const {
    scenario,
    ventMode,
    prvcAutoWeanedSurfactant = false,
    settings,
    pathology,
    vitals,
    performedActions,
    sessionHistory,
    elapsedSec,
    finalPriority,
  } = params;
  const { targets } = scenario;
  const samples = sessionHistory.samples;
  const prvcSamples = samples.filter((s) => s.ventMode === 'PRVC');
  const usedPrvc = ventMode === 'PRVC' || prvcSamples.length > 0;

  // =========================================================================
  // 1. 위기 및 돌발 이벤트 대응 신속성 (30점)
  // =========================================================================
  const crisisReactionTimes: Array<number | null> = [];

  if (scenario.id === 'rds_initial') {
    // Initial RDS crisis: time to first meaningful recruitment/ventilation adjustment or SpO2 >= 90
    const firstVentAdjust = sessionHistory.settingChanges.find(
      (c) =>
        (c.key === 'peep' && c.newValue >= 6) ||
        (c.key === 'pcAbovePeep' && c.newValue >= 13) ||
        (c.key === 'targetVtMl' && c.newValue >= pathology.weightKg * 4.0) ||
        (c.key === 'fio2' && c.newValue >= 0.35)
    );
    const firstStableSample = samples.find((s) => s.spo2 >= 90);
    if (firstVentAdjust) {
      crisisReactionTimes.push(firstVentAdjust.timestampSec);
    } else if (firstStableSample) {
      crisisReactionTimes.push(firstStableSample.timestampSec);
    } else {
      crisisReactionTimes.push(null);
    }
  } else if (scenario.id === 'ett_obstruction') {
    const firstSuction = sessionHistory.actions.find((a) => a.action === 'ett_suction');
    crisisReactionTimes.push(firstSuction ? firstSuction.timestampSec : null);
  } else if (scenario.id === 'pneumothorax_leak') {
    const firstDecomp = sessionHistory.actions.find(
      (a) => a.action === 'needle_decompression' && a.wasAppropriate
    );
    crisisReactionTimes.push(firstDecomp ? firstDecomp.timestampSec : null);
  }

  for (const ev of sessionHistory.events) {
    if (ev.resolvedAtSec !== null) {
      crisisReactionTimes.push(Math.max(0, ev.resolvedAtSec - ev.triggeredAtSec));
    } else {
      crisisReactionTimes.push(null);
    }
  }

  const eventScores = crisisReactionTimes.map((t) => scoreReactionSeconds(t));
  const responsivenessScore =
    eventScores.length > 0
      ? Math.round(eventScores.reduce((acc, v) => acc + v, 0) / eventScores.length)
      : 0;

  const resolvedTimes = crisisReactionTimes.filter((t): t is number => t !== null);
  const avgReactionTimeSec =
    resolvedTimes.length > 0
      ? Number((resolvedTimes.reduce((a, b) => a + b, 0) / resolvedTimes.length).toFixed(1))
      : null;

  // =========================================================================
  // 2. 폐 보호 환기 전략(Lung-Protective Ventilation) 달성도 (30점)
  // =========================================================================
  const totalSamples = Math.max(1, samples.length);
  const safeSamples = samples.filter(
    (s) =>
      s.spo2 >= 90 &&
      s.spo2 <= 95 &&
      s.vtePerKg >= 4.0 &&
      s.vtePerKg <= 6.0 &&
      s.measuredPip < 28
  ).length;
  const safeRatio = safeSamples / totalSamples;
  const lungProtectionScore = Math.round(safeRatio * 30);
  const lungProtectiveRatioPct = Math.round(safeRatio * 100);

  // =========================================================================
  // 3. 임상 판단 정확도 및 위해 처치 감점 (25점 기본점수에서 감점)
  // =========================================================================
  let safetyScore = 25;
  const penalties: AarPenaltyItem[] = [];

  const baroDuration = maxConsecutiveSeconds(samples, (s) => s.measuredPip > 34);
  if (baroDuration >= 10) {
    safetyScore -= 8;
    penalties.push({
      id: 'barotrauma',
      title: '압력손상(Barotrauma) 위험 노출',
      points: -8,
      durationSec: baroDuration,
      rationale: `최고 흡기압(Measured PIP)이 34 cmH2O를 초과한 고압 상태가 ${baroDuration}초간 지속되었습니다. 기도 폐쇄·저항 상승 시 PIP를 올리기 전에 튜브 꼬임 확인 및 ETT 흡인을 우선 시행해야 합니다.`,
    });
  }

  const voluDuration = maxConsecutiveSeconds(samples, (s) => s.vtePerKg > 8.0);
  if (voluDuration >= 10) {
    safetyScore -= 8;
    penalties.push({
      id: 'volutrauma',
      title: '용적손상(Volutrauma) 위험 노출',
      points: -8,
      durationSec: voluDuration,
      rationale: `일회호흡량(VTe)이 8.0 mL/kg을 초과한 폐 과팽창 상태가 ${voluDuration}초간 지속되었습니다. 서팩턴트 효과 발현이나 기흉 감압 직후 순응도가 급상승할 때는 즉시 PIP를 감량(Weaning)해야 합니다.`,
    });
  }

  if (scenario.id === 'rds_initial') {
    const hyperoxiaDuration = maxConsecutiveSeconds(
      samples,
      (s) => s.fio2 > 0.4 && s.spo2 > 97
    );
    if (hyperoxiaDuration >= 15) {
      safetyScore -= 6;
      penalties.push({
        id: 'rop_hyperoxia',
        title: '미숙아 고산소혈증 (ROP/BPD 위험)',
        points: -6,
        durationSec: hyperoxiaDuration,
        rationale: `미숙아(GA 29주)에서 FiO2 > 40% 상태로 SpO2 98% 이상이 ${hyperoxiaDuration}초간 유지되었습니다. 미숙아 망막병증(ROP) 및 기관지폐이형성증(BPD) 예방을 위해 SpO2 90~95% 목표에 맞춰 FiO2를 적극 감량해야 합니다.`,
      });
    }
  }

  const unnecessaryInvasive = sessionHistory.actions.filter(
    (a) => (a.action === 'needle_decompression' || a.action === 'reintubate') && !a.wasAppropriate
  );
  if (unnecessaryInvasive.length > 0) {
    safetyScore -= 10;
    const names = Array.from(new Set(unnecessaryInvasive.map((a) => a.label))).join(', ');
    penalties.push({
      id: 'unnecessary_invasive',
      title: `불필요한 침습 처치 시행 (${names})`,
      points: -10,
      rationale:
        '기흉이 없는 환자에게 바늘/흉관 감압을 시행하거나, 명확한 튜브 이탈·누출 근거 없이 재삽관을 시행했습니다. 시진·청진 및 모니터 파형 근거를 확인한 뒤 침습 처치를 결정해야 합니다.',
    });
  }

  const unsafeSedationActions = sessionHistory.actions.filter(
    (a) => a.action === 'sedation_sync' && a.unsafeSedationContext
  );
  if (unsafeSedationActions.length > 0) {
    safetyScore -= 8;
    penalties.push({
      id: 'premature_sedation',
      title: '저산소증/기계적 폐쇄 미교정 상태에서의 진정제 투여',
      points: -8,
      rationale:
        'SpO2 < 85%의 중증 저산소증, 미감압 긴장성 기흉 또는 심한 ETT 폐쇄(>50%)가 해결되기 전에 진정제를 투여했습니다. 호흡기 파이팅(Asynchrony) 시에는 먼저 기도 개통·기흉 감압·산소화 등 근본 원인을 교정해야 합니다.',
    });
  }

  safetyScore = Math.max(0, safetyScore);

  // =========================================================================
  // 4. 모니터링 및 알람 해소 완결성 (15점)
  // =========================================================================
  const abgaCount = sessionHistory.abgaChecks.length;
  const abgaScore = abgaCount >= 1 ? 7 : 0;
  const alarmsCleared = finalPriority === 'none';
  const alarmClearScore = alarmsCleared ? 8 : 0;
  const monitoringScore = abgaScore + alarmClearScore;

  // =========================================================================
  // 종합 점수 및 등급 (S / A / B / C / F)
  // =========================================================================
  const finalScore = Math.max(
    0,
    Math.min(100, responsivenessScore + lungProtectionScore + safetyScore + monitoringScore)
  );
  const grade: AarEvaluation['grade'] =
    finalScore >= 90
      ? 'S'
      : finalScore >= 80
        ? 'A'
        : finalScore >= 70
          ? 'B'
          : finalScore >= 60
            ? 'C'
            : 'F';

  const domains: AarDomainScore[] = [
    {
      id: 'responsiveness',
      label: '위기·돌발 이벤트 대응 신속성',
      score: responsivenessScore,
      maxScore: 30,
      summary:
        avgReactionTimeSec !== null
          ? `평균 반응시간 ${avgReactionTimeSec}초 (${crisisReactionTimes.filter((t) => t !== null).length}/${crisisReactionTimes.length}건 교정)`
          : '핵심 교정 처치 미완료',
    },
    {
      id: 'lungProtection',
      label: '폐 보호 환기 전략 달성도',
      score: lungProtectionScore,
      maxScore: 30,
      summary: `전체 시간의 ${lungProtectiveRatioPct}% 안전 목표 구간 유지`,
    },
    {
      id: 'clinicalSafety',
      label: '임상 판단 정확도 및 안전성',
      score: safetyScore,
      maxScore: 25,
      summary:
        penalties.length === 0
          ? '위해 처치 및 고압·과팽창 손상 없음'
          : `${penalties.length}건의 감점 항목 발생`,
    },
    {
      id: 'monitoringAlarms',
      label: '모니터링 및 알람 해소 완결성',
      score: monitoringScore,
      maxScore: 15,
      summary: `ABGA 확인 ${abgaCount}회 (${abgaScore}/7점) · 종료 시 알람 ${alarmsCleared ? '완전 해소' : '미해소'} (${alarmClearScore}/8점)`,
    },
  ];

  // =========================================================================
  // 체크리스트 및 임상 피드백
  // =========================================================================
  const spo2Pass = vitals.spo2 >= targets.spo2Range[0] && vitals.spo2 <= targets.spo2Range[1];
  const vtePass =
    vitals.vtePerKg >= targets.vtePerKgRange[0] && vitals.vtePerKg <= targets.vtePerKgRange[1];
  const pipPass = vitals.measuredPip < targets.maxPip;

  const vitalChecklist: AarChecklistItem[] = [
    {
      label: '산소화 목표 (SpO2 90~95%)',
      passed: spo2Pass,
      actual: `${vitals.spo2.toFixed(1)}%`,
      target: `${targets.spo2Range[0]}~${targets.spo2Range[1]}%`,
    },
    {
      label: '폐보호 일회호흡량 (VTe 4~6 mL/kg)',
      passed: vtePass,
      actual: `${vitals.vtePerKg.toFixed(2)} mL/kg`,
      target: `${targets.vtePerKgRange[0].toFixed(1)}~${targets.vtePerKgRange[1].toFixed(1)} mL/kg`,
    },
    {
      label: '기도압 안전 범위 (Measured PIP < 28 cmH2O)',
      passed: pipPass,
      actual: `${vitals.measuredPip.toFixed(1)} cmH2O`,
      target: `< ${targets.maxPip} cmH2O`,
    },
  ];

  const actionChecklist: AarChecklistItem[] = [];
  const targetVtPerKg = settings.targetVtMl / Math.max(0.1, pathology.weightKg);
  const prvcSafeTargetRatio =
    prvcSamples.length > 0
      ? prvcSamples.filter((s) => s.targetVtMlPerKg >= 4.0 && s.targetVtMlPerKg <= 6.0).length /
        prvcSamples.length
      : targetVtPerKg >= 4.0 && targetVtPerKg <= 6.0
        ? 1
        : 0;
  const prvcVtAdequate =
    targetVtPerKg >= 4.0 && targetVtPerKg <= 6.0 && prvcSafeTargetRatio >= 0.6;

  if (usedPrvc) {
    actionChecklist.push({
      label: 'PRVC 목표 일회호흡량 설정 적정성 (VT 4.0~6.0 mL/kg)',
      passed: prvcVtAdequate,
      actual: `${settings.targetVtMl.toFixed(1)} mL (${targetVtPerKg.toFixed(1)} mL/kg)`,
      target: '4.0~6.0 mL/kg',
    });
  }

  if (scenario.id === 'rds_initial') {
    const hadSurfactantEvent = sessionHistory.events.some((e) => e.id === 'surfactant_surge');
    const resolvedSurfactant = sessionHistory.events.some(
      (e) => e.id === 'surfactant_surge' && e.resolvedAtSec !== null
    );
    actionChecklist.push({
      label: '초기 폐포 재개방 (PEEP 6~7 cmH2O 확보)',
      passed: settings.peep >= 6 && settings.peep <= 8,
      actual: `${settings.peep} cmH2O`,
      target: '6~7 cmH2O',
    });
    if (hadSurfactantEvent) {
      if (prvcAutoWeanedSurfactant || (ventMode === 'PRVC' && resolvedSurfactant)) {
        actionChecklist.push({
          label: '서팩턴트 효과 후 PRVC 자동 압력 감량(Auto-weaning)',
          passed: resolvedSurfactant && vitals.vtePerKg <= 6.5,
          actual: `Reg PIP ${vitals.regulatedPip.toFixed(1)} cmH2O · VTe ${vitals.vtePerKg.toFixed(1)} mL/kg`,
          target: '자동 감량으로 VTe 4.0~6.0 mL/kg 유지',
        });
      } else {
        const effectiveSetPip = getEffectiveSetPip(settings, ventMode, vitals.regulatedPip);
        actionChecklist.push({
          label: '서팩턴트 효과 후 PC above PEEP 하향(Weaning)',
          passed: resolvedSurfactant && vitals.vtePerKg <= 6.5,
          actual: `ΔP ${settings.pcAbovePeep} (Ppeak ${effectiveSetPip.toFixed(1)}) · VTe ${vitals.vtePerKg.toFixed(1)} mL/kg`,
          target: 'VTe 4.0~6.0 mL/kg 유지',
        });
      }
    }
  } else if (scenario.id === 'ett_obstruction') {
    const suctions = performedActions.filter((a) => a.action === 'ett_suction');
    const tubeCheck = performedActions.find((a) => a.action === 'check_ett_tube');
    const reocclusionEv = sessionHistory.events.find((e) => e.id === 'mucus_reocclusion');
    actionChecklist.push({
      label: `필수 처치: ${ACTION_LABELS.check_ett_tube}`,
      passed: Boolean(tubeCheck),
      actual: tubeCheck ? `${tubeCheck.timestampSec.toFixed(1)}초 수행` : '미수행',
      target: '기도 꼬임·위치 감별',
    });
    actionChecklist.push({
      label: `초기 처치: ${ACTION_LABELS.ett_suction}`,
      passed: suctions.length >= 1,
      actual: suctions[0] ? `${suctions[0].timestampSec.toFixed(1)}초 수행` : '미수행',
      target: '신속한 분비물 제거',
    });
    if (reocclusionEv) {
      actionChecklist.push({
        label: '돌발 점액전 재폐쇄 재흡인',
        passed: reocclusionEv.resolvedAtSec !== null,
        actual:
          reocclusionEv.resolvedAtSec !== null
            ? `${(reocclusionEv.resolvedAtSec - reocclusionEv.triggeredAtSec).toFixed(1)}초 만에 해결`
            : '미해결',
        target: '재폐쇄 발생 시 즉시 재흡인',
      });
    }
  } else if (scenario.id === 'pneumothorax_leak') {
    const decomp = performedActions.find((a) => a.action === 'needle_decompression');
    const dislodgementEv = sessionHistory.events.find((e) => e.id === 'ett_dislodgement');
    actionChecklist.push({
      label: `응급 처치: ${ACTION_LABELS.needle_decompression}`,
      passed: Boolean(decomp),
      actual: decomp ? `${decomp.timestampSec.toFixed(1)}초 수행` : '미수행',
      target: '긴장성 기흉 즉시 감압',
    });
    if (dislodgementEv) {
      const checkAfter = performedActions.find(
        (a) => a.action === 'check_ett_tube' && a.timestampSec >= dislodgementEv.triggeredAtSec
      );
      const reintubateAfter = performedActions.find(
        (a) => a.action === 'reintubate' && a.timestampSec >= dislodgementEv.triggeredAtSec
      );
      actionChecklist.push({
        label: '돌발 ETT 이탈: 튜브 확인 및 재삽관/고정',
        passed: Boolean(checkAfter && reintubateAfter),
        actual:
          reintubateAfter && checkAfter
            ? `${(reintubateAfter.timestampSec - dislodgementEv.triggeredAtSec).toFixed(1)}초 만에 교정`
            : reintubateAfter
              ? '재삽관만 시행 (위치확인 생략)'
              : '미해결',
        target: '튜브 위치 확인 후 재삽관/고정',
      });
    }
  }

  // =========================================================================
  // 시계열 임상 대응 타임라인 구성
  // =========================================================================
  const timeline: AarTimelineEntry[] = [
    {
      id: 'start',
      timestampSec: 0,
      kind: 'start',
      title: '시뮬레이션 시작',
      detail: `${scenario.name} (${scenario.gestationalAge})`,
      status: 'info',
    },
  ];

  for (const ev of sessionHistory.events) {
    timeline.push({
      id: `ev-${ev.id}`,
      timestampSec: ev.triggeredAtSec,
      kind: 'event',
      title: `돌발 이벤트: ${ev.title}`,
      detail: ev.description,
      badge: ev.resolvedAtSec !== null ? '교정 완료' : '미교정',
      status: ev.resolvedAtSec !== null ? 'warn' : 'bad',
    });
  }

  for (const act of sessionHistory.actions) {
    let badge = act.wasAppropriate ? '적절' : '불필요 처치';
    let status: AarTimelineEntry['status'] = act.wasAppropriate ? 'good' : 'bad';
    if (act.reactionTimeSec !== undefined) {
      const rb = getReactionBadge(act.reactionTimeSec);
      badge = rb.label;
      status = rb.status;
    }
    timeline.push({
      id: act.id,
      timestampSec: act.timestampSec,
      kind: 'action',
      title: `${act.label} 시행`,
      detail: act.clinicalComment,
      badge,
      status,
    });
  }

  for (const ch of coalesceSettingChanges(sessionHistory.settingChanges)) {
    timeline.push({
      id: `set-${ch.timestampSec}-${ch.key}`,
      timestampSec: ch.timestampSec,
      kind: 'setting',
      title: `호흡기 설정 조정: ${ch.label}`,
      detail: `이전 값 ${ch.key === 'fio2' ? `${Math.round(ch.oldValue * 100)}%` : ch.oldValue} → ${ch.label}`,
      status: 'info',
    });
  }

  for (const abga of sessionHistory.abgaChecks) {
    timeline.push({
      id: `abga-${abga.timestampSec}`,
      timestampSec: abga.timestampSec,
      kind: 'abga',
      title: 'ABGA 채혈 및 산-염기 확인',
      detail: `pH ${abga.ph.toFixed(2)} · PaCO2 ${abga.paco2.toFixed(1)} mmHg · PaO2 ${abga.pao2.toFixed(1)} mmHg`,
      badge: '검증 완료',
      status: 'good',
    });
  }

  for (const xray of sessionHistory.xrayChecks) {
    timeline.push({
      id: `xray-${xray.timestampSec}`,
      timestampSec: xray.timestampSec,
      kind: 'xray',
      title: '흉부 X-ray (Chest AP) 촬영',
      detail: `ETT 위치: ${xray.ettPosition} · 기흉: ${xray.pneumothoraxSide} · 순응도: ${xray.compliance.toFixed(2)}`,
      badge: '영상 판독',
      status: 'info',
    });
  }

  timeline.push({
    id: 'end',
    timestampSec: elapsedSec,
    kind: 'end',
    title: '처치 종료 및 최종 평가',
    detail: `SpO2 ${vitals.spo2.toFixed(1)}% · VTe ${vitals.vtePerKg.toFixed(1)} mL/kg · PIP ${vitals.measuredPip.toFixed(1)} cmH2O`,
    badge: alarmsCleared ? '안정화' : '알람 활성',
    status: alarmsCleared ? 'good' : 'warn',
  });

  timeline.sort((a, b) => a.timestampSec - b.timestampSec);

  const clinicalFeedback: string[] = [scenario.clinicalRationale];

  if (usedPrvc) {
    if (prvcVtAdequate) {
      clinicalFeedback.push(
        `PRVC 모드에서 목표 일회호흡량(VT)을 ${settings.targetVtMl.toFixed(1)} mL (${targetVtPerKg.toFixed(1)} mL/kg)로 신생아 폐보호 범위(4.0~6.0 mL/kg)에 맞춰 적절히 유지했습니다.`
      );
    } else {
      clinicalFeedback.push(
        `PRVC 모드 운용 중 목표 VT(${targetVtPerKg.toFixed(1)} mL/kg)가 적정 폐보호 기준(4.0~6.0 mL/kg)을 벗어난 구간이 있었습니다. 환아 체중에 맞는 4.0~6.0 mL/kg 목표 설정이 중요합니다.`
      );
    }
    if (prvcAutoWeanedSurfactant) {
      clinicalFeedback.push(
        '서팩턴트 효과로 폐순응도가 상승한 직후 PRVC의 자동 압력 감량(Auto-weaning)이 성공적으로 작동하여, 흡기압을 호흡마다 단계적으로 낮추며 용적손상(Volutrauma)을 효과적으로 예방했습니다.'
      );
    }
  }

  if (!spo2Pass) {
    clinicalFeedback.push(
      vitals.spo2 > 95
        ? `최종 SpO2가 ${vitals.spo2.toFixed(1)}%로 높습니다. 미숙아 망막병증(ROP) 및 산소 독성 예방을 위해 FiO2를 90~95% 목표치로 감량하세요.`
        : `최종 SpO2가 ${vitals.spo2.toFixed(1)}%로 저산소 상태입니다. PEEP/MAP 확보, 원인 병변 처치 및 FiO2 조정이 추가로 필요합니다.`
    );
  }
  if (!vtePass) {
    clinicalFeedback.push(
      ventMode === 'PRVC'
        ? `최종 VTe가 ${vitals.vtePerKg.toFixed(2)} mL/kg입니다. PRVC 목표 VT(4~6 mL/kg), Pmax 상한 압력 제한 및 기도저항/누출 상태를 점검하세요.`
        : `최종 VTe가 ${vitals.vtePerKg.toFixed(2)} mL/kg입니다. 신생아 폐보호 환기 기준(4~6 mL/kg)에 맞춰 PC above PEEP 또는 기도저항/누출을 교정하세요.`
    );
  }
  if (!pipPass || pathology.ettObstruction > 0.25) {
    clinicalFeedback.push(
      '최고 흡기압(Measured PIP)이 높거나 기도 폐쇄가 남아 있습니다. ETT 흡인 및 튜브 꼬임 확인이 우선되어야 합니다.'
    );
  }
  if (abgaCount === 0) {
    clinicalFeedback.push(
      '시뮬레이션 중 ABGA 채혈 확인이 시행되지 않았습니다. 환기 설정 변경 후에는 혈액가스(pH, PaCO2, PaO2)를 반드시 검증하세요.'
    );
  }

  return {
    score: finalScore,
    grade,
    elapsedSec,
    domains,
    avgReactionTimeSec,
    lungProtectiveRatioPct,
    penalties,
    timeline,
    vitalChecklist,
    actionChecklist,
    clinicalFeedback,
  };
}

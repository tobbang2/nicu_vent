import { ScenarioDefinition, ScenarioId } from '../types/ventilator';

export const SCENARIOS: Record<ScenarioId, ScenarioDefinition> = {
  rds_initial: {
    id: 'rds_initial',
    name: '시나리오 1: RDS 초기 (29주 1.3kg)',
    shortLabel: 'RDS 초기 (29주/1.3kg)',
    gestationalAge: 'GA 29+2 wks · BW 1.30 kg',
    clinicalSummary:
      '출생 직후 신생아 호흡곤란증후군(RDS) 환아. 초기 PEEP 4 / PC above PEEP 11 (Ppeak 15) / O₂ conc. 30% 설정으로 폐포 허탈이 진행되며 저산소증(SpO2 저하)과 저환기(PaCO2 상승)가 동반됨.',
    initialSettings: {
      pcAbovePeep: 11,
      peep: 4,
      rr: 26,
      ti: 0.3,
      fio2: 0.3,
      targetVtMl: 6.5,
      upperPressureLimit: 35,
    },
    initialPathology: {
      weightKg: 1.3,
      compliance: 0.55,
      resistance: 75,
      leakRatio: 0.18,
      shuntFraction: 0.36,
      ettObstruction: 0.0,
      pneumothoraxSide: 'none',
      ettPosition: 'optimal',
      sedationLevel: 0.3,
      retractionSeverity: 0.65,
    },
    targets: {
      spo2Range: [90, 95],
      vtePerKgRange: [4.0, 6.0],
      maxPip: 28,
      expectedPeepRange: [6, 7],
      expectedPcAbovePeepRange: [14, 15],
      expectedPipRange: [20, 22],
      requiredActions: [],
    },
    suddenEvent: {
      id: 'surfactant_surge',
      title: '서팩턴트 효과 발현: 폐순응도 급상승',
      triggerDescription: '경과 45초(또는 SpO2 >= 90% 안정화 후 15초) 시점 폐순응도 0.55 → 1.15 급상승',
      seeModeCause:
        '폐포 계면활성제(서팩턴트) 효과로 폐순응도가 0.55에서 1.15로 급격히 호전되면서 기존 PC above PEEP 설정으로 인해 VTe가 7.5 mL/kg를 초과했습니다.',
      seeModeRecommendation:
        '용적손상(Volutrauma) 방지를 위해 즉시 PC above PEEP를 하향(Weaning, 목표 VTe 4.0~6.0 mL/kg)하고 SpO2 90~95%에 맞춰 O₂ conc.(FiO2)를 감량하세요.',
    },
    clinicalRationale:
      'RDS 초기에는 PEEP 6~7 cmH2O, PC above PEEP 14~15 cmH2O(Ppeak 20~22)로 폐포를 재개방하고 VTe 4~6 mL/kg를 확보해야 합니다. 이후 서팩턴트 효과가 발현되어 폐순응도가 급상승하면 즉시 PC above PEEP를 감량(Weaning)하여 용적손상(Volutrauma)을 막고, SpO2 90~95% 목표에 맞춰 O₂ conc.(FiO2)를 낮춰 미숙아 망막병증(ROP)을 예방해야 합니다.',
  },
  ett_obstruction: {
    id: 'ett_obstruction',
    name: '시나리오 2: ETT 폐쇄·꼬임 (34주 2.1kg)',
    shortLabel: 'ETT 폐쇄·꼬임 (34주/2.1kg)',
    gestationalAge: 'GA 34+0 wks · BW 2.10 kg',
    clinicalSummary:
      '인공호흡기 유지 중 점액 분비물 및 튜브 꼬임으로 기도저항이 급증(330 cmH2O/L/s)함. HIGH PIP 알람(>32 cmH2O)과 VTe 급감(<2 mL/kg)이 발생함.',
    initialSettings: {
      pcAbovePeep: 12,
      peep: 6,
      rr: 42,
      ti: 0.2,
      fio2: 0.4,
      targetVtMl: 10.5,
      upperPressureLimit: 35,
    },
    initialPathology: {
      weightKg: 2.1,
      compliance: 0.45,
      resistance: 330,
      leakRatio: 0.22,
      shuntFraction: 0.24,
      ettObstruction: 0.85,
      pneumothoraxSide: 'none',
      ettPosition: 'optimal',
      sedationLevel: 0.3,
      retractionSeverity: 0.6,
    },
    targets: {
      spo2Range: [90, 95],
      vtePerKgRange: [4.0, 6.0],
      maxPip: 28,
      requiredActions: ['check_ett_tube', 'ett_suction'],
    },
    suddenEvent: {
      id: 'mucus_reocclusion',
      title: '점액전(Mucus Plug) 급성 폐쇄',
      triggerDescription: '초기 처치 후 40초 경과 시점 끈적한 분비물 이동으로 ETT 내강 재폐쇄(0.90)',
      seeModeCause:
        '하부 기도의 끈적한 점액 분비물이 ETT 내부로 이동하면서 기도 폐쇄율(90%)과 기도저항이 다시 급상승해 HIGH PIP 경보가 울렸습니다.',
      seeModeRecommendation:
        'PC above PEEP를 올리지 말고 즉시 [Suction Support]로 ETT 카테터 흡인을 재시행하여 점액전을 제거하세요.',
    },
    clinicalRationale:
      '압력제한 환기(PC)에서 기도저항 상승과 ETT 폐쇄가 발생하면, PC above PEEP를 무리하게 올리기 전에 [병동 처치 → 튜브 위치·꼬임 확인]과 [Suction Support](전산소화-흡인-후산소화)로 분비물을 제거해야 합니다. 초기 호전 후에도 잔여 분비물 이동으로 재폐쇄가 흔하므로 파형·Ppeak를 지속 감시해 신속히 재흡인해야 합니다.',
  },
  pneumothorax_leak: {
    id: 'pneumothorax_leak',
    name: '시나리오 3: 우측 긴장성 기흉 (38주 3.1kg)',
    shortLabel: '우측 기흉 (38주/3.1kg)',
    gestationalAge: 'GA 38+4 wks · BW 3.10 kg',
    clinicalSummary:
      '갑작스러운 우측 긴장성 기흉 발생. 폐순응도 급감(0.45)과 단락률 급증(0.48)으로 SpO2가 76%대까지 떨어지며 신생아 저산소성 서맥이 진행 중임.',
    initialSettings: {
      pcAbovePeep: 13,
      peep: 4,
      rr: 32,
      ti: 0.35,
      fio2: 0.31,
      targetVtMl: 15.5,
      upperPressureLimit: 35,
    },
    initialPathology: {
      weightKg: 3.1,
      compliance: 0.45,
      resistance: 85,
      leakRatio: 0.15,
      shuntFraction: 0.48,
      ettObstruction: 0.05,
      pneumothoraxSide: 'right',
      ettPosition: 'optimal',
      sedationLevel: 0.3,
      retractionSeverity: 0.85,
    },
    targets: {
      spo2Range: [90, 95],
      vtePerKgRange: [4.0, 6.0],
      maxPip: 28,
      requiredActions: ['needle_decompression', 'check_ett_tube', 'reintubate'],
    },
    suddenEvent: {
      id: 'ett_dislodgement',
      title: 'ETT 고정 테이프 이완 및 튜브 미끄러짐',
      triggerDescription: '바늘 감압 완료 20초 후 환아 움직임으로 ETT 이탈 및 Leak 55% 급증',
      seeModeCause:
        '바늘 감압 후 환아의 움직임으로 입술 고정 테이프가 풀리며 ETT가 밖으로 미끄러져 심한 누출(55%)과 VTe·etCO2 급락이 발생했습니다.',
      seeModeRecommendation:
        '먼저 [병동 처치 → 튜브 위치·꼬임 확인]으로 이탈을 확인한 뒤 즉시 [튜브 재고정/재삽관]을 시행하여 튜브 깊이를 재고정하세요.',
    },
    clinicalRationale:
      '긴장성 기흉에서는 즉각적인 [병동 처치 → 바늘/흉관 감압]이 최우선 응급 처치입니다. 감압 후 순응도가 회복되면 과팽창을 막기 위해 PC above PEEP·O₂ conc.를 조정해야 하며, 환아 움직임으로 인한 ETT 미끄러짐·누출 발생 시 [튜브 위치·꼬임 확인] 후 [튜브 재고정/재삽관]으로 기도를 재확보해야 합니다.',
  },
};

export const SCENARIO_LIST: ScenarioDefinition[] = [
  SCENARIOS.rds_initial,
  SCENARIOS.ett_obstruction,
  SCENARIOS.pneumothorax_leak,
];

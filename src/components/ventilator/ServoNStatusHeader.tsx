import { AlertTriangle, Baby, BellOff, BellRing, CheckCircle2, ChevronDown } from 'lucide-react';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { AlarmType } from '../../types/ventilator';

const ALARM_LABELS: Record<AlarmType, string> = {
  HIGH_PIP: 'HIGH Ppeak',
  HIGH_VTE: 'HIGH VTe',
  LOW_VTE_LEAK: 'LOW VTe / LEAK',
  LOW_SPO2: 'LOW SpO₂',
  BRADYCARDIA: 'BRADYCARDIA',
  ABNORMAL_ETCO2: 'etCO₂ 이상',
  PRVC_PRESSURE_LIMITED: 'PRVC: Pressure Limited (VT target not achieved)',
};

export function ServoNStatusHeader() {
  const ventMode = useVentilatorStore((s) => s.ventMode);
  const activeAlarms = useVentilatorStore((s) => s.activeAlarms);
  const alarmPriorities = useVentilatorStore((s) => s.alarmPriorities);
  const alarmPriority = useVentilatorStore((s) => s.alarmPriority);
  const audioPauseRemainingSec = useVentilatorStore((s) => s.audioPauseRemainingSec);
  const suctionPhase = useVentilatorStore((s) => s.suctionPhase);
  const instantApplyMode = useVentilatorStore((s) => s.instantApplyMode);

  const openModeSelector = useVentilatorStore((s) => s.openModeSelector);
  const toggleAudioPause = useVentilatorStore((s) => s.toggleAudioPause);
  const setInstantApplyMode = useVentilatorStore((s) => s.setInstantApplyMode);

  const isAudioPaused = audioPauseRemainingSec > 0;
  const pauseSecsDisplay = Math.ceil(audioPauseRemainingSec);
  const isSuctionSuppressed = suctionPhase === 'suction';

  const topAlarmText =
    activeAlarms.length > 0
      ? activeAlarms.map((a) => ALARM_LABELS[a]).join(' · ')
      : null;

  const hasHigh = activeAlarms.some((a) => alarmPriorities[a] === 'high') || alarmPriority === 'high';

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#111722] px-3 py-1.5">
      {/* Left: [Neonate | Invasive] Teal Capsule + PC Mode + Instant Apply Checkbox */}
      <div className="flex items-center gap-3">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/50 bg-teal-600/25 px-3 py-1 text-xs font-bold tracking-wide text-teal-200">
          <Baby className="h-3.5 w-3.5 text-teal-300" />
          <span>Neonate</span>
          <span className="text-teal-400/70">|</span>
          <span className="text-teal-100">Invasive</span>
        </div>

        <button
          type="button"
          onClick={openModeSelector}
          className={`group inline-flex items-center gap-2 rounded-lg border px-2.5 py-0.5 text-left transition ${
            ventMode === 'PRVC'
              ? 'border-cyan-400/60 bg-cyan-950/45 hover:border-cyan-300 hover:bg-cyan-900/50'
              : 'border-slate-700/90 bg-slate-900/75 hover:border-sky-400/70 hover:bg-slate-800/90'
          }`}
          title="클릭하여 환기 모드 변경 (PC / PRVC)"
        >
          <span
            className={`text-xl font-black tracking-tight ${
              ventMode === 'PRVC' ? 'text-cyan-300' : 'text-white'
            }`}
          >
            {ventMode}
          </span>
          <span className="hidden text-[11px] font-medium text-slate-300 sm:inline">
            {ventMode === 'PRVC' ? 'Pressure Regulated Volume Control' : 'Pressure Control'}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-slate-400 transition group-hover:text-sky-300" />
        </button>

        <label
          className="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-700/80 bg-slate-900/70 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-slate-600"
          title="체크 시 로터리 다이얼 확정 없이 즉시 설정 적용 (강사 시연용)"
        >
          <input
            type="checkbox"
            checked={instantApplyMode}
            onChange={(e) => setInstantApplyMode(e.target.checked)}
            className="h-3 w-3 accent-sky-500"
          />
          <span>즉시적용 모드</span>
        </label>
      </div>

      {/* Right: Active Alarm Banner + [Audio Pause 120s] */}
      <div className="flex items-center gap-2">
        {isSuctionSuppressed ? (
          <div className="inline-flex items-center gap-1.5 rounded border border-amber-400/70 bg-amber-950/75 px-3 py-1 text-xs font-bold text-amber-200">
            <BellOff className="h-3.5 w-3.5 text-amber-300" />
            <span>SUCTION SUPPORT — 회로 개방 (알람 일시 억제)</span>
          </div>
        ) : topAlarmText ? (
          <div
            className={`inline-flex items-center gap-1.5 rounded border px-3 py-1 text-xs font-bold tracking-wide ${
              hasHigh
                ? 'animate-pulse border-red-300 bg-red-600 text-white shadow-[0_0_14px_rgba(239,68,68,0.6)]'
                : 'animate-pulse border-amber-300 bg-amber-400 text-slate-950 shadow-[0_0_10px_rgba(251,191,36,0.4)]'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-[440px] truncate">{topAlarmText}</span>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 rounded border border-slate-700/70 bg-slate-900/70 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>알람 없음 · 정상 환기</span>
          </div>
        )}

        <button
          type="button"
          onClick={toggleAudioPause}
          className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-bold transition ${
            isAudioPaused
              ? 'border-amber-400/80 bg-amber-950/80 text-amber-200 hover:bg-amber-900/70'
              : 'border-slate-600 bg-slate-800/90 text-slate-200 hover:bg-slate-700'
          }`}
          title={
            isAudioPaused
              ? '알람 음소거 중 (클릭 시 해제, 신규 1순위 알람 시 자동 해제)'
              : '알람 소리 120초 일시정지'
          }
        >
          {isAudioPaused ? (
            <>
              <BellOff className="h-3.5 w-3.5 text-amber-300" />
              <span className="font-mono">Audio Pause {pauseSecsDisplay}s</span>
            </>
          ) : (
            <>
              <BellRing className="h-3.5 w-3.5 text-slate-300" />
              <span>Audio Pause 120s</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

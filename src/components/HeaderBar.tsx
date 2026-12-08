import {
  Activity,
  AlertTriangle,
  BellOff,
  BellRing,
  ClipboardCheck,
  Droplets,
  Eye,
  EyeOff,
  FileScan,
  HeartPulse,
  RotateCcw,
} from 'lucide-react';
import { SCENARIO_LIST } from '../data/scenarios';
import { useVentilatorStore } from '../store/useVentilatorStore';
import { AlarmType, ScenarioId } from '../types/ventilator';
import { PerformanceBadge } from './common/PerformanceBadge';

const ALARM_BADGES: { type: AlarmType; label: string }[] = [
  { type: 'HIGH_PIP', label: 'HIGH PIP' },
  { type: 'HIGH_VTE', label: 'HIGH VTe' },
  { type: 'LOW_VTE_LEAK', label: 'LOW VTe / LEAK' },
  { type: 'LOW_SPO2', label: 'LOW SpO2' },
  { type: 'BRADYCARDIA', label: 'BRADYCARDIA' },
  { type: 'ABNORMAL_ETCO2', label: 'etCO2' },
];

function formatTimer(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function HeaderBar() {
  const scenarioId = useVentilatorStore((s) => s.scenarioId);
  const learningMode = useVentilatorStore((s) => s.learningMode);
  const elapsedSec = useVentilatorStore((s) => s.elapsedSec);
  const activeAlarms = useVentilatorStore((s) => s.activeAlarms);
  const alarmPriorities = useVentilatorStore((s) => s.alarmPriorities);
  const pulseToneEnabled = useVentilatorStore((s) => s.pulseToneEnabled);
  const audioPauseRemainingSec = useVentilatorStore((s) => s.audioPauseRemainingSec);

  const selectScenario = useVentilatorStore((s) => s.selectScenario);
  const resetScenario = useVentilatorStore((s) => s.resetScenario);
  const setLearningMode = useVentilatorStore((s) => s.setLearningMode);
  const togglePulseTone = useVentilatorStore((s) => s.togglePulseTone);
  const toggleAudioPause = useVentilatorStore((s) => s.toggleAudioPause);
  const openAbgaModal = useVentilatorStore((s) => s.openAbgaModal);
  const openXrayModal = useVentilatorStore((s) => s.openXrayModal);
  const finishAndEvaluateAar = useVentilatorStore((s) => s.finishAndEvaluateAar);

  const isAudioPaused = audioPauseRemainingSec > 0;
  const pauseSecsDisplay = Math.ceil(audioPauseRemainingSec);

  return (
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/95 px-3 py-2 text-xs">
      {/* Left: Brand & Scenario Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 rounded-md border border-cyan-500/30 bg-cyan-950/40 px-2.5 py-1">
          <Activity className="h-4 w-4 text-cyan-400" />
          <div className="leading-tight">
            <div className="font-bold tracking-wide text-cyan-300">GETINGE SERVO-N</div>
            <div className="text-[10px] text-slate-400">NICU Ventilator Sim</div>
          </div>
        </div>

        <select
          aria-label="임상 시나리오 선택"
          value={scenarioId}
          onChange={(e) => selectScenario(e.target.value as ScenarioId)}
          className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-100 outline-none focus:border-cyan-500"
        >
          {SCENARIO_LIST.map((sc) => (
            <option key={sc.id} value={sc.id}>
              {sc.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={resetScenario}
          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
          title="현재 시나리오 초기화"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          리셋
        </button>

        <div className="rounded-md border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-200">
          {formatTimer(elapsedSec)}
        </div>
      </div>

      {/* Center: IEC 60601-1-8 Visual Alarm Banners + Pulse Tone & Audio Pause 120s */}
      <div className="flex flex-wrap items-center gap-1.5">
        {ALARM_BADGES.map(({ type, label }) => {
          const isActive = activeAlarms.includes(type);
          const priority = alarmPriorities[type];
          const isCritical = priority === 'high';
          return (
            <span
              key={type}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-bold tracking-wide transition ${
                isActive
                  ? isCritical
                    ? 'animate-pulse border border-red-400/80 bg-red-600/90 text-white shadow-[0_0_10px_rgba(239,68,68,0.55)]'
                    : 'animate-pulse border border-amber-400/80 bg-amber-400/95 text-slate-950 shadow-[0_0_8px_rgba(251,191,36,0.35)]'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-600'
              }`}
            >
              {isActive && <AlertTriangle className="h-3 w-3" />}
              {label}
            </span>
          );
        })}

        {/* SpO2 Pulse Oximeter Tone Toggle */}
        <button
          type="button"
          onClick={togglePulseTone}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 font-semibold transition ${
            pulseToneEnabled
              ? 'border-sky-500/60 bg-sky-950/60 text-sky-300 hover:bg-sky-900/60'
              : 'border-slate-700 bg-slate-900 text-slate-400 hover:bg-slate-800'
          }`}
          title="SpO2 연동 심박 펄스 옥시미터 비프음 켜기/끄기"
        >
          <HeartPulse className={`h-3.5 w-3.5 ${pulseToneEnabled ? 'text-sky-400' : 'text-slate-500'}`} />
          <span>{pulseToneEnabled ? '심박음 ON' : '심박음 OFF'}</span>
        </button>

        {/* IEC 120s Alarm Audio Pause */}
        <button
          type="button"
          onClick={toggleAudioPause}
          className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-semibold transition ${
            isAudioPaused
              ? 'border-amber-500/70 bg-amber-950/70 text-amber-300 hover:bg-amber-900/60'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
          }`}
          title={
            isAudioPaused
              ? '1·2순위 알람 음소거 중 (클릭 시 해제, 신규 1순위 알람 시 자동 해제)'
              : '1·2순위 알람 소리 120초 일시정지 (시각 알람 배너 유지)'
          }
        >
          {isAudioPaused ? (
            <>
              <BellOff className="h-3.5 w-3.5 text-amber-400" />
              <span className="font-mono">일시정지 {pauseSecsDisplay}s</span>
            </>
          ) : (
            <>
              <BellRing className="h-3.5 w-3.5" />
              <span>알람 일시정지 120s</span>
            </>
          )}
        </button>
      </div>

      {/* Right: SEE/HIDE Toggle, ABGA & AAR */}
      <div className="flex items-center gap-2">
        <div
          className="inline-flex rounded-md border border-slate-700 bg-slate-900 p-0.5"
          role="group"
          aria-label="학습 모드 전환"
        >
          <button
            type="button"
            onClick={() => setLearningMode('SEE')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold transition ${
              learningMode === 'SEE'
                ? 'bg-cyan-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Eye className="h-3 w-3" />
            SEE
          </button>
          <button
            type="button"
            onClick={() => setLearningMode('HIDE')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold transition ${
              learningMode === 'HIDE'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <EyeOff className="h-3 w-3" />
            HIDE
          </button>
        </div>

        <button
          type="button"
          onClick={openAbgaModal}
          className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 font-semibold text-rose-200 transition hover:bg-rose-900/60"
        >
          <Droplets className="h-3.5 w-3.5 text-rose-400" />
          ABGA 채혈 확인
        </button>

        <button
          type="button"
          onClick={openXrayModal}
          className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-950/50 px-2.5 py-1.5 font-semibold text-sky-200 transition hover:bg-sky-900/60"
        >
          <FileScan className="h-3.5 w-3.5 text-sky-400" />
          흉부 X-ray (Chest AP)
        </button>

        <button
          type="button"
          onClick={finishAndEvaluateAar}
          className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/50 bg-emerald-600 px-3 py-1.5 font-bold text-white transition hover:bg-emerald-500"
        >
          <ClipboardCheck className="h-3.5 w-3.5" />
          처치 종료 (AAR 리포트)
        </button>

        <PerformanceBadge />
      </div>
    </header>
  );
}

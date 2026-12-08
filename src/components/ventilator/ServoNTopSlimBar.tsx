import {
  ClipboardCheck,
  Droplets,
  Eye,
  EyeOff,
  FileScan,
  HeartPulse,
  RotateCcw,
} from 'lucide-react';
import { SCENARIO_LIST } from '../../data/scenarios';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { ScenarioId } from '../../types/ventilator';
import { PerformanceBadge } from '../common/PerformanceBadge';

function formatTimer(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ServoNTopSlimBar() {
  const scenarioId = useVentilatorStore((s) => s.scenarioId);
  const learningMode = useVentilatorStore((s) => s.learningMode);
  const elapsedSec = useVentilatorStore((s) => s.elapsedSec);
  const pulseToneEnabled = useVentilatorStore((s) => s.pulseToneEnabled);
  const vitals = useVentilatorStore((s) => s.vitals);

  const selectScenario = useVentilatorStore((s) => s.selectScenario);
  const resetScenario = useVentilatorStore((s) => s.resetScenario);
  const setLearningMode = useVentilatorStore((s) => s.setLearningMode);
  const togglePulseTone = useVentilatorStore((s) => s.togglePulseTone);
  const openAbgaModal = useVentilatorStore((s) => s.openAbgaModal);
  const openXrayModal = useVentilatorStore((s) => s.openXrayModal);
  const finishAndEvaluateAar = useVentilatorStore((s) => s.finishAndEvaluateAar);

  const hrCritical = vitals.hr < 90;
  const hrWarn = !hrCritical && (vitals.hr < 100 || vitals.hr > 160);
  const spo2Critical = vitals.spo2 < 82;
  const spo2Warn = !spo2Critical && vitals.spo2 <= 88;
  const etco2Warn = vitals.etco2 < 30 || vitals.etco2 > 60;

  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 bg-[#070a0f] px-2.5 py-1.5 text-[11px]">
      {/* Left: Scenario, Timer, SEE/HIDE, Pulse Tone */}
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="임상 시나리오 선택"
          value={scenarioId}
          onChange={(e) => selectScenario(e.target.value as ScenarioId)}
          className="max-w-[190px] truncate rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-100 outline-none focus:border-cyan-500"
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
          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-medium text-slate-200 transition hover:bg-slate-800"
          title="현재 시나리오 초기화"
        >
          <RotateCcw className="h-3 w-3" />
          <span className="hidden xl:inline">리셋</span>
        </button>

        <div className="rounded border border-slate-800 bg-slate-900/90 px-2 py-1 font-mono text-[11px] font-semibold text-slate-200">
          {formatTimer(elapsedSec)}
        </div>

        <div
          className="inline-flex rounded border border-slate-700 bg-slate-900 p-0.5"
          role="group"
          aria-label="학습 모드 전환"
        >
          <button
            type="button"
            onClick={() => setLearningMode('SEE')}
            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
              learningMode === 'SEE' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Eye className="h-3 w-3" />
            SEE
          </button>
          <button
            type="button"
            onClick={() => setLearningMode('HIDE')}
            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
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
          onClick={togglePulseTone}
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-1 text-[10px] font-semibold transition ${
            pulseToneEnabled
              ? 'border-sky-500/60 bg-sky-950/60 text-sky-300 hover:bg-sky-900/60'
              : 'border-slate-700 bg-slate-900 text-slate-400 hover:bg-slate-800'
          }`}
          title="SpO2 연동 심박 펄스 옥시미터 비프음 켜기/끄기"
        >
          <HeartPulse
            className={`h-3 w-3 ${pulseToneEnabled ? 'text-sky-400' : 'text-slate-500'}`}
          />
          <span>{pulseToneEnabled ? '심박음 ON' : '심박음 OFF'}</span>
        </button>
      </div>

      {/* Center: External Patient Monitor Linked Vitals (HR, SpO2, etCO2) */}
      <div className="flex items-center gap-2 rounded-md border border-slate-800/90 bg-[#0b1018] px-2.5 py-0.5">
        <div className="flex items-baseline gap-1">
          <span className="text-[10px] font-semibold text-slate-400">HR</span>
          <span
            className={`font-mono text-base font-black leading-none ${
              hrCritical
                ? 'animate-pulse text-red-400'
                : hrWarn
                  ? 'text-amber-300'
                  : 'text-green-400'
            }`}
          >
            {Math.round(vitals.hr)}
          </span>
        </div>

        <span className="h-3 w-px bg-slate-800" />

        <div className="flex items-baseline gap-1">
          <span className="text-[10px] font-semibold text-slate-400">SpO₂</span>
          <span
            className={`font-mono text-base font-black leading-none ${
              spo2Critical
                ? 'animate-pulse text-red-400'
                : spo2Warn
                  ? 'animate-pulse text-amber-300'
                  : 'text-sky-400'
            }`}
          >
            {vitals.spo2.toFixed(0)}
          </span>
          <span className="text-[9px] text-slate-500">%</span>
        </div>

        <span className="h-3 w-px bg-slate-800" />

        <div className="flex items-baseline gap-1">
          <span className="text-[10px] font-semibold text-slate-400">etCO₂</span>
          <span
            className={`font-mono text-base font-black leading-none ${
              etco2Warn ? 'animate-pulse text-amber-300' : 'text-yellow-400'
            }`}
          >
            {vitals.etco2.toFixed(0)}
          </span>
        </div>
      </div>

      {/* Right: ABGA, Chest X-ray, Finish AAR, Perf Badge */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={openAbgaModal}
          className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-950/50 px-2 py-1 font-semibold text-rose-200 transition hover:bg-rose-900/60"
        >
          <Droplets className="h-3 w-3 text-rose-400" />
          <span>ABGA 채혈</span>
        </button>

        <button
          type="button"
          onClick={openXrayModal}
          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-950/50 px-2 py-1 font-semibold text-sky-200 transition hover:bg-sky-900/60"
        >
          <FileScan className="h-3 w-3 text-sky-400" />
          <span>흉부 X-ray</span>
        </button>

        <button
          type="button"
          onClick={finishAndEvaluateAar}
          className="inline-flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-600 px-2.5 py-1 font-bold text-white transition hover:bg-emerald-500"
        >
          <ClipboardCheck className="h-3 w-3" />
          <span>처치 종료 (AAR)</span>
        </button>

        <PerformanceBadge />
      </div>
    </div>
  );
}

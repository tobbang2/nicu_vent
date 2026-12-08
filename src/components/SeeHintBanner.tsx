import { AlertTriangle, Lightbulb, Stethoscope } from 'lucide-react';
import { SCENARIOS } from '../data/scenarios';
import { useVentilatorStore } from '../store/useVentilatorStore';
import { getSeeModeHints } from '../utils/physiologyEngine';

export function SeeHintBanner() {
  const learningMode = useVentilatorStore((s) => s.learningMode);
  const scenarioId = useVentilatorStore((s) => s.scenarioId);
  const activeAlarms = useVentilatorStore((s) => s.activeAlarms);
  const settings = useVentilatorStore((s) => s.settings);
  const pathology = useVentilatorStore((s) => s.pathology);
  const vitals = useVentilatorStore((s) => s.vitals);
  const activeClinicalEvent = useVentilatorStore((s) => s.activeClinicalEvent);

  // In HIDE mode, show NO event description or diagnostic hints
  if (learningMode !== 'SEE') return null;

  const scenario = SCENARIOS[scenarioId];
  const hints = getSeeModeHints(activeAlarms, settings, pathology, vitals);
  const unresolvedEvent =
    activeClinicalEvent && activeClinicalEvent.resolvedAtSec === null
      ? activeClinicalEvent
      : null;

  return (
    <div className="border-b border-cyan-800/60 bg-cyan-950/35 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Stethoscope className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <div>
            <span className="font-semibold text-cyan-300">
              SEE 학습 가이드 · {scenario.gestationalAge}:{' '}
            </span>
            <span className="text-slate-300">{scenario.clinicalSummary}</span>
          </div>
        </div>
      </div>

      {unresolvedEvent && (
        <div className="mt-1.5 flex items-start gap-2 rounded-md border border-orange-400/60 bg-orange-950/55 px-2.5 py-1.5 text-orange-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
          <div className="leading-snug">
            <span className="font-bold text-orange-300">
              [돌발 임상 이벤트 발생 · {unresolvedEvent.triggeredAtSec.toFixed(0)}s]{' '}
              {unresolvedEvent.title}:{' '}
            </span>
            <span className="text-slate-200">{unresolvedEvent.description} </span>
            <span className="font-semibold text-cyan-300">
              권장 조치: {unresolvedEvent.seeModeHint}
            </span>
          </div>
        </div>
      )}

      {hints.length > 0 ? (
        <div className="mt-1.5 grid gap-1.5 md:grid-cols-2">
          {hints.map((hint) => (
            <div
              key={hint.alarm + hint.label}
              className="flex items-start gap-1.5 rounded border border-amber-500/30 bg-slate-900/80 px-2 py-1"
            >
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div className="leading-snug">
                <span className="font-bold text-amber-300">[{hint.label}] </span>
                <span className="text-slate-300">{hint.cause} </span>
                <span className="font-semibold text-cyan-300">권장: {hint.recommendation}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-1.5 flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-950/40 px-2 py-1 text-emerald-300">
          <Lightbulb className="h-3.5 w-3.5 shrink-0" />
          <span>
            현재 주요 알람이 해소되었으며 활력징후가 안정 범위로 수렴 중입니다. 목표(SpO2 90~95%,
            VTe 4~6 mL/kg, PIP &lt; 28)를 유지하세요.
          </span>
        </div>
      )}
    </div>
  );
}

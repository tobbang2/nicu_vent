import { AlertTriangle, Gauge, Lightbulb, Stethoscope } from 'lucide-react';
import { SCENARIOS } from '../data/scenarios';
import { useVentilatorStore } from '../store/useVentilatorStore';
import { getPrvcMaxAllowedPip, getSeeModeHints } from '../utils/physiologyEngine';

export function SeeHintBanner() {
  const learningMode = useVentilatorStore((s) => s.learningMode);
  const ventMode = useVentilatorStore((s) => s.ventMode);
  const scenarioId = useVentilatorStore((s) => s.scenarioId);
  const activeAlarms = useVentilatorStore((s) => s.activeAlarms);
  const settings = useVentilatorStore((s) => s.settings);
  const pathology = useVentilatorStore((s) => s.pathology);
  const vitals = useVentilatorStore((s) => s.vitals);
  const activeClinicalEvent = useVentilatorStore((s) => s.activeClinicalEvent);

  // In HIDE mode, show NO event description or diagnostic hints
  if (learningMode !== 'SEE') return null;

  const scenario = SCENARIOS[scenarioId];
  const hints = getSeeModeHints(activeAlarms, settings, pathology, vitals, ventMode);
  const unresolvedEvent =
    activeClinicalEvent && activeClinicalEvent.resolvedAtSec === null
      ? activeClinicalEvent
      : null;
  const prvcMaxPip = getPrvcMaxAllowedPip(settings.upperPressureLimit);

  return (
    <div className="border-b border-cyan-900/50 bg-[#0b1623] px-2.5 py-1.5 text-[11px]">
      <div className="flex items-start gap-1.5">
        <Stethoscope className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
        <div className="leading-snug">
          <span className="font-semibold text-cyan-300">
            SEE 가이드 · {scenario.gestationalAge}:{' '}
          </span>
          <span className="text-slate-300">{scenario.clinicalSummary}</span>
        </div>
      </div>

      {ventMode === 'PRVC' && (
        <div className="mt-1 flex items-center justify-between gap-2 rounded border border-cyan-500/40 bg-cyan-950/45 px-2 py-1 text-cyan-100">
          <div className="flex items-center gap-1.5 leading-snug">
            <Gauge className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
            <span>
              <strong className="text-cyan-300">
                PRVC 작동 중: 폐순응도 변화에 따라 흡기압을 자동 조절합니다
              </strong>{' '}
              — 현재 적용 흡기압(regulatedPip):{' '}
              <strong className="font-mono text-white">
                {vitals.regulatedPip.toFixed(1)} cmH₂O
              </strong>
            </span>
          </div>
          <span className="shrink-0 font-mono text-[10px] text-cyan-300/90">
            목표 VT {settings.targetVtMl.toFixed(1)} mL (
            {(settings.targetVtMl / Math.max(0.1, pathology.weightKg)).toFixed(1)} mL/kg) · 상한{' '}
            {prvcMaxPip} cmH₂O
          </span>
        </div>
      )}

      {unresolvedEvent && (
        <div className="mt-1 flex items-start gap-1.5 rounded border border-orange-400/60 bg-orange-950/55 px-2 py-1 text-orange-100">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" />
          <div className="leading-snug">
            <span className="font-bold text-orange-300">
              [돌발 이벤트 · {unresolvedEvent.triggeredAtSec.toFixed(0)}s] {unresolvedEvent.title}:{' '}
            </span>
            <span className="text-slate-200">{unresolvedEvent.description} </span>
            <span className="font-semibold text-cyan-300">권장: {unresolvedEvent.seeModeHint}</span>
          </div>
        </div>
      )}

      {hints.length > 0 ? (
        <div className="mt-1 grid gap-1 md:grid-cols-2">
          {hints.slice(0, 2).map((hint) => (
            <div
              key={hint.alarm + hint.label}
              className="flex items-start gap-1.5 rounded border border-amber-500/30 bg-slate-900/80 px-2 py-1"
            >
              <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
              <div className="leading-snug">
                <span className="font-bold text-amber-300">[{hint.label}] </span>
                <span className="text-slate-300">{hint.cause} </span>
                <span className="font-semibold text-cyan-300">권장: {hint.recommendation}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-1 flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-950/40 px-2 py-0.5 text-emerald-300">
          <Lightbulb className="h-3 w-3 shrink-0" />
          <span>
            주요 알람 해소됨 — 목표(SpO2 90~95%, VTe 4~6 mL/kg, Ppeak &lt; 28)를 유지하세요.
          </span>
        </div>
      )}
    </div>
  );
}

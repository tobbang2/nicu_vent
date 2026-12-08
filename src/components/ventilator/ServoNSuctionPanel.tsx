import { ArrowRight, CheckCircle2, ShieldAlert, Wind, X } from 'lucide-react';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { clamp } from '../../utils/physiologyEngine';

export function ServoNSuctionPanel() {
  const suctionPhase = useVentilatorStore((s) => s.suctionPhase);
  const suctionPhaseRemainingSec = useVentilatorStore((s) => s.suctionPhaseRemainingSec);
  const settings = useVentilatorStore((s) => s.settings);

  const advanceToSuctionPhase = useVentilatorStore((s) => s.advanceToSuctionPhase);
  const executeSuctionCatheter = useVentilatorStore((s) => s.executeSuctionCatheter);
  const reconnectSuctionCircuit = useVentilatorStore((s) => s.reconnectSuctionCircuit);
  const cancelSuctionSupport = useVentilatorStore((s) => s.cancelSuctionSupport);

  if (suctionPhase === 'idle') return null;

  const boostedFio2Pct = Math.round(clamp(settings.fio2 + 0.2, 0.21, 1.0) * 100);
  const baseFio2Pct = Math.round(settings.fio2 * 100);
  const remainingSec = Math.ceil(suctionPhaseRemainingSec);
  const progressPct = Math.round((suctionPhaseRemainingSec / 30) * 100);

  return (
    <div className="mx-1.5 mt-1.5 rounded-lg border border-cyan-500/60 bg-[#0d1927] px-3 py-2 shadow-lg">
      {/* Header & 3-Step Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wind className="h-4 w-4 text-cyan-400" />
          <span className="text-xs font-bold text-cyan-200">Servo-n Suction Support</span>

          <div className="flex items-center gap-1 text-[10px] font-semibold">
            <span
              className={`rounded px-1.5 py-0.5 ${
                suctionPhase === 'pre_o2'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              1. 전산소화
            </span>
            <ArrowRight className="h-3 w-3 text-slate-600" />
            <span
              className={`rounded px-1.5 py-0.5 ${
                suctionPhase === 'suction'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              2. 흡인 개방
            </span>
            <ArrowRight className="h-3 w-3 text-slate-600" />
            <span
              className={`rounded px-1.5 py-0.5 ${
                suctionPhase === 'post_o2'
                  ? 'bg-sky-400 text-slate-950'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              3. 후산소화
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={cancelSuctionSupport}
          className="inline-flex items-center gap-0.5 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-slate-700"
        >
          <X className="h-3 w-3" />
          종료
        </button>
      </div>

      {/* Phase Detail & Action */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        {suctionPhase === 'pre_o2' && (
          <>
            <div className="text-slate-200">
              <span className="font-bold text-emerald-300">1단계 전산소화 (Pre-O₂): </span>
              전달 산소 자동 상승 (<span className="font-mono font-bold">{baseFio2Pct}% → {boostedFio2Pct}%</span>) · 남은 시간{' '}
              <span className="font-mono font-bold text-emerald-300">{remainingSec}s</span>
            </div>
            <button
              type="button"
              onClick={advanceToSuctionPhase}
              className="rounded-md bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
            >
              다음: 흡인 시작
            </button>
          </>
        )}

        {suctionPhase === 'suction' && (
          <>
            <div className="flex items-center gap-1.5 text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                <strong>2단계 흡인 개방:</strong> 회로 분리 · 알람 일시 억제 ({remainingSec}s)
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={executeSuctionCatheter}
                className="rounded-md border border-cyan-300 bg-cyan-500 px-3 py-1 text-xs font-extrabold text-slate-950 shadow-[0_0_12px_rgba(34,211,238,0.45)] transition hover:bg-cyan-400"
              >
                ETT 카테터 흡인 실행
              </button>
              <button
                type="button"
                onClick={reconnectSuctionCircuit}
                className="rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
              >
                회로 재연결
              </button>
            </div>
          </>
        )}

        {suctionPhase === 'post_o2' && (
          <>
            <div className="flex items-center gap-1.5 text-sky-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-400" />
              <span>
                <strong>3단계 후산소화 (Post-O₂):</strong> 회로 재연결 · 고농도 산소({boostedFio2Pct}%) 회복 중 ({remainingSec}s 후 자동 복귀)
              </span>
            </div>
            <button
              type="button"
              onClick={reconnectSuctionCircuit}
              className="rounded-md border border-sky-500/60 bg-sky-900/70 px-2.5 py-1 text-[11px] font-semibold text-sky-100 hover:bg-sky-800"
            >
              즉시 기본 FiO₂ 복귀
            </button>
          </>
        )}
      </div>

      {/* Countdown Progress Bar */}
      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full transition-all duration-200 ${
            suctionPhase === 'pre_o2'
              ? 'bg-emerald-400'
              : suctionPhase === 'suction'
                ? 'bg-amber-400'
                : 'bg-sky-400'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}

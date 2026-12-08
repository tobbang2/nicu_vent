import { computeEffectiveFio2, useVentilatorStore } from '../../store/useVentilatorStore';
import { formatIeRatio, getPrvcMaxAllowedPip } from '../../utils/physiologyEngine';

export function ServoNNumericsColumn() {
  const ventMode = useVentilatorStore((s) => s.ventMode);
  const settings = useVentilatorStore((s) => s.settings);
  const pathology = useVentilatorStore((s) => s.pathology);
  const vitals = useVentilatorStore((s) => s.vitals);
  const o2BoostRemainingSec = useVentilatorStore((s) => s.o2BoostRemainingSec);
  const suctionPhase = useVentilatorStore((s) => s.suctionPhase);
  const activeDialKey = useVentilatorStore((s) => s.activeDialKey);
  const pendingDialDisplay = useVentilatorStore((s) => s.pendingDialDisplay);
  const instantApplyMode = useVentilatorStore((s) => s.instantApplyMode);
  const setActiveDialSelection = useVentilatorStore((s) => s.setActiveDialSelection);

  const effectiveFio2 = computeEffectiveFio2(
    settings.fio2,
    o2BoostRemainingSec,
    suctionPhase
  );
  const isO2Boosted =
    o2BoostRemainingSec > 0 || suctionPhase === 'pre_o2' || suctionPhase === 'post_o2';

  const mve = (vitals.vte * settings.rr) / 1000;
  const ieRatio = formatIeRatio(settings.rr, settings.ti);

  const pipCritical = vitals.measuredPip > 32;
  const pipWarn = !pipCritical && vitals.measuredPip >= 28;
  const vteCritical = vitals.vtePerKg < 2.0;
  const vteWarn = !vteCritical && (vitals.vtePerKg < 3.5 || vitals.vtePerKg > 7.5);

  const isPmaxSelected = activeDialKey === 'upperPressureLimit';
  const pendingPmax =
    isPmaxSelected && !instantApplyMode && pendingDialDisplay !== null
      ? Math.round(pendingDialDisplay)
      : null;
  const pmaxChanged = pendingPmax !== null && pendingPmax !== settings.upperPressureLimit;
  const prvcMaxPip = getPrvcMaxAllowedPip(pendingPmax ?? settings.upperPressureLimit);
  const activeDeltaP =
    ventMode === 'PRVC'
      ? Math.max(0, vitals.regulatedPip - settings.peep)
      : settings.pcAbovePeep;

  return (
    <div className="flex w-[26%] min-w-[175px] shrink-0 flex-col divide-y divide-slate-800/90 border-l border-slate-800 bg-[#101621]">
      {/* 1. Ppeak + Pmean (MAP) + PRVC Pmax (Upper Limit) */}
      <div className="flex flex-1 flex-col justify-between px-3 py-1.5">
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-bold text-[#facc15]">Ppeak</span>
          {ventMode === 'PRVC' ? (
            <button
              type="button"
              onClick={() => setActiveDialSelection('upperPressureLimit', settings.upperPressureLimit)}
              title="클릭 후 하단 다이얼로 Pmax 상한 압력(20~40 cmH₂O) 조절"
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold transition ${
                isPmaxSelected
                  ? pmaxChanged
                    ? 'animate-pulse border-amber-400 bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/60'
                    : 'border-sky-400 bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/50'
                  : 'border-[#25598f] bg-[#102b4a] text-sky-200 hover:border-sky-400 hover:bg-[#163b64]'
              }`}
            >
              Pmax{' '}
              {pendingPmax !== null && pmaxChanged ? (
                <span className="text-amber-300">
                  {settings.upperPressureLimit}→{pendingPmax}
                </span>
              ) : (
                <span>{settings.upperPressureLimit}</span>
              )}
            </button>
          ) : (
            <span className="font-mono text-[10px] text-slate-500">
              28 / 5 <span className="text-slate-600">cmH₂O</span>
            </span>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-1">
          <div
            className={`font-mono text-3xl font-black leading-none tracking-tight ${
              pipCritical
                ? 'animate-pulse text-red-400'
                : pipWarn
                  ? 'animate-pulse text-amber-300'
                  : 'text-[#facc15]'
            }`}
          >
            {vitals.measuredPip.toFixed(1)}
          </div>
          {ventMode === 'PRVC' && vitals.isPrvcPressureLimited && (
            <span className="rounded border border-amber-400/70 bg-amber-500/20 px-1 py-0.5 text-[9px] font-extrabold text-amber-300">
              LIMITED
            </span>
          )}
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span>
            Pmean <strong className="font-mono text-slate-200">{vitals.map.toFixed(1)}</strong>
          </span>
          {ventMode === 'PRVC' ? (
            <span className="font-mono text-cyan-300">
              Reg {vitals.regulatedPip.toFixed(1)} / Max {prvcMaxPip}
            </span>
          ) : (
            <span className="font-mono text-slate-500">
              Set {settings.peep + settings.pcAbovePeep}
            </span>
          )}
        </div>
      </div>

      {/* 2. PEEP */}
      <div className="flex flex-1 flex-col justify-between px-3 py-1.5">
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-bold text-[#facc15]">PEEP</span>
          <span className="font-mono text-[10px] text-slate-500">
            12 / 2 <span className="text-slate-600">cmH₂O</span>
          </span>
        </div>
        <div className="font-mono text-3xl font-black leading-none tracking-tight text-[#facc15]">
          {settings.peep.toFixed(1)}
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-500">
          <span>
            ΔP <strong className="font-mono text-slate-300">{activeDeltaP.toFixed(1)}</strong>
          </span>
          <span className="font-mono">Leak {Math.round(pathology.leakRatio * 100)}%</span>
        </div>
      </div>

      {/* 3. VTe (mL & mL/kg) + MVe */}
      <div className="flex flex-1 flex-col justify-between px-3 py-1.5">
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-bold text-[#60a5fa]">VTe</span>
          <span className="font-mono text-[10px] text-slate-500">7.5 / 2.0 /kg</span>
        </div>
        <div className="flex items-baseline justify-between gap-1">
          <div
            className={`font-mono text-2xl font-black leading-none tracking-tight ${
              vteCritical
                ? 'animate-pulse text-red-400'
                : vteWarn
                  ? 'animate-pulse text-amber-300'
                  : 'text-[#60a5fa]'
            }`}
          >
            {vitals.vte.toFixed(1)}
            <span className="ml-0.5 text-[10px] font-semibold text-slate-400">mL</span>
          </div>
          <div
            className={`font-mono text-lg font-black leading-none ${
              vteCritical
                ? 'text-red-400'
                : vteWarn
                  ? 'text-amber-300'
                  : 'text-sky-200'
            }`}
          >
            {vitals.vtePerKg.toFixed(1)}
            <span className="ml-0.5 text-[9.5px] font-normal text-slate-400">/kg</span>
          </div>
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span>
            MVe <strong className="font-mono text-slate-200">{mve.toFixed(2)}</strong> L/min
          </span>
          <span className="font-mono text-slate-500">Cdyn {vitals.dynamicCompliance.toFixed(1)}</span>
        </div>
      </div>

      {/* 4. RR + I:E */}
      <div className="flex flex-1 flex-col justify-between px-3 py-1.5">
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-bold text-cyan-300">RR</span>
          <span className="font-mono text-[10px] text-slate-500">80 / 15 b/min</span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="font-mono text-3xl font-black leading-none tracking-tight text-white">
            {settings.rr}
          </span>
          <span className="font-mono text-xs font-bold text-cyan-200">I:E {ieRatio}</span>
        </div>
        <div className="text-[10px] text-slate-400">
          Ti <strong className="font-mono text-slate-200">{settings.ti.toFixed(2)}s</strong>
        </div>
      </div>

      {/* 5. O2 conc. */}
      <div className="flex flex-1 flex-col justify-between px-3 py-1.5">
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-bold text-emerald-300">O₂ conc.</span>
          <span className="font-mono text-[10px] text-slate-500">100 / 21 %</span>
        </div>
        <div className="flex items-baseline justify-between">
          <span
            className={`font-mono text-3xl font-black leading-none tracking-tight ${
              isO2Boosted ? 'text-emerald-300' : 'text-white'
            }`}
          >
            {Math.round(effectiveFio2 * 100)}
          </span>
          {isO2Boosted && (
            <span className="animate-pulse rounded border border-emerald-400/70 bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-black tracking-wider text-emerald-300">
              BOOST
            </span>
          )}
        </div>
        <div className="text-[10px] text-slate-400">
          설정치 <strong className="font-mono text-slate-300">{Math.round(settings.fio2 * 100)}%</strong>
        </div>
      </div>
    </div>
  );
}

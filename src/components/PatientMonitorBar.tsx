import { useVentilatorStore } from '../store/useVentilatorStore';

export function PatientMonitorBar() {
  const vitals = useVentilatorStore((s) => s.vitals);
  const pathology = useVentilatorStore((s) => s.pathology);

  const hrCritical = vitals.hr < 90;
  const hrWarn = !hrCritical && (vitals.hr < 100 || vitals.hr > 160);
  const spo2Critical = vitals.spo2 < 82;
  const spo2Warn = !spo2Critical && vitals.spo2 <= 88;
  const etco2Warn = vitals.etco2 < 30 || vitals.etco2 > 60;
  const vteCritical = vitals.vtePerKg < 2.0;
  const vteWarn = !vteCritical && (vitals.vtePerKg < 3.5 || vitals.vtePerKg > 7.5);
  const pipCritical = vitals.measuredPip > 32;
  const pipWarn = !pipCritical && vitals.measuredPip >= 28;

  return (
    <div className="grid grid-cols-3 gap-2 border-b border-slate-800 bg-[#070d18] px-3 py-2 sm:grid-cols-6">
      {/* HR */}
      <div className="rounded-lg border border-slate-800/90 bg-slate-900/80 px-2.5 py-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span>HR</span>
          <span>bpm</span>
        </div>
        <div
          className={`mt-0.5 font-mono text-2xl font-bold leading-none ${
            hrCritical
              ? 'animate-pulse text-red-400'
              : hrWarn
                ? 'text-amber-300'
                : 'text-green-400'
          }`}
        >
          {Math.round(vitals.hr)}
        </div>
      </div>

      {/* SpO2 */}
      <div className="rounded-lg border border-slate-800/90 bg-slate-900/80 px-2.5 py-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span>SpO2</span>
          <span>%</span>
        </div>
        <div
          className={`mt-0.5 font-mono text-2xl font-bold leading-none ${
            spo2Critical
              ? 'animate-pulse text-red-400'
              : spo2Warn
                ? 'animate-pulse text-amber-300'
                : 'text-sky-400'
          }`}
        >
          {vitals.spo2.toFixed(0)}
        </div>
      </div>

      {/* etCO2 */}
      <div className="rounded-lg border border-slate-800/90 bg-slate-900/80 px-2.5 py-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span>etCO2</span>
          <span>mmHg</span>
        </div>
        <div
          className={`mt-0.5 font-mono text-2xl font-bold leading-none ${
            etco2Warn ? 'animate-pulse text-amber-300' : 'text-yellow-400'
          }`}
        >
          {vitals.etco2.toFixed(0)}
        </div>
      </div>

      {/* VTe / VTe(kg) */}
      <div className="rounded-lg border border-slate-800/90 bg-slate-900/80 px-2.5 py-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span>VTe / kg</span>
          <span>mL</span>
        </div>
        <div
          className={`mt-0.5 font-mono text-xl font-bold leading-none ${
            vteCritical
              ? 'animate-pulse text-red-400'
              : vteWarn
                ? 'animate-pulse text-amber-300'
                : 'text-white'
          }`}
        >
          {vitals.vte.toFixed(1)}
          <span className="ml-1 text-xs font-normal text-slate-300">
            ({vitals.vtePerKg.toFixed(1)}/kg)
          </span>
        </div>
      </div>

      {/* MAP */}
      <div className="rounded-lg border border-slate-800/90 bg-slate-900/80 px-2.5 py-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span>MAP</span>
          <span>cmH2O</span>
        </div>
        <div className="mt-0.5 font-mono text-2xl font-bold leading-none text-cyan-300">
          {vitals.map.toFixed(1)}
        </div>
      </div>

      {/* Measured PIP & Leak */}
      <div className="rounded-lg border border-slate-800/90 bg-slate-900/80 px-2.5 py-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span>PIPmeas</span>
          <span>Leak {Math.round(pathology.leakRatio * 100)}%</span>
        </div>
        <div
          className={`mt-0.5 font-mono text-2xl font-bold leading-none ${
            pipCritical
              ? 'animate-pulse text-red-400'
              : pipWarn
                ? 'animate-pulse text-amber-300'
                : 'text-amber-200'
          }`}
        >
          {vitals.measuredPip.toFixed(1)}
        </div>
      </div>
    </div>
  );
}

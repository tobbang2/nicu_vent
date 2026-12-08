import { Droplets, X } from 'lucide-react';
import { useVentilatorStore } from '../store/useVentilatorStore';

function interpretAbga(ph: number, paco2: number, pao2: number): string {
  const acidBase =
    ph < 7.32
      ? paco2 > 45
        ? '호흡성 산증 (Respiratory Acidosis)'
        : '대사성 산증 (Metabolic Acidosis)'
      : ph > 7.45
        ? paco2 < 35
          ? '호흡성 알칼리증 (Respiratory Alkalosis)'
          : '대사성 알칼리증 (Metabolic Alkalosis)'
        : '산-염기 균형 정상 범위';

  const oxygenation =
    pao2 < 50 ? '심한 저산소혈증' : pao2 < 60 ? '경등도 저산소혈증' : pao2 > 100 ? '과산소 주의' : '적정 산소화';

  return `${acidBase} · ${oxygenation}`;
}

export function AbgaModal() {
  const showAbgaModal = useVentilatorStore((s) => s.showAbgaModal);
  const vitals = useVentilatorStore((s) => s.vitals);
  const closeAbgaModal = useVentilatorStore((s) => s.closeAbgaModal);

  if (!showAbgaModal) return null;

  const rows = [
    { label: 'pH', value: vitals.ph.toFixed(2), ref: '7.35 ~ 7.45', warn: vitals.ph < 7.32 || vitals.ph > 7.48 },
    { label: 'PaCO2', value: `${vitals.paco2.toFixed(1)} mmHg`, ref: '35 ~ 45 mmHg', warn: vitals.paco2 > 50 || vitals.paco2 < 32 },
    { label: 'PaO2', value: `${vitals.pao2.toFixed(1)} mmHg`, ref: '50 ~ 80 mmHg (신생아)', warn: vitals.pao2 < 50 || vitals.pao2 > 100 },
    { label: 'HCO3-', value: `${vitals.hco3.toFixed(1)} mEq/L`, ref: '22 ~ 26 mEq/L', warn: vitals.hco3 < 20 || vitals.hco3 > 28 },
    { label: 'Base Excess (BE)', value: `${vitals.be >= 0 ? '+' : ''}${vitals.be.toFixed(1)} mEq/L`, ref: '-2.0 ~ +2.0 mEq/L', warn: Math.abs(vitals.be) > 4 },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Droplets className="h-4 w-4 text-rose-400" />
            <h2 className="text-sm font-bold text-slate-100">동맥혈 가스 분석 (ABGA) 결과</h2>
          </div>
          <button
            type="button"
            onClick={closeAbgaModal}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          <div className="mb-3 rounded-lg border border-slate-800 bg-slate-950/90 px-3 py-2 text-xs text-cyan-300">
            판독 요약: <span className="font-semibold">{interpretAbga(vitals.ph, vitals.paco2, vitals.pao2)}</span>
          </div>

          <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950/60">
            {rows.map((row) => (
              <div key={row.label} className="flex items-center justify-between px-3 py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-slate-200">{row.label}</div>
                  <div className="text-[11px] text-slate-500">정상: {row.ref}</div>
                </div>
                <div
                  className={`font-mono text-base font-bold ${
                    row.warn ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  {row.value}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={closeAbgaModal}
              className="rounded-lg bg-cyan-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-cyan-500"
            >
              확인
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

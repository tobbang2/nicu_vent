import { useEffect, useState } from 'react';
import { Activity, Check, Gauge, ShieldCheck, Sliders, X } from 'lucide-react';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { VentilationMode } from '../../types/ventilator';

interface ModeOptionSpec {
  mode: VentilationMode;
  code: string;
  fullName: string;
  koreanSubtitle: string;
  description: string;
  clinicalNote: string;
  paramsSummary: string;
}

const MODE_OPTIONS: ModeOptionSpec[] = [
  {
    mode: 'PC',
    code: 'PC',
    fullName: 'Pressure Control',
    koreanSubtitle: '압력 조절 환기 (시간 순환 · 압력 제한)',
    description:
      '설정한 흡기압(PC above PEEP)을 매 호흡 일정하게 유지합니다. 폐순응도가 변하면 전달 일회호흡량(VTe)이 직접 변하므로, 순응도 회복 시 수동으로 압력을 감량(Weaning)해야 합니다.',
    clinicalNote: '기도 누출이 크거나 순응도·저항 변화에 따른 VTe 변화를 직접 확인하며 수동 조절할 때 적합합니다.',
    paramsSummary: 'PC above PEEP · PEEP · RR · Ti · O₂ conc.',
  },
  {
    mode: 'PRVC',
    code: 'PRVC',
    fullName: 'Pressure Regulated Volume Control',
    koreanSubtitle: '압력 조절 용적 제어 (이중 제어 · 호흡당 자동 압력 최적화)',
    description:
      '목표 일회호흡량(VT)을 설정하면 장비가 매 호흡 폐순응도를 분석해 최소 흡기압(호흡당 ±3 cmH₂O, 상한 Pmax - 5 cmH₂O)을 자동 조절합니다. 서팩턴트 효과 등으로 순응도가 호전되면 압력을 자동 감량합니다.',
    clinicalNote: '신생아 폐보호 환기(4~6 mL/kg) 유지 및 용적손상(Volutrauma) 예방에 유리하며, Pmax 설정이 필수입니다.',
    paramsSummary: 'VT (mL & mL/kg) · Pmax · PEEP · RR · Ti · O₂ conc.',
  },
];

export function ServoNModeModal() {
  const isOpen = useVentilatorStore((s) => s.isModeSelectorOpen);
  const currentMode = useVentilatorStore((s) => s.ventMode);
  const settings = useVentilatorStore((s) => s.settings);
  const weightKg = useVentilatorStore((s) => s.pathology.weightKg);
  const closeModeSelector = useVentilatorStore((s) => s.closeModeSelector);
  const setVentMode = useVentilatorStore((s) => s.setVentMode);

  const [selectedMode, setSelectedMode] = useState<VentilationMode>(currentMode);

  useEffect(() => {
    if (isOpen) {
      setSelectedMode(currentMode);
    }
  }, [isOpen, currentMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModeSelector();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, closeModeSelector]);

  if (!isOpen) return null;

  const isSwitching = selectedMode !== currentMode;
  const targetVtPerKg = (settings.targetVtMl / Math.max(0.1, weightKg)).toFixed(1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={closeModeSelector}
      role="dialog"
      aria-modal="true"
      aria-label="Ventilation Mode 선택"
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#28537f] bg-[#0c1421] shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Servo-n Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#111c2d] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-400/40 bg-sky-500/15 text-sky-300">
              <Sliders className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold tracking-wide text-white">
                Ventilation Mode Selection
              </h2>
              <p className="text-[11px] text-slate-400">
                Getinge Servo-n · Neonate Invasive ({weightKg.toFixed(2)} kg)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeModeSelector}
            className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-400 transition hover:bg-slate-700 hover:text-white"
            aria-label="모드 선택 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Cards */}
        <div className="grid gap-3 p-5 md:grid-cols-2">
          {MODE_OPTIONS.map((opt) => {
            const isSelected = selectedMode === opt.mode;
            const isActiveCurrent = currentMode === opt.mode;

            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => setSelectedMode(opt.mode)}
                className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                  isSelected
                    ? opt.mode === 'PRVC'
                      ? 'border-cyan-400 bg-gradient-to-b from-[#113954] to-[#0c2336] ring-2 ring-cyan-400/50 shadow-[0_0_24px_rgba(34,211,238,0.18)]'
                      : 'border-sky-400 bg-gradient-to-b from-[#133863] to-[#0c213b] ring-2 ring-sky-400/50 shadow-[0_0_24px_rgba(56,189,248,0.18)]'
                    : 'border-slate-700/80 bg-[#101927] hover:border-slate-500 hover:bg-[#142033]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span
                        className={`text-2xl font-black tracking-tight ${
                          opt.mode === 'PRVC' ? 'text-cyan-300' : 'text-white'
                        }`}
                      >
                        {opt.code}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-300">
                        {opt.fullName}
                      </span>
                    </div>
                    {isActiveCurrent && (
                      <span className="shrink-0 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        현재 모드
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-[11px] font-semibold text-sky-300/90">
                    {opt.koreanSubtitle}
                  </p>
                  <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                    {opt.description}
                  </p>

                  <div className="mt-3 rounded-lg border border-slate-700/70 bg-slate-950/50 px-2.5 py-2 text-[11px] leading-snug text-slate-300">
                    <div className="mb-0.5 flex items-center gap-1 font-semibold text-amber-300">
                      {opt.mode === 'PRVC' ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : (
                        <Gauge className="h-3.5 w-3.5" />
                      )}
                      <span>임상 포인트</span>
                    </div>
                    {opt.clinicalNote}
                  </div>
                </div>

                <div className="mt-3 border-t border-slate-700/60 pt-2.5">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-cyan-200/90">
                    <Activity className="h-3 w-3 shrink-0 text-cyan-400" />
                    <span>{opt.paramsSummary}</span>
                  </div>
                  {opt.mode === 'PRVC' && (
                    <div className="mt-1 text-[10.5px] text-cyan-300/85">
                      전환 시 첫 호흡(Test Breath):{' '}
                      <strong className="font-mono">
                        PEEP + 5 ({settings.peep + 5} cmH₂O)
                      </strong>{' '}
                      · 목표 VT{' '}
                      <strong className="font-mono">
                        {settings.targetVtMl.toFixed(1)} mL ({targetVtPerKg} mL/kg)
                      </strong>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-[#0e1726] px-5 py-3">
          <span className="text-[11px] text-slate-400">
            {isSwitching
              ? `${currentMode} → ${selectedMode} 모드로 전환합니다.`
              : `현재 ${currentMode} 모드가 선택되어 있습니다.`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeModeSelector}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              취소
            </button>
            <button
              type="button"
              onClick={() => setVentMode(selectedMode)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-1.5 text-xs font-extrabold transition ${
                isSwitching
                  ? 'border-emerald-300/80 bg-emerald-500 text-slate-950 shadow-[0_0_14px_rgba(16,185,129,0.5)] hover:bg-emerald-400'
                  : 'border-sky-400/70 bg-sky-600 text-white hover:bg-sky-500'
              }`}
            >
              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
              <span>{isSwitching ? `확인 / 모드 전환 (${selectedMode})` : '확인'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Minus, Plus, RotateCw, X } from 'lucide-react';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { VentilatorSettings } from '../../types/ventilator';
import { nicuAudioEngine } from '../../utils/nicuAudioEngine';
import { clamp, formatIeRatio } from '../../utils/physiologyEngine';

interface TileConfig {
  key: keyof VentilatorSettings;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  toDisplay: (raw: number) => number;
  fromDisplay: (display: number) => number;
  formatDisplay: (display: number) => string;
}

const PC_FIRST_TILE: TileConfig = {
  key: 'pcAbovePeep',
  label: 'PC above PEEP',
  unit: 'cmH₂O',
  min: 5,
  max: 32,
  step: 1,
  toDisplay: (v) => Math.round(v),
  fromDisplay: (d) => d,
  formatDisplay: (d) => String(Math.round(d)),
};

const PRVC_FIRST_TILE: TileConfig = {
  key: 'targetVtMl',
  label: 'VT',
  unit: 'mL',
  min: 2.0,
  max: 40.0,
  step: 0.5,
  toDisplay: (v) => Number(v.toFixed(1)),
  fromDisplay: (d) => Number(d.toFixed(1)),
  formatDisplay: (d) => d.toFixed(1),
};

const SHARED_TILES: TileConfig[] = [
  {
    key: 'peep',
    label: 'PEEP',
    unit: 'cmH₂O',
    min: 3,
    max: 12,
    step: 1,
    toDisplay: (v) => Math.round(v),
    fromDisplay: (d) => d,
    formatDisplay: (d) => String(Math.round(d)),
  },
  {
    key: 'rr',
    label: 'RR',
    unit: 'b/min',
    min: 15,
    max: 80,
    step: 1,
    toDisplay: (v) => Math.round(v),
    fromDisplay: (d) => d,
    formatDisplay: (d) => String(Math.round(d)),
  },
  {
    key: 'ti',
    label: 'Ti',
    unit: 's',
    min: 0.2,
    max: 0.8,
    step: 0.05,
    toDisplay: (v) => Number(v.toFixed(2)),
    fromDisplay: (d) => Number(d.toFixed(2)),
    formatDisplay: (d) => d.toFixed(2),
  },
  {
    key: 'fio2',
    label: 'O₂ conc.',
    unit: '%',
    min: 21,
    max: 100,
    step: 1,
    toDisplay: (v) => Math.round(v * 100),
    fromDisplay: (d) => Number((d / 100).toFixed(2)),
    formatDisplay: (d) => String(Math.round(d)),
  },
];

const UPPER_PRESSURE_LIMIT_TILE: TileConfig = {
  key: 'upperPressureLimit',
  label: 'Pmax (Upper Limit)',
  unit: 'cmH₂O',
  min: 20,
  max: 40,
  step: 1,
  toDisplay: (v) => Math.round(v),
  fromDisplay: (d) => d,
  formatDisplay: (d) => String(Math.round(d)),
};

const ALL_DIAL_CONFIGS: TileConfig[] = [
  PC_FIRST_TILE,
  PRVC_FIRST_TILE,
  ...SHARED_TILES,
  UPPER_PRESSURE_LIMIT_TILE,
];

function snapValue(val: number, cfg: TileConfig): number {
  const clamped = clamp(val, cfg.min, cfg.max);
  if (cfg.step < 1) {
    const steps = Math.round((clamped - cfg.min) / cfg.step);
    return Number((cfg.min + steps * cfg.step).toFixed(2));
  }
  return Math.round(clamped);
}

export function ServoNDialBar() {
  const ventMode = useVentilatorStore((s) => s.ventMode);
  const settings = useVentilatorStore((s) => s.settings);
  const weightKg = useVentilatorStore((s) => s.pathology.weightKg);
  const regulatedPip = useVentilatorStore((s) => s.vitals.regulatedPip);
  const sessionEpoch = useVentilatorStore((s) => s.sessionEpoch);
  const instantApplyMode = useVentilatorStore((s) => s.instantApplyMode);
  const selectedKey = useVentilatorStore((s) => s.activeDialKey);
  const pendingDisplay = useVentilatorStore((s) => s.pendingDialDisplay);
  const setActiveDialSelection = useVentilatorStore((s) => s.setActiveDialSelection);
  const setPendingDialDisplay = useVentilatorStore((s) => s.setPendingDialDisplay);
  const updateSetting = useVentilatorStore((s) => s.updateSetting);

  const [knobAngleDeg, setKnobAngleDeg] = useState<number>(0);

  const knobRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    lastAngle: number;
    accumDeg: number;
  }>({ active: false, lastAngle: 0, accumDeg: 0 });

  // Reset pending edit on scenario change or reset
  useEffect(() => {
    setActiveDialSelection(null, null);
  }, [sessionEpoch, setActiveDialSelection]);

  // Clear pending state if instantApplyMode is turned on
  useEffect(() => {
    if (instantApplyMode && selectedKey) {
      setPendingDialDisplay(null);
    }
  }, [instantApplyMode, selectedKey, setPendingDialDisplay]);

  const visibleTiles = useMemo(
    () => [ventMode === 'PRVC' ? PRVC_FIRST_TILE : PC_FIRST_TILE, ...SHARED_TILES],
    [ventMode]
  );

  const activeConfig = useMemo(
    () => ALL_DIAL_CONFIGS.find((t) => t.key === selectedKey) ?? null,
    [selectedKey]
  );

  const currentDisplayOfSelected = useMemo(() => {
    if (!activeConfig) return null;
    return activeConfig.toDisplay(settings[activeConfig.key]);
  }, [activeConfig, settings]);

  const isDirty =
    !instantApplyMode &&
    activeConfig !== null &&
    pendingDisplay !== null &&
    currentDisplayOfSelected !== null &&
    pendingDisplay !== currentDisplayOfSelected;

  const isPendingActive = !instantApplyMode && activeConfig !== null && pendingDisplay !== null;

  const handleSelectTile = (tile: TileConfig) => {
    nicuAudioEngine.unlock();
    if (selectedKey === tile.key && !instantApplyMode) {
      return;
    }
    setActiveDialSelection(tile.key, tile.toDisplay(settings[tile.key]));
  };

  const stepActiveValue = useCallback(
    (stepCount: number) => {
      if (!activeConfig || stepCount === 0) return;
      nicuAudioEngine.unlock();

      const latest = useVentilatorStore.getState();
      if (latest.instantApplyMode) {
        const cur = activeConfig.toDisplay(latest.settings[activeConfig.key]);
        const next = snapValue(cur + stepCount * activeConfig.step, activeConfig);
        if (next !== cur) {
          latest.updateSetting(activeConfig.key, activeConfig.fromDisplay(next));
          setKnobAngleDeg((deg) => deg + stepCount * 18);
        }
        return;
      }

      const base = latest.pendingDialDisplay ?? activeConfig.toDisplay(latest.settings[activeConfig.key]);
      const next = snapValue(base + stepCount * activeConfig.step, activeConfig);
      if (next !== base) {
        setKnobAngleDeg((deg) => deg + stepCount * 18);
      }
      latest.setPendingDialDisplay(next);
    },
    [activeConfig]
  );

  const confirmPending = useCallback(() => {
    if (!activeConfig || pendingDisplay === null) return;
    const currentDisp = activeConfig.toDisplay(settings[activeConfig.key]);
    if (pendingDisplay !== currentDisp) {
      updateSetting(activeConfig.key, activeConfig.fromDisplay(pendingDisplay));
      nicuAudioEngine.playActionConfirm();
    }
    setActiveDialSelection(null, null);
  }, [activeConfig, pendingDisplay, settings, updateSetting, setActiveDialSelection]);

  const cancelPending = useCallback(() => {
    setActiveDialSelection(null, null);
  }, [setActiveDialSelection]);

  // Keyboard support: Arrow keys to step, Enter to confirm, Escape to cancel
  useEffect(() => {
    if (!selectedKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        stepActiveValue(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        stepActiveValue(-1);
      } else if (e.key === 'Enter' && !instantApplyMode) {
        e.preventDefault();
        confirmPending();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelPending();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedKey, instantApplyMode, stepActiveValue, confirmPending, cancelPending]);

  // Pointer drag rotation around the Servo-n rotary dial center
  const getPointerAngleDeg = (clientX: number, clientY: number): number => {
    const el = knobRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  };

  const handleDialPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeConfig) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      lastAngle: getPointerAngleDeg(e.clientX, e.clientY),
      accumDeg: 0,
    };
  };

  const handleDialPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || !activeConfig) return;
    const angle = getPointerAngleDeg(e.clientX, e.clientY);
    let delta = angle - dragStateRef.current.lastAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    dragStateRef.current.lastAngle = angle;
    dragStateRef.current.accumDeg += delta;

    const DEG_PER_STEP = 14;
    const steps = Math.trunc(dragStateRef.current.accumDeg / DEG_PER_STEP);
    if (steps !== 0) {
      dragStateRef.current.accumDeg -= steps * DEG_PER_STEP;
      stepActiveValue(steps);
    }
  };

  const handleDialPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current.active) {
      dragStateRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
    }
  };

  // Preview values for Ppeak and I:E while editing
  const previewPc =
    selectedKey === 'pcAbovePeep' && !instantApplyMode && pendingDisplay !== null
      ? pendingDisplay
      : settings.pcAbovePeep;
  const previewPeep =
    selectedKey === 'peep' && !instantApplyMode && pendingDisplay !== null
      ? pendingDisplay
      : settings.peep;
  const previewRr =
    selectedKey === 'rr' && !instantApplyMode && pendingDisplay !== null
      ? pendingDisplay
      : settings.rr;
  const previewTi =
    selectedKey === 'ti' && !instantApplyMode && pendingDisplay !== null
      ? pendingDisplay
      : settings.ti;

  const previewPpeak = Math.round(previewPeep + previewPc);
  const previewIe = formatIeRatio(previewRr, previewTi);
  const previewVtMl =
    selectedKey === 'targetVtMl' && !instantApplyMode && pendingDisplay !== null
      ? pendingDisplay
      : settings.targetVtMl;
  const previewVtPerKg = previewVtMl / Math.max(0.1, weightKg);
  const currentVtPerKg = settings.targetVtMl / Math.max(0.1, weightKg);

  return (
    <div className="flex items-stretch gap-2 border-t border-slate-800 bg-[#0d121a] px-2.5 py-2">
      {/* 5 Servo-n Blue Direct Access Tiles */}
      <div className="grid flex-1 grid-cols-5 gap-1.5">
        {visibleTiles.map((tile) => {
          const isSelected = selectedKey === tile.key;
          const currentDisp = tile.toDisplay(settings[tile.key]);
          const shownPending = isSelected && !instantApplyMode ? pendingDisplay : null;
          const hasChanged = shownPending !== null && shownPending !== currentDisp;

          return (
            <button
              key={tile.key}
              type="button"
              onClick={() => handleSelectTile(tile)}
              onWheel={(e) => {
                if (isSelected) {
                  e.preventDefault();
                  stepActiveValue(e.deltaY < 0 ? 1 : -1);
                }
              }}
              className={`group relative flex flex-col justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                isSelected
                  ? hasChanged
                    ? 'animate-pulse border-amber-400 bg-gradient-to-b from-[#164e87] to-[#0f345d] ring-2 ring-amber-400/60 shadow-[0_0_16px_rgba(251,191,36,0.28)]'
                    : 'border-sky-400 bg-gradient-to-b from-[#164e87] to-[#0f345d] ring-2 ring-sky-400/60 shadow-[0_0_14px_rgba(56,189,248,0.3)]'
                  : 'border-[#25598f]/80 bg-gradient-to-b from-[#133b66] to-[#0c2644] hover:border-sky-400/70 hover:from-[#17487a]'
              }`}
            >
              {/* Tile Header */}
              <div className="flex w-full items-baseline justify-between gap-1">
                <span className="truncate text-[11px] font-bold tracking-tight text-sky-100">
                  {tile.label}
                </span>
                <span className="shrink-0 text-[9.5px] font-medium text-sky-300/80">
                  {tile.unit}
                </span>
              </div>

              {/* Center Value or Pending Transition */}
              <div className="my-0.5 flex items-baseline justify-between gap-1">
                {shownPending !== null ? (
                  <div className="flex flex-wrap items-baseline gap-1 font-mono">
                    <span className="text-xs font-semibold text-sky-300/75">
                      {tile.formatDisplay(currentDisp)}
                    </span>
                    <span className="text-xs text-amber-300">→</span>
                    <span
                      className={`text-xl font-black leading-none ${
                        hasChanged ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {tile.formatDisplay(shownPending)}
                    </span>
                    {tile.key === 'targetVtMl' && (
                      <span className="text-sm font-extrabold leading-none text-cyan-300">
                        ({previewVtPerKg.toFixed(1)} mL/kg)
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-black leading-none tracking-tight text-white">
                      {tile.formatDisplay(currentDisp)}
                    </span>
                    {tile.key === 'targetVtMl' && (
                      <span className="font-mono text-sm font-extrabold leading-none text-cyan-300">
                        ({currentVtPerKg.toFixed(1)} mL/kg)
                      </span>
                    )}
                  </div>
                )}

                {isSelected && !instantApplyMode && (
                  <span className="shrink-0 rounded bg-amber-400/20 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                    대기
                  </span>
                )}
              </div>

              {/* Tile Footer Hint (Expected Ppeak / PRVC Reg / I:E Preview / Range) */}
              <div className="flex items-center justify-between text-[9.5px] text-sky-200/80">
                {tile.key === 'pcAbovePeep' ? (
                  <span className="font-mono font-semibold text-amber-200">
                    예상 Ppeak {previewPpeak}
                  </span>
                ) : tile.key === 'targetVtMl' ? (
                  <span className="font-mono font-semibold text-cyan-200">
                    {hasChanged
                      ? `예상 ${(shownPending! / Math.max(0.1, weightKg)).toFixed(1)} mL/kg (목표 4~6)`
                      : `Reg ${regulatedPip.toFixed(1)} · Max ${settings.upperPressureLimit - 5}`}
                  </span>
                ) : tile.key === 'ti' ? (
                  <span className="font-mono font-semibold text-cyan-200">
                    I:E {previewIe}
                  </span>
                ) : (
                  <span className="font-mono text-sky-300/60">
                    {tile.min}~{tile.max}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Servo-n Main Rotary Dial + Confirm / Cancel Controls */}
      <div className="flex w-[228px] shrink-0 items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-[#121822] px-2.5 py-1.5">
        {/* Left: Active Parameter Status + Stepper - / + */}
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div className="truncate text-[10px] font-bold text-slate-300">
            {activeConfig ? (
              <span className={activeConfig.key === 'upperPressureLimit' ? 'text-amber-300' : 'text-sky-300'}>
                {activeConfig.label}
                {activeConfig.key === 'upperPressureLimit' && pendingDisplay !== null
                  ? ` ${pendingDisplay}`
                  : ''}
              </span>
            ) : (
              <span className="text-slate-500">타일 선택</span>
            )}
          </div>

          <div className="my-1 flex items-center gap-1">
            <button
              type="button"
              disabled={!activeConfig}
              onClick={() => stepActiveValue(-1)}
              className="flex h-7 w-8 items-center justify-center rounded border border-slate-600 bg-slate-800 text-slate-100 transition hover:bg-slate-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35"
              aria-label="다이얼 값 감소"
              title="감소 (←)"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!activeConfig}
              onClick={() => stepActiveValue(1)}
              className="flex h-7 w-8 items-center justify-center rounded border border-slate-600 bg-slate-800 text-slate-100 transition hover:bg-slate-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35"
              aria-label="다이얼 값 증가"
              title="증가 (→)"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {!instantApplyMode ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!isPendingActive}
                onClick={cancelPending}
                className="inline-flex flex-1 items-center justify-center gap-0.5 rounded border border-slate-700 bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-35"
                title="취소 (Esc)"
              >
                <X className="h-3 w-3" />
                취소
              </button>
            </div>
          ) : (
            <div className="text-[9.5px] font-semibold text-emerald-400">즉시 적용 ON</div>
          )}
        </div>

        {/* Right: Circular Rotary Encoder Wheel with Central Check Button */}
        <div className="relative flex flex-col items-center">
          <div
            ref={knobRef}
            role="slider"
            aria-label="Servo-n 로터리 다이얼"
            aria-valuemin={activeConfig?.min ?? 0}
            aria-valuemax={activeConfig?.max ?? 100}
            aria-valuenow={pendingDisplay ?? currentDisplayOfSelected ?? 0}
            tabIndex={0}
            onPointerDown={handleDialPointerDown}
            onPointerMove={handleDialPointerMove}
            onPointerUp={handleDialPointerUp}
            onPointerCancel={handleDialPointerUp}
            onWheel={(e) => {
              if (!activeConfig) return;
              e.preventDefault();
              stepActiveValue(e.deltaY < 0 ? 1 : -1);
            }}
            className={`relative flex h-[66px] w-[66px] select-none items-center justify-center rounded-full border-2 shadow-inner transition ${
              activeConfig
                ? isDirty
                  ? 'cursor-grab border-amber-400 bg-gradient-to-b from-slate-700 to-slate-900 shadow-[0_0_14px_rgba(251,191,36,0.35)] active:cursor-grabbing'
                  : 'cursor-grab border-sky-400/80 bg-gradient-to-b from-slate-700 to-slate-900 shadow-[0_0_10px_rgba(56,189,248,0.25)] active:cursor-grabbing'
                : 'cursor-default border-slate-700 bg-slate-900/90 opacity-60'
            }`}
            title={
              activeConfig
                ? '드래그 회전 / 마우스 휠로 조절 후 중앙 버튼(Enter)으로 확정'
                : '하단 파란색 타일을 먼저 클릭하세요'
            }
          >
            {/* Rotating notch ring */}
            <div
              className="pointer-events-none absolute inset-1 rounded-full border border-dashed border-slate-500/50"
              style={{ transform: `rotate(${knobAngleDeg}deg)` }}
            >
              <span className="absolute left-1/2 top-0.5 h-2 w-1 -translate-x-1/2 rounded-full bg-sky-300" />
            </div>

            {/* Central Confirm Button */}
            <button
              type="button"
              disabled={!isPendingActive}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={confirmPending}
              aria-label="설정 확정 (Enter)"
              title={isPendingActive ? '확정 적용 (Enter)' : '대기 중인 설정 없음'}
              className={`z-10 flex h-9 w-9 items-center justify-center rounded-full border transition ${
                isDirty
                  ? 'border-emerald-300 bg-emerald-500 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.75)] hover:bg-emerald-400 active:scale-95'
                  : isPendingActive
                    ? 'border-sky-300/70 bg-sky-600 text-white hover:bg-sky-500'
                    : 'border-slate-700 bg-slate-800 text-slate-500'
              }`}
            >
              {isPendingActive ? (
                <Check className="h-4 w-4 stroke-[2.8]" />
              ) : (
                <RotateCw className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <span className="mt-0.5 text-[9px] font-semibold tracking-tight text-slate-400">
            {instantApplyMode ? 'DIAL' : isDirty ? '확인(Enter)' : '다이얼'}
          </span>
        </div>
      </div>
    </div>
  );
}

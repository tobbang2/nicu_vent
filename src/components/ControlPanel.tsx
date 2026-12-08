import { Minus, Moon, Plus, Syringe, Wind, Wrench, RefreshCw } from 'lucide-react';
import { useVentilatorStore } from '../store/useVentilatorStore';
import { ClinicalActionType, VentilatorSettings } from '../types/ventilator';

interface KnobControlConfig {
  key: keyof VentilatorSettings;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  accent: string;
  format: (v: number) => string;
  toDisplay: (v: number) => number;
  fromDisplay: (d: number) => number;
}

const KNOB_CONTROLS: KnobControlConfig[] = [
  {
    key: 'pip',
    label: 'PIP',
    unit: 'cmH2O',
    min: 10,
    max: 40,
    step: 1,
    accent: 'accent-amber-400',
    format: (v) => `${Math.round(v)}`,
    toDisplay: (v) => v,
    fromDisplay: (d) => d,
  },
  {
    key: 'peep',
    label: 'PEEP',
    unit: 'cmH2O',
    min: 3,
    max: 12,
    step: 1,
    accent: 'accent-cyan-400',
    format: (v) => `${Math.round(v)}`,
    toDisplay: (v) => v,
    fromDisplay: (d) => d,
  },
  {
    key: 'rr',
    label: 'RR',
    unit: '/min',
    min: 15,
    max: 80,
    step: 1,
    accent: 'accent-emerald-400',
    format: (v) => `${Math.round(v)}`,
    toDisplay: (v) => v,
    fromDisplay: (d) => d,
  },
  {
    key: 'ti',
    label: 'Ti',
    unit: 'sec',
    min: 0.2,
    max: 0.8,
    step: 0.05,
    accent: 'accent-violet-400',
    format: (v) => v.toFixed(2),
    toDisplay: (v) => v,
    fromDisplay: (d) => d,
  },
  {
    key: 'fio2',
    label: 'FiO2',
    unit: '%',
    min: 21,
    max: 100,
    step: 1,
    accent: 'accent-sky-400',
    format: (v) => `${Math.round(v * 100)}`,
    toDisplay: (v) => Math.round(v * 100),
    fromDisplay: (d) => d / 100,
  },
];

const CLINICAL_ACTIONS: {
  type: ClinicalActionType;
  label: string;
  desc: string;
  icon: typeof Wind;
  tone: string;
}[] = [
  {
    type: 'ett_suction',
    label: 'ETT 흡인',
    desc: '기도 분비물 제거',
    icon: Wind,
    tone: 'border-cyan-600/50 bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-200',
  },
  {
    type: 'check_ett_tube',
    label: '튜브 위치·꼬임 확인',
    desc: '회로 꼬임·고정 점검',
    icon: Wrench,
    tone: 'border-amber-600/50 bg-amber-950/50 hover:bg-amber-900/60 text-amber-200',
  },
  {
    type: 'needle_decompression',
    label: '바늘/흉관 감압',
    desc: '긴장성 기흉 응급 감압',
    icon: Syringe,
    tone: 'border-rose-600/50 bg-rose-950/50 hover:bg-rose-900/60 text-rose-200',
  },
  {
    type: 'reintubate',
    label: '재삽관/고정',
    desc: 'ETT 교체 및 누출 교정',
    icon: RefreshCw,
    tone: 'border-indigo-600/50 bg-indigo-950/50 hover:bg-indigo-900/60 text-indigo-200',
  },
  {
    type: 'sedation_sync',
    label: '진정/동조화 조절',
    desc: '자발호흡 파이팅 완화',
    icon: Moon,
    tone: 'border-violet-600/50 bg-violet-950/50 hover:bg-violet-900/60 text-violet-200',
  },
];

export function ControlPanel() {
  const settings = useVentilatorStore((s) => s.settings);
  const activeActionLabel = useVentilatorStore((s) => s.activeActionLabel);
  const logs = useVentilatorStore((s) => s.logs);
  const updateSetting = useVentilatorStore((s) => s.updateSetting);
  const performClinicalAction = useVentilatorStore((s) => s.performClinicalAction);

  const isCoolingDown = activeActionLabel !== null;

  return (
    <div className="border-t border-slate-800 bg-[#080f1c] px-3 py-2.5">
      {/* Ventilator Knob Controls */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {KNOB_CONTROLS.map((ctrl) => {
          const rawVal = settings[ctrl.key];
          const displayVal = ctrl.toDisplay(rawVal);

          const adjust = (delta: number) => {
            const nextDisplay = Number((displayVal + delta).toFixed(2));
            updateSetting(ctrl.key, ctrl.fromDisplay(nextDisplay));
          };

          return (
            <div
              key={ctrl.key}
              className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-900/90 p-2"
            >
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-bold tracking-wide text-slate-300">
                  {ctrl.label}
                </span>
                <span className="text-[10px] text-slate-500">{ctrl.unit}</span>
              </div>

              <div className="my-1 flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => adjust(-ctrl.step)}
                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-slate-800 text-slate-200 transition hover:bg-slate-700 active:scale-95"
                  aria-label={`${ctrl.label} 감소`}
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono text-lg font-bold text-white">
                  {ctrl.format(rawVal)}
                </span>
                <button
                  type="button"
                  onClick={() => adjust(ctrl.step)}
                  className="flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-slate-800 text-slate-200 transition hover:bg-slate-700 active:scale-95"
                  aria-label={`${ctrl.label} 증가`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              <input
                type="range"
                aria-label={`${ctrl.label} 슬라이더`}
                min={ctrl.min}
                max={ctrl.max}
                step={ctrl.step}
                value={displayVal}
                onChange={(e) => updateSetting(ctrl.key, ctrl.fromDisplay(Number(e.target.value)))}
                className={`h-1.5 w-full cursor-pointer rounded-lg bg-slate-800 ${ctrl.accent}`}
              />
            </div>
          );
        })}
      </div>

      {/* Clinical Actions & Recent Log Strip */}
      <div className="mt-2 grid gap-2 lg:grid-cols-12">
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5 lg:col-span-8">
          {CLINICAL_ACTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.type}
                type="button"
                disabled={isCoolingDown}
                onClick={() => performClinicalAction(item.type)}
                className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition ${
                  isCoolingDown
                    ? 'cursor-not-allowed border-slate-800 bg-slate-900/50 text-slate-500 opacity-60'
                    : item.tone
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </div>
                <span className="mt-0.5 text-[10px] opacity-80">
                  {isCoolingDown && activeActionLabel === item.label
                    ? '시술 진행 중 (2s)...'
                    : item.desc}
                </span>
              </button>
            );
          })}
        </div>

        {/* Live Clinical Action Log */}
        <div className="h-14 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/90 px-2.5 py-1.5 font-mono text-[11px] lg:col-span-4">
          {logs.slice(0, 8).map((log) => (
            <div key={log.id} className="truncate leading-relaxed text-slate-300">
              <span className="mr-1.5 text-slate-500">[{log.timestampSec.toFixed(1)}s]</span>
              <span
                className={
                  log.category === 'action'
                    ? 'text-cyan-300'
                    : log.category === 'event'
                      ? 'font-semibold text-orange-300'
                      : log.category === 'alarm'
                        ? 'text-amber-300'
                        : log.category === 'abga'
                          ? 'text-rose-300'
                          : log.category === 'xray'
                            ? 'text-indigo-300'
                            : log.category === 'setting'
                              ? 'text-sky-300'
                              : 'text-slate-400'
                }
              >
                {log.message}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

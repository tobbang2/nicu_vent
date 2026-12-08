import { useState } from 'react';
import {
  ChevronUp,
  Moon,
  RefreshCw,
  ScrollText,
  Stethoscope,
  Syringe,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { ClinicalActionType } from '../../types/ventilator';

const WARD_ACTIONS: {
  type: ClinicalActionType;
  label: string;
  desc: string;
  icon: typeof Wrench;
  tone: string;
}[] = [
  {
    type: 'check_ett_tube',
    label: '튜브 위치·꼬임 확인',
    desc: '회로 꼬임·고정 깊이 점검',
    icon: Wrench,
    tone: 'border-amber-500/40 bg-amber-950/50 text-amber-200 hover:bg-amber-900/60',
  },
  {
    type: 'needle_decompression',
    label: '바늘/흉관 감압',
    desc: '긴장성 기흉 응급 감압',
    icon: Syringe,
    tone: 'border-rose-500/40 bg-rose-950/50 text-rose-200 hover:bg-rose-900/60',
  },
  {
    type: 'reintubate',
    label: '튜브 재고정/재삽관',
    desc: 'ETT 교체 및 누출 교정',
    icon: RefreshCw,
    tone: 'border-indigo-500/40 bg-indigo-950/50 text-indigo-200 hover:bg-indigo-900/60',
  },
  {
    type: 'sedation_sync',
    label: '진정/동조화 조절',
    desc: '자발호흡 파이팅 완화',
    icon: Moon,
    tone: 'border-violet-500/40 bg-violet-950/50 text-violet-200 hover:bg-violet-900/60',
  },
];

export function ServoNQuickToolbar() {
  const settings = useVentilatorStore((s) => s.settings);
  const o2BoostRemainingSec = useVentilatorStore((s) => s.o2BoostRemainingSec);
  const suctionPhase = useVentilatorStore((s) => s.suctionPhase);
  const suctionPhaseRemainingSec = useVentilatorStore((s) => s.suctionPhaseRemainingSec);
  const activeActionLabel = useVentilatorStore((s) => s.activeActionLabel);
  const logs = useVentilatorStore((s) => s.logs);

  const toggleO2Boost = useVentilatorStore((s) => s.toggleO2Boost);
  const startSuctionSupport = useVentilatorStore((s) => s.startSuctionSupport);
  const performClinicalAction = useVentilatorStore((s) => s.performClinicalAction);

  const [wardMenuOpen, setWardMenuOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);

  const isO2Boosting = o2BoostRemainingSec > 0;
  const o2BoostPct = Math.round((o2BoostRemainingSec / 60) * 100);
  const boostedFio2Pct = Math.min(100, Math.round((settings.fio2 + 0.2) * 100));
  const isSuctionActive = suctionPhase !== 'idle';
  const isCoolingDown = activeActionLabel !== null;

  const suctionLabel =
    suctionPhase === 'pre_o2'
      ? `Pre-O₂ ${Math.ceil(suctionPhaseRemainingSec)}s`
      : suctionPhase === 'suction'
        ? `흡인 ${Math.ceil(suctionPhaseRemainingSec)}s`
        : suctionPhase === 'post_o2'
          ? `Post-O₂ ${Math.ceil(suctionPhaseRemainingSec)}s`
          : null;

  return (
    <div className="relative flex w-[88px] shrink-0 flex-col justify-between border-r border-slate-800 bg-[#0e141e] p-1.5">
      {/* Top Clinical Servo-n Tools */}
      <div className="flex flex-col gap-1.5">
        {/* O2 Boost (60s +0.20 FiO2) */}
        <button
          type="button"
          onClick={toggleO2Boost}
          className={`relative flex flex-col items-center justify-center overflow-hidden rounded-lg border px-1.5 py-2.5 text-center transition ${
            isO2Boosting
              ? 'border-emerald-400 bg-emerald-950/80 text-emerald-100 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
              : 'border-slate-700/90 bg-[#151e2c] text-slate-200 hover:border-emerald-500/60 hover:bg-[#1a2638]'
          }`}
          title="클릭 시 60초간 FiO2 +20% 공급 (재클릭 시 즉시 취소)"
        >
          <span className="text-[11px] font-extrabold leading-tight">O₂ Boost</span>
          {isO2Boosting ? (
            <>
              <span className="mt-1 font-mono text-xs font-black text-emerald-300">
                {Math.ceil(o2BoostRemainingSec)}s
              </span>
              <span className="text-[9px] text-emerald-200/80">{boostedFio2Pct}%</span>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-200"
                  style={{ width: `${o2BoostPct}%` }}
                />
              </div>
            </>
          ) : (
            <span className="mt-1 text-[9.5px] text-slate-400">+20% / 60s</span>
          )}
        </button>

        {/* Suction Support (3-Step Sequence) */}
        <button
          type="button"
          onClick={startSuctionSupport}
          className={`flex flex-col items-center justify-center rounded-lg border px-1.5 py-2.5 text-center transition ${
            isSuctionActive
              ? 'border-cyan-400 bg-cyan-950/80 text-cyan-100 shadow-[0_0_12px_rgba(34,211,238,0.35)]'
              : 'border-slate-700/90 bg-[#151e2c] text-slate-200 hover:border-cyan-500/60 hover:bg-[#1a2638]'
          }`}
          title="Servo-n 3단계 흡인 시퀀스 (전산소화 → 흡인 개방 → 후산소화)"
        >
          <Wind className={`mb-1 h-4 w-4 ${isSuctionActive ? 'text-cyan-300' : 'text-cyan-400'}`} />
          <span className="text-[10.5px] font-extrabold leading-tight">Suction Support</span>
          <span
            className={`mt-1 font-mono text-[9.5px] font-bold ${
              isSuctionActive ? 'text-amber-300' : 'text-slate-400'
            }`}
          >
            {suctionLabel ?? '3단계 흡인'}
          </span>
        </button>
      </div>

      {/* Bottom: Ward Procedures Drop-Up & Clinical Log Toggle */}
      <div className="relative flex flex-col gap-1.5">
        {activeActionLabel && (
          <div className="rounded border border-cyan-500/50 bg-cyan-950/70 px-1 py-1 text-center text-[9px] font-bold text-cyan-200">
            {activeActionLabel} 중...
          </div>
        )}

        {/* Ward Procedures Drop-up Button */}
        <button
          type="button"
          onClick={() => {
            setWardMenuOpen((v) => !v);
            setLogsOpen(false);
          }}
          className={`flex flex-col items-center justify-center rounded-lg border px-1.5 py-2 text-center transition ${
            wardMenuOpen
              ? 'border-amber-400 bg-amber-950/70 text-amber-100'
              : 'border-slate-700/90 bg-[#151e2c] text-slate-200 hover:border-amber-400/60 hover:bg-[#1a2638]'
          }`}
        >
          <div className="flex items-center gap-0.5">
            <Stethoscope className="h-3.5 w-3.5 text-amber-300" />
            <ChevronUp
              className={`h-3 w-3 transition-transform ${wardMenuOpen ? 'rotate-180' : ''}`}
            />
          </div>
          <span className="mt-0.5 text-[10.5px] font-extrabold leading-tight">병동 처치</span>
        </button>

        {/* Compact Log Drawer Trigger */}
        <button
          type="button"
          onClick={() => {
            setLogsOpen((v) => !v);
            setWardMenuOpen(false);
          }}
          className={`flex items-center justify-center gap-1 rounded border px-1 py-1 text-[9.5px] font-semibold transition ${
            logsOpen
              ? 'border-sky-400 bg-sky-950/70 text-sky-200'
              : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
          }`}
          title="최근 임상 처치 및 알람 기록 보기"
        >
          <ScrollText className="h-3 w-3" />
          <span>기록</span>
        </button>

        {/* Drop-Up Menu: Ward Clinical Actions */}
        {wardMenuOpen && (
          <div className="absolute bottom-14 left-[90px] z-30 w-60 rounded-xl border border-slate-700 bg-[#0e1623]/98 p-2 shadow-2xl backdrop-blur-xs">
            <div className="mb-1.5 flex items-center justify-between border-b border-slate-800 pb-1">
              <span className="text-[11px] font-bold text-slate-200">병동 침습·응급 처치</span>
              <button
                type="button"
                onClick={() => setWardMenuOpen(false)}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              {WARD_ACTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.type}
                    type="button"
                    disabled={isCoolingDown}
                    onClick={() => {
                      performClinicalAction(item.type);
                      setWardMenuOpen(false);
                    }}
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                      isCoolingDown
                        ? 'cursor-not-allowed border-slate-800 bg-slate-900/60 text-slate-500 opacity-60'
                        : item.tone
                    }`}
                  >
                    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div>
                      <div className="text-xs font-bold leading-tight">{item.label}</div>
                      <div className="mt-0.5 text-[10px] opacity-80">{item.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Popover: Recent Clinical Logs */}
        {logsOpen && (
          <div className="absolute bottom-0 left-[90px] z-30 w-80 rounded-xl border border-slate-700 bg-[#0a101a]/98 p-2.5 shadow-2xl">
            <div className="mb-1.5 flex items-center justify-between border-b border-slate-800 pb-1">
              <span className="text-[11px] font-bold text-slate-200">실시간 임상 이벤트 로그</span>
              <button
                type="button"
                onClick={() => setLogsOpen(false)}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto font-mono text-[10.5px]">
              {logs.slice(0, 14).map((log) => (
                <div key={log.id} className="leading-snug text-slate-300">
                  <span className="mr-1.5 text-slate-500">[{log.timestampSec.toFixed(1)}s]</span>
                  <span
                    className={
                      log.category === 'action'
                        ? 'text-cyan-300'
                        : log.category === 'event'
                          ? 'font-semibold text-orange-300'
                          : log.category === 'alarm'
                            ? 'text-amber-300'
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
        )}
      </div>
    </div>
  );
}

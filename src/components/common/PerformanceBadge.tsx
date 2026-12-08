import { useEffect, useState } from 'react';
import { useVentilatorStore } from '../../store/useVentilatorStore';

interface MemoryInfo {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

type PerformanceWithMemory = Performance & {
  memory?: MemoryInfo;
};

interface PerfStats {
  fps: number;
  heapMb: number | null;
}

function readHeapMb(): number | null {
  const perf = performance as PerformanceWithMemory;
  if (!perf.memory || typeof perf.memory.usedJSHeapSize !== 'number') {
    return null;
  }
  return Math.round(perf.memory.usedJSHeapSize / (1024 * 1024));
}

/**
 * Lightweight, unobtrusive diagnostics pill in the top-right header.
 * Updates React state at most once per second and toggles 2D Low-Power mode on click.
 */
export function PerformanceBadge() {
  const isLowPower2DMode = useVentilatorStore((s) => s.isLowPower2DMode);
  const webglContextLost = useVentilatorStore((s) => s.webglContextLost);
  const toggleLowPower2DMode = useVentilatorStore((s) => s.toggleLowPower2DMode);

  const [stats, setStats] = useState<PerfStats>(() => ({
    fps: 60,
    heapMb: typeof performance !== 'undefined' ? readHeapMb() : null,
  }));

  useEffect(() => {
    let rafId = 0;
    let isDisposed = false;
    let frameCount = 0;
    let lastSampleTime = performance.now();

    const loop = (now: number) => {
      if (isDisposed) return;

      if (!document.hidden) {
        frameCount++;
      }

      const elapsed = now - lastSampleTime;
      if (elapsed >= 1000) {
        const fps = document.hidden ? 0 : Math.min(240, Math.round((frameCount * 1000) / elapsed));
        frameCount = 0;
        lastSampleTime = now;
        const heapMb = readHeapMb();
        setStats((prev) => {
          if (prev.fps === fps && prev.heapMb === heapMb) return prev;
          return { fps, heapMb };
        });
      }

      rafId = requestAnimationFrame(loop);
    };

    const handleVisibilityChange = () => {
      frameCount = 0;
      lastSampleTime = performance.now();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    rafId = requestAnimationFrame(loop);

    return () => {
      isDisposed = true;
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const modeLabel = isLowPower2DMode
    ? '2D절전'
    : webglContextLost
      ? 'WebGL: 복구중'
      : 'WebGL: 정상';

  const dotClass = isLowPower2DMode
    ? 'bg-sky-400'
    : webglContextLost
      ? 'bg-amber-400 animate-pulse'
      : 'bg-emerald-400';

  return (
    <button
      type="button"
      onClick={toggleLowPower2DMode}
      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-900/85 px-2 py-1 font-mono text-[10px] font-medium text-slate-300 transition hover:border-cyan-500/60 hover:bg-slate-800 hover:text-white"
      title={
        isLowPower2DMode
          ? '현재 2D 절전 모드 — 클릭 시 [3D 시진 모드]로 전환'
          : '현재 3D WebGL 모드 — 클릭 시 [2D 절전 모드]로 전환'
      }
    >
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${dotClass}`} />
      <span>{stats.fps} FPS</span>
      <span className="text-slate-600">|</span>
      <span className={isLowPower2DMode ? 'text-sky-300' : webglContextLost ? 'text-amber-300' : 'text-emerald-300'}>
        {modeLabel}
      </span>
      {stats.heapMb !== null && (
        <>
          <span className="text-slate-600">|</span>
          <span className="text-slate-400">{stats.heapMb} MB</span>
        </>
      )}
    </button>
  );
}

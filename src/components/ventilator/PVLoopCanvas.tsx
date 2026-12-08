import { useEffect, useRef } from 'react';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { clamp } from '../../utils/physiologyEngine';

const MAX_PRESSURE = 40;
const MAX_VOLUME = 25;
const INSP_STEPS = 44;
const EXP_STEPS = 44;
const MAX_LOOP_POINTS = INSP_STEPS + 1 + EXP_STEPS + 1 + 1; // +1 optional open leak point = 91
const FPS_WINDOW_SIZE = 30;
const SLOW_FRAME_THRESHOLD_MS = 28;
const RECOVER_FRAME_THRESHOLD_MS = 22;
const THROTTLED_DRAW_INTERVAL_MS = 32;

interface PVLoopMeta {
  pointCount: number;
  activeCount: number;
  peep: number;
  endExpVol: number;
  hasBirdsBeak: boolean;
  isSevereBeak: boolean;
  hasOpenLeak: boolean;
  cdyn: number;
}

const _loopPressures = new Float32Array(MAX_LOOP_POINTS);
const _loopVolumes = new Float32Array(MAX_LOOP_POINTS);
const _loopMeta: PVLoopMeta = {
  pointCount: 0,
  activeCount: 1,
  peep: 5,
  endExpVol: 0,
  hasBirdsBeak: false,
  isSevereBeak: false,
  hasOpenLeak: false,
  cdyn: 0,
};

/**
 * Generates one full Pressure-Volume (P-V) breath loop trajectory into pre-allocated
 * Float32Array buffers (zero per-frame heap allocations).
 */
function buildPVLoopInto(phaseNorm: number, outP: Float32Array, outV: Float32Array, meta: PVLoopMeta): void {
  const { ventMode, settings, pathology, vitals, suctionPhase } = useVentilatorStore.getState();
  const { pcAbovePeep, peep, rr, ti } = settings;
  const { weightKg, compliance, resistance, leakRatio, ettObstruction } = pathology;

  if (suctionPhase === 'suction') {
    outP[0] = 0;
    outV[0] = 0;
    meta.pointCount = 1;
    meta.activeCount = 1;
    meta.peep = 0;
    meta.endExpVol = 0;
    meta.hasBirdsBeak = false;
    meta.isSevereBeak = false;
    meta.hasOpenLeak = false;
    meta.cdyn = vitals.dynamicCompliance;
    return;
  }

  const cycleTime = 60 / Math.max(15, rr);
  const effectiveTi = Math.min(ti, cycleTime * 0.75);
  const tiFrac = clamp(effectiveTi / cycleTime, 0.15, 0.75);

  const tau = Math.max(0.03, compliance * weightKg * 0.001 * resistance);
  const effectiveSetPip = ventMode === 'PRVC' ? vitals.regulatedPip : peep + pcAbovePeep;
  const drivingP = Math.max(1, effectiveSetPip - peep);
  const fillFactor = 1 - Math.exp(-effectiveTi / tau);
  const vti = clamp(drivingP * (compliance * weightKg) * fillFactor, 0.5, MAX_VOLUME - 0.8);

  const peakP = clamp(vitals.measuredPip || effectiveSetPip + ettObstruction * 17, peep + 2, MAX_PRESSURE - 0.5);
  const dP = Math.max(2, peakP - peep);

  // Hysteresis width scales proportionally with airway resistance
  const resNorm = clamp((resistance - 50) / 260, 0, 1);
  const inspExp = 1.2 + resNorm * 1.65;
  const expVolExp = 0.72 / (1 + resNorm * 1.15);

  // Overdistension: Bird's Beak Sign when measuredPip > 26 or vtePerKg > 7.0
  const hasBirdsBeak = vitals.measuredPip > 26 || vitals.vtePerKg > 7.0;
  const isSevereBeak = vitals.measuredPip > 30 || vitals.vtePerKg > 8.0;
  const beakStrength = hasBirdsBeak
    ? Math.max(
        clamp((vitals.measuredPip - 26) / 10, 0.38, 1),
        clamp((vitals.vtePerKg - 7.0) / 3.0, 0.38, 1)
      )
    : 0;

  // Open Leak Loop when leakRatio > 0.2
  const hasOpenLeak = leakRatio > 0.2;
  const endExpVol = hasOpenLeak ? vti * leakRatio : 0;

  // Optional subtle spontaneous trigger notch at end-expiration when asynchrony > 0.25
  const asyncLevel = vitals.asynchronyIntensity;
  const triggerNotch =
    asyncLevel > 0.25 ? 1.5 + clamp((asyncLevel - 0.25) / 0.75, 0, 1) * 1.8 : 0;

  let writeIdx = 0;

  for (let i = 0; i <= INSP_STEPS; i++) {
    const u = i / INSP_STEPS;
    let p: number;
    let v: number;

    if (hasBirdsBeak && u > 0.62) {
      const b = (u - 0.62) / 0.38;
      const baseP = peep + dP * Math.pow(0.62, 0.78);
      const targetTipP = Math.min(MAX_PRESSURE - 0.4, peakP + beakStrength * 3.8);
      p = baseP + (targetTipP - baseP) * Math.pow(b, 0.92);

      const baseV = vti * Math.pow(0.62, inspExp);
      const plateauV = vti * (0.94 + 0.06 * Math.pow(b, 0.42));
      v = baseV + (plateauV - baseV) * Math.min(1, b * 1.25);
    } else {
      p = peep + dP * Math.pow(u, 0.78);
      v = vti * Math.pow(u, inspExp);
    }

    outP[writeIdx] = clamp(p, 0, MAX_PRESSURE);
    outV[writeIdx] = clamp(v, 0, MAX_VOLUME);
    writeIdx++;
  }

  const tipP = outP[writeIdx - 1];
  const tipV = outV[writeIdx - 1];

  for (let i = 0; i <= EXP_STEPS; i++) {
    const u = i / EXP_STEPS;
    let p: number;
    let v: number;

    if (hasBirdsBeak && u < 0.22) {
      const b = u / 0.22;
      const inflectionP = peep + dP * Math.pow(0.66, 0.78);
      p = tipP - (tipP - inflectionP) * b;
      v = tipV - vti * 0.045 * b;
    } else {
      const effU = hasBirdsBeak ? (u - 0.22) / 0.78 : u;
      const startP = hasBirdsBeak ? peep + dP * Math.pow(0.66, 0.78) : tipP;
      const startV = hasBirdsBeak ? tipV - vti * 0.045 : tipV;

      p = peep + (startP - peep) * Math.pow(1 - effU, 1.55);
      v = endExpVol + (startV - endExpVol) * Math.pow(1 - effU, expVolExp);
    }

    if (asyncLevel > 0.55 && u > 0.28 && u < 0.68) {
      const fightAmp = clamp((asyncLevel - 0.55) / 0.45, 0, 1);
      const env = Math.sin(((u - 0.28) / 0.4) * Math.PI);
      p += Math.sin(u * 42) * 1.6 * fightAmp * env;
    }

    if (triggerNotch > 0 && u > 0.88) {
      const trigEnv = Math.sin(((u - 0.88) / 0.12) * Math.PI);
      p = Math.max(0.2, p - triggerNotch * trigEnv);
    }

    outP[writeIdx] = clamp(p, 0, MAX_PRESSURE);
    outV[writeIdx] = clamp(v, 0, MAX_VOLUME);
    writeIdx++;
  }

  if (hasOpenLeak) {
    outP[writeIdx] = peep;
    outV[writeIdx] = 0;
    writeIdx++;
  }

  let activeFloatIdx: number;
  if (phaseNorm <= tiFrac) {
    const uInsp = phaseNorm / Math.max(0.05, tiFrac);
    activeFloatIdx = uInsp * INSP_STEPS;
  } else {
    const uExp = (phaseNorm - tiFrac) / Math.max(0.05, 1 - tiFrac);
    activeFloatIdx = INSP_STEPS + 1 + uExp * EXP_STEPS;
  }

  meta.pointCount = writeIdx;
  meta.activeCount = clamp(Math.floor(activeFloatIdx) + 1, 1, writeIdx);
  meta.peep = peep;
  meta.endExpVol = endExpVol;
  meta.hasBirdsBeak = hasBirdsBeak;
  meta.isSevereBeak = isSevereBeak;
  meta.hasOpenLeak = hasOpenLeak;
  meta.cdyn = vitals.dynamicCompliance;
}

export function PVLoopCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cdynRef = useRef<HTMLSpanElement | null>(null);
  const badgeRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let isDisposed = false;
    let currentDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let lastFrameTime = performance.now();
    let lastDrawTime = 0;
    let lastBadgeMode = '';
    let lastCdynDisplay = '';

    const frameTimes = new Float32Array(FPS_WINDOW_SIZE);
    frameTimes.fill(16.67);
    let frameTimeIdx = 0;
    let frameTimeSum = FPS_WINDOW_SIZE * 16.67;
    let isThrottled30Fps = false;

    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      currentDpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const targetW = Math.floor(rect.width * currentDpr);
      const targetH = Math.floor(rect.height * currentDpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      lastDrawTime = 0;
    };

    resize();
    const observer = new ResizeObserver(resize);
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    const renderLoop = (now: number) => {
      if (isDisposed) return;

      const rawDeltaMs = now - lastFrameTime;
      lastFrameTime = now;

      if (rawDeltaMs > 0 && rawDeltaMs < 250) {
        frameTimeSum -= frameTimes[frameTimeIdx];
        frameTimes[frameTimeIdx] = rawDeltaMs;
        frameTimeSum += rawDeltaMs;
        frameTimeIdx = (frameTimeIdx + 1) % FPS_WINDOW_SIZE;

        const avgFrameMs = frameTimeSum / FPS_WINDOW_SIZE;
        if (!isThrottled30Fps && avgFrameMs > SLOW_FRAME_THRESHOLD_MS) {
          isThrottled30Fps = true;
        } else if (isThrottled30Fps && avgFrameMs < RECOVER_FRAME_THRESHOLD_MS) {
          isThrottled30Fps = false;
        }
      }

      if (!isThrottled30Fps || now - lastDrawTime >= THROTTLED_DRAW_INTERVAL_MS) {
        lastDrawTime = now;
        const state = useVentilatorStore.getState();
        const cycleTime = 60 / Math.max(15, state.settings.rr);
        const phaseNorm = (state.elapsedSec % cycleTime) / cycleTime;

        buildPVLoopInto(phaseNorm, _loopPressures, _loopVolumes, _loopMeta);

        // Update live header DOM text without triggering React re-renders
        if (cdynRef.current) {
          const nextCdyn = `${_loopMeta.cdyn.toFixed(2)} mL/cmH2O`;
          if (nextCdyn !== lastCdynDisplay) {
            lastCdynDisplay = nextCdyn;
            cdynRef.current.textContent = nextCdyn;
          }
        }
        if (badgeRef.current) {
          const nextMode = _loopMeta.hasBirdsBeak
            ? _loopMeta.isSevereBeak
              ? 'severe_beak'
              : 'beak'
            : _loopMeta.hasOpenLeak
              ? 'leak'
              : 'normal';
          if (nextMode !== lastBadgeMode) {
            lastBadgeMode = nextMode;
            if (nextMode === 'severe_beak') {
              badgeRef.current.textContent = "BIRD'S BEAK · 과팽창";
              badgeRef.current.className =
                'rounded border border-red-500/70 bg-red-950/80 px-1.5 py-0.5 text-[9px] font-bold text-red-300';
            } else if (nextMode === 'beak') {
              badgeRef.current.textContent = "BIRD'S BEAK · 과팽창";
              badgeRef.current.className =
                'rounded border border-orange-500/70 bg-orange-950/80 px-1.5 py-0.5 text-[9px] font-bold text-orange-300';
            } else if (nextMode === 'leak') {
              badgeRef.current.textContent = 'OPEN LOOP · 누출';
              badgeRef.current.className =
                'rounded border border-amber-500/70 bg-amber-950/80 px-1.5 py-0.5 text-[9px] font-bold text-amber-300';
            } else {
              badgeRef.current.textContent = 'NORMAL';
              badgeRef.current.className =
                'rounded border border-cyan-500/40 bg-cyan-950/60 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-300';
            }
          }
        }

        const canvas = canvasRef.current;
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const w = canvas.width;
            const h = canvas.height;
            const dpr = currentDpr;

            const padLeft = 32 * dpr;
            const padRight = 12 * dpr;
            const padTop = 30 * dpr;
            const padBottom = 24 * dpr;
            const plotW = Math.max(10, w - padLeft - padRight);
            const plotH = Math.max(10, h - padTop - padBottom);

            ctx.clearRect(0, 0, w, h);

            // Grid lines (Pressure 0..40 step 10, Volume 0..25 step 5)
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
            ctx.lineWidth = 1;
            for (let p = 0; p <= MAX_PRESSURE; p += 10) {
              const x = padLeft + (p / MAX_PRESSURE) * plotW;
              ctx.beginPath();
              ctx.moveTo(x, padTop);
              ctx.lineTo(x, padTop + plotH);
              ctx.stroke();
            }
            for (let v = 0; v <= MAX_VOLUME; v += 5) {
              const y = padTop + plotH * (1 - v / MAX_VOLUME);
              ctx.beginPath();
              ctx.moveTo(padLeft, y);
              ctx.lineTo(padLeft + plotW, y);
              ctx.stroke();
            }

            // PEEP vertical reference dashed line
            const peepX = padLeft + (clamp(_loopMeta.peep, 0, MAX_PRESSURE) / MAX_PRESSURE) * plotW;
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
            ctx.setLineDash([3 * dpr, 3 * dpr]);
            ctx.beginPath();
            ctx.moveTo(peepX, padTop);
            ctx.lineTo(peepX, padTop + plotH);
            ctx.stroke();
            ctx.setLineDash([]);

            // Axes frame & ticks
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
            ctx.lineWidth = 1 * dpr;
            ctx.beginPath();
            ctx.moveTo(padLeft, padTop);
            ctx.lineTo(padLeft, padTop + plotH);
            ctx.lineTo(padLeft + plotW, padTop + plotH);
            ctx.stroke();

            ctx.fillStyle = '#64748b';
            ctx.font = `${9 * dpr}px ui-monospace, SFMono-Regular, monospace`;
            ctx.textAlign = 'right';
            for (let v = 0; v <= MAX_VOLUME; v += 5) {
              const vy = padTop + plotH * (1 - v / MAX_VOLUME);
              ctx.fillText(String(v), padLeft - 4 * dpr, vy + 3 * dpr);
            }

            ctx.textAlign = 'center';
            for (let p = 0; p <= MAX_PRESSURE; p += 10) {
              const px = padLeft + (p / MAX_PRESSURE) * plotW;
              ctx.fillText(String(p), px, padTop + plotH + 11 * dpr);
            }
            ctx.fillStyle = '#94a3b8';
            ctx.fillText('Pressure (cmH2O)', padLeft + plotW / 2, padTop + plotH + 21 * dpr);

            const strokeColor = _loopMeta.isSevereBeak
              ? '#ef4444'
              : _loopMeta.hasBirdsBeak
                ? '#f97316'
                : '#38bdf8';
            const ghostColor = _loopMeta.isSevereBeak
              ? 'rgba(239, 68, 68, 0.22)'
              : _loopMeta.hasBirdsBeak
                ? 'rgba(249, 115, 22, 0.24)'
                : 'rgba(56, 189, 248, 0.2)';
            const fillColor = _loopMeta.isSevereBeak
              ? 'rgba(239, 68, 68, 0.12)'
              : _loopMeta.hasBirdsBeak
                ? 'rgba(249, 115, 22, 0.12)'
                : 'rgba(56, 189, 248, 0.1)';

            // 1. Ghost full loop (previous breath reference)
            const ptCount = _loopMeta.pointCount;
            if (ptCount > 1) {
              ctx.beginPath();
              for (let idx = 0; idx < ptCount; idx++) {
                const x = padLeft + (clamp(_loopPressures[idx], 0, MAX_PRESSURE) / MAX_PRESSURE) * plotW;
                const y = padTop + plotH * (1 - clamp(_loopVolumes[idx], 0, MAX_VOLUME) / MAX_VOLUME);
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.fillStyle = fillColor;
              ctx.fill();
              ctx.strokeStyle = ghostColor;
              ctx.lineWidth = 1.5 * dpr;
              ctx.stroke();
            }

            // 2. Open leak vertical drop emphasis if leakRatio > 0.2
            if (_loopMeta.hasOpenLeak && _loopMeta.endExpVol > 0.3) {
              const dropX = peepX;
              const dropTopY =
                padTop + plotH * (1 - clamp(_loopMeta.endExpVol, 0, MAX_VOLUME) / MAX_VOLUME);
              const dropBotY = padTop + plotH;
              ctx.save();
              ctx.strokeStyle = '#fbbf24';
              ctx.lineWidth = 2 * dpr;
              ctx.setLineDash([4 * dpr, 3 * dpr]);
              ctx.beginPath();
              ctx.moveTo(dropX, dropTopY);
              ctx.lineTo(dropX, dropBotY);
              ctx.stroke();
              ctx.restore();
            }

            // 3. Active live breath trajectory
            const activeCount = _loopMeta.activeCount;
            if (activeCount > 1) {
              ctx.beginPath();
              for (let idx = 0; idx < activeCount; idx++) {
                const x = padLeft + (clamp(_loopPressures[idx], 0, MAX_PRESSURE) / MAX_PRESSURE) * plotW;
                const y = padTop + plotH * (1 - clamp(_loopVolumes[idx], 0, MAX_VOLUME) / MAX_VOLUME);
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.strokeStyle = strokeColor;
              ctx.lineWidth = 2.4 * dpr;
              ctx.lineJoin = 'round';
              ctx.lineCap = 'round';
              ctx.stroke();
            }

            // 4. Current (P, V) cursor dot
            const headIdx = activeCount > 0 ? activeCount - 1 : 0;
            if (ptCount > 0) {
              const hx = padLeft + (clamp(_loopPressures[headIdx], 0, MAX_PRESSURE) / MAX_PRESSURE) * plotW;
              const hy =
                padTop + plotH * (1 - clamp(_loopVolumes[headIdx], 0, MAX_VOLUME) / MAX_VOLUME);
              ctx.beginPath();
              ctx.arc(hx, hy, 4.5 * dpr, 0, Math.PI * 2);
              ctx.fillStyle = strokeColor;
              ctx.globalAlpha = 0.35;
              ctx.fill();
              ctx.globalAlpha = 1;

              ctx.beginPath();
              ctx.arc(hx, hy, 2.7 * dpr, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.fill();
            }
          }
        }
      }

      rafId = requestAnimationFrame(renderLoop);
    };

    rafId = requestAnimationFrame(renderLoop);

    return () => {
      isDisposed = true;
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
      }
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative flex h-full w-full flex-col overflow-hidden rounded-lg border border-slate-800/90 bg-[#08101c]"
    >
      {/* Header Overlay */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-1 px-2.5 pt-1.5">
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="font-semibold text-slate-200">P-V Loop</span>
          <span className="font-mono text-[10px] text-cyan-300">
            Cdyn <span ref={cdynRef}>--</span>
          </span>
        </div>
        <span
          ref={badgeRef}
          className="rounded border border-cyan-500/40 bg-cyan-950/60 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-300"
        >
          NORMAL
        </span>
      </div>

      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}

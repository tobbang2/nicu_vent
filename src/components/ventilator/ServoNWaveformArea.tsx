import { useEffect, useRef, useState } from 'react';
import { Activity, GitCommitHorizontal } from 'lucide-react';
import { useVentilatorStore } from '../../store/useVentilatorStore';
import { clamp } from '../../utils/physiologyEngine';
import { PVLoopCanvas } from './PVLoopCanvas';

interface SamplePoint {
  pressure: number;
  flow: number;
  volume: number;
}

type WaveformViewMode = 'traces3' | 'loops2';

const SWEEP_SECONDS = 8;
const BUFFER_SIZE = 360;
const GAP_COUNT = 8;
const FPS_WINDOW_SIZE = 30;
const SLOW_FRAME_THRESHOLD_MS = 28;
const RECOVER_FRAME_THRESHOLD_MS = 22;
const THROTTLED_DRAW_INTERVAL_MS = 32;

const _sampleScratch: SamplePoint = {
  pressure: 4,
  flow: 0,
  volume: 0,
};

function computeBreathSampleInto(
  phaseTime: number,
  out: SamplePoint,
  latchedPrvcPip: number | null
): void {
  const { ventMode, settings, pathology, vitals, suctionPhase } = useVentilatorStore.getState();

  // Circuit open during Suction Support Phase 2
  if (suctionPhase === 'suction') {
    out.pressure = 0;
    out.flow = 0;
    out.volume = 0;
    return;
  }

  const { pcAbovePeep, peep, rr, ti } = settings;
  const { weightKg, compliance, resistance, leakRatio, ettObstruction } = pathology;

  const cycleTime = 60 / rr;
  const effectiveTi = Math.min(ti, cycleTime * 0.75);
  const tCycle = phaseTime % cycleTime;

  const tau = Math.max(0.03, compliance * weightKg * 0.001 * resistance);
  const effectiveSetPip =
    ventMode === 'PRVC' ? (latchedPrvcPip ?? vitals.regulatedPip) : peep + pcAbovePeep;
  const drivingPressure = Math.max(0, effectiveSetPip - peep);
  const fillFactor = 1 - Math.exp(-effectiveTi / tau);
  const vti = drivingPressure * (compliance * weightKg) * fillFactor;
  const vte = vti * (1 - leakRatio);

  // Peak inspiratory flow in L/min: (dP / R) * 60
  const peakInspFlow = (drivingPressure / Math.max(40, resistance)) * 60;
  const expTime = Math.max(0.1, cycleTime - effectiveTi);
  const asyncLevel = vitals.asynchronyIntensity;

  if (tCycle <= effectiveTi) {
    // Inspiratory phase
    const normInsp = tCycle / Math.max(0.05, effectiveTi);
    const rise = 1 - Math.exp(-tCycle / Math.max(0.02, tau * 0.45));
    const obstructionOvershoot = ettObstruction * 17 * (0.65 + 0.35 * normInsp);
    let pressure = peep + drivingPressure * rise + obstructionOvershoot * rise;

    // Decelerating inspiratory flow (+)
    let flow = peakInspFlow * Math.exp(-tCycle / tau);

    if (asyncLevel > 0.55) {
      const fight = clamp((asyncLevel - 0.55) / 0.45, 0, 1);
      const breathIdx = Math.floor(phaseTime / cycleTime);
      const ripple = Math.sin(normInsp * Math.PI * 5 + breathIdx * 1.7);
      pressure += ripple * 0.9 * fight;
      flow += ripple * 1.2 * fight;
    }

    const inspVolProgress = (1 - Math.exp(-tCycle / tau)) / Math.max(0.05, fillFactor);
    const volume = vti * Math.min(1, inspVolProgress);

    out.pressure = pressure;
    out.flow = flow;
    out.volume = volume;
  } else {
    // Expiratory phase
    const tExp = tCycle - effectiveTi;
    const peakBreathPip = effectiveSetPip + ettObstruction * 17;
    let pressure = peep + (peakBreathPip - peep) * Math.exp(-tExp / 0.06);

    const expTau = Math.max(0.05, tau * 1.15);
    const peakExpFlow = -peakInspFlow * (resistance > 150 ? 0.58 : 0.92);
    let flow = peakExpFlow * Math.exp(-tExp / expTau);

    // Spontaneous inspiratory effort notch right before mechanical trigger
    const triggerWindow = Math.min(0.11, expTime * 0.24);
    if (asyncLevel > 0.25 && tExp >= expTime - triggerWindow) {
      const uTrig = clamp((tExp - (expTime - triggerWindow)) / Math.max(0.02, triggerWindow), 0, 1);
      const notchDepth = 1.5 + clamp((asyncLevel - 0.25) / 0.75, 0, 1) * 2.0;
      const notchShape = Math.sin(uTrig * Math.PI);
      pressure -= notchDepth * notchShape;
      flow += (1.8 + notchDepth * 0.6) * notchShape;
    }

    // Patient-ventilator fighting: mid-expiratory irregular sawtooth flow + pressure spikes
    const normExp = tExp / expTime;
    if (asyncLevel > 0.55 && normExp > 0.14 && normExp < 0.84) {
      const fight = clamp((asyncLevel - 0.55) / 0.45, 0, 1);
      const breathIdx = Math.floor(phaseTime / cycleTime);
      const burstCenter = 0.42 + 0.14 * Math.sin(breathIdx * 2.31 + 0.6);
      const breathGain = 0.75 + 0.25 * Math.abs(Math.sin(breathIdx * 4.13));
      const env = Math.exp(-Math.pow((normExp - burstCenter) / 0.15, 2));

      const sawPhase = (tExp * 13 + breathIdx * 0.37) % 1;
      const sawTooth = (3.4 + 4.4 * fight) * (0.25 + 0.75 * sawPhase) * env * breathGain;
      const flutter = Math.sin(tExp * 47 + breathIdx) * 1.1 * fight * env;
      flow += sawTooth + flutter;

      const spikeAmp = (4.0 + 3.0 * fight) * breathGain;
      const spikePulse = Math.pow(Math.max(0, Math.sin(normExp * Math.PI * 7 + breathIdx * 1.9)), 2);
      pressure += spikeAmp * spikePulse * env;
    }

    const expFraction = (1 - Math.exp(-tExp / expTau)) / Math.max(0.2, 1 - Math.exp(-expTime / expTau));
    const clampedExpFrac = Math.min(1, expFraction);
    const residualLeakVolume = vti * leakRatio;
    const volume = Math.max(0, vti - vte * clampedExpFrac);
    const finalVolume = tExp > expTime - 0.025 ? 0 : Math.max(residualLeakVolume * 0.85, volume);

    out.pressure = pressure;
    out.flow = flow;
    out.volume = finalVolume;
  }
}

interface TraceSpec {
  key: keyof SamplePoint;
  title: string;
  unit: string;
  color: string;
  fillColor: string;
  minVal: number;
  maxVal: number;
  zeroLine?: number;
}

// Authentic Getinge Servo-n waveform color palette
const TRACES: TraceSpec[] = [
  {
    key: 'pressure',
    title: 'Pressure',
    unit: 'cmH₂O',
    color: '#facc15',
    fillColor: 'rgba(250, 204, 21, 0.14)',
    minVal: -2,
    maxVal: 42,
    zeroLine: 0,
  },
  {
    key: 'flow',
    title: 'Flow',
    unit: 'L/min',
    color: '#22d3ee',
    fillColor: 'rgba(34, 211, 238, 0.13)',
    minVal: -18,
    maxVal: 18,
    zeroLine: 0,
  },
  {
    key: 'volume',
    title: 'Volume',
    unit: 'mL',
    color: '#3b82f6',
    fillColor: 'rgba(59, 130, 246, 0.15)',
    minVal: 0,
    maxVal: 26,
  },
];

function drawWaveformSegment(
  ctx: CanvasRenderingContext2D,
  data: Float32Array,
  startIdx: number,
  endIdx: number,
  padLeft: number,
  plotW: number,
  padTop: number,
  plotH: number,
  minVal: number,
  invRange: number,
  baselineY: number,
  dpr: number,
  color: string,
  fillColor: string
): void {
  if (endIdx <= startIdx) return;
  const denom = BUFFER_SIZE - 1;
  ctx.beginPath();
  for (let i = startIdx; i < endIdx; i++) {
    const x = padLeft + (i / denom) * plotW;
    const norm = (data[i] - minVal) * invRange;
    const clampedNorm = norm < 0 ? 0 : norm > 1 ? 1 : norm;
    const y = padTop + plotH * (1 - clampedNorm);
    if (i === startIdx) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 2 * dpr;
  ctx.lineJoin = 'round';
  ctx.stroke();

  const lastX = padLeft + ((endIdx - 1) / denom) * plotW;
  const firstX = padLeft + (startIdx / denom) * plotW;
  ctx.lineTo(lastX, baselineY);
  ctx.lineTo(firstX, baselineY);
  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();
}

export function ServoNWaveformArea() {
  const [viewMode, setViewMode] = useState<WaveformViewMode>('traces3');
  const ventMode = useVentilatorStore((s) => s.ventMode);
  const regulatedPip = useVentilatorStore((s) => s.vitals.regulatedPip);
  const targetVtMl = useVentilatorStore((s) => s.settings.targetVtMl);
  const upperPressureLimit = useVentilatorStore((s) => s.settings.upperPressureLimit);
  const suctionPhase = useVentilatorStore((s) => s.suctionPhase);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([null, null, null]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Fixed-length Float32Array ring buffers (Zero-Allocation per frame)
    const pressureBuffer = new Float32Array(BUFFER_SIZE);
    pressureBuffer.fill(useVentilatorStore.getState().settings.peep);
    const flowBuffer = new Float32Array(BUFFER_SIZE);
    const volumeBuffer = new Float32Array(BUFFER_SIZE);
    const traceBuffers: [Float32Array, Float32Array, Float32Array] = [
      pressureBuffer,
      flowBuffer,
      volumeBuffer,
    ];

    const frameTimes = new Float32Array(FPS_WINDOW_SIZE);
    frameTimes.fill(16.67);
    let frameTimeIdx = 0;
    let frameTimeSum = FPS_WINDOW_SIZE * 16.67;
    let isThrottled30Fps = false;

    let writeIdx = 0;
    let simTime = 0;
    let lastFrameTime = performance.now();
    let lastDrawTime = 0;
    let sampleAccumulator = 0;
    const sampleStep = SWEEP_SECONDS / BUFFER_SIZE;
    let currentDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let prevEpoch = useVentilatorStore.getState().sessionEpoch;
    let prevVentMode = useVentilatorStore.getState().ventMode;
    let prevTCycle = 0;
    let latchedPrvcPip = useVentilatorStore.getState().vitals.regulatedPip;
    let rafId = 0;
    let isDisposed = false;

    const resizeCanvases = () => {
      currentDpr = Math.min(window.devicePixelRatio || 1, 1.5);
      for (let idx = 0; idx < canvasRefs.current.length; idx++) {
        const canvas = canvasRefs.current[idx];
        if (!canvas) continue;
        const rect = canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const targetW = Math.floor(rect.width * currentDpr);
        const targetH = Math.floor(rect.height * currentDpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
      }
      lastDrawTime = 0;
    };

    resizeCanvases();
    const observer = new ResizeObserver(resizeCanvases);
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    const renderFrame = (now: number) => {
      if (isDisposed) return;

      const rawDeltaMs = now - lastFrameTime;
      lastFrameTime = now;
      const dt = Math.min(Math.max(rawDeltaMs / 1000, 0), 0.1);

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

      const storeState = useVentilatorStore.getState();

      if (storeState.sessionEpoch !== prevEpoch) {
        prevEpoch = storeState.sessionEpoch;
        prevVentMode = storeState.ventMode;
        latchedPrvcPip = storeState.vitals.regulatedPip;
        prevTCycle = 0;
        pressureBuffer.fill(storeState.settings.peep);
        flowBuffer.fill(0);
        volumeBuffer.fill(0);
        writeIdx = 0;
        simTime = 0;
        sampleAccumulator = 0;
        lastDrawTime = 0;
      }

      if (storeState.ventMode !== prevVentMode) {
        prevVentMode = storeState.ventMode;
        latchedPrvcPip = storeState.vitals.regulatedPip;
      }

      if (storeState.isRunning) {
        const cycleTime = 60 / Math.max(15, storeState.settings.rr);
        sampleAccumulator += dt;
        while (sampleAccumulator >= sampleStep) {
          simTime += sampleStep;
          sampleAccumulator -= sampleStep;
          const tCycle = simTime % cycleTime;
          if (tCycle < prevTCycle) {
            latchedPrvcPip = storeState.vitals.regulatedPip;
          }
          prevTCycle = tCycle;
          computeBreathSampleInto(simTime, _sampleScratch, latchedPrvcPip);
          pressureBuffer[writeIdx] = _sampleScratch.pressure;
          flowBuffer[writeIdx] = _sampleScratch.flow;
          volumeBuffer[writeIdx] = _sampleScratch.volume;
          writeIdx = (writeIdx + 1) % BUFFER_SIZE;
        }
      }

      const shouldDraw = !isThrottled30Fps || now - lastDrawTime >= THROTTLED_DRAW_INTERVAL_MS;
      if (shouldDraw) {
        lastDrawTime = now;
        const dpr = currentDpr;
        const padLeft = 34 * dpr;
        const padRight = 10 * dpr;
        const padTop = 10 * dpr;
        const padBottom = 10 * dpr;
        const denom = BUFFER_SIZE - 1;

        for (let idx = 0; idx < TRACES.length; idx++) {
          const trace = TRACES[idx];
          const canvas = canvasRefs.current[idx];
          if (!canvas) continue;
          const rect = canvas.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          const w = canvas.width;
          const h = canvas.height;
          if (w === 0 || h === 0) continue;

          const plotW = Math.max(10, w - padLeft - padRight);
          const plotH = Math.max(10, h - padTop - padBottom);
          const dynamicMaxVal =
            trace.key === 'volume' &&
            (storeState.vitals.vte > 22 ||
              (storeState.ventMode === 'PRVC' && storeState.settings.targetVtMl > 22))
              ? 42
              : trace.maxVal;
          const invRange = 1 / (dynamicMaxVal - trace.minVal);

          ctx.clearRect(0, 0, w, h);

          // Servo-n subtle dark grid
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
          ctx.lineWidth = 1;
          for (let i = 0; i <= 4; i++) {
            const y = padTop + (plotH * i) / 4;
            ctx.beginPath();
            ctx.moveTo(padLeft, y);
            ctx.lineTo(w - padRight, y);
            ctx.stroke();
          }
          for (let i = 0; i <= 8; i++) {
            const x = padLeft + (plotW * i) / 8;
            ctx.beginPath();
            ctx.moveTo(x, padTop);
            ctx.lineTo(x, h - padBottom);
            ctx.stroke();
          }

          if (trace.zeroLine !== undefined) {
            const normZero = (trace.zeroLine - trace.minVal) * invRange;
            const yZero = padTop + plotH * (1 - clamp(normZero, 0, 1));
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
            ctx.setLineDash([4 * dpr, 4 * dpr]);
            ctx.beginPath();
            ctx.moveTo(padLeft, yZero);
            ctx.lineTo(w - padRight, yZero);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Y-axis scale labels
          ctx.fillStyle = '#64748b';
          ctx.font = `${9.5 * dpr}px ui-monospace, SFMono-Regular, monospace`;
          ctx.textAlign = 'right';
          ctx.fillText(String(dynamicMaxVal), padLeft - 5 * dpr, padTop + 8 * dpr);
          ctx.fillText(
            trace.zeroLine !== undefined ? '0' : String(Math.round((dynamicMaxVal + trace.minVal) / 2)),
            padLeft - 5 * dpr,
            padTop + plotH / 2 + 3 * dpr
          );
          ctx.fillText(String(trace.minVal), padLeft - 5 * dpr, h - padBottom);

          // PRVC reference lines: Max Allowed PIP on Pressure trace & Target VT on Volume trace
          if (storeState.ventMode === 'PRVC') {
            if (trace.key === 'pressure') {
              const prvcMaxPip = Math.max(8, storeState.settings.upperPressureLimit - 5);
              const normMax = (prvcMaxPip - trace.minVal) * invRange;
              if (normMax >= 0 && normMax <= 1) {
                const yLimit = padTop + plotH * (1 - normMax);
                ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
                ctx.lineWidth = 1 * dpr;
                ctx.setLineDash([5 * dpr, 4 * dpr]);
                ctx.beginPath();
                ctx.moveTo(padLeft, yLimit);
                ctx.lineTo(w - padRight, yLimit);
                ctx.stroke();
                ctx.setLineDash([]);
              }
            } else if (trace.key === 'volume') {
              const normVt = (storeState.settings.targetVtMl - trace.minVal) * invRange;
              if (normVt >= 0 && normVt <= 1) {
                const yTarget = padTop + plotH * (1 - normVt);
                ctx.strokeStyle = 'rgba(34, 211, 238, 0.6)';
                ctx.lineWidth = 1.2 * dpr;
                ctx.setLineDash([5 * dpr, 4 * dpr]);
                ctx.beginPath();
                ctx.moveTo(padLeft, yTarget);
                ctx.lineTo(w - padRight, yTarget);
                ctx.stroke();
                ctx.setLineDash([]);
              }
            }
          }

          const data = traceBuffers[idx];
          const baselineNorm = ((trace.zeroLine ?? trace.minVal) - trace.minVal) * invRange;
          const baselineY = padTop + plotH * (1 - clamp(baselineNorm, 0, 1));

          const gapEnd = (writeIdx + GAP_COUNT) % BUFFER_SIZE;
          if (writeIdx < gapEnd) {
            drawWaveformSegment(
              ctx,
              data,
              0,
              writeIdx,
              padLeft,
              plotW,
              padTop,
              plotH,
              trace.minVal,
              invRange,
              baselineY,
              dpr,
              trace.color,
              trace.fillColor
            );
            drawWaveformSegment(
              ctx,
              data,
              gapEnd,
              BUFFER_SIZE,
              padLeft,
              plotW,
              padTop,
              plotH,
              trace.minVal,
              invRange,
              baselineY,
              dpr,
              trace.color,
              trace.fillColor
            );
          } else {
            drawWaveformSegment(
              ctx,
              data,
              gapEnd,
              writeIdx,
              padLeft,
              plotW,
              padTop,
              plotH,
              trace.minVal,
              invRange,
              baselineY,
              dpr,
              trace.color,
              trace.fillColor
            );
          }

          // Sweep cursor dot
          const lastSampleIdx = (writeIdx - 1 + BUFFER_SIZE) % BUFFER_SIZE;
          const cursorNorm = clamp((data[lastSampleIdx] - trace.minVal) * invRange, 0, 1);
          const cursorX = padLeft + (writeIdx / denom) * plotW;
          const cursorY = padTop + plotH * (1 - cursorNorm);
          ctx.beginPath();
          ctx.arc(cursorX, cursorY, 3 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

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
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0b0f14] p-1.5"
    >
      {/* Top-right Servo-n Waveform View Switcher Tabs */}
      <div className="mb-1 flex items-center justify-between px-1">
        <div className="flex items-center gap-2 text-[10px] text-slate-400">
          <span className="font-mono uppercase tracking-wider text-slate-500">
            8s Sweep · Real-time Mechanics
          </span>
          {suctionPhase === 'suction' && (
            <span className="animate-pulse rounded border border-amber-400/70 bg-amber-950/70 px-1.5 py-0.5 font-semibold text-amber-300">
              회로 개방 (Suction Open)
            </span>
          )}
        </div>

        <div
          className="inline-flex rounded border border-slate-700/80 bg-[#101620] p-0.5 text-[10px]"
          role="tablist"
          aria-label="파형 화면 전환"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'traces3'}
            onClick={() => setViewMode('traces3')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold transition ${
              viewMode === 'traces3'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="h-3 w-3" />
            3파형 기본
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'loops2'}
            onClick={() => setViewMode('loops2')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold transition ${
              viewMode === 'loops2'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitCommitHorizontal className="h-3 w-3" />
            2파형 + P-V 루프
          </button>
        </div>
      </div>

      {/* Main Waveform + Optional P-V Loop Split */}
      <div className="flex min-h-0 flex-1 gap-1.5">
        <div
          className={`flex min-h-0 flex-col gap-1 ${
            viewMode === 'loops2' ? 'w-[58%]' : 'w-full'
          }`}
        >
          {TRACES.map((trace, idx) => {
            const hiddenInLoops = viewMode === 'loops2' && trace.key === 'volume';
            return (
              <div
                key={trace.key}
                className={`relative flex-1 overflow-hidden rounded border border-slate-800/90 bg-[#0d131c] ${
                  hiddenInLoops ? 'hidden' : 'block'
                }`}
              >
                <div className="pointer-events-none absolute left-10 top-1 z-10 flex items-center gap-1.5 text-[11px]">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: trace.color }}
                  />
                  <span className="font-bold tracking-wide" style={{ color: trace.color }}>
                    {trace.title}
                  </span>
                  <span className="text-[10px] text-slate-400">{trace.unit}</span>
                  {ventMode === 'PRVC' && trace.key === 'pressure' && (
                    <span className="ml-1 rounded border border-amber-400/40 bg-amber-950/60 px-1.5 py-0.2 font-mono text-[9.5px] font-semibold text-amber-200">
                      Reg {regulatedPip.toFixed(1)} · Max {Math.max(8, upperPressureLimit - 5)}
                    </span>
                  )}
                  {ventMode === 'PRVC' && trace.key === 'volume' && (
                    <span className="ml-1 rounded border border-cyan-400/40 bg-cyan-950/60 px-1.5 py-0.2 font-mono text-[9.5px] font-semibold text-cyan-200">
                      Target VT {targetVtMl.toFixed(1)} mL
                    </span>
                  )}
                </div>
                <canvas
                  ref={(el) => {
                    canvasRefs.current[idx] = el;
                  }}
                  className="block h-full w-full"
                />
              </div>
            );
          })}
        </div>

        {viewMode === 'loops2' && (
          <div className="min-h-0 w-[42%]">
            <PVLoopCanvas />
          </div>
        )}
      </div>
    </div>
  );
}

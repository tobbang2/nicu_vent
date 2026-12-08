import { useEffect, useRef } from 'react';
import { useVentilatorStore } from '../store/useVentilatorStore';
import { clamp } from '../utils/physiologyEngine';
import { PVLoopCanvas } from './ventilator/PVLoopCanvas';

interface SamplePoint {
  pressure: number;
  flow: number;
  volume: number;
}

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

function computeBreathSampleInto(phaseTime: number, out: SamplePoint): void {
  const { settings, pathology, vitals } = useVentilatorStore.getState();
  const { pip, peep, rr, ti } = settings;
  const { weightKg, compliance, resistance, leakRatio, ettObstruction } = pathology;

  const cycleTime = 60 / rr;
  const effectiveTi = Math.min(ti, cycleTime * 0.75);
  const tCycle = phaseTime % cycleTime;

  const tau = Math.max(0.03, compliance * weightKg * 0.001 * resistance);
  const drivingPressure = Math.max(0, pip - peep);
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

    // Volume rises toward VTi
    const inspVolProgress = (1 - Math.exp(-tCycle / tau)) / Math.max(0.05, fillFactor);
    const volume = vti * Math.min(1, inspVolProgress);

    out.pressure = pressure;
    out.flow = flow;
    out.volume = volume;
  } else {
    // Expiratory phase
    const tExp = tCycle - effectiveTi;
    let pressure = peep + (vitals.measuredPip - peep) * Math.exp(-tExp / 0.06);

    // Negative expiratory peak decaying toward 0; high resistance flattens peak and prolongs decay
    const expTau = Math.max(0.05, tau * 1.15);
    const peakExpFlow = -peakInspFlow * (resistance > 150 ? 0.58 : 0.92);
    let flow = peakExpFlow * Math.exp(-tExp / expTau);

    // Spontaneous inspiratory effort notch (-1.5 ~ -3.5 cmH2O) right before mechanical trigger
    const triggerWindow = Math.min(0.11, expTime * 0.24);
    if (asyncLevel > 0.25 && tExp >= expTime - triggerWindow) {
      const uTrig = clamp((tExp - (expTime - triggerWindow)) / Math.max(0.02, triggerWindow), 0, 1);
      const notchDepth = 1.5 + clamp((asyncLevel - 0.25) / 0.75, 0, 1) * 2.0;
      const notchShape = Math.sin(uTrig * Math.PI);
      pressure -= notchDepth * notchShape;
      flow += (1.8 + notchDepth * 0.6) * notchShape;
    }

    // Patient-ventilator fighting (Asynchrony > 0.55): mid-expiratory irregular sawtooth flow + pressure spikes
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

    // Volume descends by VTe; high leak prevents returning to 0 baseline before reset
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

const TRACES: TraceSpec[] = [
  {
    key: 'pressure',
    title: 'Pressure (P-t)',
    unit: 'cmH2O',
    color: '#fbbf24',
    fillColor: 'rgba(251, 191, 36, 0.14)',
    minVal: -2,
    maxVal: 42,
    zeroLine: 0,
  },
  {
    key: 'flow',
    title: 'Flow (F-t)',
    unit: 'L/min',
    color: '#34d399',
    fillColor: 'rgba(52, 211, 153, 0.12)',
    minVal: -18,
    maxVal: 18,
    zeroLine: 0,
  },
  {
    key: 'volume',
    title: 'Volume (V-t)',
    unit: 'mL',
    color: '#38bdf8',
    fillColor: 'rgba(56, 189, 248, 0.14)',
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

export function WaveformPanel() {
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([null, null, null]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Fixed-length Float32Array ring buffers to eliminate V8 GC spikes
    const pressureBuffer = new Float32Array(BUFFER_SIZE);
    pressureBuffer.fill(useVentilatorStore.getState().settings.peep);
    const flowBuffer = new Float32Array(BUFFER_SIZE);
    const volumeBuffer = new Float32Array(BUFFER_SIZE);
    const traceBuffers: [Float32Array, Float32Array, Float32Array] = [
      pressureBuffer,
      flowBuffer,
      volumeBuffer,
    ];

    // 30-frame rolling window for adaptive 30fps throttling on low-end GPUs/CPUs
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

      // Update 30-frame average frame time (ignore tab-switch spikes >= 250ms)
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

      // Reset ring buffers cleanly on scenario change / reset without React re-render
      if (storeState.sessionEpoch !== prevEpoch) {
        prevEpoch = storeState.sessionEpoch;
        pressureBuffer.fill(storeState.settings.peep);
        flowBuffer.fill(0);
        volumeBuffer.fill(0);
        writeIdx = 0;
        simTime = 0;
        sampleAccumulator = 0;
        lastDrawTime = 0;
      }

      if (storeState.isRunning) {
        sampleAccumulator += dt;
        while (sampleAccumulator >= sampleStep) {
          simTime += sampleStep;
          sampleAccumulator -= sampleStep;
          computeBreathSampleInto(simTime, _sampleScratch);
          pressureBuffer[writeIdx] = _sampleScratch.pressure;
          flowBuffer[writeIdx] = _sampleScratch.flow;
          volumeBuffer[writeIdx] = _sampleScratch.volume;
          writeIdx = (writeIdx + 1) % BUFFER_SIZE;
        }
      }

      // Adaptive FPS throttling: when 30-frame average > 28ms, limit 2D redraws to ~30fps
      const shouldDraw = !isThrottled30Fps || now - lastDrawTime >= THROTTLED_DRAW_INTERVAL_MS;
      if (shouldDraw) {
        lastDrawTime = now;
        const dpr = currentDpr;
        const padLeft = 36 * dpr;
        const padRight = 10 * dpr;
        const padTop = 10 * dpr;
        const padBottom = 10 * dpr;
        const denom = BUFFER_SIZE - 1;

        for (let idx = 0; idx < TRACES.length; idx++) {
          const trace = TRACES[idx];
          const canvas = canvasRefs.current[idx];
          if (!canvas) continue;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          const w = canvas.width;
          const h = canvas.height;
          if (w === 0 || h === 0) continue;

          const plotW = Math.max(10, w - padLeft - padRight);
          const plotH = Math.max(10, h - padTop - padBottom);
          const invRange = 1 / (trace.maxVal - trace.minVal);

          ctx.clearRect(0, 0, w, h);

          // Background grid
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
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

          // Zero baseline for flow
          if (trace.zeroLine !== undefined) {
            const normZero = (trace.zeroLine - trace.minVal) * invRange;
            const yZero = padTop + plotH * (1 - clamp(normZero, 0, 1));
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
            ctx.setLineDash([4 * dpr, 4 * dpr]);
            ctx.beginPath();
            ctx.moveTo(padLeft, yZero);
            ctx.lineTo(w - padRight, yZero);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Y-axis labels
          ctx.fillStyle = '#64748b';
          ctx.font = `${10 * dpr}px ui-monospace, SFMono-Regular, monospace`;
          ctx.textAlign = 'right';
          ctx.fillText(String(trace.maxVal), padLeft - 5 * dpr, padTop + 8 * dpr);
          ctx.fillText(
            trace.zeroLine !== undefined ? '0' : String(Math.round((trace.maxVal + trace.minVal) / 2)),
            padLeft - 5 * dpr,
            padTop + plotH / 2 + 3 * dpr
          );
          ctx.fillText(String(trace.minVal), padLeft - 5 * dpr, h - padBottom);

          // Draw sweep waveform with erase gap ahead of writeIdx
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
      className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden bg-[#050a12] p-2 md:flex-row"
    >
      {/* Left 72%: 3 Time Waveforms (P-t, F-t, V-t) */}
      <div className="flex min-h-0 w-full flex-1 flex-col gap-1.5 md:w-[72%] md:flex-none">
        {TRACES.map((trace, idx) => (
          <div
            key={trace.key}
            className="relative flex-1 overflow-hidden rounded-lg border border-slate-800/90 bg-[#08101c]"
          >
            <div className="pointer-events-none absolute left-11 top-1.5 z-10 flex items-center gap-1.5 text-[11px]">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: trace.color }}
              />
              <span className="font-semibold text-slate-200">{trace.title}</span>
              <span className="text-slate-400">({trace.unit})</span>
            </div>
            <canvas
              ref={(el) => {
                canvasRefs.current[idx] = el;
              }}
              className="block h-full w-full"
            />
          </div>
        ))}
      </div>

      {/* Right 28%: Real-time Pressure-Volume (P-V) Loop */}
      <div className="h-44 w-full shrink-0 md:h-auto md:w-[28%]">
        <PVLoopCanvas />
      </div>
    </div>
  );
}

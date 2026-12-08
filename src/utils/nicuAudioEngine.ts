import { AlarmPriority, PhysiologyVitals } from '../types/ventilator';

interface TrackedAudioNode {
  osc: OscillatorNode;
  gain: GainNode;
  kind: 'alarm' | 'pulse' | 'ui';
}

export interface NicuAudioUpdateParams {
  vitals: PhysiologyVitals;
  priority: AlarmPriority;
  alarmsPaused: boolean;
  pulseToneEnabled: boolean;
  isRunning: boolean;
}

const ATTACK_SEC = 0.015;
const RELEASE_SEC = 0.030;
const HIGH_ALARM_INTERVAL_MS = 2500;
const MEDIUM_ALARM_INTERVAL_MS = 6000;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Computes SpO2-linked pulse oximeter tone frequency:
 * - SpO2 >= 95% -> 660 Hz
 * - SpO2 <= 75% -> 340 Hz
 * - Linear interpolation between 75% and 95%
 */
export function computeSpo2PulseFrequency(spo2: number): number {
  if (spo2 >= 95) return 660;
  if (spo2 <= 75) return 340;
  const t = (spo2 - 75) / (95 - 75);
  return 340 + t * (660 - 340);
}

/**
 * Evaluates IEC 60601-1-8 priority directly from physiology vitals.
 */
export function getPriorityFromVitals(vitals: PhysiologyVitals): AlarmPriority {
  const isHigh =
    vitals.hr < 90 ||
    vitals.spo2 < 82 ||
    vitals.measuredPip > 32 ||
    vitals.vtePerKg < 2.0;

  if (isHigh) return 'high';

  const isMedium =
    (vitals.spo2 >= 82 && vitals.spo2 <= 88) ||
    (vitals.measuredPip >= 28 && vitals.measuredPip <= 32) ||
    vitals.vtePerKg > 7.5 ||
    vitals.etco2 < 30 ||
    vitals.etco2 > 60 ||
    vitals.isPrvcPressureLimited;

  return isMedium ? 'medium' : 'none';
}

/**
 * NICU dedicated IEC 60601-1-8 Web Audio API alarm & SpO2 pulse tone synthesizer.
 */
class NicuAudioEngine {
  private ctx: AudioContext | null = null;
  private activeNodes = new Set<TrackedAudioNode>();
  private timers = new Set<number>();

  private lastHighAlarmAtMs = 0;
  private lastMediumAlarmAtMs = 0;
  private lastPulseAtMs = 0;
  private lastPriority: AlarmPriority = 'none';

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay policy: ignore resume failure before user interaction
      });
    }
    return this.ctx;
  }

  /**
   * Must be invoked on user interaction to unlock/resume AudioContext.
   */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore until valid user gesture
      });
    }
  }

  /**
   * Plays a single tone with smooth 15ms attack and 30ms release GainNode ramps
   * to eliminate speaker pop/click artifacts.
   */
  private playTone(params: {
    freq: number;
    startOffsetSec: number;
    durationSec: number;
    peakGain: number;
    waveType: OscillatorType;
    kind: TrackedAudioNode['kind'];
  }): void {
    if (typeof document !== 'undefined' && document.hidden) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const { freq, startOffsetSec, durationSec, peakGain, waveType, kind } = params;
    const startTime = ctx.currentTime + Math.max(0, startOffsetSec);
    const stopTime = startTime + durationSec;
    const sustainEnd = Math.max(startTime + ATTACK_SEC, stopTime - RELEASE_SEC);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = waveType;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + ATTACK_SEC);
    gain.gain.setValueAtTime(peakGain, sustainEnd);
    gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    osc.connect(gain);
    gain.connect(ctx.destination);

    const tracked: TrackedAudioNode = { osc, gain, kind };
    this.activeNodes.add(tracked);

    osc.onended = () => {
      osc.onended = null;
      this.activeNodes.delete(tracked);
      try {
        osc.disconnect();
      } catch {
        // Ignore already-disconnected errors
      }
      try {
        gain.disconnect();
      } catch {
        // Ignore already-disconnected errors
      }
    };

    try {
      osc.start(startTime);
      osc.stop(stopTime + 0.005);
    } catch {
      osc.onended = null;
      this.activeNodes.delete(tracked);
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  /**
   * 1st Priority High Alarm (Red):
   * 5-tone melody (880Hz - 880Hz - 880Hz - [rest] - 987Hz - 880Hz), 110ms each.
   */
  private playHighPriorityBurst(): void {
    const dur = 0.11;
    const offsets: Array<[number, number]> = [
      [0.0, 880],
      [0.15, 880],
      [0.30, 880],
      [0.62, 987],
      [0.77, 880],
    ];
    for (const [offset, freq] of offsets) {
      this.playTone({
        freq,
        startOffsetSec: offset,
        durationSec: dur,
        peakGain: 0.065,
        waveType: 'triangle',
        kind: 'alarm',
      });
    }
  }

  /**
   * 2nd Priority Medium Alarm (Yellow):
   * 3-tone chime (523.25Hz - 659.25Hz - 523.25Hz), 160ms each.
   */
  private playMediumPriorityBurst(): void {
    const dur = 0.16;
    const offsets: Array<[number, number]> = [
      [0.0, 523.25],
      [0.21, 659.25],
      [0.42, 523.25],
    ];
    for (const [offset, freq] of offsets) {
      this.playTone({
        freq,
        startOffsetSec: offset,
        durationSec: dur,
        peakGain: 0.048,
        waveType: 'triangle',
        kind: 'alarm',
      });
    }
  }

  /**
   * SpO2-modulated HR pulse oximeter beep (sine, 60ms).
   */
  private playPulseBeep(spo2: number): void {
    const freq = computeSpo2PulseFrequency(spo2);
    this.playTone({
      freq,
      startOffsetSec: 0,
      durationSec: 0.06,
      peakGain: 0.036,
      waveType: 'sine',
      kind: 'pulse',
    });
  }

  /**
   * Immediately silences currently scheduled alarm oscillators (used on Audio Pause).
   */
  public silenceAlarms(): void {
    const ctx = this.ctx;
    for (const node of this.activeNodes) {
      if (node.kind !== 'alarm') continue;
      this.activeNodes.delete(node);
      try {
        if (ctx && ctx.state === 'running') {
          const now = ctx.currentTime;
          node.gain.gain.cancelScheduledValues(now);
          node.gain.gain.setValueAtTime(Math.max(0.0001, node.gain.gain.value), now);
          node.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
          node.osc.stop(now + 0.025);
        } else {
          node.osc.onended = null;
          node.osc.stop();
          node.osc.disconnect();
          node.gain.disconnect();
        }
      } catch {
        node.osc.onended = null;
        try {
          node.osc.disconnect();
          node.gain.disconnect();
        } catch {
          // Ignore already disconnected
        }
      }
    }
  }

  /**
   * Resets cadence timers so alarms/pulse play immediately when resumed or toggled on.
   */
  public resetAlarmCadence(): void {
    this.lastHighAlarmAtMs = 0;
    this.lastMediumAlarmAtMs = 0;
  }

  public resetPulseCadence(): void {
    this.lastPulseAtMs = 0;
  }

  /**
   * Called each simulation frame to drive IEC 60601-1-8 alarm cadence and SpO2 pulse tones.
   */
  public update(params: NicuAudioUpdateParams): void {
    const { vitals, priority, alarmsPaused, pulseToneEnabled, isRunning } = params;
    if (!isRunning) return;

    const nowMs = performance.now();

    // If priority escalated to high, trigger immediately rather than waiting out medium interval
    if (priority === 'high' && this.lastPriority !== 'high') {
      this.lastHighAlarmAtMs = 0;
    }
    this.lastPriority = priority;

    // 1. Alarm sound (muted when 120s Audio Pause is active)
    if (!alarmsPaused && priority !== 'none') {
      if (priority === 'high') {
        if (nowMs - this.lastHighAlarmAtMs >= HIGH_ALARM_INTERVAL_MS) {
          this.lastHighAlarmAtMs = nowMs;
          this.playHighPriorityBurst();
        }
      } else if (priority === 'medium') {
        if (nowMs - this.lastMediumAlarmAtMs >= MEDIUM_ALARM_INTERVAL_MS) {
          this.lastMediumAlarmAtMs = nowMs;
          this.playMediumPriorityBurst();
        }
      }
    }

    // 2. SpO2-linked HR Pulse Oximeter Beep (independent of alarm audio pause)
    if (pulseToneEnabled) {
      const hr = clamp(vitals.hr, 30, 220);
      const beatIntervalMs = 60000 / hr;
      if (nowMs - this.lastPulseAtMs >= beatIntervalMs) {
        this.lastPulseAtMs = nowMs;
        this.playPulseBeep(vitals.spo2);
      }
    }
  }

  public playActionConfirm(): void {
    this.playTone({
      freq: 784.0,
      startOffsetSec: 0,
      durationSec: 0.08,
      peakGain: 0.032,
      waveType: 'triangle',
      kind: 'ui',
    });
    this.playTone({
      freq: 1046.5,
      startOffsetSec: 0.09,
      durationSec: 0.11,
      peakGain: 0.032,
      waveType: 'triangle',
      kind: 'ui',
    });
  }

  public scheduleTimer(fn: () => void, delayMs: number): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, delayMs);
    this.timers.add(id);
    return id;
  }

  /**
   * Stops all active oscillators, clears all timers, and closes AudioContext to prevent memory leaks.
   */
  public dispose(): void {
    for (const timerId of this.timers) {
      window.clearTimeout(timerId);
    }
    this.timers.clear();

    for (const node of Array.from(this.activeNodes)) {
      try {
        node.osc.stop();
      } catch {
        // Ignore already stopped
      }
      try {
        node.osc.disconnect();
        node.gain.disconnect();
      } catch {
        // Ignore disconnect failure
      }
    }
    this.activeNodes.clear();

    if (this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      void ctxToClose.close().catch(() => {
        // Ignore close errors
      });
    }

    this.lastHighAlarmAtMs = 0;
    this.lastMediumAlarmAtMs = 0;
    this.lastPulseAtMs = 0;
    this.lastPriority = 'none';
  }
}

export const nicuAudioEngine = new NicuAudioEngine();

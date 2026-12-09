import type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  FilterKind,
  GainNodeLike,
  OscKind,
  OscillatorNodeLike,
  SourceNodeLike,
} from './context';
import { midiToHz } from './notes';
import { mulberry32 } from './rng';
import { AUDIO_TUNING } from './tuning';
import type { PathPoints } from './tuning';
import { clamp, finiteOr } from './util';

/** Smallest gain used as an exponential ramp target (a ramp to exactly 0 throws a RangeError). */
export const GAIN_FLOOR = 1e-4;
/** Sources keep running a moment past their envelope so a tail is never chopped. */
const STOP_PAD = 0.03;
/** A resonance of -3 dB on a lowpass is maximally flat (no ringing). */
export const FLAT_Q = -3;

export function safeFreq(hz: number, max = 12000): number {
  return Number.isFinite(hz) ? clamp(hz, 20, max) : 440;
}

export function safeTime(t: number): number {
  return Number.isFinite(t) && t > 0 ? t : 0;
}

export interface SynthHost {
  readonly ctx: Omit<AudioContextLike, 'suspend' | 'resume' | 'close'>;
  readonly noise: AudioBufferLike;
  readonly random: () => number;
}

export function createNoiseBuffer(
  ctx: AudioContextLike,
  seconds: number,
  seed: number,
): AudioBufferLike {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rng = mulberry32(seed);
  for (let i = 0; i < length; i++) data[i] = rng() * 2 - 1;
  return buffer;
}

/** A frequency glide: the first point sets the value, later points are exponential ramps. */
export function applyPath(
  param: AudioParamLike,
  at: number,
  path: PathPoints,
  scale = 1,
  max = 12000,
): void {
  param.setValueAtTime(safeFreq(path[0][1] * scale, max), at);
  for (let i = 1; i < path.length; i++) {
    param.exponentialRampToValueAtTime(safeFreq(path[i][1] * scale, max), at + path[i][0]);
  }
}

/**
 * Soft attack, optional hold, exponential decay to (almost) silence, then an exact 0.
 * Returns the time the envelope ends.
 */
export function applyEnvelope(
  gain: AudioParamLike,
  at: number,
  attack: number,
  hold: number,
  dur: number,
  peak: number,
): number {
  const a = Math.max(0.002, attack);
  const h = Math.max(0, hold);
  const end = at + Math.max(dur, a + h + 0.02);
  const p = Math.max(GAIN_FLOOR * 2, finiteOr(peak, 0));
  gain.setValueAtTime(0, at);
  gain.linearRampToValueAtTime(p, at + a);
  if (h > 0) gain.setValueAtTime(p, at + a + h);
  gain.exponentialRampToValueAtTime(GAIN_FLOOR, end);
  gain.setValueAtTime(0, end);
  return end;
}

export interface ToneSpec {
  /** Absolute start time on the audio clock. */
  at: number;
  /** Hz, or a glide whose times are relative to `at`. */
  freq: number | PathPoints;
  dur: number;
  /** Peak amplitude of this tone. */
  gain: number;
  type?: OscKind;
  attack?: number;
  hold?: number;
  /** Static detune in cents. */
  detune?: number;
  lowpass?: number | PathPoints;
  /** Lowpass resonance in dB. */
  q?: number;
  vibrato?: { hz: number; cents: number };
}

export interface NoiseSpec {
  at: number;
  dur: number;
  gain: number;
  hz: number | PathPoints;
  q?: number;
  filter?: FilterKind;
  attack?: number;
  hold?: number;
}

export interface BellBend {
  from: number;
  seconds: number;
}

/**
 * One sound effect or music note: a group of oscillators/noise sharing an output gain. Counting
 * and stealing happen per group, so a jingle of many notes is a single voice.
 */
export class Voice {
  readonly out: GainNodeLike;
  /** Audio time after which every source of this voice has stopped. */
  endTime: number;
  private readonly sources: SourceNodeLike[] = [];
  private disposed = false;

  constructor(
    private readonly host: SynthHost,
    destination: AudioNodeLike,
    readonly priority: number,
    now: number,
  ) {
    this.out = host.ctx.createGain();
    this.out.connect(destination);
    this.endTime = now + 0.1;
  }

  tone(spec: ToneSpec): void {
    const { ctx } = this.host;
    const at = safeTime(spec.at);
    const osc = ctx.createOscillator();
    osc.type = spec.type ?? 'sine';
    if (typeof spec.freq === 'number') osc.frequency.setValueAtTime(safeFreq(spec.freq), at);
    else applyPath(osc.frequency, at, spec.freq);
    const detune: AudioParamLike | undefined = osc.detune;
    if (spec.detune && detune) detune.value = spec.detune;

    let head: AudioNodeLike = osc;
    if (spec.lowpass !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      if (typeof spec.lowpass === 'number') {
        filter.frequency.setValueAtTime(safeFreq(spec.lowpass, 20000), at);
      } else {
        applyPath(filter.frequency, at, spec.lowpass, 1, 20000);
      }
      filter.Q.value = spec.q ?? FLAT_Q;
      osc.connect(filter);
      head = filter;
    }

    const env = ctx.createGain();
    const end = applyEnvelope(
      env.gain,
      at,
      spec.attack ?? 0.005,
      spec.hold ?? 0,
      spec.dur,
      spec.gain,
    );
    head.connect(env);
    env.connect(this.out);
    osc.start(at);
    osc.stop(end + STOP_PAD);
    this.sources.push(osc);
    if (spec.vibrato) this.vibrato(osc, at, end, spec.vibrato);
    this.endTime = Math.max(this.endTime, end + STOP_PAD);
  }

  noise(spec: NoiseSpec): void {
    const { ctx, noise, random } = this.host;
    const at = safeTime(spec.at);
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = spec.filter ?? 'bandpass';
    if (typeof spec.hz === 'number') {
      filter.frequency.setValueAtTime(safeFreq(spec.hz, 20000), at);
    } else {
      applyPath(filter.frequency, at, spec.hz, 1, 20000);
    }
    filter.Q.value = spec.q ?? 1;
    const env = ctx.createGain();
    const end = applyEnvelope(
      env.gain,
      at,
      spec.attack ?? 0.005,
      spec.hold ?? 0,
      spec.dur,
      spec.gain,
    );
    source.connect(filter);
    filter.connect(env);
    env.connect(this.out);
    source.start(at, clamp(random(), 0, 1) * Math.max(0, noise.duration - 0.1));
    source.stop(end + STOP_PAD);
    this.sources.push(source);
    this.endTime = Math.max(this.endTime, end + STOP_PAD);
  }

  /** Music-box bell: a sine with a soft octave shimmer; `bend` starts it a little flat. */
  bell(
    at: number,
    midi: number,
    dur: number,
    gain: number,
    shimmer: number = AUDIO_TUNING.bell.overtoneGain,
    bend?: BellBend,
  ): void {
    const b = AUDIO_TUNING.bell;
    const hz = midiToHz(midi);
    const freq = (k: number): number | PathPoints =>
      bend
        ? [
            [0, hz * k * bend.from],
            [bend.seconds, hz * k],
          ]
        : hz * k;
    this.tone({ at, freq: freq(1), dur, gain, attack: b.attack });
    this.tone({
      at,
      freq: freq(b.overtoneRatio),
      dur: dur * b.overtoneDecay,
      gain: gain * shimmer,
      attack: b.attack,
    });
  }

  /** Quickly fades the voice out (the pool is full) or cuts a finished stream. */
  steal(now: number): void {
    const fade = AUDIO_TUNING.voices.stealFade;
    const t = safeTime(now);
    this.out.gain.setTargetAtTime(0, t, fade / 3);
    for (const source of this.sources) {
      try {
        source.stop(t + fade + 0.05);
      } catch {
        // already stopped
      }
    }
    this.endTime = Math.min(this.endTime, t + fade + 0.06);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.out.disconnect();
    } catch {
      // already disconnected
    }
  }

  private vibrato(
    osc: OscillatorNodeLike,
    at: number,
    end: number,
    vibrato: { hz: number; cents: number },
  ): void {
    const detune: AudioParamLike | undefined = osc.detune;
    if (!detune) return;
    const { ctx } = this.host;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = vibrato.hz;
    const depth = ctx.createGain();
    depth.gain.value = vibrato.cents;
    lfo.connect(depth);
    depth.connect(detune);
    lfo.start(at);
    lfo.stop(end + STOP_PAD);
    this.sources.push(lfo);
  }
}

/** Disposes voices that have ended and removes them from the list (in place, no allocation). */
export function pruneVoices(voices: Voice[], now: number): void {
  let kept = 0;
  for (const voice of voices) {
    if (voice.endTime <= now) voice.dispose();
    else voices[kept++] = voice;
  }
  voices.length = kept;
}

/**
 * Caps the number of simultaneous one-shot voices. When full, the lowest-priority voice that is
 * closest to ending is faded out to make room; a new voice that is less important than every
 * playing voice is dropped instead.
 */
export class VoicePool {
  private readonly active: Voice[] = [];
  private readonly fading: Voice[] = [];

  constructor(
    private readonly host: SynthHost,
    private readonly destination: AudioNodeLike,
    private readonly max: number,
  ) {}

  sizeAt(now: number): number {
    this.prune(now);
    return this.active.length;
  }

  prune(now: number): void {
    pruneVoices(this.active, now);
    pruneVoices(this.fading, now);
  }

  acquire(priority: number, now: number): Voice | null {
    this.prune(now);
    if (this.active.length >= this.max) {
      let victim = 0;
      for (let i = 1; i < this.active.length; i++) {
        const a = this.active[i];
        const b = this.active[victim];
        if (a.priority < b.priority || (a.priority === b.priority && a.endTime < b.endTime)) {
          victim = i;
        }
      }
      const stolen = this.active[victim];
      if (priority < stolen.priority) return null;
      stolen.steal(now);
      this.active.splice(victim, 1);
      this.fading.push(stolen);
    }
    const voice = new Voice(this.host, this.destination, priority, now);
    this.active.push(voice);
    return voice;
  }

  dispose(): void {
    for (const voice of this.active) voice.dispose();
    for (const voice of this.fading) voice.dispose();
    this.active.length = 0;
    this.fading.length = 0;
  }
}

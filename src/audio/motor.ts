import type { BatteryState, RobotKind } from '../sim/types';
import type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  OscKind,
  OscillatorNodeLike,
  SourceNodeLike,
} from './context';
import { FLAT_Q, safeTime } from './synth';
import { AUDIO_TUNING } from './tuning';
import { clamp, finiteOr } from './util';

const M = AUDIO_TUNING.motor;

export interface MotorHost {
  readonly ctx: AudioContextLike;
  readonly noise: AudioBufferLike;
  /** The motor bus. A chain is connected to it only while it is audible. */
  readonly bus: AudioNodeLike;
}

interface Chain {
  readonly out: GainNodeLike;
  readonly sources: readonly SourceNodeLike[];
  /** Output gain at full speed. */
  readonly level: number;
  /** Retunes pitch and brightness for a speed (0..1) and a pitch sag (0..1). */
  tune(speed: number, sag: number, at: number, tc: number): void;
  connected: boolean;
  /** Audio time the chain started fading out, or -1 while it is audible. */
  idleSince: number;
}

function gainNode(ctx: AudioContextLike, value: number): GainNodeLike {
  const node = ctx.createGain();
  node.gain.value = value;
  return node;
}

function lowpassNode(ctx: AudioContextLike, hz: number, dest: AudioNodeLike) {
  const node = ctx.createBiquadFilter();
  node.type = 'lowpass';
  node.frequency.value = hz;
  node.Q.value = FLAT_Q;
  node.connect(dest);
  return node;
}

/** A slow pitch wobble (LFO into the oscillators' detune) that deepens while the battery sags. */
class Wobble {
  private readonly lfo: OscillatorNodeLike;
  private readonly depth: GainNodeLike;
  private cents = 0;

  constructor(ctx: AudioContextLike, at: number) {
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = M.wobbleHz;
    this.depth = gainNode(ctx, 0);
    this.lfo.connect(this.depth);
    this.lfo.start(at);
  }

  attach(osc: OscillatorNodeLike): void {
    // Very old Safari has no detune AudioParam: the wobble is skipped there.
    const detune: AudioParamLike | undefined = osc.detune;
    if (detune) this.depth.connect(detune);
  }

  set(cents: number, at: number): void {
    if (cents === this.cents) return;
    this.cents = cents;
    this.depth.gain.setTargetAtTime(cents, at, M.wobbleTc);
  }

  dispose(): void {
    try {
      this.lfo.stop();
    } catch {
      // already stopped
    }
    this.lfo.disconnect();
    this.depth.disconnect();
  }
}

interface TonalSpec {
  type: OscKind;
  hz: number;
  gain: number;
  detuneCents?: number;
}

function tonal(
  ctx: AudioContextLike,
  spec: TonalSpec,
  dest: AudioNodeLike,
  wobble: Wobble,
  at: number,
): OscillatorNodeLike {
  const osc = ctx.createOscillator();
  osc.type = spec.type;
  osc.frequency.value = spec.hz;
  const detune: AudioParamLike | undefined = osc.detune;
  if (spec.detuneCents && detune) detune.value = spec.detuneCents;
  wobble.attach(osc);
  const level = gainNode(ctx, spec.gain);
  osc.connect(level);
  level.connect(dest);
  osc.start(at);
  return osc;
}

/** Soft whirr: band-passed noise plus a low tone and its octave. */
function createVacuum(host: MotorHost, wobble: Wobble, at: number): Chain {
  const { ctx } = host;
  const v = M.vacuum;
  const out = gainNode(ctx, 0);
  const lowpass = lowpassNode(ctx, v.lowpassHz, out);

  const noise = ctx.createBufferSource();
  noise.buffer = host.noise;
  noise.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = v.noiseHz;
  band.Q.value = v.noiseQ;
  const noiseLevel = gainNode(ctx, v.noiseGain);
  noise.connect(band);
  band.connect(noiseLevel);
  noiseLevel.connect(lowpass);
  noise.start(at);

  const tone = tonal(
    ctx,
    { type: 'triangle', hz: v.toneHz, gain: v.toneGain },
    lowpass,
    wobble,
    at,
  );
  const tone2 = tonal(
    ctx,
    { type: 'sine', hz: v.toneHz * 2, gain: v.tone2Gain },
    lowpass,
    wobble,
    at,
  );

  return {
    out,
    sources: [noise, tone, tone2],
    level: v.level * M.gain.vacuum,
    connected: false,
    idleSince: -1,
    tune(speed, sag, t, tc) {
      const pitch = 1 - sag;
      const toneHz = v.toneHz * (1 + v.toneSpan * speed) * pitch;
      tone.frequency.setTargetAtTime(toneHz, t, tc);
      tone2.frequency.setTargetAtTime(toneHz * 2, t, tc);
      band.frequency.setTargetAtTime(v.noiseHz * (1 + v.noiseSpan * speed) * pitch, t, tc);
    },
  };
}

/** Gentle low hum: two detuned saws and a soft octave through a lowpass. */
function createMower(host: MotorHost, wobble: Wobble, at: number): Chain {
  const { ctx } = host;
  const m = M.mower;
  const out = gainNode(ctx, 0);
  const lowpass = lowpassNode(ctx, m.lowpassHz, out);
  const oscs = [
    tonal(
      ctx,
      { type: 'sawtooth', hz: m.hz, gain: 1, detuneCents: m.detuneCents },
      lowpass,
      wobble,
      at,
    ),
    tonal(
      ctx,
      { type: 'sawtooth', hz: m.hz, gain: 1, detuneCents: -m.detuneCents },
      lowpass,
      wobble,
      at,
    ),
    tonal(ctx, { type: 'triangle', hz: m.hz * 2, gain: m.octaveGain }, lowpass, wobble, at),
  ];

  return {
    out,
    sources: oscs,
    level: m.level * M.gain.mower,
    connected: false,
    idleSince: -1,
    tune(speed, sag, t, tc) {
      const pitch = 1 - sag;
      const hz = m.hz * (1 + m.span * speed) * pitch;
      oscs[0].frequency.setTargetAtTime(hz, t, tc);
      oscs[1].frequency.setTargetAtTime(hz, t, tc);
      oscs[2].frequency.setTargetAtTime(hz * 2, t, tc);
      lowpass.frequency.setTargetAtTime(m.lowpassHz * (1 + m.lowpassSpan * speed) * pitch, t, tc);
    },
  };
}

/**
 * The continuous motor sound. The oscillator chains are created once, on first use, and then only
 * their parameters are steered, so a per-frame `set` creates no nodes and allocates nothing.
 */
export class Motor {
  private vacuum: Chain | null = null;
  private mower: Chain | null = null;
  private wobble: Wobble | null = null;
  private robot: RobotKind | null = null;
  private state: BatteryState = 'good';
  private speed = 0;
  private active = false;
  private updatedAt = -Infinity;

  constructor(private readonly host: MotorHost) {}

  /** True while a chain is audible or still fading out. */
  get audible(): boolean {
    return (this.vacuum?.connected ?? false) || (this.mower?.connected ?? false);
  }

  set(robot: RobotKind | null, speed01: number, state: BatteryState, now: number): void {
    const kind = robot === 'vacuum' || robot === 'mower' ? robot : null;
    const speed = kind ? clamp(finiteOr(speed01, 0), 0, 1) : 0;
    const active = kind !== null && speed >= M.silentBelow;
    const stateChanged = state !== this.state;
    if (kind === this.robot && !stateChanged && active === this.active) {
      if (!active) return;
      if (Math.abs(speed - this.speed) < M.epsilon) return;
      if (now - this.updatedAt < M.updateSeconds) return;
    }
    this.robot = kind;
    this.state = state;
    this.active = active;
    this.speed = speed;
    this.updatedAt = now;

    const at = safeTime(now);
    const sag = clamp(finiteOr(M.sag[state], 0), 0, 0.9);
    const tc = stateChanged ? M.stateTc : M.pitchTc;
    if (active) {
      const wobble = (this.wobble ??= new Wobble(this.host.ctx, at));
      wobble.set(finiteOr(M.wobbleCents[state], 0), at);
      if (kind === 'vacuum') this.vacuum ??= createVacuum(this.host, wobble, at);
      else this.mower ??= createMower(this.host, wobble, at);
    }
    this.drive(this.vacuum, active && kind === 'vacuum', speed, sag, at, tc);
    this.drive(this.mower, active && kind === 'mower', speed, sag, at, tc);
  }

  /** Housekeeping: takes chains that have been silent for a while off the graph. */
  tick(now: number): void {
    this.release(this.vacuum, now);
    this.release(this.mower, now);
  }

  dispose(): void {
    for (const chain of [this.vacuum, this.mower]) {
      if (!chain) continue;
      for (const source of chain.sources) {
        try {
          source.stop();
        } catch {
          // already stopped
        }
      }
      chain.out.disconnect();
      chain.connected = false;
    }
    this.wobble?.dispose();
    this.vacuum = null;
    this.mower = null;
    this.wobble = null;
  }

  private drive(
    chain: Chain | null,
    on: boolean,
    speed: number,
    sag: number,
    at: number,
    tc: number,
  ): void {
    if (!chain) return;
    if (on) {
      if (!chain.connected) {
        chain.out.connect(this.host.bus);
        chain.connected = true;
      }
      chain.idleSince = -1;
      chain.tune(speed, sag, at, tc);
      chain.out.gain.setTargetAtTime(chain.level * Math.pow(speed, M.gainCurve), at, M.gainTc);
    } else if (chain.idleSince < 0) {
      chain.idleSince = at;
      chain.out.gain.setTargetAtTime(0, at, M.fadeOutTc);
    }
  }

  private release(chain: Chain | null, now: number): void {
    if (!chain || !chain.connected || chain.idleSince < 0) return;
    if (now - chain.idleSince < M.idleDisconnectSeconds) return;
    chain.out.disconnect();
    chain.connected = false;
  }
}

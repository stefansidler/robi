import type { SimEvent } from '../sim/types';
import type { AudioNodeLike } from './context';
import { beepMidi, chargeTickMidi, midiToHz, pickupMidi } from './notes';
import { VoicePool } from './synth';
import type { SynthHost, Voice } from './synth';
import { AUDIO_TUNING } from './tuning';
import type { PathPoints, UiNote } from './tuning';
import type { UiSound } from './types';
import { clamp, finiteOr, lerp } from './util';

const T = AUDIO_TUNING;
const PRIORITY = T.voices.priority;

export interface SfxHost extends SynthHost {
  /** Where the one-shot voices connect (the SFX bus). */
  readonly bus: AudioNodeLike;
  /** Ducks the music for a while (fanfares). */
  duck(seconds: number): void;
}

type RateKey = 'pickup' | 'bump' | 'beep' | 'mow' | 'batteryLow' | 'parkStart';

/** Turns simulation events and UI interactions into short synthesized one-shots. */
export class SfxPlayer {
  private readonly pool: VoicePool;
  private readonly last: Record<RateKey, number> = {
    pickup: -Infinity,
    bump: -Infinity,
    beep: -Infinity,
    mow: -Infinity,
    batteryLow: -Infinity,
    parkStart: -Infinity,
  };
  private readonly lastUi: Partial<Record<UiSound, number>> = {};
  private lastBumpStrength = 0;

  constructor(private readonly host: SfxHost) {
    this.pool = new VoicePool(host, host.bus, T.voices.max);
  }

  /** Number of one-shot voices currently counted against the polyphony cap. */
  activeVoices(now: number): number {
    return this.pool.sizeAt(now);
  }

  tick(now: number): void {
    this.pool.prune(now);
  }

  handle(e: SimEvent): void {
    const now = this.host.ctx.currentTime;
    switch (e.type) {
      case 'pickup':
        this.pickup(e.combo, e.kind === 'dustbunny', now);
        break;
      case 'star':
        this.star(now);
        break;
      case 'bump':
        this.bump(e.strength, now);
        break;
      case 'beep':
        this.beep(e.note, now);
        break;
      case 'mow':
        this.mow(now);
        break;
      case 'objectiveDone':
        this.objectiveDone(now);
        break;
      case 'docked':
        this.docked(now);
        break;
      case 'batteryLow':
        this.batteryLow(now);
        break;
      case 'batteryVeryLow':
        this.batteryVeryLow(now);
        break;
      case 'batteryEmpty':
        this.batteryEmpty(now);
        break;
      case 'rescueStart':
        this.rescueStart(now);
        break;
      case 'rescueRolling':
        this.rescueRolling(now);
        break;
      case 'parkStart':
        this.parkStart(now);
        break;
      case 'chargeStart':
        this.chargeStart(now);
        break;
      case 'chargeTick':
        this.chargeTick(e.segment, now);
        break;
      case 'chargeFull':
        this.chargeFull(now);
        break;
      case 'undockStart':
        this.undockStart(now);
        break;
      default:
        break;
    }
  }

  playUi(sound: UiSound): void {
    const now = this.host.ctx.currentTime;
    const notes: readonly UiNote[] | undefined = T.ui.sounds[sound];
    if (!Array.isArray(notes)) return;
    if (now - (this.lastUi[sound] ?? -Infinity) < T.rate.ui) return;
    this.lastUi[sound] = now;
    const v = this.pool.acquire(PRIORITY.low, now);
    if (!v) return;
    const at = now + T.timing.lead;
    for (const n of notes) {
      v.tone({
        at: at + n.at,
        freq: n.path ?? midiToHz(n.midi ?? 72),
        dur: n.seconds,
        gain: T.ui.gain * (n.gain ?? 1),
        type: n.type ?? 'sine',
        attack: 0.004,
      });
    }
  }

  dispose(): void {
    this.pool.dispose();
  }

  private allow(key: RateKey, gap: number, now: number): boolean {
    if (now - this.last[key] < gap) return false;
    this.last[key] = now;
    return true;
  }

  /** Reserves a voice and returns it with the audio time its sound should start at. */
  private begin(priority: number, now: number): { v: Voice; at: number } | null {
    const v = this.pool.acquire(priority, now);
    return v ? { v, at: now + T.timing.lead } : null;
  }

  private pickup(combo: number, puff: boolean, now: number): void {
    if (!this.allow('pickup', T.rate.pickup, now)) return;
    const s = this.begin(PRIORITY.low, now);
    if (!s) return;
    const t = T.pickup;
    s.v.bell(s.at, pickupMidi(combo), t.seconds, t.gain, undefined, {
      from: t.bendFrom,
      seconds: t.bendSeconds,
    });
    if (puff) {
      s.v.noise({ at: s.at, dur: t.puffSeconds, gain: t.puffGain, hz: t.puffHz, q: 0.8 });
    }
  }

  private star(now: number): void {
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.star;
    t.midis.forEach((midi, i) => {
      const last = i === t.midis.length - 1;
      s.v.bell(s.at + i * t.spacing, midi, last ? t.lastSeconds : t.seconds, t.gain);
    });
  }

  private bump(strength: number, now: number): void {
    const r = T.rate;
    const strong = clamp(finiteOr(strength, 0), 0, 1);
    if (strong < r.bumpFloor) return;
    // A noticeably harder knock may break the gap, but grinding along a wall may not.
    const gap = strong - this.lastBumpStrength >= r.bumpStronger ? r.bumpMinGap : r.bump;
    if (now - this.last.bump < gap) return;
    this.last.bump = now;
    this.lastBumpStrength = strong;
    const s = this.begin(PRIORITY.low, now);
    if (!s) return;
    const t = T.bump;
    s.v.tone({
      at: s.at,
      freq: [
        [0, t.hzFrom],
        [t.bendSeconds, t.hzTo],
      ],
      dur: t.seconds,
      gain: lerp(t.minGain, t.maxGain, strong),
      lowpass: t.lowpassHz,
      attack: 0.006,
    });
    s.v.tone({
      at: s.at,
      freq: t.thudHz,
      dur: t.thudSeconds,
      gain: t.thudGain * (0.5 + strong),
      type: 'triangle',
      attack: 0.003,
    });
  }

  private beep(note: number, now: number): void {
    if (!this.allow('beep', T.rate.beep, now)) return;
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.beep;
    const hz = midiToHz(beepMidi(note));
    const freq: PathPoints = [
      [0, hz * t.dipFrom],
      [t.dipSeconds, hz],
    ];
    for (const detune of [t.detuneCents, -t.detuneCents]) {
      s.v.tone({
        at: s.at,
        freq,
        dur: t.seconds,
        gain: t.gain,
        type: 'triangle',
        attack: t.attack,
        hold: t.hold,
        detune,
        lowpass: t.lowpassHz,
      });
    }
  }

  private mow(now: number): void {
    const t = T.mow;
    if (!t.enabled || !this.allow('mow', T.rate.mow, now)) return;
    const s = this.begin(PRIORITY.low, now);
    if (!s) return;
    s.v.noise({ at: s.at, dur: t.seconds, gain: t.gain, hz: t.hz, q: t.q });
  }

  private objectiveDone(now: number): void {
    const s = this.begin(PRIORITY.high, now);
    if (!s) return;
    const t = T.objectiveDone;
    s.v.bell(s.at, t.taMidi, t.taSeconds, t.taGain);
    for (const midi of t.daMidis) s.v.bell(s.at + t.daAt, midi, t.daSeconds, t.daGain);
    this.host.duck(t.duckSeconds);
  }

  private docked(now: number): void {
    const s = this.begin(PRIORITY.high, now);
    if (!s) return;
    const t = T.docked;
    for (const midi of t.dingMidis) s.v.bell(s.at, midi, t.dingSeconds, t.dingGain);
    for (const [time, midi, seconds] of t.jingle) {
      s.v.bell(s.at + time, midi, seconds, t.jingleGain);
    }
    for (const midi of t.finalMidis) {
      s.v.bell(s.at + t.finalAt, midi, t.finalSeconds, t.finalGain);
    }
    for (const [time, midi, seconds] of t.bass) {
      s.v.tone({
        at: s.at + time,
        freq: midiToHz(midi),
        dur: seconds,
        gain: t.bassGain,
        attack: 0.01,
      });
    }
    this.host.duck(t.duckSeconds);
  }

  /** Soft sleepy "boop-boop": two descending notes. */
  private batteryLow(now: number): void {
    if (!this.allow('batteryLow', T.rate.batteryLow, now)) return;
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.batteryLow;
    t.midis.forEach((midi, i) => {
      const hz = midiToHz(midi);
      s.v.tone({
        at: s.at + i * t.spacing,
        freq: [
          [0, hz],
          [t.seconds, hz * t.droop],
        ],
        dur: t.seconds,
        gain: t.gain,
        attack: 0.012,
        lowpass: t.lowpassHz,
      });
    });
  }

  private batteryVeryLow(now: number): void {
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.batteryVeryLow;
    s.v.tone({
      at: s.at,
      freq: t.path,
      dur: t.seconds,
      gain: t.gain,
      type: 'triangle',
      attack: t.attack,
      lowpass: t.lowpassPath,
      vibrato: { hz: t.vibratoHz, cents: t.vibratoCents },
    });
  }

  private batteryEmpty(now: number): void {
    const s = this.begin(PRIORITY.high, now);
    if (!s) return;
    const t = T.batteryEmpty;
    s.v.tone({
      at: s.at,
      freq: t.path,
      dur: t.seconds,
      gain: t.gain,
      type: 'triangle',
      attack: t.attack,
      hold: t.hold,
      lowpass: t.lowpassPath,
    });
  }

  private rescueStart(now: number): void {
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.rescueStart;
    const at = s.at + t.delay;
    s.v.noise({
      at,
      dur: t.seconds,
      gain: t.noiseGain,
      hz: t.noisePath,
      q: t.noiseQ,
      attack: t.attack,
    });
    s.v.tone({ at, freq: t.toneHz, dur: t.seconds, gain: t.toneGain, attack: t.attack });
  }

  private rescueRolling(now: number): void {
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.rescueRolling;
    s.v.tone({
      at: s.at,
      freq: t.path,
      dur: t.seconds,
      gain: t.gain,
      type: 'triangle',
      attack: 0.01,
      lowpass: t.lowpassHz,
    });
    t.sparkleMidis.forEach((midi, i) => {
      s.v.bell(s.at + t.sparkleAt + i * t.sparkleGap, midi, t.sparkleSeconds, t.sparkleGain);
    });
  }

  /** Soft "whirr-down" swoosh. */
  private parkStart(now: number): void {
    if (!this.allow('parkStart', T.rate.parkStart, now)) return;
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.parkStart;
    s.v.noise({
      at: s.at,
      dur: t.seconds,
      gain: t.noiseGain,
      hz: t.noisePath,
      q: t.noiseQ,
      attack: 0.05,
    });
    s.v.tone({
      at: s.at,
      freq: t.tonePath,
      dur: t.seconds,
      gain: t.toneGain,
      type: 'triangle',
      attack: 0.05,
      lowpass: t.toneLowpassHz,
    });
  }

  /** Plug-in click, a soft thunk and a little power-up glide. */
  private chargeStart(now: number): void {
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.chargeStart;
    s.v.tone({
      at: s.at,
      freq: t.clickPath,
      dur: t.clickSeconds,
      gain: t.clickGain,
      type: 'triangle',
      attack: 0.002,
    });
    s.v.noise({
      at: s.at,
      dur: t.clickSeconds,
      gain: t.clickNoiseGain,
      hz: t.clickNoiseHz,
      q: 0.7,
      attack: 0.001,
    });
    s.v.tone({
      at: s.at + t.thunkAt,
      freq: t.thunkHz,
      dur: t.thunkSeconds,
      gain: t.thunkGain,
      attack: 0.004,
    });
    s.v.tone({
      at: s.at + t.riseAt,
      freq: t.risePath,
      dur: t.riseSeconds,
      gain: t.riseGain,
      type: 'triangle',
      attack: 0.04,
      lowpass: 1600,
    });
  }

  /** One rising arpeggio step per newly lit battery segment; the top segment is the longest. */
  private chargeTick(segment: number, now: number): void {
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.chargeTick;
    const top = Math.round(finiteOr(segment, 1)) >= t.midis.length;
    s.v.bell(
      s.at,
      chargeTickMidi(segment),
      top ? t.topSeconds : t.seconds,
      top ? t.topGain : t.gain,
      top ? t.topOvertoneGain : undefined,
    );
  }

  /** Warm two-note "full" ding. */
  private chargeFull(now: number): void {
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.chargeFull;
    t.midis.forEach((midi, i) => {
      s.v.bell(s.at + i * t.spacing, midi, t.seconds[i], t.gain);
    });
    s.v.tone({
      at: s.at,
      freq: midiToHz(t.warmMidi),
      dur: t.seconds[1] + t.spacing,
      gain: t.warmGain,
      type: 'triangle',
      attack: 0.01,
    });
  }

  /** Tiny reverse "beep-beep" while backing out of the station. */
  private undockStart(now: number): void {
    const s = this.begin(PRIORITY.normal, now);
    if (!s) return;
    const t = T.undockStart;
    for (let i = 0; i < t.beeps; i++) {
      s.v.tone({
        at: s.at + i * (t.seconds + t.gap),
        freq: midiToHz(t.midi),
        dur: t.seconds,
        gain: t.gain,
        type: 'triangle',
        attack: 0.008,
        lowpass: t.lowpassHz,
      });
    }
  }
}

import type { GainNodeLike, AudioNodeLike } from './context';
import { midiToHz, pentatonicPool } from './notes';
import { hash32, mulberry32 } from './rng';
import { Voice, pruneVoices } from './synth';
import type { SynthHost } from './synth';
import { AUDIO_TUNING } from './tuning';
import type { MusicTheme } from './types';
import { clamp, lerp } from './util';
import { safeTime } from './synth';

const M = AUDIO_TUNING.music;
const C = M.compose;

export type MusicVoice = 'bell' | 'pluck' | 'bass' | 'pad';

export interface MusicNote {
  /** Quarter-note beats from the start of the bar. */
  beat: number;
  midi: number;
  /** Nominal length in beats (a bell rings out for roughly this long). */
  beats: number;
  /** 0..1 */
  velocity: number;
  voice: MusicVoice;
}

interface Chord {
  readonly bass: number;
  readonly pad: readonly number[];
  readonly arp: readonly number[];
  readonly tones: readonly number[];
  readonly root: number;
  readonly fifth: number;
}

type ChordName = keyof typeof M.chords;
type Rhythm = ReadonlyArray<readonly [number, number]>;

const CHORDS: Readonly<Record<ChordName, Chord>> = M.chords;
const PROGRESSIONS: ReadonlyArray<ReadonlyArray<ChordName>> = M.progressions;

export const MUSIC_THEMES: readonly MusicTheme[] = ['menu', 'indoor', 'garden'];

export function isMusicTheme(value: unknown): value is MusicTheme {
  return value === 'menu' || value === 'indoor' || value === 'garden';
}

export function beatSeconds(theme: MusicTheme): number {
  return 60 / M.themes[theme].bpm;
}

function pitchClass(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

/** A pitch a semitone away from the chord's root or fifth would grind against it. */
function clashes(midi: number, chord: Chord): boolean {
  const pc = pitchClass(midi);
  const a = Math.abs(pc - chord.root);
  const b = Math.abs(pc - chord.fifth);
  return a === 1 || a === 11 || b === 1 || b === 11;
}

/** Reflects an index back into [0, length - 1] instead of sticking to the edge. */
function bounce(index: number, length: number): number {
  let i = index;
  if (i < 0) i = -i;
  if (i > length - 1) i = 2 * (length - 1) - i;
  return clamp(i, 0, length - 1);
}

/** The pool index closest to `index` whose pitch class is in `pcs` (lower one wins a tie). */
function nearestPitchClass(pool: readonly number[], index: number, pcs: readonly number[]): number {
  for (let d = 0; d < pool.length; d++) {
    const down = index - d;
    if (down >= 0 && pcs.includes(pitchClass(pool[down]))) return down;
    const up = index + d;
    if (up < pool.length && pcs.includes(pitchClass(pool[up]))) return up;
  }
  return index;
}

function chooseStep(rng: () => number): number {
  let r = rng();
  for (let i = 0; i < C.steps.length; i++) {
    r -= C.stepWeights[i];
    if (r < 0) return C.steps[i];
  }
  return 0;
}

function velocity(rng: () => number, strong: boolean): number {
  const [lo, hi] = strong ? C.strongVelocity : C.weakVelocity;
  return lerp(lo, hi, rng());
}

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

/** Menu and indoor: a stepwise melody that lands on chord tones on the strong beats. */
function melodyBars(
  theme: 'menu' | 'indoor',
  chords: readonly Chord[],
  rng: () => number,
): MusicNote[][] {
  const [lo, hi] = M.ranges[theme];
  const pool = pentatonicPool(lo, hi);
  const rhythms: readonly Rhythm[] = M.rhythms[theme];
  const voice: MusicVoice = theme === 'menu' ? 'bell' : 'pluck';
  let index = nearestPitchClass(
    pool,
    pool.findIndex((m) => m >= (lo + hi) / 2),
    chords[0].tones,
  );
  let previousRest = false;
  const bars: MusicNote[][] = [];

  for (let b = 0; b < M.phraseBars; b++) {
    const chord = chords[b];
    const notes: MusicNote[] = [];
    const rest: boolean =
      theme === 'menu' && b > 0 && !previousRest && rng() < M.themes.menu.restChance;
    previousRest = rest;
    const rhythm = pick(rhythms, rng);
    if (!rest) {
      rhythm.forEach(([beat, beats], i) => {
        const step = chooseStep(rng);
        const strong = beat % 2 === 0;
        const cadence = b === M.phraseBars - 1 && i === rhythm.length - 1;
        index = bounce(index + step, pool.length);
        if (cadence) index = nearestPitchClass(pool, index, C.cadenceTones);
        else if (strong) index = nearestPitchClass(pool, index, chord.tones);
        else if (clashes(pool[index], chord))
          index = bounce(index + (step > 0 ? 1 : -1), pool.length);
        notes.push({ beat, midi: pool[index], beats, velocity: velocity(rng, strong), voice });
      });
    }

    if (theme === 'menu') {
      notes.push(bass(chord.bass, C.menuBassBeats));
    } else {
      notes.push(bass(chord.bass, C.indoorBassBeats));
      notes.push({ ...bass(chord.bass + C.indoorFifth, C.indoorBassBeats), beat: 2 });
      if (rng() < M.themes.indoor.sparkleChance) {
        const tones = pool.filter((m) => chord.tones.includes(pitchClass(m)));
        notes.push({
          beat: C.sparkleBeat,
          midi: pick(tones, rng) + 12,
          beats: C.sparkleBeats,
          velocity: C.sparkleVelocity,
          voice: 'bell',
        });
      }
    }
    bars.push(notes);
  }
  return bars;
}

function bass(midi: number, beats: number): MusicNote {
  return { beat: 0, midi, beats, velocity: C.bassVelocity, voice: 'bass' };
}

/** Garden: airy bouncing arpeggios of long bells over a soft pad. */
function gardenBars(chords: readonly Chord[], rng: () => number): MusicNote[][] {
  const cfg = M.themes.garden;
  const melodyPool = pentatonicPool(M.ranges.gardenMelody[0], M.ranges.gardenMelody[1]);
  let position = 0;
  let direction = 1;
  const bars: MusicNote[][] = [];

  for (let b = 0; b < M.phraseBars; b++) {
    const chord = chords[b];
    const notes: MusicNote[] = [];
    for (const midi of chord.pad) {
      notes.push({
        beat: 0,
        midi,
        beats: C.gardenPadBeats,
        velocity: C.gardenPadVelocity,
        voice: 'pad',
      });
    }
    notes.push(bass(chord.bass, C.gardenBassBeats));

    for (let slot = 0; slot < C.gardenSlots; slot++) {
      if (slot > 0 && rng() < cfg.skipChance) continue;
      notes.push({
        beat: slot * C.gardenSlotBeats,
        midi: chord.arp[position],
        beats: C.gardenNoteBeats,
        velocity: velocity(rng, slot % 4 === 0),
        voice: 'bell',
      });
      if (rng() < C.gardenFlipChance) direction = -direction;
      position += direction;
      if (position > chord.arp.length - 1) {
        position = chord.arp.length - 2;
        direction = -1;
      } else if (position < 0) {
        position = 1;
        direction = 1;
      }
    }

    if (rng() < cfg.melodyChance) {
      const tones = melodyPool.filter((m) => chord.tones.includes(pitchClass(m)));
      notes.push({
        beat: pick(C.gardenMelodyBeatChoices, rng),
        midi: pick(tones, rng),
        beats: C.gardenMelodyBeats,
        velocity: C.gardenMelodyVelocity,
        voice: 'bell',
      });
    }
    bars.push(notes);
  }
  return bars;
}

/**
 * One four-bar phrase of the theme: a chord progression picked from a handful, with melody,
 * rhythm and arpeggio choices drawn from a generator seeded by (seed, theme, phrase). Pure and
 * deterministic, so the same seed always sings the same song.
 */
export function generatePhrase(theme: MusicTheme, phrase: number, seed: number): MusicNote[][] {
  const rng = mulberry32(hash32(seed, M.themes[theme].id, Math.max(0, Math.floor(phrase))));
  const names = pick(PROGRESSIONS, rng);
  const chords = names.map((name) => CHORDS[name]);
  const bars = theme === 'garden' ? gardenBars(chords, rng) : melodyBars(theme, chords, rng);
  for (const bar of bars) bar.sort((a, b) => a.beat - b.beat);
  return bars;
}

export function generateBar(theme: MusicTheme, bar: number, seed: number): MusicNote[] {
  const n = Math.max(0, Math.floor(bar));
  const phrase = Math.floor(n / M.phraseBars);
  return generatePhrase(theme, phrase, seed)[n - phrase * M.phraseBars];
}

export interface MusicHost extends SynthHost {
  /** Music streams connect here (the music input bus). */
  readonly destination: AudioNodeLike;
}

interface QueuedNote {
  time: number;
  note: MusicNote;
}

interface Stream {
  readonly theme: MusicTheme;
  readonly gain: GainNodeLike;
  readonly jitter: () => number;
  readonly beatSec: number;
  /** Next bar to generate, and the audio time it starts. */
  bar: number;
  barStart: number;
  queue: QueuedNote[];
  live: Voice[];
  /** Audio time after which the stream is disconnected; -1 while it is the current one. */
  disposeAt: number;
}

/**
 * Plays the generated music with a look-ahead scheduler: every tick, the notes that fall inside
 * the next `lookahead` seconds are scheduled on the audio clock. A theme change crossfades into a
 * fresh stream while the old one fades out and is then disconnected.
 */
export class MusicPlayer {
  private current: Stream | null = null;
  private readonly fading: Stream[] = [];

  constructor(
    private readonly host: MusicHost,
    private readonly seed: number,
  ) {}

  get theme(): MusicTheme | null {
    return this.current?.theme ?? null;
  }

  /** Streams that are playing or still fading out. */
  get streamCount(): number {
    return (this.current ? 1 : 0) + this.fading.length;
  }

  play(theme: MusicTheme | null, now: number): void {
    if (theme !== null && !isMusicTheme(theme)) return;
    if (theme === this.theme) return;
    const at = safeTime(now);
    const previous = this.current;
    this.current = null;
    if (previous) this.fadeOut(previous, at, theme === null ? M.fadeOut : M.crossfade);
    if (theme !== null) this.current = this.start(theme, at, previous ? M.crossfade : M.fadeIn);
  }

  /** `audible` false (muted, silent slider, context not running) pauses scheduling. */
  tick(now: number, audible: boolean): void {
    for (let i = this.fading.length - 1; i >= 0; i--) {
      if (now >= this.fading[i].disposeAt) {
        this.disposeStream(this.fading[i]);
        this.fading.splice(i, 1);
      }
    }
    const stream = this.current;
    if (!stream) return;
    pruneVoices(stream.live, now);
    if (audible) this.schedule(stream, now);
  }

  dispose(): void {
    if (this.current) this.disposeStream(this.current);
    for (const stream of this.fading) this.disposeStream(stream);
    this.current = null;
    this.fading.length = 0;
  }

  private start(theme: MusicTheme, now: number, fade: number): Stream {
    const cfg = M.themes[theme];
    const gain = this.host.ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.host.destination);
    gain.gain.setTargetAtTime(cfg.gain, now, fade / 3);
    return {
      theme,
      gain,
      jitter: mulberry32(hash32(this.seed, cfg.id, 0x6a17)),
      beatSec: beatSeconds(theme),
      bar: 0,
      barStart: now + M.startLead,
      queue: [],
      live: [],
      disposeAt: -1,
    };
  }

  private fadeOut(stream: Stream, now: number, seconds: number): void {
    stream.gain.gain.setTargetAtTime(0, now, seconds / 3);
    stream.disposeAt = now + seconds * M.disposeFactor;
    stream.queue.length = 0;
    this.fading.push(stream);
  }

  private schedule(stream: Stream, now: number): void {
    if (now - stream.barStart > M.stallReanchor) {
      stream.queue.length = 0;
      stream.barStart = now + M.startLead;
    }
    const horizon = now + M.lookahead;
    const barSeconds = M.beatsPerBar * stream.beatSec;
    while (stream.barStart < horizon) {
      for (const note of generateBar(stream.theme, stream.bar, this.seed)) {
        const time =
          stream.barStart + note.beat * stream.beatSec + (stream.jitter() * 2 - 1) * M.jitter;
        stream.queue.push({ time, note });
      }
      stream.bar++;
      stream.barStart += barSeconds;
    }

    let due = 0;
    while (due < stream.queue.length && stream.queue[due].time < horizon) {
      const { time, note } = stream.queue[due++];
      if (time >= now - M.lateDrop) this.playNote(stream, note, time);
    }
    if (due > 0) stream.queue.splice(0, due);
  }

  private playNote(stream: Stream, note: MusicNote, at: number): void {
    const v = new Voice(this.host, stream.gain, AUDIO_TUNING.voices.priority.low, at);
    const level = lerp(M.velocity.min, M.velocity.max, clamp(note.velocity, 0, 1));
    const seconds = note.beats * stream.beatSec;
    const hz = midiToHz(note.midi);
    const cfg = M.voices;
    switch (note.voice) {
      case 'bell': {
        const b = cfg.bell;
        v.bell(
          at,
          note.midi,
          clamp(seconds, b.minSeconds, b.maxSeconds),
          b.gain * level,
          b.overtoneGain,
        );
        break;
      }
      case 'pluck': {
        const p = cfg.pluck;
        const gain = p.gain * level;
        v.tone({
          at,
          freq: hz,
          dur: p.seconds,
          gain,
          type: 'triangle',
          attack: p.attack,
          lowpass: p.lowpassHz,
        });
        v.tone({ at, freq: hz * 4, dur: 0.05, gain: gain * p.clickGain, attack: 0.002 });
        break;
      }
      case 'bass': {
        const b = cfg.bass;
        const dur = seconds * b.stretch;
        v.tone({ at, freq: hz, dur, gain: b.gain * level, attack: b.attack });
        v.tone({
          at,
          freq: hz,
          dur,
          gain: b.gain * level * 0.35,
          type: 'triangle',
          attack: b.attack,
          lowpass: b.lowpassHz,
        });
        break;
      }
      case 'pad': {
        const p = cfg.pad;
        for (const detune of [p.detuneCents, -p.detuneCents]) {
          v.tone({
            at,
            freq: hz,
            dur: seconds,
            gain: p.gain * level,
            type: 'triangle',
            attack: p.attack,
            hold: seconds * 0.35,
            detune,
            lowpass: p.lowpassHz,
          });
        }
        break;
      }
    }
    stream.live.push(v);
  }

  private disposeStream(stream: Stream): void {
    for (const voice of stream.live) voice.dispose();
    stream.live.length = 0;
    stream.queue.length = 0;
    try {
      stream.gain.disconnect();
    } catch {
      // already disconnected
    }
  }
}

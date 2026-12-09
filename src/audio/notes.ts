import { clamp, finiteOr } from './util';
import { AUDIO_TUNING, PENTATONIC_SEMITONES } from './tuning';

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * MIDI note `step` degrees above `baseMidi` (a C) on the major pentatonic scale: C D E G A, then
 * the next octave. Negative steps go below the base.
 */
export function pentatonicMidi(baseMidi: number, step: number): number {
  const s = Math.floor(finiteOr(step, 0));
  const octave = Math.floor(s / PENTATONIC_SEMITONES.length);
  const degree = s - octave * PENTATONIC_SEMITONES.length;
  return baseMidi + octave * 12 + PENTATONIC_SEMITONES[degree];
}

/** Pickup blip: one pentatonic step higher per combo count, capped so it never gets shrill. */
export function pickupMidi(combo: number): number {
  const t = AUDIO_TUNING.pickup;
  const step = clamp(Math.floor(finiteOr(combo, 1)) - 1, 0, t.maxStep);
  return pentatonicMidi(t.baseMidi, step);
}

/** Horn note: the pentatonic cycle over two octaves; any integer wraps around. */
export function beepMidi(note: number): number {
  const t = AUDIO_TUNING.beep;
  const n = Math.floor(finiteOr(note, 0));
  const index = ((n % t.noteCount) + t.noteCount) % t.noteCount;
  return pentatonicMidi(t.baseMidi, index);
}

/** One rising arpeggio step per newly lit battery segment (1..5); the 5th is the top note. */
export function chargeTickMidi(segment: number): number {
  const midis = AUDIO_TUNING.chargeTick.midis;
  const s = Math.round(finiteOr(segment, 1));
  return midis[clamp(s, 1, midis.length) - 1];
}

/** Pentatonic MIDI notes (all octaves) inside [lo, hi], ascending. */
export function pentatonicPool(lo: number, hi: number): number[] {
  const pool: number[] = [];
  for (let midi = Math.ceil(lo); midi <= hi; midi++) {
    if (PENTATONIC_SEMITONES.includes(((midi % 12) + 12) % 12)) pool.push(midi);
  }
  return pool;
}

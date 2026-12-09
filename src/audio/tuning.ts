import type { BatteryState, RobotKind } from '../sim/types';
import type { OscKind } from './context';
import type { UiSound } from './types';

/**
 * Every tunable number of the audio engine: levels, notes, frequencies, durations, rate limits.
 *
 * Musical rule: everything is C major (melodies and sound effects use the C major pentatonic
 * scale; chords are diatonic), so any sound effect fits over any music without clashing.
 * MIDI note numbers: 60 = C4 (262 Hz), 69 = A4 (440 Hz), 72 = C5, 84 = C6.
 * Gains are linear amplitudes of a single voice before the buses (1 = full scale).
 */

/** [seconds after the start, Hz] points; glides between them are exponential. */
export type PathPoints = ReadonlyArray<readonly [number, number]>;

export interface UiNote {
  at: number;
  seconds: number;
  /** Either a fixed MIDI note or a pitch path in Hz. */
  midi?: number;
  path?: PathPoints;
  type?: OscKind;
  gain?: number;
}

const PENTATONIC = [0, 2, 4, 7, 9] as const;

export const AUDIO_TUNING = {
  /** Slider positions used when nothing was stored yet. */
  defaults: { master: 0.8, sfx: 1, music: 0.8, muted: false },

  /** Fixed trims in front of the sliders (slider positions are squared: a perceptual curve). */
  levels: { master: 0.85, sfx: 1, music: 0.5, motor: 1 },

  /** Master protection for small ears: a soft limiter and a gentle top-end roll-off. */
  limiter: { threshold: -10, knee: 8, ratio: 12, attack: 0.002, release: 0.2 },
  lowpassHz: 9000,

  timing: {
    /** Seconds between the pump ticks (look-ahead music, housekeeping). */
    pumpMs: 100,
    /** Time constant for volume/mute changes so they never click. */
    settingsTc: 0.03,
    /** One-shots start this far ahead of the audio clock. */
    lead: 0.005,
  },

  voices: {
    /** One-shot polyphony cap (a jingle with many notes counts as one voice). */
    max: 12,
    /** Fade (seconds) of a voice that gets stolen. */
    stealFade: 0.03,
    priority: { low: 0, normal: 1, high: 2 },
  },

  /** Minimum seconds between two triggers of the same sound. */
  rate: {
    pickup: 0.035,
    bump: 0.3,
    /** A bump this much stronger than the last one may break the gap (down to `bumpMinGap`). */
    bumpStronger: 0.35,
    bumpMinGap: 0.08,
    /** Bumps below this strength are ignored (grazing a wall). */
    bumpFloor: 0.05,
    beep: 0.05,
    mow: 0.5,
    batteryLow: 2,
    parkStart: 0.5,
    ui: 0.06,
  },

  noise: { seconds: 2, seed: 0x51ed },

  /** Soft music-box shimmer added to every bell note. */
  bell: { overtoneRatio: 2, overtoneGain: 0.2, overtoneDecay: 0.5, attack: 0.004 },

  pickup: {
    baseMidi: 72,
    /** Highest pentatonic step (7 = E6); the sim's combo count maps to the step. */
    maxStep: 7,
    gain: 0.3,
    seconds: 0.18,
    /** Starts a little flat and slides up: a cute "bloop". */
    bendFrom: 0.93,
    bendSeconds: 0.035,
    /** Dust bunnies get a soft noise puff on top. */
    puffGain: 0.045,
    puffHz: 900,
    puffSeconds: 0.08,
  },

  star: {
    midis: [72, 76, 79, 84, 88, 91],
    spacing: 0.06,
    gain: 0.2,
    seconds: 0.5,
    lastSeconds: 0.95,
  },

  bump: {
    minGain: 0.1,
    maxGain: 0.34,
    hzFrom: 210,
    hzTo: 100,
    bendSeconds: 0.13,
    seconds: 0.26,
    lowpassHz: 650,
    thudGain: 0.08,
    thudHz: 260,
    thudSeconds: 0.07,
  },

  beep: {
    baseMidi: 60,
    /** The pentatonic cycle wraps after this many notes (2 octaves). */
    noteCount: 10,
    gain: 0.2,
    seconds: 0.28,
    attack: 0.012,
    hold: 0.1,
    dipFrom: 0.94,
    dipSeconds: 0.05,
    detuneCents: 7,
    lowpassHz: 2200,
  },

  mow: { enabled: true, gain: 0.035, hz: 3000, q: 1.1, seconds: 0.12 },

  objectiveDone: {
    taMidi: 79,
    daMidis: [84, 88, 91],
    daAt: 0.17,
    taSeconds: 0.22,
    daSeconds: 1.3,
    taGain: 0.22,
    daGain: 0.14,
    /** Seconds the music ducks under this fanfare. */
    duckSeconds: 1.6,
  },

  docked: {
    dingMidis: [84, 88],
    dingSeconds: 0.75,
    dingGain: 0.22,
    /** [time, midi, seconds] */
    jingle: [
      [0.45, 79, 0.22],
      [0.6, 84, 0.22],
      [0.75, 88, 0.22],
      [0.9, 91, 0.36],
      [1.25, 88, 0.22],
      [1.4, 91, 0.22],
    ],
    jingleGain: 0.2,
    finalAt: 1.6,
    finalMidis: [84, 88, 91],
    finalSeconds: 1.25,
    finalGain: 0.16,
    /** [time, midi, seconds] */
    bass: [
      [0.45, 48, 0.5],
      [1.05, 43, 0.45],
      [1.6, 48, 1.2],
    ],
    bassGain: 0.14,
    duckSeconds: 3.2,
  },

  batteryLow: {
    midis: [67, 64],
    spacing: 0.25,
    seconds: 0.34,
    gain: 0.2,
    droop: 0.97,
    lowpassHz: 1100,
  },

  /** A gentle yawn: a falling-then-rising glide with a lazy vibrato. */
  batteryVeryLow: {
    path: [
      [0, 540],
      [0.5, 250],
      [1.05, 330],
    ],
    lowpassPath: [
      [0, 1500],
      [0.5, 520],
      [1.05, 800],
    ],
    seconds: 1.2,
    attack: 0.15,
    gain: 0.2,
    vibratoHz: 5.5,
    vibratoCents: 18,
  },

  /** Slow power-down glide into silence (ends just before the rescue wake-up at +1.2 s). */
  batteryEmpty: {
    path: [
      [0, 392],
      [0.55, 200],
      [1.1, 60],
    ],
    lowpassPath: [
      [0, 1600],
      [1.1, 140],
    ],
    seconds: 1.15,
    attack: 0.02,
    hold: 0.4,
    gain: 0.24,
  },

  /** A tiny soft "zzz" while the robot sleeps. */
  rescueStart: {
    delay: 0.55,
    seconds: 0.55,
    attack: 0.22,
    noiseGain: 0.05,
    noisePath: [
      [0, 380],
      [0.55, 560],
    ],
    noiseQ: 0.8,
    toneHz: 100,
    toneGain: 0.03,
  },

  /** Cheerful wake-up "boing". */
  rescueRolling: {
    path: [
      [0, 170],
      [0.09, 620],
      [0.18, 330],
      [0.28, 540],
      [0.38, 400],
      [0.5, 440],
    ],
    seconds: 0.62,
    gain: 0.26,
    lowpassHz: 2000,
    sparkleMidis: [79, 84],
    sparkleAt: 0.12,
    sparkleGap: 0.08,
    sparkleGain: 0.07,
    sparkleSeconds: 0.4,
  },

  /** Soft "whirr-down" swoosh while the robot parks. */
  parkStart: {
    seconds: 0.75,
    noiseGain: 0.07,
    noisePath: [
      [0, 1500],
      [0.7, 360],
    ],
    noiseQ: 1.4,
    tonePath: [
      [0, 340],
      [0.7, 130],
    ],
    toneGain: 0.1,
    toneLowpassHz: 900,
  },

  /** Plug-in click and a little power-up glide; the chargeTick notes carry the filling melody. */
  chargeStart: {
    clickPath: [
      [0, 950],
      [0.03, 420],
    ],
    clickGain: 0.16,
    clickSeconds: 0.05,
    clickNoiseGain: 0.07,
    clickNoiseHz: 2400,
    thunkHz: 130,
    thunkGain: 0.15,
    thunkAt: 0.025,
    thunkSeconds: 0.12,
    riseAt: 0.08,
    risePath: [
      [0, 260],
      [0.28, 540],
    ],
    riseSeconds: 0.34,
    riseGain: 0.09,
  },

  /** One rising arpeggio step per newly lit battery segment (index = segment - 1). */
  chargeTick: {
    midis: [72, 76, 79, 84, 88],
    gain: 0.26,
    seconds: 0.55,
    topGain: 0.3,
    topSeconds: 1.0,
    topOvertoneGain: 0.38,
  },

  /** Warm two-note ding: G5 resolving to C6, with a soft C5 underneath. */
  chargeFull: {
    midis: [79, 84],
    spacing: 0.17,
    seconds: [0.4, 1.1],
    gain: 0.28,
    warmMidi: 72,
    warmGain: 0.12,
  },

  undockStart: {
    midi: 76,
    beeps: 2,
    seconds: 0.075,
    gap: 0.07,
    gain: 0.13,
    lowpassHz: 1800,
  },

  ui: {
    gain: 0.16,
    sounds: {
      tap: [
        {
          at: 0,
          seconds: 0.09,
          path: [
            [0, 520],
            [0.035, 700],
          ],
        },
      ],
      select: [
        { at: 0, seconds: 0.12, midi: 79 },
        { at: 0.07, seconds: 0.16, midi: 84 },
      ],
      back: [
        { at: 0, seconds: 0.12, midi: 84 },
        { at: 0.07, seconds: 0.16, midi: 79 },
      ],
      toggle: [{ at: 0, seconds: 0.1, midi: 76, type: 'triangle' }],
      open: [
        {
          at: 0,
          seconds: 0.16,
          path: [
            [0, 330],
            [0.14, 660],
          ],
        },
      ],
      close: [
        {
          at: 0,
          seconds: 0.16,
          path: [
            [0, 660],
            [0.14, 330],
          ],
        },
      ],
    } satisfies Record<UiSound, readonly UiNote[]>,
  },

  motor: {
    /** speed01 below this is silent. */
    silentBelow: 0.02,
    /** Gain follows speed01 ^ gainCurve. */
    gainCurve: 0.65,
    gainTc: 0.08,
    pitchTc: 0.06,
    /** Slower pitch glide when the battery state changes, so the sag winds down audibly. */
    stateTc: 0.4,
    fadeOutTc: 0.12,
    /** At most one parameter update per this many (audio) seconds, and only if something changed. */
    updateSeconds: 0.033,
    epsilon: 0.004,
    /** After this long at zero gain the chain is disconnected from the bus (saves CPU). */
    idleDisconnectSeconds: 1.2,
    /** Pitch drops by this fraction when the battery is nearly flat. */
    sag: { good: 0, low: 0, veryLow: 0.15, empty: 0.25 } satisfies Record<BatteryState, number>,
    /** Slow pitch wobble (LFO) depth in cents while sagging. */
    wobbleHz: 0.8,
    wobbleCents: { good: 0, low: 0, veryLow: 35, empty: 55 } satisfies Record<BatteryState, number>,
    wobbleTc: 0.3,
    gain: { vacuum: 1, mower: 1 } satisfies Record<RobotKind, number>,
    vacuum: {
      level: 0.07,
      toneHz: 72,
      toneSpan: 0.55,
      toneGain: 0.5,
      tone2Gain: 0.18,
      noiseHz: 620,
      noiseSpan: 1,
      noiseQ: 0.9,
      noiseGain: 1,
      lowpassHz: 2200,
    },
    mower: {
      level: 0.09,
      hz: 52,
      span: 0.5,
      detuneCents: 8,
      lowpassHz: 230,
      lowpassSpan: 0.6,
      octaveGain: 0.5,
    },
  },

  music: {
    /** How far ahead (seconds of audio time) notes are scheduled. */
    lookahead: 0.8,
    /** A new stream starts this far ahead of the audio clock. */
    startLead: 0.15,
    /** Notes later than this are dropped instead of played in a burst. */
    lateDrop: 0.12,
    /** If the pump stalls longer than this, the stream re-anchors to the clock. */
    stallReanchor: 1.0,
    fadeIn: 0.4,
    crossfade: 1.6,
    fadeOut: 0.8,
    /** A faded-out stream is disconnected after this many times its fade length. */
    disposeFactor: 2.5,
    /** Music ducks to this level under fanfares. */
    duckLevel: 0.4,
    duckAttackTc: 0.08,
    duckReleaseTc: 0.5,
    echo: { enabled: true, delay: 0.33, feedback: 0.3, wet: 0.22, lowpassHz: 2800 },
    /** Timing humanisation (seconds) and velocity range. */
    jitter: 0.012,
    velocity: { min: 0.55, max: 1 },
    voices: {
      bell: { gain: 0.5, overtoneGain: 0.16, attack: 0.004, minSeconds: 0.5, maxSeconds: 2.2 },
      pluck: { gain: 0.55, seconds: 0.3, lowpassHz: 2400, attack: 0.004, clickGain: 0.1 },
      bass: { gain: 0.5, lowpassHz: 420, attack: 0.012, stretch: 0.9 },
      pad: { gain: 0.14, lowpassHz: 900, attack: 0.5, detuneCents: 6 },
    },
    themes: {
      menu: { id: 1, bpm: 66, gain: 0.9, restChance: 0.15 },
      indoor: { id: 2, bpm: 108, gain: 1, sparkleChance: 0.3 },
      garden: { id: 3, bpm: 80, gain: 0.95, skipChance: 0.35, melodyChance: 0.3 },
    },
    beatsPerBar: 4,
    phraseBars: 4,
    /**
     * Chords in C major. `bass` and `pad` are diatonic MIDI notes; `arp` holds the pentatonic notes
     * of the garden arpeggios; `tones` are the pentatonic pitch classes a melody may land on during
     * the chord; `root` and `fifth` are the pitch classes the melody must not clash with.
     */
    chords: {
      C: {
        bass: 48,
        pad: [55, 64],
        arp: [64, 67, 72, 76, 79],
        tones: [0, 4, 7],
        root: 0,
        fifth: 7,
      },
      Am: {
        bass: 45,
        pad: [52, 60],
        arp: [64, 69, 72, 76, 81],
        tones: [9, 0, 4],
        root: 9,
        fifth: 4,
      },
      F: { bass: 41, pad: [48, 57], arp: [69, 72, 74, 79, 81], tones: [9, 0], root: 5, fifth: 0 },
      G: { bass: 43, pad: [50, 55], arp: [67, 69, 74, 79, 81], tones: [7, 2], root: 7, fifth: 2 },
      Dm: { bass: 50, pad: [57, 62], arp: [69, 72, 74, 76, 81], tones: [2, 9], root: 2, fifth: 9 },
    },
    progressions: [
      ['C', 'Am', 'F', 'G'],
      ['C', 'F', 'Am', 'G'],
      ['C', 'G', 'Am', 'F'],
      ['C', 'Am', 'Dm', 'G'],
      ['C', 'F', 'G', 'C'],
      ['Am', 'F', 'C', 'G'],
    ],
    /** Melody rhythms per bar: [beat, beats]. */
    rhythms: {
      menu: [
        [
          [0, 2],
          [2, 2],
        ],
        [
          [0, 1],
          [1, 1],
          [2, 2],
        ],
        [
          [0, 3],
          [3, 1],
        ],
        [
          [1, 1],
          [2, 2],
        ],
      ],
      indoor: [
        [
          [0, 0.5],
          [0.5, 0.5],
          [1, 1],
          [2, 0.5],
          [2.5, 0.5],
          [3, 1],
        ],
        [
          [0, 0.75],
          [0.75, 0.25],
          [1, 0.5],
          [1.5, 0.5],
          [2, 1],
          [3, 0.5],
          [3.5, 0.5],
        ],
        [
          [0, 0.5],
          [1, 0.5],
          [1.5, 0.5],
          [2, 0.5],
          [3, 1],
        ],
        [
          [0, 1],
          [1, 0.5],
          [1.5, 0.5],
          [2, 0.5],
          [2.5, 0.5],
          [3, 1],
        ],
        [
          [0, 0.5],
          [0.5, 0.5],
          [1.5, 0.5],
          [2, 1],
          [3, 0.5],
          [3.5, 0.5],
        ],
      ],
    },
    /** Melody ranges (MIDI, inclusive) per theme voice. */
    ranges: { menu: [67, 84], indoor: [60, 79], gardenMelody: [72, 91] },
    /** Composition numbers (beats are quarter notes; velocities are 0..1). */
    compose: {
      /** Melody random walk: steps (in pentatonic notes) and their weights. */
      steps: [-2, -1, 0, 1, 2],
      stepWeights: [0.12, 0.33, 0.1, 0.33, 0.12],
      strongVelocity: [0.8, 1],
      weakVelocity: [0.5, 0.78],
      /** The last melody note of a phrase resolves to one of these pitch classes (C, E, G). */
      cadenceTones: [0, 4, 7],
      bassVelocity: 0.8,
      menuBassBeats: 3.6,
      indoorBassBeats: 1.5,
      /** Indoor adds the fifth of the chord on beat 2. */
      indoorFifth: 7,
      sparkleBeat: 3.5,
      sparkleBeats: 1.5,
      sparkleVelocity: 0.6,
      gardenSlots: 8,
      gardenSlotBeats: 0.5,
      gardenNoteBeats: 2.5,
      gardenFlipChance: 0.15,
      gardenPadBeats: 4.6,
      gardenPadVelocity: 0.7,
      gardenBassBeats: 3.6,
      gardenMelodyBeats: 2,
      gardenMelodyVelocity: 0.65,
      gardenMelodyBeatChoices: [1, 2, 3],
    },
  },
} as const;

export type AudioTuning = typeof AUDIO_TUNING;

export const PENTATONIC_SEMITONES: readonly number[] = PENTATONIC;

import type { BatteryState, RobotKind, SimEvent } from '../sim/types';
import type { AudioContextLike } from './context';

export type MusicTheme = 'menu' | 'indoor' | 'garden';

/** All volumes are 0..1 slider positions (a perceptual curve is applied internally). */
export interface AudioSettings {
  master: number;
  sfx: number;
  music: number;
  muted: boolean;
}

export type UiSound = 'tap' | 'select' | 'back' | 'toggle' | 'open' | 'close';

/**
 * - `locked`: no gesture yet (the AudioContext does not exist).
 * - `running`: sound can play.
 * - `suspended`: the context is suspended/interrupted (autoplay policy, phone call) or `suspend()` was called.
 * - `unsupported`: no Web Audio here (or the engine was disposed). Everything is a harmless no-op.
 */
export type AudioState = 'locked' | 'running' | 'suspended' | 'unsupported';

export interface MotorInput {
  /** null = no motor sound (menus, parked, charging). */
  robot: RobotKind | null;
  /** |speed| / maxSpeed, 0..1. */
  speed01: number;
  batteryState: BatteryState;
}

export interface GameAudio {
  /**
   * Call inside a user gesture (pointerdown/up, touchend, click, keydown). Idempotent and cheap: creates
   * the AudioContext on the first call, and resumes it on every later call if it is not running.
   */
  unlock(): void;
  readonly state: AudioState;
  /** Feed every SimEvent drained from the world. Unknown event types are ignored. Never throws. */
  handleEvent(e: SimEvent): void;
  /** Cheap per-frame call for the continuous motor hum. Never allocates or creates nodes. */
  setMotor(m: MotorInput): void;
  /** Crossfades to the theme; null fades the music out. Remembered until the audio is unlocked. */
  playMusic(theme: MusicTheme | null): void;
  playUi(sound: UiSound): void;
  setSettings(partial: Partial<AudioSettings>): void;
  getSettings(): AudioSettings;
  /** Tab hidden / app backgrounded. */
  suspend(): void;
  resume(): void;
  /** Stops and disconnects everything; the instance is a no-op afterwards. */
  dispose(): void;
}

/** Minimal timer API so tests can drive the look-ahead scheduler by hand. */
export interface TimerApi {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface GameAudioOptions {
  /** Returns the AudioContext (or null when unsupported). Default: AudioContext / webkitAudioContext. */
  createContext?: () => AudioContextLike | null;
  /** Timer used for the pump (look-ahead music, housekeeping). Default: globalThis timers. */
  scheduler?: TimerApi;
  /** Random source for tiny sound variations and the default music seed. Default: Math.random. */
  random?: () => number;
  /** Music seed; same seed = same music. Default: derived from `random`. */
  seed?: number;
  /** Initial settings (e.g. restored from storage). */
  settings?: Partial<AudioSettings>;
  /** Called with errors the engine swallowed (it never throws out of its public methods). */
  onError?: (error: unknown, source: string) => void;
}

/**
 * The small structural slice of the Web Audio API the engine uses. The browser's AudioContext
 * satisfies it (checked at compile time in `findContextConstructor`), and so does the strict mock
 * in `testing.ts`, which keeps the engine testable without a DOM.
 */

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime(value: number, endTime: number): unknown;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): unknown;
  cancelScheduledValues(cancelTime: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike | AudioParamLike): unknown;
  disconnect(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export type OscKind = 'sine' | 'triangle' | 'square' | 'sawtooth' | 'custom';

export interface SourceNodeLike extends AudioNodeLike {
  stop(when?: number): void;
}

export interface OscillatorNodeLike extends SourceNodeLike {
  type: OscKind;
  readonly frequency: AudioParamLike;
  readonly detune: AudioParamLike;
  start(when?: number): void;
}

export type FilterKind =
  'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'allpass' | 'peaking' | 'lowshelf' | 'highshelf';

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: FilterKind;
  readonly frequency: AudioParamLike;
  readonly detune: AudioParamLike;
  readonly Q: AudioParamLike;
}

export interface AudioBufferLike {
  readonly length: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface BufferSourceNodeLike extends SourceNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  readonly playbackRate: AudioParamLike;
  start(when?: number, offset?: number): void;
}

export interface DynamicsCompressorNodeLike extends AudioNodeLike {
  readonly threshold: AudioParamLike;
  readonly knee: AudioParamLike;
  readonly ratio: AudioParamLike;
  readonly attack: AudioParamLike;
  readonly release: AudioParamLike;
}

export interface DelayNodeLike extends AudioNodeLike {
  readonly delayTime: AudioParamLike;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  /** 'running' | 'suspended' | 'closed' | 'interrupted' (Safari). */
  readonly state: string;
  readonly destination: AudioNodeLike;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createBufferSource(): BufferSourceNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createDynamicsCompressor(): DynamicsCompressorNodeLike;
  createDelay(maxDelayTime?: number): DelayNodeLike;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
}

interface AudioGlobals {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

/**
 * The browser's AudioContext constructor (or the prefixed one on old Safari), or null when there is
 * no Web Audio. Resolved lazily so importing this module never touches the DOM.
 */
export function findContextConstructor(): (new () => AudioContextLike) | null {
  const g = globalThis as unknown as AudioGlobals;
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

export function createBrowserContext(): AudioContextLike | null {
  const Ctor = findContextConstructor();
  return Ctor ? new Ctor() : null;
}

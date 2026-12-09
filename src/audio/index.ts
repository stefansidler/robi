import { createBrowserContext, type AudioContextLike } from './context';
import { Motor } from './motor';
import { MusicPlayer } from './music';
import { SfxPlayer } from './sfx';
import { createNoiseBuffer } from './synth';
import { AUDIO_TUNING as T } from './tuning';
import type { AudioSettings, GameAudio, GameAudioOptions, MusicTheme, TimerApi } from './types';
import { clamp, volumeCurve } from './util';

export type * from './types';

function createMixer(ctx: AudioContextLike, random: () => number, seed: number) {
  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = T.lowpassHz;
  for (const key of ['threshold', 'knee', 'ratio', 'attack', 'release'] as const) {
    limiter[key].value = T.limiter[key];
  }
  master.connect(filter);
  filter.connect(limiter);
  limiter.connect(ctx.destination);
  const sfxBus = ctx.createGain();
  const musicBus = ctx.createGain();
  const duckBus = ctx.createGain();
  sfxBus.connect(master);
  musicBus.connect(duckBus);
  duckBus.connect(master);
  const host = { ctx, noise: createNoiseBuffer(ctx, T.noise.seconds, T.noise.seed), random };
  const sfx = new SfxPlayer({
    ...host,
    bus: sfxBus,
    duck(seconds) {
      const { currentTime: now } = ctx;
      duckBus.gain.cancelScheduledValues(now);
      duckBus.gain.setTargetAtTime(T.music.duckLevel, now, T.music.duckAttackTc);
      duckBus.gain.setTargetAtTime(1, now + seconds, T.music.duckReleaseTc);
    },
  });
  const music = new MusicPlayer({ ...host, destination: musicBus }, seed);
  const motor = new Motor({ ...host, bus: sfxBus });
  return {
    sfx,
    music,
    motor,
    configure(s: AudioSettings) {
      const t = ctx.currentTime;
      master.gain.setTargetAtTime(
        s.muted ? 0 : T.levels.master * volumeCurve(s.master),
        t,
        T.timing.settingsTc,
      );
      sfxBus.gain.setTargetAtTime(T.levels.sfx * volumeCurve(s.sfx), t, T.timing.settingsTc);
      musicBus.gain.setTargetAtTime(T.levels.music * volumeCurve(s.music), t, T.timing.settingsTc);
    },
    dispose() {
      motor.dispose();
      sfx.dispose();
      music.dispose();
      for (const node of [sfxBus, musicBus, duckBus, master, filter, limiter]) node.disconnect();
    },
  };
}

export function createGameAudio(opts: GameAudioOptions = {}): GameAudio {
  const timers: TimerApi = opts.scheduler ?? {
    setInterval: (f, ms) => globalThis.setInterval(f, ms),
    clearInterval: (id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>),
  };
  const random = opts.random ?? Math.random;
  const seed = opts.seed ?? Math.floor(random() * 0x100000000);
  const settings: AudioSettings = { ...T.defaults };
  const report = opts.onError ?? ((err, source) => console.warn(`Audio: ${source}`, err));
  let ctx: AudioContextLike | null = null;
  let mixer: ReturnType<typeof createMixer> | null = null;
  let theme: MusicTheme | null = null;
  let timer: unknown;
  let unavailable = false;
  function pump() {
    if (!ctx || !mixer || ctx.state !== 'running') return;
    mixer.sfx.tick(ctx.currentTime);
    mixer.motor.tick(ctx.currentTime);
    mixer.music.tick(ctx.currentTime, !settings.muted && settings.master > 0 && settings.music > 0);
  }
  function setSettings(partial: Partial<AudioSettings>) {
    for (const key of ['master', 'sfx', 'music'] as const) {
      const v = partial[key];
      if (typeof v === 'number' && Number.isFinite(v)) settings[key] = clamp(v, 0, 1);
    }
    if (typeof partial.muted === 'boolean') settings.muted = partial.muted;
    mixer?.configure(settings);
  }
  function resume() {
    if (ctx && ctx.state !== 'running') void ctx.resume().catch((e) => report(e, 'resume'));
  }
  function dispose() {
    unavailable = true;
    if (timer !== undefined) timers.clearInterval(timer);
    mixer?.dispose();
    if (ctx && ctx.state !== 'closed') void ctx.close().catch((e) => report(e, 'close'));
    mixer = null;
    ctx = null;
  }
  setSettings(opts.settings ?? {});
  return {
    unlock() {
      if (unavailable) return;
      if (!ctx) {
        try {
          ctx = (opts.createContext ?? createBrowserContext)();
          if (!ctx) {
            unavailable = true;
            return;
          }
          mixer = createMixer(ctx, random, seed);
          mixer.configure(settings);
          mixer.music.play(theme, ctx.currentTime);
          timer = timers.setInterval(pump, T.timing.pumpMs);
        } catch (e) {
          report(e, 'initialization');
          dispose();
          return;
        }
      }
      resume();
    },
    get state() {
      return unavailable
        ? 'unsupported'
        : !ctx
          ? 'locked'
          : ctx.state === 'running'
            ? 'running'
            : 'suspended';
    },
    playMusic(value) {
      theme = value;
      if (ctx && mixer) mixer.music.play(value, ctx.currentTime);
    },
    handleEvent(event) {
      if (ctx?.state === 'running') mixer?.sfx.handle(event);
    },
    setMotor(m) {
      if (ctx && mixer) mixer.motor.set(m.robot, m.speed01, m.batteryState, ctx.currentTime);
    },
    playUi(sound) {
      if (ctx?.state === 'running') mixer?.sfx.playUi(sound);
    },
    suspend() {
      if (ctx?.state === 'running') void ctx.suspend().catch((e) => report(e, 'suspend'));
    },
    resume,
    setSettings,
    getSettings: () => ({ ...settings }),
    dispose,
  };
}

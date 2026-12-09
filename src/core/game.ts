import { createGameAudio } from '../audio';
import { createInput, type InputController } from '../input';
import { LEVELS, type LevelDef } from '../levels';
import { createView, type GameView } from '../render';
import { TUNING, robotTuning } from '../sim/tuning';
import type { IWorld, RobotKind, SimEvent } from '../sim/types';
import { createWorld } from '../sim/world';
import { createUI, type Settings } from '../ui';

type Run = {
  level: LevelDef;
  canvas: HTMLCanvasElement;
  world: IWorld;
  view: GameView;
  input: InputController;
  finished: boolean;
};

/** Simulation, input, view and sound share a lifetime; changing rooms disposes the old one. */
export function startGame(app: HTMLElement) {
  const stage = document.createElement('div');
  stage.style.cssText = 'position:fixed;inset:0;overflow:hidden';
  const overlay = document.createElement('div');
  overlay.id = 'game-ui';
  app.replaceChildren(stage, overlay);
  const stick = document.createElement('div');
  const knob = document.createElement('div');
  stick.ariaHidden = 'true';
  stick.style.cssText =
    'position:fixed;pointer-events:none;border:3px solid #fff9;border-radius:100%;background:#213b5330;transform:translate(-50%,-50%);display:none';
  knob.style.cssText =
    'position:absolute;left:50%;top:50%;width:40%;height:40%;border-radius:100%;background:#fffd';
  stick.append(knob);
  stage.append(stick);
  const audio = createGameAudio();
  let generation = 0;
  let active: Run | null = null;
  let paused = false;
  let prevTime = 0;
  let debt = 0;
  let raf = 0;
  let wake: WakeLockSentinel | null = null;
  let requestingWake = false;
  let loadingCanvas: HTMLCanvasElement | null = null;
  let disposed = false;
  const events: SimEvent[] = [];

  function applySettings(value: Settings) {
    audio.setSettings({ master: value.volume, music: value.music ? 0.65 : 0 });
    active?.world.setBatteryMode(value.batteryMode);
    active?.input.setStyle(value.style);
    active?.view.setCameraView(value.cameraView);
  }
  async function keepAwake() {
    if (!active || disposed || document.hidden || wake || requestingWake || !navigator.wakeLock)
      return;
    requestingWake = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!active || disposed || document.hidden) {
        await lock.release();
        return;
      }
      wake = lock;
      lock.addEventListener('release', () => {
        if (wake === lock) wake = null;
      });
    } catch (e) {
      // The OS may deny wake lock in a background tab, embedded browser or power-saving mode.
      if (!(e instanceof DOMException && e.name === 'NotAllowedError'))
        console.warn('Screen wake lock:', e);
    } finally {
      requestingWake = false;
    }
  }
  function stopMotor() {
    audio.setMotor({ robot: null, speed01: 0, batteryState: 'good' });
  }
  function leave() {
    generation++;
    cancelAnimationFrame(raf);
    if (active) {
      active.input.dispose();
      active.view.dispose();
      active.canvas.remove();
    }
    active = null;
    paused = false;
    loadingCanvas?.remove();
    loadingCanvas = null;
    stick.style.display = 'none';
    prevTime = debt = 0;
    if (wake && !wake.released)
      void wake.release().catch((e) => console.warn('Releasing wake lock:', e));
    wake = null;
    stopMotor();
    audio.playMusic('menu');
  }
  function fail(e: unknown) {
    leave();
    console.error('Unable to play level:', e);
    ui.error(e instanceof Error ? e.message : String(e));
  }
  function gesture() {
    audio.unlock();
    audio.playUi('tap');
  }
  async function play(level: LevelDef, tint: string) {
    leave();
    const token = generation;
    const canvas = document.createElement('canvas');
    canvas.setAttribute(
      'aria-label',
      `${level.robot === 'vacuum' ? 'Robot vacuum' : 'Robot mower'} play area`,
    );
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
    stage.prepend(canvas);
    loadingCanvas = canvas;
    let view: GameView | undefined;
    try {
      const world = createWorld(level.sim, { batteryMode: ui.settings.batteryMode });
      const newView = await createView(canvas, level, tint);
      view = newView;
      if (token !== generation) {
        view.dispose();
        canvas.remove();
        return;
      }
      const input = createInput({
        target: canvas,
        screenToGround: (x, y) => newView.screenToGround(x, y),
        steeringYaw: () => newView.steeringYaw,
        robotPosition: () => world.snapshot.robot,
        robotRadius: () => world.snapshot.robot.radius,
        onBeep: () => world.beep(),
        onFirstGesture: () => audio.unlock(),
      });
      active = { level, canvas, world, view, input, finished: false };
      loadingCanvas = null;
      applySettings(ui.settings);
      input.setEnabled(!paused && !document.hidden);
      audio.playMusic(level.scene.theme);
      void keepAwake();
      frame(performance.now());
    } catch (e) {
      if (active?.view !== view) view?.dispose();
      canvas.remove();
      if (token === generation) fail(e);
    }
  }
  function frame(now: number) {
    const run = active;
    if (!run || disposed || document.hidden) return;
    const { world, input } = run;
    try {
      // Don't replay time spent in a background tab or paused at the parent controls.
      const elapsed = prevTime ? Math.min((now - prevTime) / 1000, 0.15) : 0;
      prevTime = now;
      events.length = 0;
      if (!paused && !run.finished) {
        world.setIntent(input.poll());
        debt += elapsed;
        while (debt >= TUNING.dt) {
          world.step();
          debt -= TUNING.dt;
        }
        for (const e of world.drainEvents()) {
          events.push(e);
          audio.handleEvent(e);
        }
      }
      const s = world.snapshot;
      run.view.render(s, debt / TUNING.dt, events);
      if (!paused && !run.finished) {
        ui.hud(s);
        const robot: RobotKind | null =
          s.phase === 'charging' || s.phase === 'celebrate' ? null : run.level.robot;
        audio.setMotor({
          robot,
          speed01: Math.abs(s.robot.speed) / robotTuning(run.level.robot).maxSpeed,
          batteryState: s.battery.state,
        });
      }
      const j = input.joystick;
      if (j.active && !paused && !run.finished) {
        Object.assign(stick.style, {
          display: 'block',
          left: `${j.anchorX}px`,
          top: `${j.anchorY}px`,
          width: `${2 * j.radius}px`,
          height: `${2 * j.radius}px`,
        });
        knob.style.transform = `translate(calc(-50% + ${j.knobX - j.anchorX}px), calc(-50% + ${j.knobY - j.anchorY}px))`;
      } else stick.style.display = 'none';
      if (!run.finished && s.phase === 'celebrate' && s.phaseTime >= TUNING.celebrate.seconds) {
        run.finished = true;
        input.setEnabled(false);
        ui.complete(s);
        return;
      }
      if (!paused && !run.finished) raf = requestAnimationFrame(frame);
    } catch (e) {
      fail(e);
    }
  }
  function updateActivity() {
    prevTime = debt = 0;
    cancelAnimationFrame(raf);
    const enabled = !paused && !document.hidden && !active?.finished;
    active?.input.setEnabled(enabled);
    if (!enabled) {
      stopMotor();
      stick.style.display = 'none';
    }
    if (document.hidden || paused) audio.suspend();
    else {
      audio.resume();
      if (active && !active.finished) raf = requestAnimationFrame(frame);
      void keepAwake();
    }
  }
  const ui = createUI(overlay, LEVELS, {
    play: (l, tint) => void play(l, tint),
    leave,
    gesture,
    beep: () => {
      audio.unlock();
      active?.world.beep();
    },
    settings: applySettings,
    pause: (value) => {
      paused = value;
      updateActivity();
    },
  });
  applySettings(ui.settings);
  audio.playMusic('menu');
  document.addEventListener('visibilitychange', updateActivity);
  return {
    get current() {
      return active;
    },
    dispose() {
      disposed = true;
      leave();
      audio.dispose();
      document.removeEventListener('visibilitychange', updateActivity);
    },
  };
}

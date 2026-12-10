import { Color, DirectionalLight, PCFShadowMap, Scene, SRGBColorSpace, WebGLRenderer } from 'three';
import { getAsset } from '../assets/manifest';
import type { LevelDef } from '../levels/types';
import { clamp } from '../sim/math';
import { TUNING } from '../sim/tuning';
import type { SimEvent, V2, WorldSnapshot } from '../sim/types';
import { cameraBlockers, GameCamera, type CameraView } from './camera';
import { Guidance } from './guidance';
import { Items } from './items';
import { Lawn } from './lawn';
import { loadModels, placeProps, type Models } from './models';
import { Toys } from './toys';
import { Occluders } from './occluders';
import { Particles } from './particles';
import { blobTexture } from './patterns';
import { disposeTrees, makeRenderer, releaseRenderer } from './resources';
import { LittleRobot } from './robot';
import { lightTable, placeScenery } from './scenery';

export interface GameView {
  /** Counters for the most recently drawn frame, including a shadow pass when one was needed. */
  readonly stats: { readonly calls: number; readonly triangles: number };
  readonly steeringYaw: number | null;
  setCameraView(mode: CameraView): void;
  render(s: WorldSnapshot, alpha: number, events: readonly SimEvent[]): void;
  screenToGround(clientX: number, clientY: number): V2 | null;
  dispose(): void;
}

const activeCanvases = new WeakSet<HTMLCanvasElement>();
const zero = Object.freeze({ calls: 0, triangles: 0 });

/** Mount on a CSS-sized canvas. The caller owns the fixed-step/RAF loop and drains the sim's events. */
export async function createView(
  canvas: HTMLCanvasElement,
  level: LevelDef,
  tint: string,
): Promise<GameView> {
  if (activeCanvases.has(canvas))
    throw new Error('Dispose the previous game view before reusing its canvas.');
  activeCanvases.add(canvas);
  let live: GameView | null;
  try {
    live = await mount(canvas, level, tint);
  } catch (e) {
    activeCanvases.delete(canvas);
    throw e;
  }
  return {
    get stats() {
      return live?.stats ?? zero;
    },
    get steeringYaw() {
      return live?.steeringYaw ?? null;
    },
    setCameraView(mode) {
      live?.setCameraView(mode);
    },
    render(s, alpha, events) {
      live?.render(s, alpha, events);
    },
    screenToGround(x, y) {
      return live?.screenToGround(x, y) ?? null;
    },
    dispose() {
      if (!live) return;
      try {
        live.dispose();
      } finally {
        live = null;
        activeCanvases.delete(canvas);
      }
    },
  };
}

async function mount(canvas: HTMLCanvasElement, level: LevelDef, tint: string): Promise<GameView> {
  const models: Models = await loadModels(level);
  const scene = new Scene();
  let renderer: WebGLRenderer;
  try {
    renderer = await makeRenderer(canvas);
  } catch (e) {
    disposeTrees(models.values());
    throw e;
  }
  let lawn: Lawn | null = null,
    sun: DirectionalLight | undefined,
    occluders: Occluders | undefined;
  let observer: ResizeObserver | undefined;
  const listeners = new AbortController();
  const flags = new URLSearchParams(location.search);
  const debug = flags.has('test') || flags.has('debug');
  const dispose = () => {
    listeners.abort();
    observer?.disconnect();
    if (debug) {
      delete canvas.dataset.drawCalls;
      delete canvas.dataset.triangles;
    }
    lawn?.dispose();
    sun?.dispose();
    occluders?.dispose();
    disposeTrees([scene, ...models.values()]);
    releaseRenderer(renderer, canvas);
  };
  try {
    const compact = matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency <= 4;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    scene.background = new Color(level.scene.background);
    lawn = level.sim.mow ? new Lawn(scene, level, compact) : null;
    placeScenery(scene, level, lawn, Math.min(4, renderer.capabilities.getMaxAnisotropy()));
    const ambient = placeProps(scene, level, models);
    const blob = blobTexture();
    const toys = new Toys(scene, level, models, blob);
    const robot = new LittleRobot(scene, models, level, tint, blob);
    const items = new Items(scene, level, models, blob);
    const guide = new Guidance(scene, level, models),
      particles = new Particles(scene);
    const docks = level.sim.stations.map((s) => {
      const { min, max } = getAsset(s.model).bbox;
      return {
        ...s.park,
        halfWidth: Math.max(-min[0], max[0]),
        halfDepth: Math.max(-min[2], max[2]),
        height: max[1],
      };
    });
    const tallest = Math.max(
      1.3,
      ...level.scene.props.map((p) => getAsset(p.asset).bbox.max[1] * (p.scale ?? 1)),
      ...docks.map((d) => d.height),
      ...level.scene.walls.map((w) => w.height),
    );
    sun = lightTable(scene, level, tallest, compact ? 1024 : 2048);
    const rig = new GameCamera(
      level.sim.bounds,
      level.scene.camera,
      tallest,
      cameraBlockers(scene),
      docks,
    );
    occluders = new Occluders(scene);
    let dirty = true,
      lost = false,
      width = 0,
      height = 0,
      ratio = 0,
      deviceRatio = 0;
    const first = level.sim.stations[0].park;
    let rx = first.x,
      rz = first.z,
      chaseHeading = first.heading + Math.PI,
      leavingDock = true,
      atDock = true,
      prevT: number | null = null;
    let last: WorldSnapshot | null = null,
      lastAlpha = 1;
    const stats = { calls: 0, triangles: 0 };
    const markDirty = () => {
      dirty = true;
      // The app stops its animation loop while paused or showing the level-complete card.
      if (last) render(last, lastAlpha, []);
    };
    const size = () => {
      const dpr = window.devicePixelRatio || 1;
      if (!dirty && dpr === deviceRatio) return;
      dirty = false;
      deviceRatio = dpr;
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      const d = Math.min(dpr, compact ? 1.55 : 1.85, Math.sqrt(2300000 / Math.max(1, w * h)));
      if (w === width && h === height && d === ratio) return;
      width = w;
      height = h;
      ratio = d;
      if (w <= 0 || h <= 0) return;
      renderer.setDrawingBufferSize(w, h, d);
      rig.resize(w, h);
      rig.follow(rx, rz, chaseHeading, 0, atDock);
    };
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(markDirty);
      observer.observe(canvas);
    }
    window.addEventListener('resize', markDirty, { signal: listeners.signal });
    const render = (s: WorldSnapshot, alpha: number, events: readonly SimEvent[]) => {
      last = s;
      lastAlpha = alpha;
      if (lost) return;
      size();
      if (!width || !height) return;
      const a = clamp(alpha, 0, 1),
        t = Math.max(0, s.time - (1 - a) * TUNING.dt);
      const dt = prevT === null ? 0 : clamp(t - prevT, 0, 0.1);
      prevT = t;
      robot.update(s, a, t, dt, events);
      rx = robot.root.position.x;
      rz = robot.root.position.z;
      // Parked nose-first, the robot backs out: show the room instead of the dock's back wall.
      // Flip the chase view only once parked, while the station shot fully hides the turn.
      const parked =
        s.phase === 'charging' ||
        s.phase === 'celebrate' ||
        s.phase === 'undocking' ||
        (s.phase !== 'parking' && !!s.station && s.station.distance < 0.12);
      atDock = parked || s.phase === 'parking';
      if (parked) {
        leavingDock = true;
        chaseHeading = robot.root.rotation.y + Math.PI;
      } else {
        // Don't swing a held finger's ground target around while the chassis turns in place.
        if (s.robot.speed > 0.05 && Math.abs(s.robot.turnRate) < 1.5) leavingDock = false;
        if (!leavingDock) chaseHeading = robot.root.rotation.y;
      }
      rig.follow(rx, rz, chaseHeading, dt, atDock);
      // The station shots are already framed clear of the scenery; keep the station itself solid.
      const chasing = rig.steeringYaw !== null && !atDock;
      occluders!.update(chasing ? rig.camera.position : null, rx, rz, dt);
      if (s.mow) lawn?.update(s.mow);
      ambient(t);
      toys.update(t, s.robot, dt, rx, rz);
      items.update(s, t, events, rx, rz);
      guide.update(s, t, events, rx, rz);
      particles.update(s, t, events, rx, rz);
      renderer.render(scene, rig.camera);
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      if (debug) {
        if (canvas.dataset.drawCalls !== String(stats.calls))
          canvas.dataset.drawCalls = String(stats.calls);
        if (canvas.dataset.triangles !== String(stats.triangles))
          canvas.dataset.triangles = String(stats.triangles);
      }
    };
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        lost = true;
      },
      { signal: listeners.signal },
    );
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        // Three recreates its GL caches first. The mask and instances retain their CPU buffers.
        lost = false;
        sun!.shadow.needsUpdate = true;
        dirty = true;
        ratio = 0;
        if (last) render(last, lastAlpha, []);
      },
      { signal: listeners.signal },
    );
    size();
    return {
      get stats() {
        return stats;
      },
      get steeringYaw() {
        return rig.steeringYaw;
      },
      setCameraView(mode) {
        rig.setMode(mode);
        rig.follow(rx, rz, chaseHeading, 0);
      },
      render,
      screenToGround(clientX, clientY) {
        if (lost) return null;
        size();
        return width && height ? rig.pick(clientX, clientY, canvas.getBoundingClientRect()) : null;
      },
      dispose,
    };
  } catch (e) {
    dispose();
    throw e;
  }
}

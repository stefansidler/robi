import type { Collider, Rect, StarDef } from '../../sim/types';
import { spans } from '../spans';
import type { FloorPatch, LevelSpec, PropPlacement, StationPlacement, WallSegment } from '../types';

type Walk = { rect: Rect } | { circle: { x: number; z: number; r: number } };
type GardenPatch = Walk & { surface: 'path' | 'sand'; tint?: string };

interface Garden {
  id: string;
  number: number;
  bounds: Rect;
  background: string;
  edge: string;
  paths: GardenPatch[];
  props: PropPlacement[];
  stations: StationPlacement[];
  stars: StarDef[];
  walls?: WallSegment[];
  batteryStart?: number;
  follow?: boolean;
  /** Share of the lawn to cut; bigger gardens finish a little earlier. */
  finishAt?: number;
}

export function rect(x0: number, z0: number, x1: number, z1: number): Rect {
  return { x0, z0, x1, z1 };
}

export function pathRect(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  tint: string,
): GardenPatch {
  return { surface: 'path', rect: rect(x0, z0, x1, z1), tint };
}

export function pathDisc(x: number, z: number, r: number, tint: string): GardenPatch {
  return { surface: 'path', circle: { x, z, r }, tint };
}

export function prop(asset: string, x: number, z: number, rot = 0, scale = 1): PropPlacement {
  return {
    asset,
    x,
    z,
    rot,
    scale,
    movable: ['garden_ball', 'toy_hedgehog'].includes(asset),
  };
}

export function dock(x: number, z: number, rot = 0): StationPlacement {
  return { model: 'station_mower', x, z, rot };
}

/** A low hedge running along `axis` at `at` across, with a mower-wide gap centered on each of `gaps`. */
export function hedgeRow(
  axis: 'x' | 'z',
  at: number,
  from: number,
  to: number,
  gaps: number[],
): WallSegment[] {
  return spans(from, to, gaps, 1.75).map(([a, b]) => {
    const mid = (a + b) / 2;
    const half = (b - a) / 2;
    return {
      x: axis === 'x' ? mid : at,
      z: axis === 'x' ? at : mid,
      hw: axis === 'x' ? half : 0.3,
      hd: axis === 'x' ? 0.3 : half,
      height: 0.72,
      style: 'hedge',
    };
  });
}

/** Drive-over stones on one soft, continuous gravel walk, not isolated blades between cobbles. */
export function steppingWalk(points: [number, number][], radius: number) {
  const paths: GardenPatch[] = [];
  for (const [i, [x, z]] of points.entries()) {
    const previous = points[i - 1];
    if (previous) {
      paths.push(pathDisc((previous[0] + x) / 2, (previous[1] + z) / 2, radius, '#F5E6CC'));
    }
    paths.push(pathDisc(x, z, radius, '#F5E6CC'));
  }
  return {
    paths,
    props: points.map(([x, z], i) => prop('stepping_stone', x, z, i * 1.21, 0.88 + (i % 3) * 0.09)),
  };
}

function patchMask(p: GardenPatch): Collider {
  if ('circle' in p) return { kind: 'circle', ...p.circle };
  const { x0, z0, x1, z1 } = p.rect;
  return {
    kind: 'box',
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    hw: (x1 - x0) / 2,
    hd: (z1 - z0) / 2,
    rot: 0,
  };
}

export function garden(g: Garden): LevelSpec {
  const { x0, z0, x1, z1 } = g.bounds;
  // The non-grass edging can be driven on, so the blade can sweep every corner of the lawn.
  const grass = rect(x0 + 0.5, z0 + 0.5, x1 - 0.5, z1 - 0.5);
  const floors: FloorPatch[] = [
    { rect: g.bounds, surface: 'path', tint: g.edge },
    { rect: grass, surface: 'grass' },
    ...g.paths,
  ];
  return {
    id: g.id,
    robot: 'mower',
    number: g.number,
    bounds: g.bounds,
    scene: {
      theme: 'garden',
      background: g.background,
      floors,
      walls: g.walls ?? [],
      props: g.props,
      camera: g.follow
        ? { mode: 'follow', pitchDeg: 59, followSpan: 13.5 }
        : { mode: 'fit', pitchDeg: 59, padding: 1.05 },
    },
    stations: g.stations,
    stars: g.stars,
    batteryStart: g.batteryStart,
    mow: { area: grass, exclude: g.paths.map(patchMask), finishAt: g.finishAt },
  };
}

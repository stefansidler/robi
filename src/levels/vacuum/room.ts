import type { CollectibleDef, CollectibleKind, Rect, StarDef } from '../../sim/types';
import { spans } from '../spans';
import type { PropPlacement, StationPlacement, WallSegment } from '../types';

export function room(width: number, depth: number): Rect {
  return { x0: -width / 2, x1: width / 2, z0: -depth / 2, z1: depth / 2 };
}

export function shell(b: Rect, color: string): WallSegment[] {
  const hw = (b.x1 - b.x0) / 2;
  const hd = (b.z1 - b.z0) / 2;
  const edge = 0.08;
  return [
    { x: 0, z: b.z0 + edge, hw, hd: edge, height: 1.48, style: 'wall', color },
    { x: 0, z: b.z1 - edge, hw, hd: edge, height: 0.25, style: 'wall', color },
    ...[b.x0 + edge, b.x1 - edge].map((x): WallSegment => ({
      x,
      z: 0,
      hw: edge,
      hd: hd - 2 * edge,
      height: 0.72,
      style: 'wall',
      color,
    })),
  ];
}

export function prop(asset: string, x: number, z: number, rot = 0, scale = 1): PropPlacement {
  return {
    asset,
    x,
    z,
    rot,
    scale,
    movable: ['blocks', 'teddy', 'toy_ball', 'toy_car'].includes(asset),
  };
}

export const halfWall = 0.09;
/** The cutaway doorway model spans 4u, with a 3.52u clear opening. */
const halfDoor = 2;

/** A low interior wall running along `axis` from `from` to `to`, `at` across. */
export function partition(axis: 'x' | 'z', from: number, to: number, at = 0): WallSegment {
  const along = axis === 'x';
  const mid = (from + to) / 2;
  const half = (to - from) / 2;
  return {
    x: along ? mid : at,
    z: along ? at : mid,
    hw: along ? half : halfWall,
    hd: along ? halfWall : half,
    height: 0.54,
    style: 'partition',
    color: '#D1DCD1',
  };
}

/** A partition with a doorway (model and opening) centered on each of `doors`. */
export function doorWall(axis: 'x' | 'z', at: number, from: number, to: number, doors: number[]) {
  return {
    walls: spans(from, to, doors, halfDoor).map(([a, b]) => partition(axis, a, b, at)),
    props: doors.map((d) =>
      axis === 'x' ? prop('doorway', d, at) : prop('doorway', at, d, Math.PI / 2),
    ),
  };
}

export function dock(x: number, z: number, rot = 0): StationPlacement {
  return { model: 'station_vacuum', x, z, rot };
}

export function trail(...places: [CollectibleKind, number, number][]): CollectibleDef[] {
  let crumb = 0;
  return places.map(([kind, x, z], i) => ({
    id: `${kind}-${i + 1}`,
    kind,
    x,
    z,
    ...(kind === 'crumb' ? { variant: crumb++ % 3 } : {}),
  }));
}

export function hiddenStars(...places: [number, number][]): StarDef[] {
  return places.map(([x, z], i) => ({ id: `star-${i + 1}`, x, z }));
}

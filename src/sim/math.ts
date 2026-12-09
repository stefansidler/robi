/** Small shared math helpers. Pure functions; the angle conventions are documented in ./types.ts. */
import type { Collider, V2 } from './types';

export const TAU = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smoothstep easing 0..1. */
export function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = a % TAU;
  if (r > Math.PI) r -= TAU;
  else if (r <= -Math.PI) r += TAU;
  return r;
}

/** Shortest signed rotation (radians) that takes angle `from` to angle `to`, in (-PI, PI]. */
export function angleDiff(from: number, to: number): number {
  return wrapAngle(to - from);
}

/** Unit forward vector for a heading (sin h, cos h). */
export function dirFromHeading(h: number): V2 {
  return { x: Math.sin(h), z: Math.cos(h) };
}

/** Heading whose forward vector points along (x, z). */
export function headingFromDir(x: number, z: number): number {
  return Math.atan2(x, z);
}

/** Model-local offset (lx, lz) of an object rotated by `rot` -> world-space offset (three.js rotation.y convention). */
export function rotLocalToWorld(rot: number, lx: number, lz: number): V2 {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return { x: lx * c + lz * s, z: -lx * s + lz * c };
}

/** Inverse of rotLocalToWorld. */
export function rotWorldToLocal(rot: number, wx: number, wz: number): V2 {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return { x: wx * c - wz * s, z: wx * s + wz * c };
}

export function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export interface Placement {
  x: number;
  z: number;
  rot: number;
  scale?: number;
}

/** Transform a model-space collider (from the asset manifest) into world space for a placed model. */
export function transformCollider(c: Collider, p: Placement): Collider {
  const s = p.scale ?? 1;
  const o = rotLocalToWorld(p.rot, c.x * s, c.z * s);
  if (c.kind === 'circle') {
    return { kind: 'circle', x: p.x + o.x, z: p.z + o.z, r: c.r * s };
  }
  return {
    kind: 'box',
    x: p.x + o.x,
    z: p.z + o.z,
    hw: c.hw * s,
    hd: c.hd * s,
    rot: p.rot + c.rot,
  };
}

/** Transform a model-space point (e.g. a station's ParkSpot) into world space. */
export function transformPoint(lx: number, lz: number, p: Placement): V2 {
  const s = p.scale ?? 1;
  const o = rotLocalToWorld(p.rot, lx * s, lz * s);
  return { x: p.x + o.x, z: p.z + o.z };
}

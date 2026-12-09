import { describe, expect, it } from 'vitest';
import {
  circleVsCollider,
  closestPointOnBox,
  colliderBounds,
  distPointSegment,
  distToRectEdge,
  sdAll,
  sdCollider,
  segmentDistanceToCollider,
  stationApproach,
} from '../../src/sim/geometry';
import type { BoxCollider, CircleCollider, Collider } from '../../src/sim/types';
import { makeStation } from './helpers/levels';

const box = (over: Partial<BoxCollider> = {}): BoxCollider => ({
  kind: 'box',
  x: 0,
  z: 0,
  hw: 1,
  hd: 0.5,
  rot: 0,
  ...over,
});
const circle = (over: Partial<CircleCollider> = {}): CircleCollider => ({
  kind: 'circle',
  x: 0,
  z: 0,
  r: 1,
  ...over,
});

/** Small deterministic PRNG so the randomized checks are reproducible. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randomCollider(rand: () => number): Collider {
  if (rand() < 0.3) {
    return circle({ x: rand() * 6 - 3, z: rand() * 6 - 3, r: 0.2 + rand() * 1.2 });
  }
  return box({
    x: rand() * 6 - 3,
    z: rand() * 6 - 3,
    hw: 0.2 + rand() * 1.5,
    hd: 0.2 + rand() * 1.5,
    rot: rand() * Math.PI * 2,
  });
}

describe('sdCollider / closestPointOnBox', () => {
  it('measures distance to edges and corners of an axis-aligned box', () => {
    const b = box();
    expect(sdCollider(b, 0, 1.5)).toBeCloseTo(1);
    expect(sdCollider(b, 2, 0)).toBeCloseTo(1);
    expect(sdCollider(b, 2, 1.5)).toBeCloseTo(Math.hypot(1, 1));
    expect(sdCollider(b, 0, 0)).toBeCloseTo(-0.5);
    expect(sdCollider(b, 0.9, 0)).toBeCloseTo(-0.1);
  });

  it('uses the three.js rotation convention for rotated boxes', () => {
    // rot = PI/2 turns the long (hw) axis from world X to world Z.
    const b = box({ rot: Math.PI / 2 });
    expect(sdCollider(b, 0, 1.5)).toBeCloseTo(0.5);
    expect(sdCollider(b, 0.8, 0)).toBeCloseTo(0.3);
    expect(sdCollider(b, 1.5, 0)).toBeCloseTo(1);
  });

  it('measures circles', () => {
    expect(sdCollider(circle({ x: 1, z: 1, r: 0.5 }), 1, 3)).toBeCloseTo(1.5);
    expect(sdCollider(circle(), 0, 0)).toBeCloseTo(-1);
  });

  it('closestPointOnBox clamps to the surface and keeps inside points', () => {
    const b = box({ x: 2, z: 1, rot: Math.PI / 2 });
    const p = closestPointOnBox(b, 2, 3);
    expect(p.x).toBeCloseTo(2);
    expect(p.z).toBeCloseTo(2);
    const inside = closestPointOnBox(b, 2.1, 1.3);
    expect(inside.x).toBeCloseTo(2.1);
    expect(inside.z).toBeCloseTo(1.3);
  });

  it('sdAll returns the nearest collider and Infinity for none', () => {
    expect(sdAll([], 0, 0)).toBe(Infinity);
    expect(sdAll([circle({ x: 5 }), circle({ x: 0, r: 0.5 })], 2, 0)).toBeCloseTo(1.5);
  });
});

describe('circleVsCollider', () => {
  it('returns null when apart or just touching', () => {
    expect(circleVsCollider(0, 1.0, 0.5, box())).toBeNull();
    expect(circleVsCollider(0, 3, 0.5, box())).toBeNull();
    expect(circleVsCollider(4, 0, 0.5, circle({ r: 1 }))).toBeNull();
  });

  it('pushes out of a flat face along its normal', () => {
    const hit = circleVsCollider(0, 0.9, 0.5, box())!;
    expect(hit.nx).toBeCloseTo(0);
    expect(hit.nz).toBeCloseTo(1);
    expect(hit.depth).toBeCloseTo(0.1);
  });

  it('pushes away from a corner diagonally', () => {
    const hit = circleVsCollider(1.3, 0.8, 0.5, box())!;
    expect(hit.nx).toBeCloseTo(Math.SQRT1_2);
    expect(hit.nz).toBeCloseTo(Math.SQRT1_2);
    expect(hit.depth).toBeCloseTo(0.5 - Math.hypot(0.3, 0.3));
  });

  it('leaves through the nearest face when the center is inside', () => {
    const hit = circleVsCollider(0.9, 0, 0.2, box())!;
    expect(hit.nx).toBeCloseTo(1);
    expect(hit.nz).toBeCloseTo(0);
    expect(hit.depth).toBeCloseTo(0.3);
    const rotated = circleVsCollider(0, 0.9, 0.5, box({ rot: Math.PI / 2 }))!;
    expect(rotated.nx).toBeCloseTo(0);
    expect(rotated.nz).toBeCloseTo(1);
    expect(rotated.depth).toBeCloseTo(0.6);
  });

  it('handles circle colliders, including concentric circles', () => {
    const hit = circleVsCollider(1.2, 0, 0.5, circle({ r: 1 }))!;
    expect(hit.nx).toBeCloseTo(1);
    expect(hit.depth).toBeCloseTo(0.3);
    const same = circleVsCollider(0, 0, 0.5, circle({ r: 1 }))!;
    expect(Math.hypot(same.nx, same.nz)).toBeCloseTo(1);
    expect(same.depth).toBeCloseTo(1.5);
  });

  it('resolves exactly to touching for random shapes (and agrees with sdCollider)', () => {
    const rand = rng(7);
    let hits = 0;
    for (let i = 0; i < 4000; i++) {
      const c = randomCollider(rand);
      const r = 0.2 + rand() * 0.6;
      const cx = rand() * 8 - 4;
      const cz = rand() * 8 - 4;
      const hit = circleVsCollider(cx, cz, r, c);
      const sd = sdCollider(c, cx, cz);
      if (!hit) {
        expect(sd).toBeGreaterThanOrEqual(r - 1e-6);
        continue;
      }
      expect(sd).toBeLessThanOrEqual(r + 1e-6);
      hits++;
      expect(Math.hypot(hit.nx, hit.nz)).toBeCloseTo(1, 9);
      expect(hit.depth).toBeGreaterThan(0);
      const after = sdCollider(c, cx + hit.nx * hit.depth, cz + hit.nz * hit.depth);
      expect(after).toBeCloseTo(r, 6);
    }
    expect(hits).toBeGreaterThan(300);
  });

  it('reuses the provided out object', () => {
    const out = { nx: 0, nz: 0, depth: 0 };
    expect(circleVsCollider(0, 0.9, 0.5, box(), out)).toBe(out);
  });
});

describe('segment distance', () => {
  it('distPointSegment clamps to the endpoints and handles a zero-length segment', () => {
    expect(distPointSegment(0, 1, -1, 0, 1, 0)).toBeCloseTo(1);
    expect(distPointSegment(3, 0, -1, 0, 1, 0)).toBeCloseTo(2);
    expect(distPointSegment(3, 4, 0, 0, 0, 0)).toBeCloseTo(5);
  });

  it('is zero for a segment through, into or touching a box', () => {
    expect(segmentDistanceToCollider(-2, 0, 2, 0, box())).toBe(0);
    expect(segmentDistanceToCollider(-3, 2, 0.2, 0.1, box())).toBe(0);
    expect(segmentDistanceToCollider(-2, 0.5, 2, 0.5, box())).toBe(0);
  });

  it('finds the gap beside a box, by endpoint and by corner', () => {
    expect(segmentDistanceToCollider(-2, 1, 2, 1, box())).toBeCloseTo(0.5);
    // Closest approach is box corner (1, 0.5) to the middle of the segment, not an endpoint.
    expect(segmentDistanceToCollider(1.5, 2, 3, 0.5, box())).toBeCloseTo(Math.SQRT2);
  });

  it('handles circles and degenerate segments', () => {
    expect(segmentDistanceToCollider(-3, 2, 3, 2, circle({ r: 1 }))).toBeCloseTo(1);
    expect(segmentDistanceToCollider(-3, 0, 3, 0, circle({ r: 1 }))).toBe(0);
    expect(segmentDistanceToCollider(2, 1.5, 2, 1.5, box())).toBeCloseTo(sdCollider(box(), 2, 1.5));
  });

  it('matches brute-force sampling along the segment for random shapes', () => {
    const rand = rng(11);
    for (let i = 0; i < 400; i++) {
      const c = randomCollider(rand);
      const ax = rand() * 10 - 5;
      const az = rand() * 10 - 5;
      const bx = rand() * 10 - 5;
      const bz = rand() * 10 - 5;
      const steps = 4000;
      let sampled = Infinity;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        sampled = Math.min(
          sampled,
          Math.max(0, sdCollider(c, ax + (bx - ax) * t, az + (bz - az) * t)),
        );
      }
      const exact = segmentDistanceToCollider(ax, az, bx, bz, c);
      const step = Math.hypot(bx - ax, bz - az) / steps;
      expect(exact).toBeLessThanOrEqual(sampled + 1e-9);
      expect(exact).toBeGreaterThanOrEqual(sampled - step - 1e-9);
    }
  });
});

describe('bounds helpers', () => {
  it('colliderBounds accounts for rotation', () => {
    const b = colliderBounds(box({ x: 1, z: 2, hw: 1, hd: 0.5, rot: Math.PI / 2 }));
    expect(b.x0).toBeCloseTo(0.5);
    expect(b.x1).toBeCloseTo(1.5);
    expect(b.z0).toBeCloseTo(1);
    expect(b.z1).toBeCloseTo(3);
    const sq = colliderBounds(box({ hw: 1, hd: 1, rot: Math.PI / 4 }));
    expect(sq.x1).toBeCloseTo(Math.SQRT2);
    const c = colliderBounds(circle({ x: 2, z: -1, r: 0.5 }));
    expect([c.x0, c.x1, c.z0, c.z1]).toEqual([1.5, 2.5, -1.5, -0.5]);
  });

  it('distToRectEdge is positive inside and negative outside', () => {
    const r = { x0: -2, z0: -1, x1: 2, z1: 1 };
    expect(distToRectEdge(r, 0, 0)).toBeCloseTo(1);
    expect(distToRectEdge(r, 1.5, 0)).toBeCloseTo(0.5);
    expect(distToRectEdge(r, 0, 1.4)).toBeCloseTo(-0.4);
  });
});

describe('stationApproach', () => {
  it('lies in front of the open side, clear of the dock walls, at any rotation', () => {
    for (const rot of [0, 0.7, Math.PI / 2, Math.PI, -2.1]) {
      const { spec, colliders } = makeStation(3, -2, rot);
      const p = stationApproach(spec, 1.5);
      // Local frame of the dock: +Z is the open side. The approach point sits 1.5 straight out of the park spot.
      const local = (x: number, z: number) => ({
        lx: (x - spec.x) * Math.cos(rot) - (z - spec.z) * Math.sin(rot),
        lz: (x - spec.x) * Math.sin(rot) + (z - spec.z) * Math.cos(rot),
      });
      const a = local(p.x, p.z);
      const park = local(spec.park.x, spec.park.z);
      expect(a.lx).toBeCloseTo(park.lx, 9);
      expect(a.lz).toBeCloseTo(park.lz + 1.5, 9);
      expect(sdAll(colliders, p.x, p.z)).toBeGreaterThan(0.5);
    }
  });

  it('reuses the output object when given one', () => {
    const { spec } = makeStation(0, 0, 0);
    const out = { x: 0, z: 0 };
    expect(stationApproach(spec, 1, out)).toBe(out);
  });
});

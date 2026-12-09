import { describe, expect, it } from 'vitest';
import {
  angleDiff,
  dirFromHeading,
  headingFromDir,
  rotLocalToWorld,
  rotWorldToLocal,
  transformCollider,
  transformPoint,
  wrapAngle,
} from '../../src/sim/math';
import { collectibleAssetId } from '../../src/assets/names';
import { assetUrl } from '../../src/core/url';

describe('angle and rotation conventions (three.js rotation.y)', () => {
  it('maps local +Z to (sin a, cos a) and local +X to (cos a, -sin a)', () => {
    const a = 0.7;
    const f = rotLocalToWorld(a, 0, 1);
    expect(f.x).toBeCloseTo(Math.sin(a));
    expect(f.z).toBeCloseTo(Math.cos(a));
    const r = rotLocalToWorld(a, 1, 0);
    expect(r.x).toBeCloseTo(Math.cos(a));
    expect(r.z).toBeCloseTo(-Math.sin(a));
  });

  it('round-trips local <-> world', () => {
    const w = rotLocalToWorld(1.3, 2, -3);
    const l = rotWorldToLocal(1.3, w.x, w.z);
    expect(l.x).toBeCloseTo(2);
    expect(l.z).toBeCloseTo(-3);
  });

  it('heading <-> direction agree and angleDiff takes the short way', () => {
    const d = dirFromHeading(2.0);
    expect(headingFromDir(d.x, d.z)).toBeCloseTo(2.0);
    expect(angleDiff(3.0, -3.0)).toBeCloseTo(2 * Math.PI - 6.0);
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI);
  });

  it('transforms model-space colliders and points into world space', () => {
    const c = transformCollider(
      { kind: 'box', x: 1, z: 0, hw: 0.5, hd: 0.25, rot: 0.1 },
      { x: 10, z: 5, rot: Math.PI / 2 },
    );
    expect(c.kind).toBe('box');
    if (c.kind === 'box') {
      expect(c.x).toBeCloseTo(10);
      expect(c.z).toBeCloseTo(4); // local +X of a +90deg-rotated model points to world -Z
      expect(c.rot).toBeCloseTo(0.1 + Math.PI / 2);
    }
    const p = transformPoint(0, 2, { x: 1, z: 1, rot: Math.PI });
    expect(p.x).toBeCloseTo(1);
    expect(p.z).toBeCloseTo(-1);
  });
});

describe('asset helpers', () => {
  it('picks crumb variants and other collectible ids', () => {
    expect(collectibleAssetId('crumb', 0)).toBe('collect_crumb_a');
    expect(collectibleAssetId('crumb', 4)).toBe('collect_crumb_b');
    expect(collectibleAssetId('dustbunny')).toBe('collect_dustbunny');
    expect(collectibleAssetId('cereal')).toBe('collect_cereal');
  });

  it('builds URLs relative to the base path', () => {
    expect(assetUrl('models/a.glb')).toMatch(/models\/a\.glb$/);
    expect(assetUrl('/models/a.glb')).toBe(assetUrl('models/a.glb'));
  });
});

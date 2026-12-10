import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Scene,
  Vector3,
} from 'three';
import { expect, it } from 'vitest';
import { Occluders } from '../../src/render/occluders';

it('fades the whole wall or model hiding the robot from the chase eye, then brings it back', () => {
  const scene = new Scene();
  const walls = new InstancedMesh(new BoxGeometry(4, 1.5, 0.2), new MeshStandardMaterial(), 3);
  walls.setMatrixAt(0, new Matrix4().makeTranslation(0, 0.75, -1.5));
  walls.setMatrixAt(1, new Matrix4().makeTranslation(0, 0.75, 5));
  // A skirting-high piece of the first wall never hides the robot, but fades along with it.
  walls.setMatrixAt(2, new Matrix4().makeTranslation(0, 0.05, -1.4));
  walls.userData.fadeGroups = ['wall#0', 'wall#1', 'wall#0'];
  walls.castShadow = true;
  const station = new Group();
  const roof = new Mesh(new BoxGeometry(2, 0.2, 2), new MeshStandardMaterial());
  roof.position.set(3, 1, 0);
  roof.castShadow = true;
  station.add(roof);
  const twin = station.clone();
  twin.position.x = 3;
  scene.add(walls, station, twin);

  const occluders = new Occluders(scene);
  expect(roof.geometry).not.toBe((twin.children[0] as Mesh).geometry);
  const eye = new Vector3(0, 2.45, -3.35);
  for (let i = 0; i < 30; i++) occluders.update(eye, 0, 0, 1 / 60);
  expect(occluders.fadeOf(walls, 0)).toBe(1);
  expect(occluders.fadeOf(walls, 2)).toBe(1);
  expect(occluders.fadeOf(walls, 1)).toBe(0);
  expect(occluders.fadeOf(roof)).toBe(0);
  const fade = walls.geometry.getAttribute('robiFade');
  expect([fade.getX(0), fade.getX(1), fade.getX(2)]).toEqual([1, 0, 1]);

  // Under the first station's roof: only that copy fades.
  for (let i = 0; i < 30; i++) occluders.update(new Vector3(3, 2.45, 3.35), 3, 0, 1 / 60);
  expect(occluders.fadeOf(roof)).toBe(1);
  expect(occluders.fadeOf(twin.children[0] as Mesh)).toBe(0);

  // The overhead view keeps everything solid.
  for (let i = 0; i < 60; i++) occluders.update(null, 0, 0, 1 / 60);
  expect(occluders.fadeOf(walls, 0)).toBe(0);
  expect(occluders.fadeOf(roof)).toBe(0);
  expect((walls.material as MeshStandardMaterial).customProgramCacheKey()).toMatch(/^robi-fade/);
  occluders.dispose();
});

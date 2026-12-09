import { Box3, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { GameCamera } from '../../src/render/camera';

const bounds = { x0: -8, x1: 8, z0: -6, z1: 6 };

it.each([
  [900, 600],
  [390, 844],
])('frames the robot and picks the visible floor at %i x %i', (width, height) => {
  const rig = new GameCamera(bounds, { mode: 'fit' }, 2, []);
  const rect = { left: 0, top: 0, right: width, bottom: height, width, height } as DOMRect;
  rig.resize(width, height);
  rig.follow(1, 0, 0, 0);
  const overview = rig.camera.position.clone();
  rig.setMode('third-person');
  rig.follow(1, 0, Math.PI / 2, 0);
  expect(rig.camera.position.x).toBeLessThan(1);
  expect(rig.camera.position.z).toBeCloseTo(0);
  const robot = new Vector3(1, 0.25, 0).project(rig.camera);
  expect(robot.x).toBeCloseTo(0);
  expect(robot.y).toBeLessThan(0);
  expect(robot.y).toBeGreaterThan(-0.75);
  const ahead = new Vector3(2.5, 0, -0.3).project(rig.camera);
  const point = rig.pick(((ahead.x + 1) * width) / 2, ((1 - ahead.y) * height) / 2, rect);
  expect(point?.x).toBeCloseTo(2.5);
  expect(point?.z).toBeCloseTo(-0.3);

  rig.follow(2, 1, Math.PI, 1 / 60);
  expect(rig.camera.position.x).toBeLessThan(2);
  for (let i = 0; i < 180; i++) rig.follow(2, 1, Math.PI, 1 / 60);
  expect(rig.camera.position.x).toBeCloseTo(2);
  expect(rig.camera.position.z).toBeGreaterThan(1);
  rig.setMode('overhead');
  rig.follow(2, 1, Math.PI, 0);
  expect(rig.camera.position.toArray()).toEqual(overview.toArray());
  expect(rig.steeringYaw).toBeNull();
});

it('keeps the robot visible beside a tall wall, and eases back out once clear', () => {
  const wall = new Box3(new Vector3(-2, 0, -1.1), new Vector3(2, 2.8, -0.9));
  const rig = new GameCamera(bounds, { mode: 'follow' }, 3, [wall]);
  rig.resize(800, 600);
  rig.setMode('third-person');
  rig.follow(0, 0, 0, 0);
  expect(rig.camera.position.z).toBeGreaterThanOrEqual(-0.9);
  expect(rig.camera.position.y).toBeGreaterThan(2);
  rig.follow(4, 0, 0, 1 / 60);
  expect(rig.camera.position.z).toBeLessThan(-0.9);
  expect(rig.camera.position.z).toBeGreaterThan(-2);
  for (let i = 0; i < 120; i++) rig.follow(4, 0, 0, 1 / 60);
  expect(rig.camera.position.z).toBeLessThan(-3);
});

it.each([
  [390, 844, 0],
  [900, 600, Math.PI / 2],
])(
  'fits the whole dock from an angle at %i x %i and restores the driving view',
  (width, height, heading) => {
    const dock = { x: -3, z: -3, height: 1.02, heading };
    // The merged garage mesh's padded bounds include the robot, even though its bay is open.
    const garage = new Box3(new Vector3(-4.1, 0, -4.1), new Vector3(-1.9, 1.12, -1.9));
    const rig = new GameCamera(bounds, { mode: 'follow' }, 3, [garage], [dock]);
    const driving = new GameCamera(bounds, { mode: 'follow' }, 3, [garage]);
    for (const camera of [rig, driving]) {
      camera.resize(width, height);
      camera.setMode('third-person');
      camera.follow(dock.x, dock.z, heading + Math.PI, 0);
    }
    const eye = rig.camera.position;
    expect(Math.hypot(eye.x - dock.x, eye.z - dock.z) / eye.y).toBeGreaterThan(0.3);
    const subject = new Vector3(dock.x, 0.3, dock.z);
    expect(eye.distanceTo(subject)).toBeGreaterThan(
      1.5 * driving.camera.position.distanceTo(subject),
    );
    for (const x of [-1, 1])
      for (const y of [0, dock.height])
        for (const z of [-1, 1]) {
          const corner = new Vector3(dock.x + x, y, dock.z + z).project(rig.camera);
          expect(Math.max(Math.abs(corner.x), Math.abs(corner.y))).toBeLessThan(0.95);
        }
    for (let i = 0; i < 180; i++) {
      for (const camera of [rig, driving]) camera.follow(0, 1, heading, 1 / 60);
    }
    expect(rig.camera.position.distanceTo(driving.camera.position)).toBeLessThan(0.001);
    expect(rig.camera.quaternion.angleTo(driving.camera.quaternion)).toBeLessThan(0.001);
  },
);

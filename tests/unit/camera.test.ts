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

it('keeps a steady chase distance and height past tall walls and trees', () => {
  const wall = new Box3(new Vector3(-2, 0, -1.1), new Vector3(2, 2.8, -0.9));
  const tree = new Box3(new Vector3(1, 0, -0.8), new Vector3(3, 3, 0.8));
  const rig = new GameCamera(bounds, { mode: 'follow' }, 3, [wall, tree]);
  const open = new GameCamera(bounds, { mode: 'follow' }, 3, []);
  for (const camera of [rig, open]) {
    camera.resize(800, 600);
    camera.setMode('third-person');
    camera.follow(0, 0, 0, 0);
  }
  for (let i = 0; i <= 120; i++) {
    for (const camera of [rig, open]) camera.follow(i * 0.04, 0, 0, 1 / 60);
    expect(rig.camera.position.distanceTo(open.camera.position)).toBeLessThan(1e-9);
  }
  expect(rig.camera.position.z).toBeLessThan(-3);
  expect(rig.camera.position.y).toBeGreaterThan(2);
});

it.each([
  [390, 844, 0],
  [900, 600, Math.PI / 2],
])(
  'shows a docked robot upright from the open side at %i x %i, then orbits back behind it',
  (width, height, heading) => {
    const dock = { x: -3, z: -3, heading };
    // The merged garage mesh's padded bounds include the robot, even though its bay is open.
    const garage = new Box3(new Vector3(-4.1, 0, -4.1), new Vector3(-1.9, 1.12, -1.9));
    const rig = new GameCamera(bounds, { mode: 'follow' }, 3, [garage], [dock]);
    const driving = new GameCamera(bounds, { mode: 'follow' }, 3, [garage]);
    for (const camera of [rig, driving]) {
      camera.resize(width, height);
      camera.setMode('third-person');
      camera.follow(dock.x, dock.z, heading + Math.PI, 0, camera === rig);
    }
    const eye = rig.camera.position;
    const into = new Vector3(Math.sin(heading), 0, Math.cos(heading));
    expect(new Vector3(eye.x - dock.x, 0, eye.z - dock.z).dot(into)).toBeLessThan(-1);
    expect(Math.hypot(eye.x - dock.x, eye.z - dock.z) / eye.y).toBeGreaterThan(1);
    const right = new Vector3().setFromMatrixColumn(rig.camera.matrixWorld, 0);
    expect(Math.abs(right.y)).toBeLessThan(1e-6);
    const subject = new Vector3(dock.x, 0.3, dock.z);
    expect(eye.distanceTo(subject)).toBeGreaterThan(3.2);
    for (const x of [-0.96, 0.96])
      for (const y of [0, 1.02])
        for (const z of [-0.98, 0.98]) {
          const corner = new Vector3(dock.x + x, y, dock.z + z).project(rig.camera);
          expect(Math.max(Math.abs(corner.x), Math.abs(corner.y))).toBeLessThan(0.95);
        }

    // Back straight out: the eye glides around the roomier side without jumping or rolling.
    let previous = eye.clone(),
      step = 0;
    for (let i = 1; i <= 60; i++) {
      const t = (i / 60) * 1.5;
      for (const camera of [rig, driving])
        camera.follow(dock.x - into.x * t, dock.z - into.z * t, heading + Math.PI, 1 / 60, true);
      const next = eye.distanceTo(previous);
      expect(Math.abs(next - step)).toBeLessThan(0.1);
      step = next;
      expect(new Vector3().setFromMatrixColumn(rig.camera.matrixWorld, 0).y).toBeCloseTo(0, 6);
      previous = eye.clone();
    }
    for (let i = 0; i < 180; i++) {
      for (const camera of [rig, driving]) camera.follow(0, 1, heading, 1 / 60);
    }
    expect(rig.camera.position.distanceTo(driving.camera.position)).toBeLessThan(0.001);
    expect(rig.camera.quaternion.angleTo(driving.camera.quaternion)).toBeLessThan(0.001);
  },
);

it('keeps the ordinary chase view when only driving past a station', () => {
  const dock = { x: -3, z: -3, heading: 0 };
  const rig = new GameCamera(bounds, { mode: 'follow' }, 3, [], [dock]);
  const plain = new GameCamera(bounds, { mode: 'follow' }, 3, []);
  for (const camera of [rig, plain]) {
    camera.resize(900, 600);
    camera.setMode('third-person');
    camera.follow(-2.6, -3.4, Math.PI / 2, 0);
    for (let i = 0; i < 30; i++) camera.follow(-2.6 + i * 0.02, -3.4, Math.PI / 2, 1 / 60);
  }
  expect(rig.camera.position.distanceTo(plain.camera.position)).toBeLessThan(1e-9);
  expect(rig.steeringYaw).toBeCloseTo(plain.steeringYaw!);
});

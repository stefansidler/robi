import { expect, it } from 'vitest';
import { getAsset } from '../../src/assets/manifest';
import { LEVELS } from '../../src/levels';
import { isLooseToy, ToyWorld, type ToyBody, type ToyRobot } from '../../src/physics/toys';
import { createWorld } from '../../src/sim';
import { circleVsCollider } from '../../src/sim/geometry';

const DT = 1 / 60;

const level = (id: string) => LEVELS.find((item) => item.id === id)!;

function worldFor(id: string, asset: string, only?: { x: number; z: number }) {
  const lvl = level(id);
  const toy = lvl.scene.props.find(
    (p) => p.asset === asset && isLooseToy(p) && (!only || (p.x === only.x && p.z === only.z)),
  )!;
  const world = new ToyWorld({
    bounds: lvl.sim.bounds,
    colliders: lvl.sim.colliders,
    placements: [toy],
  });
  return { lvl, toy, world };
}

/** Drives a disc robot at `speed` along heading `ang` for `seconds`, keeping it out of walls like the sim does. */
function drive(
  lvl: ReturnType<typeof level>,
  world: ToyWorld,
  robot: ToyRobot,
  ang: number,
  seconds: number,
  speed = 2.6,
) {
  for (let f = 0; f < seconds * 60; f++) {
    robot.x += Math.cos(ang) * speed * DT;
    robot.z += Math.sin(ang) * speed * DT;
    for (const c of lvl.sim.colliders) {
      const pen = circleVsCollider(robot.x, robot.z, robot.radius, c);
      if (pen) {
        robot.x += pen.nx * pen.depth;
        robot.z += pen.nz * pen.depth;
      }
    }
    world.update(DT, robot);
  }
}

const settle = (world: ToyWorld, robot: ToyRobot, seconds: number) => {
  for (let f = 0; f < seconds * 60; f++) world.update(DT, robot);
};

it('leaves a toy alone while nothing touches it', () => {
  const { world } = worldFor('kids-room', 'toy_ball');
  const [ball] = world.bodies;
  const { x, y, z } = ball.body.position;
  const robot: ToyRobot = { x: x - 8, z, radius: 0.5, height: 0.41 };
  settle(world, robot, 3);
  expect(ball.body.position.x).toBeCloseTo(x, 3);
  expect(ball.body.position.z).toBeCloseTo(z, 3);
  expect(ball.body.position.y).toBeCloseTo(y, 2);
});

it('rolls a ball well away from the robot and lets it settle', () => {
  const { lvl, toy, world } = worldFor('kids-room', 'toy_ball');
  const [ball] = world.bodies;
  const robot: ToyRobot = { x: toy.x - 3, z: toy.z, radius: 0.5, height: 0.41 };
  drive(lvl, world, robot, 0, 1.6);
  const travelled = Math.hypot(ball.body.position.x - toy.x, ball.body.position.z - toy.z);
  // The robot is still pushing it, so the ball is ahead and rolling, not stuck inside.
  expect(ball.body.angularVelocity.length()).toBeGreaterThan(1);
  expect(
    Math.hypot(robot.x - ball.body.position.x, robot.z - ball.body.position.z),
  ).toBeGreaterThan(robot.radius + ball.inner - 0.1);
  expect(travelled).toBeGreaterThan(1);
  settle(world, robot, 12);
  expect(ball.body.velocity.length()).toBeLessThan(0.1);
  expect(world.resets).toBe(0);
});

it('makes a block tower fall apart when the robot hits it', () => {
  const { lvl, toy, world } = worldFor('kids-room', 'blocks');
  expect(world.bodies).toHaveLength(4);
  const robot: ToyRobot = { x: toy.x - 5, z: toy.z, radius: 0.5, height: 0.41 };
  settle(world, robot, 1.5);
  // A stacked tower stands on its own until something touches it.
  const standing = world.bodies.map((b) => b.body.position.y);
  expect(Math.max(...standing)).toBeGreaterThan(1);
  for (const b of world.bodies) expect(Math.abs(b.body.position.x - toy.x)).toBeLessThan(0.35);

  drive(lvl, world, robot, 0, 3.5);
  settle(world, robot, 4);
  const tops = world.bodies.map((b) => b.body.position.y);
  expect(Math.max(...tops)).toBeLessThan(0.7);
  const xs = world.bodies.map((b) => b.body.position.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.4);
  expect(world.resets).toBe(0);
});

it('keeps a pushed toy inside the walls instead of tunnelling through them', () => {
  for (const [id, asset] of [
    ['kids-room', 'toy_car'],
    ['kids-room', 'teddy'],
    ['playground-park', 'garden_ball'],
    ['playground-park', 'toy_hedgehog'],
  ] as const) {
    const { lvl, toy, world } = worldFor(id, asset);
    const radius = lvl.robot === 'mower' ? 0.62 : 0.5;
    const height = lvl.robot === 'mower' ? 0.56 : 0.41;
    for (let a = 0; a < 8; a++) {
      const w = new ToyWorld({
        bounds: lvl.sim.bounds,
        colliders: lvl.sim.colliders,
        placements: [toy],
      });
      const ang = (a * Math.PI) / 4;
      const robot: ToyRobot = {
        x: toy.x - Math.cos(ang) * 3,
        z: toy.z - Math.sin(ang) * 3,
        radius,
        height,
      };
      drive(lvl, w, robot, ang, 6);
      settle(w, robot, 2);
      for (const { body, inner } of w.bodies) {
        const { x0, x1, z0, z1 } = lvl.sim.bounds;
        expect(body.position.x).toBeGreaterThan(x0);
        expect(body.position.x).toBeLessThan(x1);
        expect(body.position.z).toBeGreaterThan(z0);
        expect(body.position.z).toBeLessThan(z1);
        for (const c of lvl.sim.colliders) {
          const pen = circleVsCollider(body.position.x, body.position.z, inner, c);
          expect(pen?.depth ?? 0).toBeLessThan(0.1);
        }
      }
      expect(w.resets).toBe(0);
    }
    expect(world.bodies.length).toBeGreaterThan(0);
  }
});

/** The ball inside a toy's shape: anything it overlaps, the toy overlaps at least as deeply. */
function core({ body, inner, halfHeight }: ToyBody) {
  const o = body.quaternion.vmult(body.shapeOffsets[0]);
  const p = body.position;
  return { x: p.x + o.x, y: p.y + o.y, z: p.z + o.z, r: Math.min(inner, halfHeight) };
}

it('never lets the robot drive through a toy or squash toys into each other', () => {
  let robotDepth = 0;
  let pairDepth = 0;
  let runs = 0;
  for (const id of ['family-home', 'mansion', 'playground-park']) {
    const lvl = level(id);
    const toys = lvl.scene.props.filter(isLooseToy);
    const height = getAsset(lvl.robot === 'mower' ? 'robot_mower' : 'robot_vacuum').bbox.max[1];
    for (const target of toys)
      for (let a = 0; a < 8; a++) {
        const sim = createWorld(lvl.sim, { batteryMode: 'off' });
        const world = new ToyWorld({
          bounds: lvl.sim.bounds,
          colliders: lvl.sim.colliders,
          placements: toys,
        });
        const ang = (a * Math.PI) / 4;
        const dx = Math.cos(ang);
        const dz = Math.sin(ang);
        // Start on the far side of the target, clear of every toy (or skip a blocked approach).
        const clear = [2.4, 3, 3.6, 4.2, 5].some((back) => {
          sim.debug.teleport(target.x - dx * back, target.z - dz * back, ang);
          const r = sim.snapshot.robot;
          return world.bodies.every(
            ({ body, reach, halfHeight }) =>
              Math.hypot(body.position.x - r.x, body.position.z - r.z) >
              r.radius + Math.hypot(reach, halfHeight) + 0.05,
          );
        });
        if (!clear) continue;
        runs++;
        for (let f = 0; f < 6 * 60; f++) {
          sim.setIntent({ dirX: dx, dirZ: dz, magnitude: 1 });
          sim.step();
          const r = sim.snapshot.robot;
          world.update(DT, { x: r.x, z: r.z, radius: r.radius, height });
          const cores = world.bodies.map(core);
          for (const c of cores) {
            // Either way out: sideways off the robot, or up onto its top.
            const sideways = r.radius + c.r - Math.hypot(c.x - r.x, c.z - r.z);
            const up = height - (c.y - c.r);
            robotDepth = Math.max(robotDepth, Math.min(sideways, up));
          }
          for (let i = 0; i < cores.length; i++)
            for (let j = i + 1; j < cores.length; j++) {
              const p = cores[i];
              const q = cores[j];
              pairDepth = Math.max(
                pairDepth,
                p.r + q.r - Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z),
              );
            }
        }
        expect(world.resets).toBe(0);
      }
  }
  expect(runs).toBeGreaterThan(70);
  expect(robotDepth).toBeLessThan(0.02);
  expect(pairDepth).toBeLessThan(0.06);
});

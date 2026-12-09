import {
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Scene,
  Texture,
} from 'three';
import { EXTRAS, MATERIAL, NODE } from '../assets/names';
import type { LevelDef } from '../levels/types';
import { angleDiff, clamp, lerp, TAU } from '../sim/math';
import type { SimEvent, WorldSnapshot } from '../sim/types';
import { type Models, privatePaint, robotAsset } from './models';

const green = new Color('#40dc94'),
  orange = new Color('#ffab40'),
  honey = new Color('#ffd47b'),
  blue = new Color('#69dded'),
  flash = new Color('#fff2c0');

export class LittleRobot {
  readonly root = new Group();
  private readonly body: Group;
  private readonly shadow: Mesh;
  private readonly led: MeshStandardMaterial[];
  private readonly lids: { node: Object3D; rest: number; close: number }[] = [];
  private readonly pupils: { node: Object3D; x: number; z: number; range: number }[] = [];
  private readonly rotors: { node: Object3D; speed: number }[] = [];
  private readonly wheels: { node: Object3D; side: number }[] = [];
  private bump = -Infinity;
  private surprise = -Infinity;
  private beep = -Infinity;
  private full = -Infinity;
  private strength = 1;
  private readonly ink = new Color();

  constructor(scene: Scene, templates: Models, level: LevelDef, tint: string, blob: Texture) {
    this.body = templates.get(robotAsset(level))!.clone(true);
    this.body.traverse((node) => {
      if (node instanceof Mesh) node.castShadow = false;
    });
    this.root.add(this.body);
    this.root.name = 'Robi';
    scene.add(this.root);
    for (const m of privatePaint(this.body, MATERIAL.bodyPaint)) m.color.set(tint);
    this.led = privatePaint(this.body, MATERIAL.led);
    this.shadow = new Mesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: blob, transparent: true, opacity: 0.66, depthWrite: false }),
    );
    this.shadow.name = 'Soft contact';
    this.shadow.renderOrder = 18;
    scene.add(this.shadow);
    for (const name of [NODE.lidL, NODE.lidR]) {
      const node = this.body.getObjectByName(name);
      if (node)
        this.lids.push({
          node,
          rest: node.rotation.x,
          close: Number(node.userData[EXTRAS.lidClosedRotX] ?? Math.PI / 2),
        });
    }
    for (const name of [NODE.pupilL, NODE.pupilR]) {
      const node = this.body.getObjectByName(name);
      if (node)
        this.pupils.push({
          node,
          x: node.position.x,
          z: node.position.z,
          range: Number(node.userData[EXTRAS.pupilLookRange] ?? 0.02),
        });
    }
    for (const [name, speed] of [
      [NODE.brushL, 13],
      [NODE.brushR, -13],
      [NODE.turret, 2.4],
    ] as const) {
      const node = this.body.getObjectByName(name);
      if (node) this.rotors.push({ node, speed });
    }
    for (const [name, side] of [
      [NODE.wheelFL, -1],
      [NODE.wheelRL, -1],
      [NODE.wheelFR, 1],
      [NODE.wheelRR, 1],
    ] as const) {
      const node = this.body.getObjectByName(name);
      if (node) this.wheels.push({ node, side });
    }
  }

  update(
    s: WorldSnapshot,
    alpha: number,
    t: number,
    dt: number,
    events: readonly SimEvent[],
  ): void {
    const r = s.robot;
    this.root.position.set(lerp(r.prevX, r.x, alpha), 0.012, lerp(r.prevZ, r.z, alpha));
    const heading = r.prevHeading + angleDiff(r.prevHeading, r.heading) * alpha;
    this.root.rotation.y = heading;
    for (const e of events) {
      if (e.type === 'bump') {
        this.bump = t;
        this.strength = e.strength;
      }
      if (e.type === 'beep') this.beep = this.surprise = t;
      if (e.type === 'star' || e.type === 'pickup') this.surprise = t;
      if (e.type === 'chargeFull') this.full = this.surprise = t;
    }
    const sleep = s.phase === 'rescue' && s.rescueStage === 'asleep',
      charging = s.phase === 'charging',
      celebrate = s.phase === 'celebrate';
    const speed = Math.abs(r.speed),
      drive = clamp(speed / 2.5, 0, 1);
    const bump = Math.max(0, 1 - (t - this.bump) / 0.31) * (0.5 + 0.5 * this.strength);
    const boop = Math.max(0, 1 - (t - this.beep) / 0.36),
      happy = Math.max(0, 1 - (t - this.surprise) / 0.46);
    const fullJump = Math.sin(Math.PI * clamp((t - this.full) / 0.44, 0, 1));
    const sway = Math.sin(t * 4.4);
    const squash = 1 - 0.18 * bump + 0.065 * boop + 0.017 * sway * (1 - drive);
    this.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    this.body.position.y =
      0.23 * fullJump +
      0.04 * bump +
      0.014 * (1 + Math.sin(t * 19)) * drive +
      (celebrate ? 0.12 * Math.abs(Math.sin(t * 7)) : 0);
    this.body.rotation.z =
      clamp(r.turnRate * 0.012, -0.065, 0.065) +
      (bump ? 0.065 * bump * Math.sin((t - this.bump) * 24) : 0);
    this.body.rotation.x = -0.07 * bump;
    this.shadow.position.set(this.root.position.x, 0.012, this.root.position.z);
    this.shadow.scale.set(r.radius * 2.35, 1, r.radius * 2.18);
    const working =
      s.phase === 'driving' || s.phase === 'goHome' || (s.phase === 'rescue' && !sleep);
    for (const { node, speed } of this.rotors)
      node.rotation.y = (node.rotation.y + (working ? dt * speed * (0.4 + drive) : 0)) % TAU;
    for (const { node, side } of this.wheels)
      node.rotation.x =
        (node.rotation.x + (dt * (r.speed - side * r.turnRate * 0.43)) / 0.165) % TAU;
    const cycle = (t + 1.71) % 3.87;
    const blink = cycle < 0.21 ? Math.sin((Math.PI * cycle) / 0.21) ** 1.3 : 0;
    let doze =
      s.battery.state === 'low'
        ? 0.37
        : s.battery.state === 'veryLow'
          ? 0.59
          : s.battery.state === 'empty'
            ? 0.82
            : 0;
    if (charging) doze = (1 - s.battery.level) * 0.63;
    if (sleep || (celebrate && s.phaseTime > 1.5)) doze = 1;
    for (const l of this.lids)
      l.node.rotation.x = l.rest + l.close * Math.max(doze, blink * (1 - happy));
    const target = s.hint.target;
    const look = target
      ? angleDiff(
          heading,
          Math.atan2(target.x - this.root.position.x, target.z - this.root.position.z),
        )
      : r.turnRate * 0.29;
    for (const p of this.pupils) {
      p.node.position.x = p.x + p.range * clamp(look, -1, 1);
      p.node.position.z = p.z + p.range * (0.75 * happy - 0.48 * doze);
    }
    const low = s.battery.mode !== 'off' && s.battery.state !== 'good';
    this.ink.copy(charging ? blue : low ? orange : green);
    if (celebrate) this.ink.copy(honey);
    this.ink.lerp(flash, boop);
    for (const m of this.led) {
      m.color.copy(this.ink);
      m.emissive.copy(this.ink);
      m.emissiveIntensity = sleep
        ? 0.16
        : (charging || low ? 0.63 + 0.3 * sway : 0.38) + boop * 0.65;
    }
  }
}

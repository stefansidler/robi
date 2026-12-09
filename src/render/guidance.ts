import {
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  RingGeometry,
  Scene,
  Shape,
  ShapeGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import { getAsset } from '../assets/manifest';
import { ASSET, MATERIAL, NODE } from '../assets/names';
import type { LevelDef } from '../levels/types';
import { lerp, TAU } from '../sim/math';
import type { SimEvent, WorldSnapshot } from '../sim/types';
import { ModelBatch, type Models, privatePaint, stationTemplate } from './models';
import { paintedTexture } from './patterns';

function chevron(color: string, ratio: number): Mesh<ShapeGeometry, MeshBasicMaterial> {
  const shape = new Shape();
  // The face is in XY before tipping down; -Y becomes the robot's forward direction (+Z).
  shape.moveTo(-0.3, 0.09);
  shape.quadraticCurveTo(-0.35, 0.035, -0.29, -0.012);
  shape.lineTo(-0.027, -0.245);
  shape.quadraticCurveTo(0, -0.268, 0.037, -0.238);
  shape.lineTo(0.294, -0.01);
  shape.quadraticCurveTo(0.35, 0.04, 0.293, 0.09);
  shape.lineTo(0.224, 0.16);
  shape.lineTo(0, -0.017);
  shape.lineTo(-0.223, 0.16);
  shape.closePath();
  const mesh = new Mesh(
    new ShapeGeometry(shape, 6).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color, side: DoubleSide }),
  );
  mesh.scale.setScalar(ratio);
  return mesh;
}

function bubble(kind: 'battery' | 'sleep'): Sprite {
  const tex = paintedTexture(192, (g) => {
    g.fillStyle = 'rgba(71,66,79,.16)';
    g.beginPath();
    g.ellipse(94, 105, 78, 59, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#fffae9';
    g.strokeStyle = kind === 'sleep' ? '#8facc8' : '#e9b568';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(44, 139);
    g.quadraticCurveTo(19, 128, 19, 91);
    g.bezierCurveTo(16, 35, 62, 29, 100, 29);
    g.bezierCurveTo(153, 27, 176, 49, 175, 89);
    g.bezierCurveTo(175, 133, 145, 151, 82, 149);
    g.lineTo(45, 169);
    g.quadraticCurveTo(40, 170, 44, 139);
    g.closePath();
    g.fill();
    g.stroke();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (kind === 'battery') {
      g.strokeStyle = '#756149';
      g.lineWidth = 5;
      g.beginPath();
      g.roundRect(35, 72, 65, 41, 9);
      g.stroke();
      g.fillStyle = '#756149';
      g.fillRect(100, 84, 5, 14);
      g.fillStyle = '#ffac44';
      g.beginPath();
      g.roundRect(42, 80, 11, 25, 3);
      g.fill();
      g.strokeStyle = '#49998d';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(128, 75);
      g.lineTo(128, 61);
      g.moveTo(143, 75);
      g.lineTo(143, 61);
      g.stroke();
      g.fillStyle = '#49998d';
      g.beginPath();
      g.roundRect(120, 74, 32, 28, [4, 4, 13, 13]);
      g.fill();
      g.beginPath();
      g.moveTo(136, 99);
      g.quadraticCurveTo(137, 122, 116, 122);
      g.stroke();
    } else {
      g.strokeStyle = '#6687a7';
      g.lineWidth = 7;
      for (const [x, y, a] of [
        [48, 95, 20],
        [81, 75, 25],
        [120, 56, 28],
      ]) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + a, y);
        g.lineTo(x, y + a * 0.93);
        g.lineTo(x + a, y + a * 0.93);
        g.stroke();
      }
    }
  });
  const sprite = new Sprite(
    new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }),
  );
  sprite.renderOrder = 90;
  sprite.visible = false;
  return sprite;
}

export class Guidance {
  private readonly arrow = new Group();
  private readonly accent = chevron('#ffad46', 1);
  private readonly arc: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly chevrons = new Group();
  private readonly stations: {
    id: string;
    tip: Vector3;
    beacon: MeshStandardMaterial[];
    halo: Mesh<RingGeometry, MeshBasicMaterial>;
  }[] = [];
  private readonly low = bubble('battery');
  private readonly sleep = bubble('sleep');
  private readonly bolts: ModelBatch;
  private readonly pose = new Object3D();
  private bubbleStart = -Infinity;
  private shownLow = false;

  constructor(scene: Scene, level: LevelDef, templates: Models) {
    const rim = chevron('#fffae3', 1.22);
    this.accent.position.y = 0.008;
    this.chevrons.add(rim, this.accent);
    this.arc = new Mesh(
      new RingGeometry(0.74, 0.777, 52, 1, 0, Math.PI * 1.72).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({
        color: '#fff5cc',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.arc.rotation.y = -0.37 * Math.PI;
    this.arrow.add(this.arc, this.chevrons);
    this.arrow.visible = false;
    scene.add(this.arrow, this.low, this.sleep);
    const docks = new Map<string, Group>();
    for (const spec of level.sim.stations) {
      const template = docks.get(spec.model) ?? stationTemplate(templates.get(spec.model)!);
      docks.set(spec.model, template);
      const body = template.clone(true);
      body.position.set(spec.x, 0, spec.z);
      body.rotation.y = spec.rot;
      scene.add(body);
      body.updateMatrixWorld(true);
      const tip =
        body.getObjectByName(NODE.beacon)?.getWorldPosition(new Vector3()) ??
        new Vector3(spec.x, getAsset(spec.model).bbox.max[1], spec.z);
      const halo = new Mesh(
        new RingGeometry(1.0, 1.055, 64).rotateX(-Math.PI / 2),
        new MeshBasicMaterial({
          color: '#ffdd78',
          transparent: true,
          opacity: 0.6,
          depthWrite: false,
        }),
      );
      halo.position.set(spec.park.x, 0.045, spec.park.z);
      halo.renderOrder = 22;
      scene.add(halo);
      this.stations.push({ id: spec.id, tip, beacon: privatePaint(body, MATERIAL.beacon), halo });
    }
    this.bolts = new ModelBatch(scene, templates.get(ASSET.bolt)!, 4, true, false);
  }

  update(s: WorldSnapshot, t: number, events: readonly SimEvent[], rx: number, rz: number): void {
    const allowed =
      s.phase === 'driving' ||
      s.phase === 'goHome' ||
      (s.phase === 'rescue' && s.rescueStage === 'rolling');
    const needStation = s.battery.mode !== 'off' && s.battery.state !== 'good';
    const home = s.hint.kind === 'home' || s.phase === 'goHome';
    const dockHint = s.hint.kind === 'station' || needStation || home;
    const target = s.hint.target;
    this.arrow.visible = allowed && (dockHint ? !!s.station : !!target);
    if (this.arrow.visible) {
      this.arrow.position.set(rx, 0.205, rz);
      this.arrow.rotation.y =
        dockHint && s.station ? s.station.arrow : Math.atan2(target!.x - rx, target!.z - rz);
      this.chevrons.position.z = s.robot.radius + 0.49 + 0.054 * Math.sin(t * 5.2);
      this.accent.material.color.setHex(needStation ? 0xffab43 : home ? 0x45cabb : 0xffcf54);
      this.arc.scale.setScalar((s.robot.radius + 0.18) / 0.77);
    }
    const focused = this.stations.find((a) => a.id === s.station?.id);
    for (const station of this.stations) {
      const charge = s.phase === 'charging' && station === focused;
      const lit = (dockHint && station === focused) || charge || s.phase === 'celebrate';
      const pulse = 0.5 + 0.5 * Math.sin(t * (lit ? 4.7 : 1.55));
      const color = charge ? 0x78eddf : needStation ? 0xffb451 : home ? 0x60e2c6 : 0x84e8b3;
      for (const m of station.beacon) {
        m.color.setHex(lit ? color : 0x8ddbc0);
        m.emissive.copy(m.color);
        m.emissiveIntensity = lit ? 0.55 + 0.8 * pulse : 0.17 + 0.13 * pulse;
      }
      station.halo.visible = lit;
      station.halo.material.color.setHex(color);
      station.halo.scale.setScalar(1.02 + 0.31 * pulse);
      station.halo.material.opacity = 0.32 + 0.43 * (1 - pulse);
    }
    if (
      !this.shownLow &&
      (needStation || events.some((e) => e.type === 'batteryLow' || e.type === 'batteryVeryLow'))
    ) {
      this.shownLow = true;
      this.bubbleStart = t;
    }
    const age = t - this.bubbleStart;
    this.low.visible = age < 3.1 && allowed && needStation;
    if (this.low.visible) {
      this.low.material.opacity = Math.min(1, age * 7 + 0.18, (3.1 - age) * 3);
      this.low.scale.setScalar(1.25);
      this.low.position.set(rx + 0.37, 1.14 + 0.09 * Math.sin(t * 3), rz - 0.06);
    }
    this.sleep.visible =
      (s.phase === 'rescue' && s.rescueStage === 'asleep') ||
      (s.phase === 'celebrate' && s.phaseTime > 1.3);
    if (this.sleep.visible) {
      this.sleep.position.set(rx + 0.35, 1.17 + 0.075 * Math.sin(t * 3), rz - 0.06);
      this.sleep.scale.setScalar(1.02);
    }
    let count = 0;
    if (s.phase === 'charging' && focused) {
      const p = this.pose;
      for (let i = 0; i < 4; i++) {
        const u = (s.phaseTime * 0.84 + i / 4) % 1;
        const a = i * 1.91 + t * 0.65;
        p.position.set(
          lerp(focused.tip.x + 0.47 * Math.cos(a), rx, u),
          lerp(focused.tip.y + 0.15, 0.52, u) + 0.48 * Math.sin(u * Math.PI),
          lerp(focused.tip.z + 0.45 * Math.sin(a), rz, u),
        );
        p.rotation.set(0, 0.35 * Math.sin(a), 0.18 * Math.cos(a));
        p.scale.setScalar(0.85 * Math.sin(u * Math.PI) + 0.05);
        p.updateMatrix();
        this.bolts.put(count++, p.matrix);
      }
    }
    this.bolts.finish(count);
  }
}

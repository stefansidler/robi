import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  Scene,
} from 'three';
import { createRng } from '../sim/rng';
import type { SimEvent, WorldSnapshot } from '../sim/types';

const capacity = 180;
const confetti = [0xf67079, 0xffd555, 0x68d4bf, 0x58abdc, 0xbf9ce4, 0xff995d];
const spark = [0xffcf58, 0xffea92, 0xfff3cf];
const grass = [0x88cc66, 0xa1d26d, 0x579f56];
const charge = [0xffde68, 0xacfae1, 0xfff5c2];
type Bit = {
  born: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  w: number;
  h: number;
  d: number;
  color: number;
  gravity: number;
};

/** One bounded, reusable particle draw for pick-up glints, clippings, charging and paper showers. */
export class Particles {
  private readonly mesh: InstancedMesh;
  private readonly bits: Bit[] = [];
  private readonly pose = new Object3D();
  private readonly color = new Color();
  private readonly rng = createRng(0xbeebee);
  private cursor = 0;
  private celebration = -1;

  constructor(scene: Scene) {
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, this.color);
    this.mesh.instanceColor!.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'Paper & sparkles';
    scene.add(this.mesh);
  }

  private burst(
    n: number,
    t: number,
    x: number,
    y: number,
    z: number,
    kind: 'spark' | 'paper' | 'grass' | 'charge',
  ): void {
    const { rng } = this,
      paper = kind === 'paper',
      leaf = kind === 'grass';
    const palette = paper ? confetti : leaf ? grass : kind === 'charge' ? charge : spark;
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2),
        speed = rng.range(0.24, paper ? 2.45 : leaf ? 1.12 : 1.42),
        size = rng.range(0.045, paper ? 0.14 : 0.093);
      const b = this.bits[this.cursor] ?? (this.bits[this.cursor] = {} as Bit);
      this.cursor = (this.cursor + 1) % capacity;
      b.born = t;
      b.life = paper ? rng.range(1.05, 1.85) : leaf ? rng.range(0.29, 0.5) : rng.range(0.42, 0.73);
      b.x = x + rng.range(-0.1, 0.1);
      b.y = y;
      b.z = z + rng.range(-0.1, 0.1);
      b.vx = Math.cos(a) * speed;
      b.vz = Math.sin(a) * speed;
      b.vy = paper ? rng.range(3.2, 5.3) : leaf ? rng.range(0.7, 1.65) : rng.range(1.05, 2.1);
      b.gravity = paper ? 5.4 : 5.7;
      b.w = size * (leaf ? 0.5 : 1);
      b.h = size * (paper ? 1.85 : leaf ? 1.6 : 1);
      b.d = size * (paper || leaf ? 0.2 : 0.7);
      b.spin = rng.range(-5.4, 5.4);
      b.color = palette[rng.int(palette.length)];
    }
  }

  update(s: WorldSnapshot, t: number, events: readonly SimEvent[], rx: number, rz: number): void {
    let clips = 0;
    for (const e of events)
      switch (e.type) {
        case 'pickup':
          this.burst(6, t, e.x, 0.16, e.z, 'spark');
          break;
        case 'star':
          this.burst(18, t, e.x, 0.35, e.z, 'spark');
          break;
        case 'mow':
          if (clips++ < 3) this.burst(Math.min(6, e.cells), t, e.x, 0.13, e.z, 'grass');
          break;
        case 'chargeTick':
        case 'chargeFull':
          this.burst(12, t, rx, 0.55, rz, 'charge');
          break;
        case 'beep':
          this.burst(4, t, rx, 0.56, rz, 'charge');
          break;
        case 'objectiveDone':
          this.burst(24, t, rx, 0.55, rz, 'spark');
          break;
      }
    if (s.phase === 'celebrate') {
      const volley = Math.floor(s.phaseTime / 0.42);
      if (volley !== this.celebration && volley < 5) {
        this.celebration = volley;
        this.burst(volley === 0 ? 78 : 24, t, rx, 0.68, rz, 'paper');
      }
    } else this.celebration = -1;
    let n = 0;
    for (const b of this.bits) {
      const age = t - b.born;
      if (age < 0 || age >= b.life) continue;
      const y = b.y + age * b.vy - 0.5 * b.gravity * age * age;
      if (y < 0.03) continue;
      const f = Math.min(1, (1 - age / b.life) * 3.2),
        p = this.pose;
      p.position.set(b.x + age * b.vx, y, b.z + age * b.vz);
      p.rotation.set(age * b.spin * 1.8, b.spin + age * 2, 0.68 + age * b.spin);
      p.scale.set(b.w * f, b.h * f, b.d * f);
      p.updateMatrix();
      this.mesh.setMatrixAt(n, p.matrix);
      this.mesh.setColorAt(n++, this.color.setHex(b.color));
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

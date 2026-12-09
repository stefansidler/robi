/** Offline GLB/manifest verification. No Blender, sidecars, WebGL context or network required. */
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Box3, Vector3, Quaternion, Matrix4 } from 'three';

const root = fileURLToPath(new URL('../', import.meta.url));
const epsilon = 0.00015; // Metadata is rounded to four decimal places.
const finite = Number.isFinite;
const close = (a, b) => finite(a) && finite(b) && Math.abs(a - b) <= epsilon;
const vec = (a, n) => Array.isArray(a) && a.length === n && a.every(finite);
const realId = (id) => /^[a-z][a-z0-9_]*$/.test(id);
function demand(test, message) {
  if (!test) throw new Error(message);
}

export async function readManifest(file, { allowMissing = false } = {}) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if (allowMissing && e.code === 'ENOENT') return { version: 1, assets: {} };
    throw e;
  }
  const manifest = JSON.parse(text);
  demand(
    manifest?.version === 1 &&
      manifest.assets &&
      typeof manifest.assets === 'object' &&
      !Array.isArray(manifest.assets),
    'Invalid manifest (expected version 1 and an assets object)',
  );
  demand(Object.keys(manifest.assets).every(realId), 'Invalid asset id in manifest');
  return manifest;
}

function chunks(file) {
  demand(
    file.length >= 28 &&
      file.toString('ascii', 0, 4) === 'glTF' &&
      file.readUInt32LE(4) === 2 &&
      file.readUInt32LE(8) === file.length,
    'Invalid GLB v2 header or file length',
  );
  const jsonEnd = 20 + file.readUInt32LE(12);
  demand(
    file.readUInt32LE(16) === 0x4e4f534a && jsonEnd % 4 === 0 && jsonEnd + 8 <= file.length,
    'Invalid JSON chunk',
  );
  const doc = JSON.parse(file.toString('utf8', 20, jsonEnd));
  const bin = file.subarray(jsonEnd + 8);
  demand(
    file.readUInt32LE(jsonEnd + 4) === 0x004e4942 && file.readUInt32LE(jsonEnd) === bin.length,
    'Missing or invalid binary chunk',
  );
  demand(
    doc.asset?.version === '2.0' &&
      doc.buffers?.length === 1 &&
      !doc.buffers[0].uri &&
      bin.length >= doc.buffers[0].byteLength &&
      bin.length - doc.buffers[0].byteLength <= 3,
    'Expected one self-contained glTF 2.0 binary buffer',
  );
  return { doc, bin };
}

const componentBytes = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };
function accessor(doc, bin, index, type, permitted) {
  const a = doc.accessors?.[index];
  const v = doc.bufferViews?.[a?.bufferView];
  demand(
    a?.type === type &&
      permitted.includes(a.componentType) &&
      !a.sparse &&
      !a.normalized &&
      Number.isInteger(a.count) &&
      a.count > 0 &&
      v?.buffer === 0,
    `Invalid ${type} accessor ${index}`,
  );
  const bytes = componentBytes[a.componentType] * (type === 'VEC3' ? 3 : 1);
  const offset = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const stride = v.byteStride ?? bytes;
  const end = offset + stride * (a.count - 1) + bytes;
  demand(
    Number.isInteger(offset) &&
      offset >= (v.byteOffset ?? 0) &&
      (v.byteOffset ?? 0) >= 0 &&
      Number.isInteger(stride) &&
      stride >= bytes &&
      end <= (v.byteOffset ?? 0) + v.byteLength &&
      end <= bin.length,
    `Accessor ${index} exceeds its buffer`,
  );
  return { a, offset, stride };
}

function analyseGlb(file) {
  const { doc, bin } = chunks(file);
  for (const key of ['images', 'textures', 'cameras', 'skins', 'animations']) {
    demand(!doc[key]?.length, `Unexpected ${key} in game asset`);
  }
  for (const ext of doc.extensionsUsed ?? []) {
    demand(ext === 'KHR_materials_emissive_strength', `Unsupported extension ${ext}`);
  }
  const mats = doc.materials ?? [];
  demand(mats.length > 0 && mats.length <= 4, `Material count ${mats.length} outside 1–4`);
  const matNames = new Set(mats.map((m) => m.name));
  demand(matNames.size === mats.length, 'Duplicate material names');
  for (const m of mats) {
    demand(
      typeof m.name === 'string' && m.name && !/\.\d{3,}$/.test(m.name),
      'Invalid material name',
    );
    const pbr = m.pbrMetallicRoughness ?? {};
    const rough = pbr.roughnessFactor ?? 1;
    const metal = pbr.metallicFactor ?? 1;
    demand(
      finite(rough) &&
        rough >= 0.549 &&
        rough <= 0.801 &&
        finite(metal) &&
        metal >= 0 &&
        metal <= 0.401 &&
        !m.doubleSided &&
        (m.alphaMode ?? 'OPAQUE') === 'OPAQUE',
      `${m.name} must be matte, opaque, single-sided toy plastic or steel`,
    );
    demand(
      (m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1) <= 2.001,
      `${m.name} is too emissive`,
    );
  }
  const nodes = new Map(),
    visited = new Set(),
    bbox = new Box3(),
    usedMats = new Set();
  let tris = 0;
  function visit(index, parent) {
    const n = doc.nodes?.[index];
    demand(n && !visited.has(index), `Invalid or repeated scene node index ${index}`);
    visited.add(index);
    demand(
      n.name && !nodes.has(n.name) && !/\.\d{3,}$/.test(n.name),
      `Invalid/duplicate node '${n.name}'`,
    );
    const t = n.translation ?? [0, 0, 0],
      q = n.rotation ?? [0, 0, 0, 1],
      s = n.scale ?? [1, 1, 1];
    demand(
      !n.matrix &&
        vec(t, 3) &&
        vec(q, 4) &&
        vec(s, 3) &&
        s.every((v) => close(v, 1)) &&
        close(Math.hypot(...q), 1),
      `${n.name}: transforms must be baked`,
    );
    if (n.name !== 'ParkSpot')
      demand(close(Math.abs(q[3]), 1), `${n.name}: rotation must be baked`);
    const world = parent
      .clone()
      .multiply(new Matrix4().compose(new Vector3(...t), new Quaternion(...q), new Vector3(...s)));
    const pos = new Vector3().setFromMatrixPosition(world);
    const item = { n, pos, world, bounds: new Box3(), mean: new Vector3(), materials: new Set() };
    nodes.set(n.name, item);
    if (n.mesh !== undefined) {
      const mesh = doc.meshes?.[n.mesh];
      demand(mesh?.primitives.length, `${n.name}: empty mesh`);
      let nverts = 0;
      const point = new Vector3();
      for (const p of mesh.primitives) {
        demand(
          Object.keys(p.attributes ?? {}).every((k) => k === 'POSITION' || k === 'NORMAL'),
          `${n.name}: only flat-color materials without UVs or vertex colors are supported`,
        );
        demand(
          (p.mode ?? 4) === 4 && mats[p.material],
          `${n.name}: expected material and triangles`,
        );
        item.materials.add(mats[p.material].name);
        usedMats.add(p.material);
        const { a, offset, stride } = accessor(doc, bin, p.attributes.POSITION, 'VEC3', [5126]);
        const normal = accessor(doc, bin, p.attributes.NORMAL, 'VEC3', [5126]);
        demand(normal.a.count === a.count, `${n.name}: normals/positions disagree`);
        let count = a.count;
        if (p.indices !== undefined) {
          const idx = accessor(doc, bin, p.indices, 'SCALAR', [5121, 5123, 5125]);
          count = idx.a.count;
          for (let i = 0; i < count; i++) {
            demand(
              bin.readUIntLE(idx.offset + i * idx.stride, componentBytes[idx.a.componentType]) <
                a.count,
              `${n.name}: triangle index outside vertex buffer`,
            );
          }
        }
        demand(count % 3 === 0, `${n.name}: incomplete triangle`);
        tris += count / 3;
        const local = new Box3();
        for (let i = 0; i < a.count; i++) {
          const off = offset + i * stride;
          point.set(bin.readFloatLE(off), bin.readFloatLE(off + 4), bin.readFloatLE(off + 8));
          demand(
            finite(point.x) && finite(point.y) && finite(point.z),
            `${n.name}: nonfinite vertex`,
          );
          local.expandByPoint(point);
          point.applyMatrix4(world);
          item.bounds.expandByPoint(point);
          item.mean.add(point);
        }
        for (const key of ['min', 'max']) {
          demand(
            vec(a[key], 3) && local[key].toArray().every((v, i) => close(v, a[key][i])),
            `${n.name}: inaccurate POSITION accessor bounds`,
          );
        }
        nverts += a.count;
      }
      item.mean.multiplyScalar(1 / nverts);
      bbox.union(item.bounds);
    }
    for (const i of n.children ?? []) visit(i, world);
  }
  for (const i of doc.scenes?.[doc.scene ?? 0]?.nodes ?? []) visit(i, new Matrix4());
  demand(
    visited.size === doc.nodes?.length && usedMats.size === mats.length && tris > 0,
    'Empty scene or unreachable nodes/materials',
  );
  return { nodes, mats, bbox, tris };
}

function checkColliders(info, bbox) {
  demand(Array.isArray(info.colliders), 'Missing collider array');
  for (const c of info.colliders) {
    demand(
      c &&
        finite(c.x) &&
        finite(c.z) &&
        (c.kind === 'circle'
          ? finite(c.r) && c.r > 0
          : c.kind === 'box' && [c.hw, c.hd, c.rot].every(finite) && c.hw > 0 && c.hd > 0),
      'Malformed collider',
    );
    // Circular collision approximations may slightly overhang a rounded visible silhouette.
    demand(
      c.x >= bbox.min.x - epsilon &&
        c.x <= bbox.max.x + epsilon &&
        c.z >= bbox.min.z - epsilon &&
        c.z <= bbox.max.z + epsilon,
      'Collider center outside model',
    );
    const w = bbox.max.x - bbox.min.x,
      d = bbox.max.z - bbox.min.z;
    if (c.kind === 'circle') {
      demand(c.r <= Math.max(w, d) * 0.55 + 0.05, 'Collider radius exceeds model footprint');
      continue;
    }
    const extX = Math.abs(Math.cos(c.rot)) * c.hw + Math.abs(Math.sin(c.rot)) * c.hd;
    const extZ = Math.abs(Math.sin(c.rot)) * c.hw + Math.abs(Math.cos(c.rot)) * c.hd;
    demand(
      c.x - extX >= bbox.min.x - 0.1 - w * 0.1 &&
        c.x + extX <= bbox.max.x + 0.1 + w * 0.1 &&
        c.z - extZ >= bbox.min.z - 0.1 - d * 0.1 &&
        c.z + extZ <= bbox.max.z + 0.1 + d * 0.1,
      'Collider extends well beyond the visible model',
    );
  }
  if (info.tags?.includes('drive_over') || ['collectible', 'robot'].includes(info.category)) {
    demand(!info.colliders.length, 'Non-obstacle has manifest colliders');
  }
}

function pulse(g, node, material) {
  demand(
    g.nodes.get(node)?.materials.size === 1 && g.nodes.get(node).materials.has(material),
    `${node} must be a mesh using ${material}`,
  );
  demand(
    [...g.nodes.values()].filter((n) => n.materials.has(material)).length === 1,
    `${material} must be exclusive to ${node}`,
  );
  demand(
    g.mats.find((m) => m.name === material)?.emissiveFactor?.some((v) => v > 0),
    `${material} is not emissive`,
  );
}

function robot(info, g) {
  const { nodes, bbox } = g;
  const w = bbox.max.x - bbox.min.x,
    d = bbox.max.z - bbox.min.z;
  demand(
    w >= 0.8 &&
      w <= 1.4 &&
      d >= 0.8 &&
      d <= 1.45 &&
      Math.abs(bbox.min.x + bbox.max.x) < 0.1 &&
      Math.abs(bbox.min.z + bbox.max.z) < 0.2,
    'Robot must rotate about the center of a toy-scale body',
  );
  demand(nodes.get('Body')?.materials.has('BodyPaint'), 'Body does not use BodyPaint');
  pulse(g, 'Led', 'LedMat');
  for (const [side, sign] of [
    ['L', -1],
    ['R', 1],
  ]) {
    const eye = nodes.get(`Eye_${side}`),
      pupil = nodes.get(`Pupil_${side}`),
      lid = nodes.get(`Lid_${side}`);
    demand(
      eye?.pos.x * sign > 0 && eye.pos.z > 0 && eye.pos.y > 0.18 && pupil && lid,
      `Misplaced ${side} eye`,
    );
    demand(lid.pos.distanceTo(eye.pos) < 0.025, `Lid_${side} pivot not at eye center`);
    const look = pupil.mean.clone().sub(eye.pos).normalize();
    const open = lid.mean.clone().sub(lid.pos).normalize();
    const angle = lid.n.extras?.closedRotX;
    const range = pupil.n.extras?.lookRange ?? 0.02;
    demand(
      finite(range) && range > 0 && range <= 0.05 && look.z > 0.1 && look.y > 0.1,
      `Pupil_${side} must look forward and up`,
    );
    demand(
      finite(angle) &&
        Math.abs(angle) <= Math.PI + epsilon &&
        open.dot(look) < 0.1 &&
        open.applyAxisAngle(new Vector3(1, 0, 0), angle).dot(look) > 0.7,
      `Lid_${side} does not rotate from open to closed about local X`,
    );
    const mower = info.id === 'robot_mower';
    const parts = mower ? [`Wheel_F${side}`, `Wheel_R${side}`] : [`Brush_${side}`];
    for (const name of parts) {
      const part = nodes.get(name);
      demand(
        part?.pos.x * sign > 0.2 && part.pos.y < 0.23 && part.bounds.containsPoint(part.pos),
        `${name}: misplaced or off-center pivot`,
      );
      if (mower) demand(name.startsWith('Wheel_F') === part.pos.z > 0, `${name}: wrong axle`);
    }
  }
}

function station(info, g) {
  const { nodes } = g;
  const spot = nodes.get('ParkSpot');
  const p = info.park;
  const dir = new Vector3(0, 0, 1).transformDirection(spot.world);
  demand(
    spot.n.mesh === undefined &&
      close(spot.pos.y, 0) &&
      close(spot.pos.x, p?.x) &&
      close(spot.pos.z, p?.z) &&
      close(dir.y, 0) &&
      close(dir.x, Math.sin(p.heading)) &&
      close(dir.z, Math.cos(p.heading)) &&
      close(dir.z, -1),
    'ParkSpot disagrees with manifest, is not grounded, or does not face the back wall',
  );
  pulse(g, 'Beacon', 'BeaconMat');
  const r = info.id === 'station_mower' ? 0.62 : 0.5;
  demand(
    info.colliders.length === 3 && nodes.get('Contacts')?.n.mesh !== undefined,
    'Station needs three walls and physical contacts',
  );
  const pad = nodes.get('Pad')?.bounds;
  demand(
    pad &&
      pad.max.y < 0.055 &&
      pad.min.x < p.x - r &&
      pad.max.x > p.x + r &&
      pad.min.z < p.z - r &&
      pad.max.z > p.z + r,
    'Parked robot does not fit on the drive-over pad',
  );
  const matched = new Set();
  for (const name of ['BackWall', 'Wall_L', 'Wall_R']) {
    const b = nodes.get(name)?.bounds;
    const c = info.colliders.find(
      (c) =>
        b &&
        c.kind === 'box' &&
        close(c.rot, 0) &&
        close(c.x - c.hw, b.min.x) &&
        close(c.x + c.hw, b.max.x) &&
        close(c.z - c.hd, b.min.z) &&
        close(c.z + c.hd, b.max.z),
    );
    demand(c && !matched.has(c), `${name} GLB footprint does not match a distinct wall collider`);
    matched.add(c);
    demand(
      name === 'BackWall'
        ? b.max.z < p.z - r
        : name === 'Wall_L'
          ? b.max.x < p.x - r
          : b.min.x > p.x + r,
      `Insufficient park clearance at ${name}`,
    );
  }
  // Sweep a robot-sized vertical cylinder from +Z to its park spot. Deck inlays and a high roof
  // are allowed; this also catches art accidentally spanning the mouth but omitted from colliders.
  const height = info.id === 'station_mower' ? 0.6 : 0.43;
  for (const [name, { bounds: b }] of nodes) {
    if (b.isEmpty() || b.max.y < 0.055 || b.min.y > height) continue;
    const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x);
    const dz = Math.max(0, p.z - b.max.z);
    demand(Math.hypot(dx, dz) > r, `${name} obstructs the robot's +Z approach or park position`);
  }
}

export function checkAsset(id, info, file, conventions) {
  try {
    demand(realId(id) && info?.id === id && info.file === `models/${id}.glb`, 'id/path mismatch');
    demand(file.length === info.bytes, `GLB has ${file.length} bytes, manifest says ${info.bytes}`);
    const g = analyseGlb(file);
    const budget = {
      robot: 'robotTris',
      station: 'stationTris',
      collectible: 'collectibleTris',
      indoor: 'propTris',
      garden: 'propTris',
    }[info.category];
    demand(
      budget && g.tris === info.tris && g.tris <= conventions.budgets[budget],
      `${g.tris} triangles; manifest ${info.tris}; ${info.category} budget ${conventions.budgets[budget]}`,
    );
    for (const [group, category] of [
      ['robots', 'robot'],
      ['stations', 'station'],
      ['collectibles', 'collectible'],
    ]) {
      demand(
        !conventions.ids[group].includes(id) || info.category === category,
        `Expected category ${category}`,
      );
    }
    for (const key of ['min', 'max']) {
      demand(
        vec(info.bbox?.[key], 3) &&
          g.bbox[key].toArray().every((v, i) => close(v, info.bbox[key][i])),
        `Manifest bbox.${key} does not match GLB positions`,
      );
    }
    demand(
      info.tags === undefined ||
        (Array.isArray(info.tags) && info.tags.every((t) => typeof t === 'string')),
      'Invalid tags',
    );
    const floating = info.tags?.includes('floating');
    demand(
      g.bbox.min.y >= -epsilon && (floating || close(g.bbox.min.y, 0)),
      'Expected floor at y = 0',
    );
    if (info.category !== 'robot' && !floating)
      demand(
        close(g.bbox.min.x, -g.bbox.max.x) && close(g.bbox.min.z, -g.bbox.max.z),
        'Footprint is not centered on the origin',
      );
    for (const n of conventions.requiredNodes[id] ?? [])
      demand(g.nodes.has(n), `Missing node ${n}`);
    for (const m of conventions.requiredMaterials[id] ?? [])
      demand(
        g.mats.some((a) => a.name === m),
        `Missing material ${m}`,
      );
    for (const [n, keys] of Object.entries(conventions.requiredExtras[id] ?? {})) {
      for (const key of keys)
        demand(Object.hasOwn(g.nodes.get(n)?.n.extras ?? {}, key), `Missing ${n}.extras.${key}`);
    }
    checkColliders(info, g.bbox);
    if (info.category === 'robot') robot(info, g);
    if (info.category === 'station') station(info, g);
    else demand(!info.park && !g.nodes.has('ParkSpot'), 'Only stations have a park spot');
  } catch (e) {
    throw new Error(`${id}: ${e.message}`, { cause: e });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const usage =
    'npm run assets:check -- [--strict] (strict requires every id in assets/conventions.json)';
  if (args.includes('--help')) {
    console.log(usage);
    return;
  }
  demand(
    args.every((s) => s === '--strict'),
    usage,
  );
  const strict = args.includes('--strict') || process.env.npm_config_strict === 'true';
  const { assets } = await readManifest(join(root, 'src/assets/manifest.generated.json'));
  const conventions = JSON.parse(await readFile(join(root, 'assets/conventions.json'), 'utf8'));
  const dir = join(root, 'public/models');
  const errors = [];
  let bytes = 0,
    triangles = 0;
  for (const [id, info] of Object.entries(assets)) {
    try {
      const file = await readFile(join(dir, `${id}.glb`));
      bytes += file.length;
      checkAsset(id, info, file, conventions);
      triangles += info.tris;
    } catch (e) {
      errors.push(e.message);
    }
  }
  for (const file of await readdir(dir)) {
    if (file.endsWith('.glb') && !Object.hasOwn(assets, file.slice(0, -4)))
      errors.push(`${file} is missing from manifest`);
  }
  const absent = Object.values(conventions.ids)
    .flat()
    .filter((id) => !Object.hasOwn(assets, id));
  if (absent.length) {
    const message = `Not built: ${absent.join(', ')}`;
    if (strict) errors.push(message);
    else console.log(message);
  }
  if (bytes > conventions.budgets.totalBytes)
    errors.push(`GLB total ${bytes} exceeds ${conventions.budgets.totalBytes} bytes`);
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(
    `Checked ${Object.keys(assets).length} GLBs: ${triangles} triangles; ${bytes}/${conventions.budgets.totalBytes} bytes.`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}

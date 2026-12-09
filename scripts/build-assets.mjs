/**
 * npm run assets [-- <module or id> ...]; --preview adds Eevee renders, --list shows builders,
 * --manifest-only republishes metadata from the last successful exports without remeshing.
 * No targets = replace the catalog with the complete successful discovery. A target only
 * replaces its own entries. Blender works outside the publish lock, in a private staging tree.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
  access,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { delimiter, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { checkAsset, readManifest } from './check-assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = join(root, 'assets/.cache');
const models = join(root, 'public/models');
const sidecars = join(cache, 'sidecars');
const manifestFile = join(root, 'src/assets/manifest.generated.json');
const usage =
  'npm run assets -- [--preview | --list | --manifest-only] [robots|docks|collectibles|props_indoor|props_garden|<id> ...]';

async function findBlender() {
  for (const candidate of [
    process.env.BLENDER_PATH,
    ...(process.env.PATH ?? '')
      .split(delimiter)
      .filter(Boolean)
      .map((dir) => join(dir, process.platform === 'win32' ? 'blender.exe' : 'blender')),
    '/Applications/Blender.app/Contents/MacOS/Blender',
  ]) {
    if (!candidate) continue;
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return resolve(candidate);
    } catch (e) {
      if (!['ENOENT', 'EACCES', 'ENOTDIR'].includes(e.code)) throw e;
    }
  }
  throw new Error('Blender not found. Set BLENDER_PATH to the Blender executable.');
}

async function runBlender(stage, flags, targets) {
  const blender = await findBlender();
  const child = spawn(
    blender,
    [
      '--background',
      '--factory-startup',
      '--python-exit-code',
      '1',
      '--python',
      'assets/blender/build.py',
      '--',
      ...flags,
      ...targets,
    ],
    {
      cwd: root,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', ROBI_BUILD_STAGE: stage },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  const exit = new Promise((ok, fail) => {
    child.once('error', fail);
    child.once('close', (code, signal) => ok(code ?? signal));
  });
  const records = [];
  const errors = [];
  const tail = [];
  let done;
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const consume = (async () => {
    for await (const line of lines) {
      if (!line.startsWith('@@ROBI@@')) {
        tail.push(line);
        if (tail.length > 10) tail.shift();
        continue;
      }
      const event = JSON.parse(line.slice('@@ROBI@@'.length));
      if (event.t === 'fail' || event.t === 'fatal') errors.push(event.trace ?? event.error);
      if (event.t === 'warn') console.warn(event.msg);
      if (event.t === 'done') done = event;
      if (event.t === 'ok' || event.t === 'asset') {
        records.push(event);
        if (event.preview_error) errors.push(`${event.id} preview: ${event.preview_error}`);
        if (event.info)
          console.log(`${event.id}: ${event.info.tris} tris, ${event.info.bytes} bytes`);
        else console.log(`${event.module}: ${event.id}`);
      }
    }
  })();
  const [code] = await Promise.all([exit, consume]);
  if (code !== 0 || !done || done.failed || errors.length) {
    throw new Error(
      errors.join('\n') ||
        `Blender exited ${code} before a successful completion.\n${tail.join('\n')}`,
    );
  }
  if (!records.length || (!flags.includes('--list') && done.built !== records.length)) {
    throw new Error('No matching assets or incomplete export; no catalog changes published.');
  }
  return { records, done };
}

async function atomicJson(path, data) {
  const text = JSON.stringify(data, null, 2) + '\n';
  try {
    if ((await readFile(path, 'utf8')) === text) return;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const fresh = `${path}.${process.pid}.${randomUUID()}`;
  try {
    await writeFile(fresh, text, { flag: 'wx' });
    await rename(fresh, path);
  } finally {
    await rm(fresh, { force: true });
  }
}

async function withPublishLock(callback) {
  const lock = join(cache, 'publish.lock');
  const deadline = Date.now() + 60_000;
  let handle;
  for (;;) {
    try {
      handle = await open(lock, 'wx');
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() > deadline) {
        throw new Error(
          `Timed out waiting for ${lock}. Check its owner PID before removing a stale lock.`,
        );
      }
      await sleep(80);
    }
  }
  try {
    await handle.writeFile(`${process.pid}\n`);
    return await callback();
  } finally {
    await handle.close();
    await rm(lock);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log(usage);
    return;
  }
  const flags = args.filter((arg) => arg.startsWith('-'));
  if (
    flags.length > 1 ||
    flags.some((s) => !['--preview', '--list', '--manifest-only'].includes(s))
  ) {
    throw new Error(usage);
  }
  const targets = args.filter((s) => !s.startsWith('-'));
  const metadataOnly = flags.includes('--manifest-only');
  const stage = join(cache, 'builds', `${process.pid}-${randomUUID()}`);
  await mkdir(stage, { recursive: true });
  try {
    const { records, done } = await runBlender(stage, metadataOnly ? ['--list'] : flags, targets);
    if (flags.includes('--list')) return;
    const conventions = JSON.parse(await readFile(join(root, 'assets/conventions.json'), 'utf8'));
    await withPublishLock(async () => {
      const prior = await readManifest(manifestFile, { allowMissing: true });
      const assets = targets.length ? { ...prior.assets } : {};
      await Promise.all([
        mkdir(models, { recursive: true }),
        mkdir(sidecars, { recursive: true }),
        mkdir(dirname(manifestFile), { recursive: true }),
      ]);
      for (const { id, info } of records) {
        const entry = metadataOnly
          ? JSON.parse(await readFile(join(sidecars, `${id}.json`), 'utf8')).info
          : info;
        const dir = metadataOnly ? models : join(stage, 'models');
        checkAsset(id, entry, await readFile(join(dir, `${id}.glb`)), conventions);
        assets[id] = entry;
      }
      const bytes = Object.values(assets).reduce((sum, a) => sum + a.bytes, 0);
      if (bytes > conventions.budgets.totalBytes)
        throw new Error(`Catalog uses ${bytes} bytes; budget ${conventions.budgets.totalBytes}`);
      if (!metadataOnly) {
        for (const { id } of records) {
          for (const [source, dest, ext] of [
            ['models', models, 'glb'],
            ['sidecars', sidecars, 'json'],
          ]) {
            const name = `${id}.${ext}`;
            const src = join(stage, source, name);
            const dst = join(dest, name);
            const previous = await readFile(dst).catch((e) => {
              if (e.code !== 'ENOENT') throw e;
            });
            if (!previous || !previous.equals(await readFile(src))) await rename(src, dst);
          }
        }
      }
      await atomicJson(manifestFile, {
        version: 1,
        assets: Object.fromEntries(
          Object.keys(assets)
            .sort()
            .map((id) => [id, assets[id]]),
        ),
      });
      if (!targets.length) {
        // Only a successful full discovery knows which generated models were retired.
        for (const file of await readdir(models)) {
          if (file.endsWith('.glb') && !Object.hasOwn(assets, file.slice(0, -4))) {
            await rm(join(models, file));
            await rm(join(sidecars, file.slice(0, -4) + '.json'), { force: true });
          }
        }
      }
      await atomicJson(join(cache, 'last-build.json'), {
        scope: done.scope,
        targets,
        modules: done.modules,
        assets: records.map((r) => r.id).sort(),
        metadataOnly,
      });
      console.log(
        `${done.scope} ${metadataOnly ? 'manifest refresh' : 'build'}: ${records.length} processed; ${Object.keys(assets).length} in catalog (${bytes} bytes).`,
      );
    });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

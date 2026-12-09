import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
async function filesIn(subdir) {
  const entries = await readdir(path.join(dist, subdir), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'sw.js') continue;
    const name = path.posix.join(subdir, entry.name);
    if (entry.isDirectory()) files.push(...(await filesIn(name)));
    else if (entry.isFile()) files.push(name);
  }
  return files;
}
const files = (await filesIn('')).sort();
const template = await readFile(new URL('./service-worker.template.js', import.meta.url), 'utf8');
const hash = createHash('sha256').update(template);
for (const name of files) hash.update(name).update(await readFile(path.join(dist, name)));
const id = hash.digest('hex').slice(0, 16);
await writeFile(
  path.join(dist, 'sw.js'),
  template.replace('__VERSION__', id).replace('/* ASSETS */ []', JSON.stringify(files)),
);
console.log(`Offline pack: ${files.length} files, version ${id}`);

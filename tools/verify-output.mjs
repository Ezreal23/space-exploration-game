// verify-output.mjs: check a main.ts output directory against the
// competition's caps, and rebuild the dossier independently to confirm it
// matches byte for byte. Usage: node tools/verify-output.mjs <out dir>
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from '../vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');
const kit = join(root, '..', 'best-space-exploration-game-20261204-1200-kit');
const out = process.argv[2];
if (!out) {
  console.error('usage: node tools/verify-output.mjs <out dir>');
  process.exitCode = 2;
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

function walk(dir) {
  const out = [];
  const stack = [dir];
  while (stack.length > 0) {
    const d = stack.pop();
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else out.push(p);
    }
  }
  return out;
}

function jpegSize(buf) {
  let i = 2;
  while (i < buf.length - 1) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    const len = buf.readUInt16BE(i + 2);
    i += 2 + len;
  }
  return null;
}

function pngSize(buf) {
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

// game/: plain files only, caps on entries, bytes, and index.html.
const gameFiles = walk(join(out, 'game'));
let gameBytes = 0;
let symlinks = 0;
for (const f of gameFiles) {
  const st = lstatSync(f);
  if (st.isSymbolicLink()) symlinks += 1;
  gameBytes += st.size;
}
check('game/ has no symlinks', symlinks === 0, symlinks + ' found');
check('game/ entries at most 993', gameFiles.length <= 993, gameFiles.length + ' files');
check('game/ bytes at most 48 MiB', gameBytes <= 50331648, gameBytes + ' bytes');
const indexStat = lstatSync(join(out, 'game', 'index.html'));
check('game/index.html at most 1 MiB', indexStat.size <= 1048576, indexStat.size + ' bytes');

// screenshots/: 3 to 4 images, each at most 256 KiB, long side at most
// 1280, short side at least 480, whole PNG or JPEG.
const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).sort();
check('screenshots/ holds 3 to 4 images', shots.length >= 3 && shots.length <= 4, shots.join(', '));
for (const name of shots) {
  const buf = readFileSync(join(out, 'screenshots', name));
  const dims = name.endsWith('.png') ? pngSize(buf) : jpegSize(buf);
  const long = dims === null ? 0 : Math.max(dims.w, dims.h);
  const short = dims === null ? 0 : Math.min(dims.w, dims.h);
  check('screenshot ' + name + ' decodes within the caps',
    buf.length <= 262144 && dims !== null && long <= 1280 && short >= 480,
    buf.length + ' bytes, ' + (dims === null ? 'undecodable' : dims.w + 'x' + dims.h));
}

// dossier.json: byte for byte what the library writes, at most 1.5 MiB.
const dossier = readFileSync(join(out, 'dossier.json'));
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
const rebuilt = buildDossier(out, caps);
check('dossier.json matches an independent rebuild', dossier.equals(Buffer.from(rebuilt)),
  dossier.length + ' bytes vs rebuilt ' + Buffer.byteLength(rebuilt));
check('dossier.json at most 1.5 MiB', dossier.length <= 1572864, dossier.length + ' bytes');

// vendor/makefun-game.ts is the kit's copy, unchanged.
const vendor = readFileSync(join(root, 'vendor', 'makefun-game.ts'));
const kitVendor = readFileSync(join(kit, 'starter', 'vendor', 'makefun-game.ts'));
check('vendor/makefun-game.ts is the kit copy', vendor.equals(kitVendor), vendor.length + ' bytes');

// The whole output under the platform's own cap.
const allFiles = walk(out);
let totalBytes = 0;
for (const f of allFiles) totalBytes += lstatSync(f).size;
check('whole output at most 1000 entries', allFiles.length <= 1000, allFiles.length + ' entries');
check('whole output at most 64 MiB', totalBytes <= 67108864, totalBytes + ' bytes');

const failed = results.filter((r) => !r.ok).length;
console.log('\n' + (results.length - failed) + '/' + results.length + ' passed');
process.exitCode = failed === 0 ? 0 : 1;

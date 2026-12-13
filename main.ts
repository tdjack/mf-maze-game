// Lantern Maze — the entry program (Node 22, standard library only).
//
// It hands the game in: it copies this repository's game/ and screenshots/
// into the grader's output directory and writes /output/dossier.json with
// buildDossier from the kit's vendored library. The copy is a pure function
// of the repository files, so two runs write identical bytes.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play locally:
//   node serve.ts, then open http://localhost:8080

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps from the bounty gate: the dossier is refused past any of these, so
// check them ourselves first and report every breach at once.
const CAPS = {
  gameMaxFiles: 993,
  gameMaxBytes: 48 * 1024 * 1024,
  gamePathMaxBytes: 1000,
  indexMaxBytes: 1024 * 1024,
  shotsMax: 4,
  shotMaxBytes: 256 * 1024,
};

function walk(dir, rel = '') {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(join(dir, e.name), p));
    else if (e.isFile()) out.push({ rel: p, abs: join(dir, e.name), bytes: statSync(join(dir, e.name)).size });
    else out.push({ rel: p, abs: join(dir, e.name), bytes: 0, special: true });
  }
  return out;
}

function preflight() {
  const problems = [];
  const gameDir = join(here, 'game');
  if (!existsSync(gameDir)) problems.push('game/ is missing');
  else {
    const files = walk(gameDir);
    if (files.length > CAPS.gameMaxFiles) problems.push(`game/ holds ${files.length} entries (max ${CAPS.gameMaxFiles})`);
    const total = files.reduce((s, f) => s + f.bytes, 0);
    if (total > CAPS.gameMaxBytes) problems.push(`game/ is ${total} bytes (max ${CAPS.gameMaxBytes})`);
    for (const f of files) {
      if (f.special) problems.push(`game/${f.rel} is not a plain file`);
      if (Buffer.byteLength(f.rel) > CAPS.gamePathMaxBytes) problems.push(`game/${f.rel} path is too long`);
    }
    const index = files.find((f) => f.rel === 'index.html');
    if (!index) problems.push('game/index.html is missing');
    else if (index.bytes > CAPS.indexMaxBytes) problems.push(`game/index.html is ${index.bytes} bytes (max ${CAPS.indexMaxBytes})`);
  }
  const shotsDir = join(here, 'screenshots');
  if (!existsSync(shotsDir)) problems.push('screenshots/ is missing');
  else {
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length < 3 || shots.length > CAPS.shotsMax) {
      problems.push(`screenshots/ holds ${shots.length} images (need 3 or 4)`);
    }
    for (const name of shots) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) problems.push(`screenshots/${name} has an illegal name`);
      const bytes = statSync(join(shotsDir, name)).size;
      if (bytes > CAPS.shotMaxBytes) problems.push(`screenshots/${name} is ${bytes} bytes (max ${CAPS.shotMaxBytes})`);
    }
  }
  return problems;
}

const problems = preflight();
if (problems.length > 0) {
  console.error('main.ts: entry refused before copying:');
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, {
      text_max_bytes: 163840,
      screenshots: { max: 4, max_bytes: 262144 },
      game_max_files: 993,
      game_max_bytes: 50331648,
      game_path_max_bytes: 1000,
    }),
  );
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exit(1);
  }
  throw err;
}

console.log(`Lantern Maze handed in: game/ + screenshots/ + dossier.json in ${out}`);

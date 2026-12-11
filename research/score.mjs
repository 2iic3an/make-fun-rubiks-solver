// Local scoring harness: runs a solver module's solveCube over cubes, scores
// exactly like the kit checker (200 + 800*min(1, par/moves)^2 per cube,
// total = 1000 * mean), verifies every solution by replay.
// Usage: node score.mjs [practice|random:N] [seed]
//  - practice: the kit practice set (pars from manifest)
//  - random:N: N fresh random cubes, scramble length 16-18, no same-face
//    consecutive moves, seeded RNG (default seed 12345)
import { readFileSync, readdirSync } from 'node:fs';
import { parseFacelets, applyMove, isSolved, cubeToFacelets } from './main.mjs';
const solverMod = await import(process.env.SOLVER || './main.mjs');
const { initTables, solveCube } = solverMod;

const KIT = '/home/hatch/workspace/make-fun-submit/rubiks-kit/rubiks-cube-solver-01-run-20261206-kit';
const manifest = JSON.parse(readFileSync(KIT + '/practice/reference/manifest.json', 'utf8'));
const PARS = {};
for (const inst of manifest.instances) PARS[inst.id] = inst.key.par;

function points(par, moves) {
  if (moves === null) return 0;
  return 200 + 800 * Math.min(1, par / moves) ** 2;
}

function verify(facelets, solStr) {
  if (!solStr) return null;
  const moves = solStr.trim().split(/\s+/).filter(Boolean);
  const c = parseFacelets(facelets);
  if (!c) return null;
  const NAMES = [];
  for (const f of 'URFDLB') for (const s of ['', '2', "'"]) NAMES.push(f + s);
  for (const tok of moves) {
    const m = NAMES.indexOf(tok);
    if (m < 0) return null;
    applyMove(c, m);
  }
  return isSolved(c) ? moves.length : null;
}

// xoshiro128** seeded RNG (same family as kit generator)
function rng(seed) {
  let a = seed >>> 0, b = (seed ^ 0x9e3779b9) >>> 0, c = (seed * 2654435761) >>> 0, d = (seed ^ 0x85ebca6b) >>> 0;
  const rotl = (x, k) => ((x << k) | (x >>> (32 - k))) >>> 0;
  return () => {
    const r = rotl((b * 5) >>> 0, 7) * 9 >>> 0;
    const t = (b << 9) >>> 0;
    c ^= a; d ^= b; b ^= c; a ^= d; c ^= t; d = rotl(d, 11);
    return r / 4294967296;
  };
}

const FACES = 'URFDLB';
function randomCube(rnd) {
  const L = 16 + Math.floor(rnd() * 3);
  const c = parseFacelets('UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB');
  let lastFace = -1, s = '';
  const NAMES = [];
  for (const f of FACES) for (const suf of ['', '2', "'"]) NAMES.push(f + suf);
  for (let i = 0; i < L; i++) {
    let f;
    do { f = Math.floor(rnd() * 6); } while (f === lastFace);
    lastFace = f;
    const p = Math.floor(rnd() * 3);
    const m = f * 3 + p;
    applyMove(c, m);
    s += (s ? ' ' : '') + NAMES[m];
  }
  // facelets of the scrambled cube
  return { facelets: cubeToFacelets(c), par: L - 2, scramble: s };
}

const mode = process.argv[2] || 'practice';
let cubes = [];
if (mode === 'practice') {
  for (const id of Object.keys(PARS).sort()) {
    const facelets = readFileSync(`${KIT}/practice/input/${id}/cube.txt`, 'utf8').trim();
    cubes.push({ id, facelets, par: PARS[id] });
  }
} else if (mode.startsWith('random:')) {
  const n = parseInt(mode.split(':')[1], 10);
  const seed = parseInt(process.argv[3] || '12345', 10);
  const rnd = rng(seed);
  for (let i = 0; i < n; i++) cubes.push({ id: `r${i + 1}`, ...randomCube(rnd) });
}

const t0 = Date.now();
initTables();
const tInit = Date.now();
let total = 0, lens = [], ok = 0;
for (const cube of cubes) {
  const sol = solveCube(cube.facelets);
  const len = verify(cube.facelets, sol);
  if (len === null) { console.log(cube.id, 'UNSOLVED/INVALID', JSON.stringify(sol)); lens.push(null); continue; }
  ok++;
  lens.push(len);
  total += points(cube.par, len);
}
const t1 = Date.now();
const score = Math.round(1000 * (total / cubes.length));
console.log(`cubes=${cubes.length} solved=${ok} score=${score} meanLen=${(lens.filter(x => x !== null).reduce((a, b) => a + b, 0) / ok).toFixed(2)}`);
console.log('lengths:', lens.join(','));
console.log(`time: init=${((tInit - t0) / 1000).toFixed(1)}s solve=${((t1 - tInit) / 1000).toFixed(1)}s total=${((t1 - t0) / 1000).toFixed(1)}s`);

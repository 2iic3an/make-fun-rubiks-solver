import { readFileSync } from 'node:fs';
import { initTables, solveCube, shorten, parseFacelets, applyMove, isSolved, cubeToFacelets } from './win.mjs';
const KIT = '/home/hatch/workspace/make-fun-submit/rubiks-kit/rubiks-cube-solver-01-run-20261206-kit';
const manifest = JSON.parse(readFileSync(KIT + '/practice/reference/manifest.json', 'utf8'));
const NAMES = [];
for (const f of 'URFDLB') for (const s of ['', '2', "'"]) NAMES.push(f + s);
const toMoves = (s) => s.trim().split(/\s+/).map((t) => NAMES.indexOf(t));
const toStr = (ms) => ms.map((m) => NAMES[m]).join(' ');
initTables();
let tot0 = 0, tot1 = 0, tShort = 0;
for (const inst of manifest.instances) {
  const facelets = readFileSync(`${KIT}/practice/input/${inst.id}/cube.txt`, 'utf8').trim();
  const sol = solveCube(facelets);
  const m0 = toMoves(sol);
  const t0 = Date.now();
  const m1 = shorten(m0);
  tShort += Date.now() - t0;
  // verify shortened solution
  const c = parseFacelets(facelets);
  for (const m of m1) applyMove(c, m);
  const ok = isSolved(c);
  const pts = (par, n) => 200 + 800 * Math.min(1, par / n) ** 2;
  tot0 += pts(inst.key.par, m0.length);
  tot1 += pts(inst.key.par, m1.length);
  console.log(`${inst.id} par=${inst.key.par} ${m0.length} -> ${m1.length} ${ok ? 'OK' : 'BAD'} (${toStr(m1)})`);
}
console.log(`score before=${Math.round(1000 * tot0 / 10)} after=${Math.round(1000 * tot1 / 10)} shortenTime=${(tShort / 1000).toFixed(1)}s`);

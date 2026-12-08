// Prototype 1b: build PDBs A, C, E and measure heuristic values.
// Key question: is h_sum = h_A + h_E close to the true distance (and does it
// stay <= the two-phase solution length, i.e. "almost admissible" here)?
import { buildMoveTables, bfs2, bfsEdge, pdbCoords, parseFacelets, cubeToFacelets, applyMove } from './pdb.mjs';
import { readFileSync } from 'node:fs';

const t0 = Date.now();
const { TWIST_MOVE, FLIP_MOVE, PERM5_MOVE, PERM5E_MOVE } = buildMoveTables();
const pdbA = bfs2(6720, 2187, PERM5_MOVE, TWIST_MOVE, 'A (perm5,twist8)');
const pdbC = bfs2(2187, 2048, TWIST_MOVE, FLIP_MOVE, 'C (twist,flip)');
const pdbE = bfsEdge(PERM5E_MOVE, 'E (perm5e,orient5e)');
console.log('total build ms:', Date.now() - t0);

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KIT = '/home/hatch/workspace/make-fun-submit/rubiks-kit/rubiks-cube-solver-01-run-20261206-kit';
const PARS = { i001: 16, i002: 14, i003: 15, i004: 14, i005: 16, i006: 14, i007: 16, i008: 15, i009: 15, i010: 15 };
const TP_LEN = { i001: 19, i002: 20, i003: 19, i004: 19, i005: 19, i006: 19, i007: 20, i008: 18, i009: 19, i010: 16 }; // 7666d00
function hAll(facelets) {
  const co = pdbCoords(facelets);
  const a = pdbA[co.a], c = pdbC[co.c], e = pdbE[co.e];
  return { a, c, e, max: Math.max(a, c, e), sum: a + e, sumAC: a + c, sumCE: c + e };
}
console.log('--- practice: h_A h_C h_E max sum(A+E) vs two-phase length ---');
let sumViol = 0;
for (const id of Object.keys(PARS)) {
  const s = readFileSync(`${KIT}/practice/input/${id}/cube.txt`, 'utf8').trim();
  const h = hAll(s);
  const viol = h.sum > TP_LEN[id] ? ' SUM>TP!' : '';
  if (h.sum > TP_LEN[id]) sumViol++;
  console.log(id, 'par=' + PARS[id], 'tpLen=' + TP_LEN[id], JSON.stringify(h) + viol);
}
console.log('sum(A+E) exceeded two-phase length on', sumViol, '/10 practice cubes');

// random cubes with known scramble length L (optimal <= L)
const rng = mulberry32(20261209);
function randomCube() {
  const L = 16 + Math.floor(rng() * 3);
  const moves = []; let last = -1;
  while (moves.length < L) {
    const m = Math.floor(rng() * 18); const face = (m / 3) | 0;
    if (last !== -1 && (face === last || face === last - 3)) continue;
    moves.push(m); last = face;
  }
  const c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  for (const m of moves) applyMove(c, m);
  return { facelets: cubeToFacelets(c), L };
}
console.log('--- 30 random cubes: mean h, and how often sum(A+E) > L (scramble length) ---');
let sA = 0, sC = 0, sE = 0, sMax = 0, sSum = 0, violL = 0, n = 30;
for (let k = 0; k < n; k++) {
  const { facelets, L } = randomCube();
  const h = hAll(facelets);
  sA += h.a; sC += h.c; sE += h.e; sMax += h.max; sSum += h.sum;
  if (h.sum > L) violL++;
}
console.log(`mean A=${(sA / n).toFixed(2)} C=${(sC / n).toFixed(2)} E=${(sE / n).toFixed(2)} max=${(sMax / n).toFixed(2)} sum(A+E)=${(sSum / n).toFixed(2)}; sum>L on ${violL}/${n}`);
console.log('total ms:', Date.now() - t0);

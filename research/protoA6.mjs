// Prototype A6: measure the (perm6, twist8) corner PDB heuristic strength.
// A6 = positions of corners 0..5 + orientation of all corners.
// states = P(8,6) * 2187 = 20160 * 2187 = 44,095,920.
// Compare h_sum6 = A6 + E against current h_sum = A + E on practice + random cubes.
import { buildMoveTables, bfs2, bfsEdge, pdbCoords, parseFacelets, cubeToFacelets, applyMove, permEncode, permDecode, POS_PERM } from './pdb.mjs';
import { readFileSync } from 'node:fs';

const t0 = Date.now();
const { TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, PERM5_MOVE, PERM5E_MOVE } = buildMoveTables();

// Build PERM6_MOVE (mirror of PERM5_MOVE with k=6)
const PERM6_N = 20160;
const PERM6_MOVE = new Int32Array(PERM6_N * 18);
{
  const tb = Date.now();
  for (let t = 0; t < PERM6_N; t++) {
    const pos = permDecode(t, 6, 8);
    for (let m = 0; m < 18; m++) {
      const np = pos.map((p) => POS_PERM[m][p]);
      PERM6_MOVE[t * 18 + m] = permEncode(np, 8);
    }
  }
  console.log('PERM6_MOVE build ms:', Date.now() - tb);
}

const pdbA = bfs2(6720, 2187, PERM5_MOVE, TWIST_MOVE, 'A (perm5,twist8)');
const pdbA6 = bfs2(PERM6_N, 2187, PERM6_MOVE, TWIST_MOVE, 'A6 (perm6,twist8)');
const pdbE = bfsEdge(PERM5E_MOVE, 'E (perm5e,orient5e)');
console.log('total tables ms:', Date.now() - t0);

function hValues(facelets) {
  const co = pdbCoords(facelets);
  const c = parseFacelets(facelets);
  const cpos6 = [0, 1, 2, 3, 4, 5].map((i) => c.cp.indexOf(i));
  const p6 = permEncode(cpos6, 8);
  const hA = pdbA[co.a];
  const hA6 = pdbA6[p6 * 2187 + co.twist];
  const hE = pdbE[co.e];
  return { hA, hA6, hE, sum: hA + hE, sum6: hA6 + hE };
}

const KIT = '/home/hatch/workspace/make-fun-submit/rubiks-kit/rubiks-cube-solver-01-run-20261206-kit';
const TP_LEN = { i001: 19, i002: 20, i003: 19, i004: 19, i005: 19, i006: 19, i007: 20, i008: 18, i009: 19, i010: 16 };
console.log('--- practice cubes ---');
let sSum = 0, sSum6 = 0, sA = 0, sA6 = 0, sE = 0;
for (const id of Object.keys(TP_LEN)) {
  const f = readFileSync(`${KIT}/practice/input/${id}/cube.txt`, 'utf8').trim();
  const v = hValues(f);
  sSum += v.sum; sSum6 += v.sum6; sA += v.hA; sA6 += v.hA6; sE += v.hE;
  console.log(id, 'tp=' + TP_LEN[id], 'hA=' + v.hA, 'hA6=' + v.hA6, 'hE=' + v.hE, 'sum=' + v.sum, 'sum6=' + v.sum6);
}
console.log('practice mean: hA=' + (sA / 10).toFixed(2), 'hA6=' + (sA6 / 10).toFixed(2), 'hE=' + (sE / 10).toFixed(2), 'sum=' + (sSum / 10).toFixed(2), 'sum6=' + (sSum6 / 10).toFixed(2));

// 30 random cubes: scramble a solved cube with 16-18 random moves (no cancelling neighbours)
function randCube() {
  const c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const L = 16 + Math.floor(Math.random() * 3);
  let lastFace = -1;
  for (let i = 0; i < L; i++) {
    let f; do { f = Math.floor(Math.random() * 6); } while (f === lastFace || (lastFace >= 0 && (lastFace - f === 3 || f - lastFace === 3)));
    const m = f * 3 + Math.floor(Math.random() * 3);
    applyMove(c, m); lastFace = f;
  }
  return { f: cubeToFacelets(c), L };
}
console.log('--- 30 random cubes ---');
let rSum = 0, rSum6 = 0;
for (let i = 0; i < 30; i++) {
  const { f, L } = randCube();
  const v = hValues(f);
  rSum += v.sum; rSum6 += v.sum6;
}
console.log('random mean: sum=' + (rSum / 30).toFixed(2), 'sum6=' + (rSum6 / 30).toFixed(2));

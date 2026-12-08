// Prototype 1: pattern-database construction + heuristic strength measurement.
// Patterns (all admissible heuristics for the full cube; min moves to solve the
// pattern, ignoring the rest):
//   A: (perm5, twist8) — positions of corners 0..4 + orientation of ALL corners.
//      states = 6720 * 2187 = 14,696,640
//   B: (slice, cp) — slice-edge slots + corner permutation.
//      states = 495 * 40320 = 19,958,400
//   C: (twist, flip) — corner orientation + edge orientation.
//      states = 2187 * 2048 = 4,478,976
// All transitions factor into two table lookups (the orientation part is indexed
// by position over the full set, so it has its own move table).
import { parseFacelets, cubeToFacelets, applyMove, twistOf, flipOf, sliceOf, cpOf } from '../make-fun-rubiks-solver/main.ts';
import { readFileSync } from 'node:fs';

// ---- cubie basics (from main.ts's BASIC, re-derived here for table building) ----
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const IDENT = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
const clone = () => ({ cp: IDENT.cp.slice(), co: IDENT.co.slice(), ep: IDENT.ep.slice(), eo: IDENT.eo.slice() });

// Position permutation of each of the 18 moves: POS_PERM[m][p] = where the
// corner at position p moves to. Derived by applying the move to identity.
const POS_PERM = [];
for (let m = 0; m < 18; m++) {
  const c = clone(); applyMove(c, m);
  const pp = new Array(8);
  for (let to = 0; to < 8; to++) pp[c.cp[to]] = to;
  POS_PERM.push(pp);
}

// ---- perm5 (positions of corners 0..4 among 8 slots): 8P5 = 6720 ----
function perm5Encode(pos) {
  let idx = 0; const used = new Array(8).fill(false);
  for (let i = 0; i < 5; i++) {
    let k = 0; for (let q = 0; q < pos[i]; q++) if (!used[q]) k++;
    idx = idx * (8 - i) + k; used[pos[i]] = true;
  }
  return idx;
}
function perm5Decode2(idx) {
  const digits = new Array(5);
  for (let i = 4; i >= 0; i--) { const r = 8 - i; digits[i] = idx % r; idx = (idx / r) | 0; }
  const avail = [0, 1, 2, 3, 4, 5, 6, 7]; const pos = new Array(5);
  for (let i = 0; i < 5; i++) pos[i] = avail.splice(digits[i], 1)[0];
  return pos;
}

function buildMoveTable(n, encode, applyToState) {
  const tab = new Int32Array(n * 18);
  for (let s = 0; s < n; s++) {
    for (let m = 0; m < 18; m++) tab[s * 18 + m] = encode(applyToState(s, m));
  }
  return tab;
}

const t0 = Date.now();
// TWIST_MOVE: 2187 x 18
const TWIST_MOVE = new Int32Array(2187 * 18);
for (let t = 0; t < 2187; t++) {
  // decode twist to co[0..7]
  const co = new Array(8).fill(0); let x = t, sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
  for (let m = 0; m < 18; m++) {
    const c = clone(); c.co = co.slice(); applyMove(c, m);
    TWIST_MOVE[t * 18 + m] = twistOf(c.co);
  }
}
console.log('TWIST_MOVE', Date.now() - t0, 'ms');
// FLIP_MOVE: 2048 x 18
const FLIP_MOVE = new Int32Array(2048 * 18);
for (let t = 0; t < 2048; t++) {
  const eo = new Array(12).fill(0); let x = t, sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = x % 2; x = (x / 2) | 0; sum += eo[i]; }
  eo[11] = sum % 2;
  for (let m = 0; m < 18; m++) {
    const c = clone(); c.eo = eo.slice(); applyMove(c, m);
    FLIP_MOVE[t * 18 + m] = flipOf(c.eo);
  }
}
console.log('FLIP_MOVE', Date.now() - t0, 'ms');
// SLICE_MOVE: 495 x 18 (decode slice -> ep with slice edges in slots)
function unslice(s) {
  let cidx = 494 - s; const q = new Array(4);
  const CNK = [[1], [1, 1]];
  // small binomial table
  const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
  q[3] = 0; while (C(q[3] + 1, 4) <= cidx) q[3]++;
  cidx -= C(q[3], 4);
  q[2] = 0; while (C(q[2] + 1, 3) <= cidx) q[2]++;
  cidx -= C(q[2], 3);
  q[1] = 0; while (C(q[1] + 1, 2) <= cidx) q[1]++;
  cidx -= C(q[1], 2);
  q[0] = cidx;
  const ep = new Array(12);
  for (let i = 0; i < 12; i++) ep[i] = -1;
  for (let k = 0; k < 4; k++) ep[q[k]] = 8 + k;
  let u = 0; for (let i = 0; i < 12; i++) if (ep[i] === -1) ep[i] = u++;
  return ep;
}
const SLICE_MOVE = new Int32Array(495 * 18);
for (let t = 0; t < 495; t++) {
  for (let m = 0; m < 18; m++) {
    const c = clone(); c.ep = unslice(t); applyMove(c, m);
    SLICE_MOVE[t * 18 + m] = sliceOf(c.ep);
  }
}
console.log('SLICE_MOVE', Date.now() - t0, 'ms');
// CP_MOVE: 40320 x 18
function unlehmer(idx, n) {
  const avail = []; for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n); const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const k = (idx / f) | 0; idx -= k * f; p[i] = avail.splice(k, 1)[0]; }
  return p;
}
const CP_MOVE = new Int32Array(40320 * 18);
for (let t = 0; t < 40320; t++) {
  const cp = unlehmer(t, 8);
  for (let m = 0; m < 18; m++) {
    const c = clone(); c.cp = cp.slice(); applyMove(c, m);
    CP_MOVE[t * 18 + m] = cpOf(c.cp);
  }
}
console.log('CP_MOVE', Date.now() - t0, 'ms');
// PERM5_MOVE: 6720 x 18
const PERM5_MOVE = new Int32Array(6720 * 18);
for (let t = 0; t < 6720; t++) {
  const pos = perm5Decode2(t);
  for (let m = 0; m < 18; m++) {
    const np = pos.map((p) => POS_PERM[m][p]);
    PERM5_MOVE[t * 18 + m] = perm5Encode(np);
  }
}
console.log('PERM5_MOVE', Date.now() - t0, 'ms');
// sanity: PERM5_MOVE round-trip on a random state
{
  const c = clone(); applyMove(c, 0); applyMove(c, 5);
  const pos = [0, 1, 2, 3, 4].map((i) => { const p = c.cp.indexOf(i); return p; });
  // pos[i] = position of cubie i after moves; encode/decode must round-trip
  const e = perm5Encode(pos);
  const d = perm5Decode2(e);
  console.log('perm5 roundtrip', JSON.stringify(pos), e, JSON.stringify(d), JSON.stringify(pos) === JSON.stringify(d) ? 'OK' : 'FAIL');
}

// ---- BFS over a 2-coordinate product space ----
function bfs(nA, nB, moveA, moveB, label) {
  const n = nA * nB;
  const depth = new Int8Array(n).fill(-1);
  const queue = new Int32Array(n);
  depth[0] = 0; queue[0] = 0;
  let head = 0, tail = 1, maxD = 0;
  const tb = Date.now();
  while (head < tail) {
    const s = queue[head++];
    const a = (s / nB) | 0, b = s % nB;
    const d = depth[s] + 1;
    const baseA = a * 18, baseB = b * 18;
    for (let m = 0; m < 18; m++) {
      const ns = moveA[baseA + m] * nB + moveB[baseB + m];
      if (depth[ns] < 0) { depth[ns] = d; if (d > maxD) maxD = d; queue[tail++] = ns; }
    }
  }
  console.log(`${label}: states=${n} reached=${tail} maxDepth=${maxD} buildMs=${Date.now() - tb}`);
  return depth;
}

const pdbA = bfs(6720, 2187, PERM5_MOVE, TWIST_MOVE, 'A (perm5,twist8)');
const pdbB = bfs(495, 40320, SLICE_MOVE, CP_MOVE, 'B (slice,cp)');
const pdbC = bfs(2187, 2048, TWIST_MOVE, FLIP_MOVE, 'C (twist,flip)');

// ---- heuristic values on cubes ----
function cubeCoords(facelets) {
  const c = parseFacelets(facelets);
  const pos = [0, 1, 2, 3, 4].map((i) => c.cp.indexOf(i));
  return {
    a: perm5Encode(pos) * 2187 + twistOf(c.co),
    b: sliceOf(c.ep) * 40320 + cpOf(c.cp),
    c: twistOf(c.co) * 2048 + flipOf(c.eo),
  };
}
function hOf(coords) {
  const va = pdbA[coords.a], vb = pdbB[coords.b], vc = pdbC[coords.c];
  return { a: va, b: vb, c: vc, max: Math.max(va, vb, vc) };
}

// practice cubes
const KIT = '/home/hatch/workspace/make-fun-submit/rubiks-kit/rubiks-cube-solver-01-run-20261206-kit';
const PARS = { i001: 16, i002: 14, i003: 15, i004: 14, i005: 16, i006: 14, i007: 16, i008: 15, i009: 15, i010: 15 };
console.log('--- practice cubes: h values (A=perm5+twist, B=slice+cp, C=twist+flip) ---');
for (const id of Object.keys(PARS)) {
  const s = readFileSync(`${KIT}/practice/input/${id}/cube.txt`, 'utf8').trim();
  const h = hOf(cubeCoords(s));
  console.log(id, 'par=' + PARS[id], JSON.stringify(h));
}

// random cubes (kit generator rule: L 16..18, no same/opposite-after face), seeded
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261209);
function randomCube() {
  const L = 16 + Math.floor(rng() * 3);
  const moves = []; let last = -1;
  while (moves.length < L) {
    const m = Math.floor(rng() * 18); const face = (m / 3) | 0;
    if (last !== -1 && (face === last || face === last - 3)) continue;
    moves.push(m); last = face;
  }
  const c = clone(); for (const m of moves) applyMove(c, m);
  return { facelets: cubeToFacelets(c), L };
}
console.log('--- 20 random cubes: h distribution ---');
let sumMax = 0, sumA = 0, sumB = 0;
for (let k = 0; k < 20; k++) {
  const { facelets, L } = randomCube();
  const h = hOf(cubeCoords(facelets));
  sumMax += h.max; sumA += h.a; sumB += h.b;
  if (k < 5) console.log('rand' + k, 'L=' + L, JSON.stringify(h));
}
console.log('random mean: A=' + (sumA / 20).toFixed(2) + ' B=' + (sumB / 20).toFixed(2) + ' max=' + (sumMax / 20).toFixed(2));
console.log('total ms:', Date.now() - t0);

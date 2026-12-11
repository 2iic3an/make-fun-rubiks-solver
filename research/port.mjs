// Rubik's Cube solver — Kociemba two-phase algorithm, implemented from scratch.
// Single file, no dependencies, plain JavaScript in a .ts file (so Node 22 runs it
// with no type-stripping risk). Reads /input/<id>/cube.txt, writes
// /output/<id>/solution.txt. Deterministic: the search is budgeted by node counts,
// never by the wall clock, so two runs write identical bytes.
//
// Algorithm sketch (Herbert Kociemba's two-phase method):
//   Phase 1 drives the cube into the subgroup G1 (corners/edges oriented, slice
//   edges in the slice) guided by two pruning tables built at runtime by BFS:
//   SliceFlip (slice x edge-flip) and SliceTwist (slice x corner-twist).
//   Phase 2 finishes the cube with U/D quarter turns and half turns of the other
//   faces, guided by two combined permutation tables (slice-edge perm x corner
//   perm) and (slice-edge perm x UD-edge perm), also built by BFS at runtime.
//   All tables are generated at startup, so the repository ships no lookup data.
// Search order: a quick solution at 21 moves first (every cube always gets a
// valid answer), then fixed node-budget attempts at 20, 19, 18, 17 moves,
// keeping the shortest found.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ faces/moves
const FACES = 'URFDLB';
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) for (const s of ['', '2', "'"]) MOVE_NAMES.push(FACES[f] + s);
// move number m: face (m/3|0), power m%3 (0 = quarter, 1 = half, 2 = counter-quarter).
// Phase-2 moves (U/D any power, half turns of R/L/F/B) as move numbers:
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2_INDEX = new Map(P2_MOVES.map((m, j) => [m, j]));

// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
// The six quarter turns, Kociemba's cubie convention: cp[to] is the corner that
// moves INTO position `to`; co[to] its twist added; same for the edges. These are
// the geometry of the cube, verified against the competition kit's cube.mjs
// (all 18 moves, random cubes, facelet strings compared — see task.log).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
// Edge 4-cycle of each face turn, as [a,b,c,d] with newEp[a]=oldEp[b],
// newEp[b]=oldEp[c], newEp[c]=oldEp[d], newEp[d]=oldEp[a] (derived from BASIC).
const EDGE_CYCLE = BASIC.map((b) => {
  const cyc = [];
  let p = b.ep.findIndex((v, i) => v !== i);
  for (let k = 0; k < 4; k++) { cyc.push(p); p = b.ep[p]; }
  return cyc;
});

// ------------------------------------------------------------------ combinatorics
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([]);
  for (let k = 0; k <= 12; k++) CNK[n].push(k === 0 || k === n ? 1 : (n < k ? 0 : CNK[n - 1][k - 1] + CNK[n - 1][k]));
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

// ------------------------------------------------------------------ facelets
const FI = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [FI('U', 9), FI('R', 1), FI('F', 3)], [FI('U', 7), FI('F', 1), FI('L', 3)],
  [FI('U', 1), FI('L', 1), FI('B', 3)], [FI('U', 3), FI('B', 1), FI('R', 3)],
  [FI('D', 3), FI('F', 9), FI('R', 7)], [FI('D', 1), FI('L', 9), FI('F', 7)],
  [FI('D', 7), FI('B', 9), FI('L', 7)], [FI('D', 9), FI('R', 9), FI('B', 7)],
];
const EDGE_FACELET = [
  [FI('U', 6), FI('R', 2)], [FI('U', 8), FI('F', 2)], [FI('U', 4), FI('L', 2)], [FI('U', 2), FI('B', 2)],
  [FI('D', 6), FI('R', 8)], [FI('D', 2), FI('F', 8)], [FI('D', 4), FI('L', 8)], [FI('D', 8), FI('B', 8)],
  [FI('F', 6), FI('R', 4)], [FI('F', 4), FI('L', 6)], [FI('B', 6), FI('L', 4)], [FI('B', 4), FI('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Parse a 54-letter facelet string into cubie arrays, or null when it names no cube.
export function parseFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]], c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  const cube = { cp, co, ep, eo };
  if (cubeToFacelets(cube) !== s) return null;
  return cube;
}

export function cubeToFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++)
    out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++)
    out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// Apply move m to cubie arrays in place (used for verification, not for search).
export function applyMove(c, m) {
  const face = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 8; to++) { const f = face.cp[to]; cp[to] = c.cp[f]; co[to] = (c.co[f] + face.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { const f = face.ep[to]; ep[to] = c.ep[f]; eo[to] = (c.eo[f] + face.eo[to]) % 2; }
    c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  }
  return c;
}

export function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ------------------------------------------------------------------ coordinates
// twist: base-3 number of co[0..6] (co[7] implied). flip: base-2 of eo[0..10].
// slice: 0..494, the combination index of the 4 slice-edge slots, flipped so the
// solved cube is 0. cp: Lehmer code of the corner permutation (0..40319).
// ep8: Lehmer code of the 8 UD edges in their slots (phase 2 only).
// sp: Lehmer code of the 4 slice edges in their slots (phase 2 only).
export function twistOf(co) { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
export function flipOf(eo) { let t = 0; for (let i = 10; i >= 0; i--) t = t * 2 + eo[i]; return t; }
export function sliceOf(ep) {
  const q = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) q.push(i);
  return 494 - (CNK[q[0]][1] + CNK[q[1]][2] + CNK[q[2]][3] + CNK[q[3]][4]);
}
function lehmer(p, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    idx += smaller * FACT[n - 1 - i];
  }
  return idx;
}
export function cpOf(cp) { return lehmer(cp, 8); }
export function ep8Of(ep) { return lehmer(ep.slice(0, 8), 8); }
export function spOf(ep) { return lehmer(ep.slice(8, 12).map((v) => v - 8), 4); }

function unlehmer(idx, n) {
  const avail = []; for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const k = (idx / f) | 0; idx -= k * f; p[i] = avail.splice(k, 1)[0]; }
  return p;
}
function untwist(t) {
  const co = new Array(8).fill(0); let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = (t / 3) | 0; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3; return co;
}
function unflip(t) {
  const eo = new Array(12).fill(0); let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = t % 2; t = (t / 2) | 0; sum += eo[i]; }
  eo[11] = sum % 2; return eo;
}
function unslice(s) {
  let cidx = 494 - s; const q = new Array(4);
  q[3] = 0; while (CNK[q[3] + 1][4] <= cidx) q[3]++;
  cidx -= CNK[q[3]][4];
  q[2] = 0; while (CNK[q[2] + 1][3] <= cidx) q[2]++;
  cidx -= CNK[q[2]][3];
  q[1] = 0; while (CNK[q[1] + 1][2] <= cidx) q[1]++;
  cidx -= CNK[q[1]][2];
  q[0] = cidx;
  const ep = new Array(12);
  for (let i = 0; i < 12; i++) ep[i] = -1;
  for (let k = 0; k < 4; k++) ep[q[k]] = 8 + k;
  let u = 0; for (let i = 0; i < 12; i++) if (ep[i] === -1) ep[i] = u++;
  return ep;
}

// ------------------------------------------------------------------ move tables
// Built once at startup by decode -> apply move -> encode. Values are plain
// coordinate numbers; tables are Int32Array for speed.
let TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, CP_MOVE, EP8_MOVE, SP_MOVE;
let SF, ST, SCP, SEP; // pruning tables (Int8Array): SliceFlip, SliceTwist, SliceCp, SliceEp

function buildMoveTables() {
  TWIST_MOVE = new Int32Array(2187 * 18);
  FLIP_MOVE = new Int32Array(2048 * 18);
  SLICE_MOVE = new Int32Array(495 * 18);
  CP_MOVE = new Int32Array(40320 * 18);
  EP8_MOVE = new Int32Array(40320 * 10);
  SP_MOVE = new Int32Array(24 * 10);
  const ident = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const clone = () => ({ cp: ident.cp.slice(), co: ident.co.slice(), ep: ident.ep.slice(), eo: ident.eo.slice() });
  for (let t = 0; t < 2187; t++) {
    for (let m = 0; m < 18; m++) {
      const c = clone(); c.co = untwist(t); applyMove(c, m);
      TWIST_MOVE[t * 18 + m] = twistOf(c.co);
    }
  }
  for (let t = 0; t < 2048; t++) {
    for (let m = 0; m < 18; m++) {
      const c = clone(); c.eo = unflip(t); applyMove(c, m);
      FLIP_MOVE[t * 18 + m] = flipOf(c.eo);
    }
  }
  for (let t = 0; t < 495; t++) {
    for (let m = 0; m < 18; m++) {
      const c = clone(); c.ep = unslice(t); applyMove(c, m);
      SLICE_MOVE[t * 18 + m] = sliceOf(c.ep);
    }
  }
  for (let t = 0; t < 40320; t++) {
    for (let m = 0; m < 18; m++) {
      const c = clone(); c.cp = unlehmer(t, 8); applyMove(c, m);
      CP_MOVE[t * 18 + m] = cpOf(c.cp);
    }
  }
  // Phase-2-only tables: EP8 and SP are defined only under phase-2 moves.
  for (let t = 0; t < 40320; t++) {
    for (let j = 0; j < 10; j++) {
      const c = clone(); c.ep = unlehmer(t, 8).concat([8, 9, 10, 11]); applyMove(c, P2_MOVES[j]);
      EP8_MOVE[t * 10 + j] = ep8Of(c.ep);
    }
  }
  for (let t = 0; t < 24; t++) {
    for (let j = 0; j < 10; j++) {
      const c = clone(); c.ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(unlehmer(t, 4).map((v) => v + 8));
      applyMove(c, P2_MOVES[j]);
      SP_MOVE[t * 10 + j] = spOf(c.ep);
    }
  }
}

// ------------------------------------------------------------------ pruning tables
// BFS from the solved state. depth is Int8 (-1 = unvisited; a negative value is
// treated as "far away" by the search, never as solved, so a table bug can only
// cost time, never produce a wrong answer).
function bfs(n, moves, next) {
  const depth = new Int8Array(n).fill(-1);
  const queue = new Int32Array(n);
  depth[0] = 0; queue[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = queue[head++]; const d = depth[s];
    for (let k = 0; k < moves.length; k++) {
      const ns = next(s, moves[k]);
      if (depth[ns] < 0) { depth[ns] = d + 1; queue[tail++] = ns; }
    }
  }
  return depth;
}

function buildPruningTables() {
  const ALL18 = []; for (let m = 0; m < 18; m++) ALL18.push(m);
  const P2J = []; for (let j = 0; j < 10; j++) P2J.push(j);
  SF = bfs(495 * 2048, ALL18, (s, m) => {
    const slice = (s / 2048) | 0, flip = s % 2048;
    return SLICE_MOVE[slice * 18 + m] * 2048 + FLIP_MOVE[flip * 18 + m];
  });
  ST = bfs(495 * 2187, ALL18, (s, m) => {
    const slice = (s / 2187) | 0, twist = s % 2187;
    return SLICE_MOVE[slice * 18 + m] * 2187 + TWIST_MOVE[twist * 18 + m];
  });
  SCP = bfs(24 * 40320, P2J, (s, j) => {
    const sp = (s / 40320) | 0, cp = s % 40320;
    return SP_MOVE[sp * 10 + j] * 40320 + CP_MOVE[cp * 18 + P2_MOVES[j]];
  });
  SEP = bfs(24 * 40320, P2J, (s, j) => {
    const sp = (s / 40320) | 0, ep = s % 40320;
    return SP_MOVE[sp * 10 + j] * 40320 + EP8_MOVE[ep * 10 + j];
  });
}

export function initTables() {
  buildMoveTables();
  buildPruningTables();
}

// Table diagnostics (used by dev tests; not part of the entry's run).
export function tableStats() {
  const stats = (d) => {
    let unvisited = 0, max = 0;
    for (let i = 0; i < d.length; i++) { if (d[i] < 0) unvisited++; else if (d[i] > max) max = d[i]; }
    return { size: d.length, unvisited, maxDepth: max };
  };
  return { SF: stats(SF), ST: stats(ST), SCP: stats(SCP), SEP: stats(SEP) };
}

// ------------------------------------------------------------------ whole-cube rotations (axis trick)
// The two-phase optimum depends on which pair of faces is the U/D axis, so the
// solver tries all three axes (U/D, R/L, F/B) and keeps the shortest solution.
// A rotation is a 3D rotation of the 54 facelets: each facelet has a 3D position
// and an outward normal; rotating both gives where the sticker moves, and the
// letters are relabelled by the same rotation (pi: old face -> new face).
// A move on new face f' is the same turn of old face piInv[f'] (rotations keep
// clockwise clockwise), so solutions map back by relabelling move faces.
const FACE_POS = [], FACE_NORM = [];
// Outward normal of each face (U, R, F, D, L, B).
const FACE_NORMAL = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
{
  const POS = [
    (r, c) => [c - 1, 1, r - 1], (r, c) => [1, 1 - r, 1 - c], (r, c) => [c - 1, 1 - r, 1],
    (r, c) => [c - 1, -1, 1 - r], (r, c) => [-1, 1 - r, c - 1], (r, c) => [1 - c, 1 - r, -1],
  ];
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    FACE_POS.push(POS[f](r, c)); FACE_NORM.push(FACE_NORMAL[f]);
  }
}
function buildRotation(fn) {
  const keyOf = (p, n) => (p[0] + 1) * 729 + (p[1] + 1) * 243 + (p[2] + 1) * 81 + (n[0] + 1) * 27 + (n[1] + 1) * 9 + (n[2] + 1) * 3;
  const byKey = new Map();
  for (let i = 0; i < 54; i++) byKey.set(keyOf(FACE_POS[i], FACE_NORM[i]), i);
  const perm = new Array(54), pi = new Array(6), piInv = new Array(6);
  for (let i = 0; i < 54; i++) perm[i] = byKey.get(keyOf(fn(FACE_POS[i]), fn(FACE_NORM[i])));
  for (let f = 0; f < 6; f++) {
    const n = fn(FACE_NORMAL[f]);
    const nf = FACE_NORMAL.findIndex((m) => m[0] === n[0] && m[1] === n[1] && m[2] === n[2]);
    pi[f] = nf; piInv[nf] = f;
  }
  return { perm, pi, piInv };
}
// All 24 rotations, generated from two 90-degree rotations; then pick 6, one
// per face that can become U (spin 0 each). Each gives the two-phase search a
// different coordinate frame.
function matMul(A, B) {
  const C = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += A[r * 3 + k] * B[k * 3 + c];
    C[r * 3 + c] = s;
  }
  return C;
}
const ROTATIONS = (() => {
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const GX = [1, 0, 0, 0, 0, -1, 0, 1, 0];
  const GY = [0, 0, 1, 0, 1, 0, -1, 0, 0];
  const seen = new Map(), list = [I];
  seen.set(I.join(','), 1);
  const queue = [I];
  while (queue.length) {
    const A = queue.shift();
    for (const G of [GX, GY]) {
      const C = matMul(G, A);
      const k = C.join(',');
      if (!seen.has(k)) { seen.set(k, 1); list.push(C); queue.push(C); }
    }
  }
  const rots = list.map((M) => buildRotation((p) => [
    M[0] * p[0] + M[1] * p[1] + M[2] * p[2],
    M[3] * p[0] + M[4] * p[1] + M[5] * p[2],
    M[6] * p[0] + M[7] * p[1] + M[8] * p[2],
  ]));
  // one rotation per face-becoming-U: piInv[0] is the old face mapped to U.
  const picked = [];
  const used = new Set();
  for (const r of rots) {
    const uFace = r.piInv[0];
    if (!used.has(uFace)) { used.add(uFace); picked.push(r); }
  }
  return picked; // 6 rotations
})();
function rotateFacelets(s, rot) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[rot.perm[i]] = FACES[rot.pi[FACES.indexOf(s[i])]];
  return out.join('');
}

// ------------------------------------------------------------------ search
// Structure (Kociemba's, as the kit's baseline runs it): iterate the phase-1
// depth d1 = 0, 1, 2, ...; for each d1, depth-first search to exactly d1 moves
// (pruned by dist1 <= moves left); at a phase-1 solution (cube in G1) try phase 2
// with d2 running up from its lower bound, so each G1 state gets its SHORTEST
// phase-2 completion. bestLen shrinks as shorter totals are found, which prunes
// both loops harder. One node budget per cube is the only limit, so the result
// is a pure function of the cube.
const BUDGET_EXCEEDED = new Error('node budget exceeded');
let nodes = 0, nodes2 = 0, budget = 0;
const path = new Int8Array(64); // phase-1 moves in [0..d1), phase-2 in [d1..d1+d2)
let best = null, bestLen = 0;
// Edge permutation of the cube solveCore is working on. It is NOT maintained
// during the phase-1 search (that cost two array rotations per node): the
// (ep8, sp) coordinates are only needed at G1 leaves, where they are rebuilt
// by replaying the short phase-1 path from here (see replayEp8Sp).
let initEp = null;

function h1(twist, flip, slice) {
  const a = SF[slice * 2048 + flip], b = ST[slice * 2187 + twist];
  return Math.max(a < 0 ? 99 : a, b < 0 ? 99 : b);
}
function h2(cp, ep8, sp) {
  const a = SCP[sp * 40320 + cp], b = SEP[sp * 40320 + ep8];
  return Math.max(a < 0 ? 99 : a, b < 0 ? 99 : b);
}

// Rebuild the (ep8, sp) coordinates of the G1 state reached by the phase-1
// path in path[0..d1): replay the path on a scratch copy of initEp. G1 leaves
// are rare (a few thousand per axis run), so replaying beats maintaining the
// edge array at every search node.
function replayEp8Sp(d1) {
  const ep = initEp.slice();
  for (let i = 0; i < d1; i++) {
    const m = path[i];
    const cyc = EDGE_CYCLE[(m / 3) | 0];
    const times = (m % 3) + 1;
    for (let k = 0; k < times; k++) {
      const t0 = ep[cyc[0]], t1 = ep[cyc[1]], t2 = ep[cyc[2]], t3 = ep[cyc[3]];
      ep[cyc[0]] = t1; ep[cyc[1]] = t2; ep[cyc[2]] = t3; ep[cyc[3]] = t0;
    }
  }
  return { ep8: ep8Of(ep), sp: spOf(ep) };
}

// Phase 2: depth-limited DFS to exactly `togo` moves left. Solved iff all three
// phase-2 coordinates are 0 when togo runs out.
function phase2(depth, togo, cp, ep8, sp, last) {
  nodes++; nodes2++;
  if (nodes > budget) throw BUDGET_EXCEEDED;
  if (togo === 0) return cp === 0 && ep8 === 0 && sp === 0;
  if (h2(cp, ep8, sp) > togo) return false;
  for (let j = 0; j < 10; j++) {
    const m = P2_MOVES[j]; const f = (m / 3) | 0;
    if (f === last || last - f === 3) continue;
    path[depth] = m;
    if (phase2(depth + 1, togo - 1, CP_MOVE[cp * 18 + m], EP8_MOVE[ep8 * 10 + j], SP_MOVE[sp * 10 + j], f)) return true;
  }
  return false;
}

// Try phase 2 from the G1 state reached by the phase-1 path of length d1.
// d2 runs up from its lower bound; the first that works is the shortest
// completion for this d1, and it can only improve bestLen.
function startPhase2(d1, cp) {
  const { ep8, sp } = replayEp8Sp(d1);
  const d2min = h2(cp, ep8, sp);
  const last = d1 === 0 ? -1 : (path[d1 - 1] / 3) | 0;
  for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
    if (phase2(d1, d2, cp, ep8, sp, last)) {
      best = Array.from(path.subarray(0, d1 + d2));
      bestLen = d1 + d2;
      return;
    }
  }
}

// Phase 1: depth-first search to exactly `togo` moves. At togo == 0, a G1 state
// (dist1 == 0) starts phase 2 — unless the last move was itself a phase-2 move,
// in which case that G1 state was already tried one move earlier with a larger
// phase-2 budget, so trying it again could only repeat work.
function phase1(depth, togo, twist, flip, slice, cp, last) {
  nodes++;
  if (nodes > budget) throw BUDGET_EXCEEDED;
  if (togo === 0) {
    if (h1(twist, flip, slice) === 0 && (depth === 0 || !P2_INDEX.has(path[depth - 1]))) startPhase2(depth, cp);
    return;
  }
  if (h1(twist, flip, slice) > togo) return;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === last || last - f === 3) continue;
    path[depth] = m;
    phase1(depth + 1, togo - 1, TWIST_MOVE[twist * 18 + m], FLIP_MOVE[flip * 18 + m], SLICE_MOVE[slice * 18 + m], CP_MOVE[cp * 18 + m], f);
  }
}

// Dev instrumentation (counters reset per cube; read via passLog).
export const passLog = [];

// Core search: shortest solution of `facelets` under a node budget, or null.
// Only solutions shorter than maxLen are accepted (lets later axes hunt strictly
// shorter answers than an earlier axis already found).
function solveCore(facelets, nodeBudget, maxLen) {
  const cube = parseFacelets(facelets);
  if (cube === null) return null;
  nodes = 0; nodes2 = 0; budget = nodeBudget;
  best = null; bestLen = maxLen;
  initEp = cube.ep.slice();
  const tw = twistOf(cube.co), fl = flipOf(cube.eo), sl = sliceOf(cube.ep), cp = cpOf(cube.cp);
  try {
    for (let d1 = 0; d1 < bestLen; d1++) {
      phase1(0, d1, tw, fl, sl, cp, -1);
    }
  } catch (e) {
    if (e !== BUDGET_EXCEEDED) throw e;
  }
  if (best === null) return null;
  // Self-check: replay the moves on the cube with the plain cubie model; only
  // a genuinely solving sequence is ever returned.
  const check = parseFacelets(facelets);
  for (const m of best) applyMove(check, m);
  if (!isSolved(check)) return null;
  return best;
}

// Invert a cube state (cubie model): the inverse permutation, corner twists
// negated, edge flips kept. Solving the inverse cube and inverting the move
// sequence solves the original — and the two-phase length of the inverse is
// an independent draw, so its three axes are three more chances at a short
// solution for the same node budget.
function invertCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
function invertFacelets(s) {
  const c = parseFacelets(s);
  if (c === null) return null;
  return cubeToFacelets(invertCube(c));
}
// Invert one move: same face, quarter <-> counter-quarter, half unchanged.
const invertMove = (m) => ((m / 3) | 0) * 3 + (2 - (m % 3));

// Two-stage portfolio over 12 searches (6 rotations x normal/inverse).
// Stage 1 probes every search with a small budget; stage 2 deepens the three
// most promising searches. All budgets are node counts, so the result is
// deterministic.
const PROBE_BUDGET = 1000000;
const DEEP_BUDGET = 15000000;

function runOne(facelets, invFacelets, a, nodeBudget, bestMoves) {
  const inv = a >= 6;
  if (inv && invFacelets === null) return null;
  const rot = ROTATIONS[a % 6];
  const base = inv ? invFacelets : facelets;
  const turned = a % 6 === 0 ? base : rotateFacelets(base, rot);
  const maxLen = bestMoves === null ? 23 : bestMoves.length;
  const got = solveCore(turned, nodeBudget, maxLen);
  if (got === null) return null;
  let mapped = got.map((m) => rot.piInv[(m / 3) | 0] * 3 + (m % 3));
  if (inv) mapped = mapped.reverse().map(invertMove);
  const check = parseFacelets(facelets);
  for (const m of mapped) applyMove(check, m);
  if (!isSolved(check)) return null;
  passLog.push({ axis: a, nodesUsed: nodes, nodesP2: nodes2, found: mapped.length });
  return mapped;
}

export function solveCube(facelets) {
  let bestMoves = null;
  const invFacelets = invertFacelets(facelets);
  const probeLen = new Array(12).fill(99);
  for (let a = 0; a < 12; a++) {
    const got = runOne(facelets, invFacelets, a, PROBE_BUDGET, bestMoves);
    if (got !== null) {
      probeLen[a] = got.length;
      if (bestMoves === null || got.length < bestMoves.length) bestMoves = got;
    }
  }
  // Deepen the three most promising searches (shortest probe, ties by index).
  const order = [...Array(12).keys()].sort((x, y) => (probeLen[x] - probeLen[y]) || (x - y));
  for (let t = 0; t < 3; t++) {
    const a = order[t];
    if (probeLen[a] >= 99) break;
    const got = runOne(facelets, invFacelets, a, DEEP_BUDGET, bestMoves);
    if (got !== null && (bestMoves === null || got.length < bestMoves.length)) bestMoves = got;
  }
  if (bestMoves === null) return '';
  return bestMoves.map((m) => MOVE_NAMES[m]).join(' ');
}

// ------------------------------------------------------------------ driver
function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  for (const id of readdirSync(I).sort()) {
    let answer = '';
    try {
      answer = solveCube(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    } catch {
      answer = '';
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), answer + '\n');
  }
}

// Run as a program (node main.ts); importing this file for tests does not run it.
if (process.argv[1] && (process.argv[1].endsWith('main.ts') || process.argv[1].endsWith('main.js'))) main();

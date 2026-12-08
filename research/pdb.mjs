// Shared pattern-database builders for the near-optimal solver prototype.
// All tables are built at runtime by BFS; all code is agent-written.
// Patterns:
//   A: (perm5, twist8) — positions of corners 0..4 + orientation of all corners.
//      states = 6720 * 2187 = 14,696,640
//   C: (twist, flip) — corner orientation + edge orientation. 2187 * 2048 = 4,478,976
//   E: (perm5e, orient5e) — positions of edges 0..4 + flips of those edges.
//      states = 95040 * 32 = 3,040,800
import { parseFacelets, cubeToFacelets, applyMove, twistOf, flipOf, sliceOf, cpOf } from '../make-fun-rubiks-solver/main.ts';

export { parseFacelets, cubeToFacelets, applyMove, twistOf, flipOf, sliceOf, cpOf };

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

// Position permutations: POS_PERM[m][p] = where the corner at position p goes;
// POS_PERM_E[m][p] = where the edge at position p goes. EO_DELTA[m][p] = flip
// added to the edge moving into position p under move m.
export const POS_PERM = [], POS_PERM_E = [], EO_DELTA = [];
for (let m = 0; m < 18; m++) {
  const c = clone(); applyMove(c, m);
  const pp = new Array(8), pe = new Array(12);
  for (let to = 0; to < 8; to++) pp[c.cp[to]] = to;
  for (let to = 0; to < 12; to++) pe[c.ep[to]] = to;
  POS_PERM.push(pp); POS_PERM_E.push(pe); EO_DELTA.push(c.eo.slice());
}

// ---- injective-map coordinates (mixed radix) ----
export function permEncode(pos, slots) {
  // pos: k distinct positions in 0..slots-1; returns mixed-radix index.
  let idx = 0; const used = new Array(slots).fill(false);
  for (let i = 0; i < pos.length; i++) {
    let k = 0; for (let q = 0; q < pos[i]; q++) if (!used[q]) k++;
    idx = idx * (slots - i) + k; used[pos[i]] = true;
  }
  return idx;
}
export function permDecode(idx, k, slots) {
  const digits = new Array(k);
  for (let i = k - 1; i >= 0; i--) { const r = slots - i; digits[i] = idx % r; idx = (idx / r) | 0; }
  const avail = []; for (let i = 0; i < slots; i++) avail.push(i);
  const pos = new Array(k);
  for (let i = 0; i < k; i++) pos[i] = avail.splice(digits[i], 1)[0];
  return pos;
}

function unlehmer(idx, n) {
  const avail = []; for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n); const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const k = (idx / f) | 0; idx -= k * f; p[i] = avail.splice(k, 1)[0]; }
  return p;
}
function unslice(s) {
  const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
  let cidx = 494 - s; const q = new Array(4);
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

export function buildMoveTables() {
  const t0 = Date.now();
  const TWIST_MOVE = new Int32Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = new Array(8).fill(0); let x = t, sum = 0;
    for (let i = 0; i < 7; i++) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) { const c = clone(); c.co = co.slice(); applyMove(c, m); TWIST_MOVE[t * 18 + m] = twistOf(c.co); }
  }
  const FLIP_MOVE = new Int32Array(2048 * 18);
  for (let t = 0; t < 2048; t++) {
    const eo = new Array(12).fill(0); let x = t, sum = 0;
    for (let i = 0; i < 11; i++) { eo[i] = x % 2; x = (x / 2) | 0; sum += eo[i]; }
    eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) { const c = clone(); c.eo = eo.slice(); applyMove(c, m); FLIP_MOVE[t * 18 + m] = flipOf(c.eo); }
  }
  const SLICE_MOVE = new Int32Array(495 * 18);
  for (let t = 0; t < 495; t++) for (let m = 0; m < 18; m++) {
    const c = clone(); c.ep = unslice(t); applyMove(c, m); SLICE_MOVE[t * 18 + m] = sliceOf(c.ep);
  }
  const CP_MOVE = new Int32Array(40320 * 18);
  for (let t = 0; t < 40320; t++) {
    const cp = unlehmer(t, 8);
    for (let m = 0; m < 18; m++) { const c = clone(); c.cp = cp.slice(); applyMove(c, m); CP_MOVE[t * 18 + m] = cpOf(c.cp); }
  }
  const PERM5_MOVE = new Int32Array(6720 * 18);
  for (let t = 0; t < 6720; t++) {
    const pos = permDecode(t, 5, 8);
    for (let m = 0; m < 18; m++) {
      const np = pos.map((p) => POS_PERM[m][p]);
      PERM5_MOVE[t * 18 + m] = permEncode(np, 8);
    }
  }
  const PERM5E_MOVE = new Int32Array(95040 * 18);
  for (let t = 0; t < 95040; t++) {
    const pos = permDecode(t, 5, 12);
    for (let m = 0; m < 18; m++) {
      const np = pos.map((p) => POS_PERM_E[m][p]);
      PERM5E_MOVE[t * 18 + m] = permEncode(np, 12);
    }
  }
  console.log('move tables ms:', Date.now() - t0);
  return { TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, CP_MOVE, PERM5_MOVE, PERM5E_MOVE };
}

// BFS over a 2-coordinate product space. Returns Int8Array depths (-1 = unreachable).
export function bfs2(nA, nB, moveA, moveB, label) {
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

// BFS for pattern E: (perm5e, orient5e). The orientation update needs the new
// positions, so decode perm5e once per state, then apply moves.
export function bfsEdge(PERM5E_MOVE, label) {
  const n = 95040 * 32;
  const depth = new Int8Array(n).fill(-1);
  const queue = new Int32Array(n);
  depth[0] = 0; queue[0] = 0;
  let head = 0, tail = 1, maxD = 0;
  const tb = Date.now();
  const pos = new Array(5);
  while (head < tail) {
    const s = queue[head++];
    const pe = (s / 32) | 0, oe = s % 32;
    // decode perm5e -> positions of tracked edges
    {
      let idx = pe; const digits = new Array(5);
      for (let i = 4; i >= 0; i--) { const r = 12 - i; digits[i] = idx % r; idx = (idx / r) | 0; }
      const avail = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      for (let i = 0; i < 5; i++) pos[i] = avail.splice(digits[i], 1)[0];
    }
    const d = depth[s] + 1;
    const base = pe * 18;
    for (let m = 0; m < 18; m++) {
      const pe2 = PERM5E_MOVE[base + m];
      // orient5e': bit c flips by EO_DELTA[m][newPos(c)]
      let oe2 = 0;
      const pp = POS_PERM_E[m], ed = EO_DELTA[m];
      for (let c = 0; c < 5; c++) {
        const bit = ((oe >> c) & 1) ^ ed[pp[pos[c]]];
        oe2 |= bit << c;
      }
      const ns = pe2 * 32 + oe2;
      if (depth[ns] < 0) { depth[ns] = d; if (d > maxD) maxD = d; queue[tail++] = ns; }
    }
  }
  console.log(`${label}: states=${n} reached=${tail} maxDepth=${maxD} buildMs=${Date.now() - tb}`);
  return depth;
}

// Coordinates of a cube for the PDBs.
export function pdbCoords(facelets) {
  const c = parseFacelets(facelets);
  const cpos = [0, 1, 2, 3, 4].map((i) => c.cp.indexOf(i));
  const epos = [0, 1, 2, 3, 4].map((i) => c.ep.indexOf(i));
  let oe = 0;
  for (let i = 0; i < 5; i++) oe |= c.eo[epos[i]] << i;
  return {
    a: permEncode(cpos, 8) * 2187 + twistOf(c.co),
    c: twistOf(c.co) * 2048 + flipOf(c.eo),
    e: permEncode(epos, 12) * 32 + oe,
    twist: twistOf(c.co), flip: flipOf(c.eo), slice: sliceOf(c.ep), cp: cpOf(c.cp),
  };
}

// Prototype 3 (v3): IDA* + transposition table + early-exit heuristic checks.
// v3 changes vs v2: (a) cp coordinate maintained in the DFS state so the TT key
// (twist,flip,slice,cp,perm5e,oe) identifies the cube up to ~2520 possibilities
// (parity); a 48-bit hash of it keys an open-addressing TT (2^23 slots) storing
// the max remaining depth already searched from that state; revisits with
// remaining depth <= stored prune. TT is cleared per cube. (b) Heuristic
// components are checked one by one with early exit: any single component
// exceeding the remaining budget prunes (valid since h >= each component).
import { buildMoveTables, bfs2, bfsEdge, pdbCoords, parseFacelets, applyMove, POS_PERM_E, EO_DELTA } from './pdb.mjs';
import { readFileSync } from 'node:fs';

const HEU = process.argv[2] || 'sum';
const NODE_CAP = parseInt(process.argv[3] || '5000000', 10);
const CUBES = process.argv[4] ? process.argv[4].split(',') : null;

const t0 = Date.now();
const { TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, CP_MOVE, PERM5_MOVE, PERM5E_MOVE } = buildMoveTables();
const pdbA = bfs2(6720, 2187, PERM5_MOVE, TWIST_MOVE, 'A (perm5,twist8)');
const pdbC = bfs2(2187, 2048, TWIST_MOVE, FLIP_MOVE, 'C (twist,flip)');
const pdbE = bfsEdge(PERM5E_MOVE, 'E (perm5e,orient5e)');
const pdbSF = bfs2(495, 2048, SLICE_MOVE, FLIP_MOVE, 'SF (slice,flip)');
const pdbST = bfs2(495, 2187, SLICE_MOVE, TWIST_MOVE, 'ST (slice,twist)');
console.log('tables ready ms:', Date.now() - t0);

const POS5E_DECODE = new Int32Array(95040);
for (let t = 0; t < 95040; t++) {
  let idx = t; const digits = new Array(5);
  for (let i = 4; i >= 0; i--) { const r = 12 - i; digits[i] = idx % r; idx = (idx / r) | 0; }
  const avail = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let packed = 0;
  for (let i = 0; i < 5; i++) { const p = avail.splice(digits[i], 1)[0]; packed |= p << (4 * i); }
  POS5E_DECODE[t] = packed;
}

// ---- transposition table: open addressing, 2^23 slots, 48-bit keys ----
const TT_BITS = 23, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const ttKeyHi = new Int32Array(TT_SIZE); // high 16 bits of the 48-bit key
const ttKeyLo = new Int32Array(TT_SIZE); // low 32 bits
const ttDepth = new Int8Array(TT_SIZE);  // max remaining depth stored; -1 = empty
ttDepth.fill(-1);
let ttHits = 0, ttStores = 0;

function hash48(twist, flip, slice, cp, perm5e, oe) {
  let h1 = (Math.imul(twist, 31) + flip) | 0;
  h1 = (Math.imul(h1, 31) + slice) | 0;
  h1 = (Math.imul(h1, 31) + cp) | 0;
  let h2 = (Math.imul(perm5e, 31) + oe) | 0;
  h2 = (Math.imul(h2, 31) + twist) | 0;
  h2 = (Math.imul(h2, 31) + flip) | 0;
  h1 = Math.imul(h1 ^ (h1 >>> 16), 0x45d9f3b); h1 ^= h1 >>> 16;
  h2 = Math.imul(h2 ^ (h2 >>> 16), 0x45d9f3b); h2 ^= h2 >>> 16;
  return [(h1 >>> 16) & 0xffff, h2];
}
function ttProbe(kh, kl) {
  return (Math.imul(kl ^ (kh * 0x9e3779b1), 0x85ebca6b) ^ (kh * 31)) & TT_MASK;
}
function ttLookup(kh, kl, rem) {
  const base = ttProbe(kh, kl);
  for (let t = 0; t < 8; t++) {
    const i = (base + t) & TT_MASK;
    const d = ttDepth[i];
    if (d < 0) return false;
    if (ttKeyHi[i] === kh && ttKeyLo[i] === kl) { if (d >= rem) { ttHits++; return true; } return false; }
  }
  return false;
}
function ttStore(kh, kl, rem) {
  const base = ttProbe(kh, kl);
  for (let t = 0; t < 8; t++) {
    const i = (base + t) & TT_MASK;
    const d = ttDepth[i];
    if (d < 0 || (ttKeyHi[i] === kh && ttKeyLo[i] === kl)) {
      ttKeyHi[i] = kh; ttKeyLo[i] = kl;
      if (rem > d) ttDepth[i] = rem;
      ttStores++;
      return;
    }
  }
}

// per-depth scratch for children (max 18 children, depth <= 24)
const MAXD = 25, MAXC = 18;
const sH = [], sM = [], sTw = [], sFl = [], sSl = [], sP5 = [], sPe = [], sOe = [], sOrd = [], sCp = [];
for (let d = 0; d < MAXD; d++) {
  sH.push(new Int8Array(MAXC)); sM.push(new Int8Array(MAXC));
  sTw.push(new Int32Array(MAXC)); sFl.push(new Int32Array(MAXC));
  sSl.push(new Int32Array(MAXC)); sP5.push(new Int32Array(MAXC));
  sPe.push(new Int32Array(MAXC)); sOe.push(new Int8Array(MAXC));
  sOrd.push(new Int8Array(MAXC)); sCp.push(new Int32Array(MAXC));
}

let nodes = 0;
let rootFacelets = '';
const path = new Int8Array(64);
let foundLen = 0;

function verifyPath(len) {
  const c = parseFacelets(rootFacelets);
  for (let i = 0; i < len; i++) applyMove(c, path[i]);
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function heurVal(hA, hC, hE, h1) {
  const mx = Math.max(hA, hC, hE, h1);
  if (HEU === 'max') return mx;
  if (HEU === 'sumAC') return Math.max(hA + hC, mx);
  return Math.max(hA + hE, mx); // 'sum'
}

function dfs(g, bound, h, twist, flip, slice, perm5, perm5e, oe, cp, lastFace) {
  nodes++;
  if (nodes > NODE_CAP) throw new Error('NODE_CAP');
  if (h === 0) {
    if (verifyPath(g)) { foundLen = g; return true; }
  }
  if (g === bound) return false;
  if (g + h > bound) return false;
  // transposition table: prune if this state was already searched with >= remaining depth
  const rem = bound - g;
  const [kh, kl] = hash48(twist, flip, slice, cp, perm5e, oe);
  if (ttLookup(kh, kl, rem)) return false;
  ttStore(kh, kl, rem);
  const packed = POS5E_DECODE[perm5e];
  const p0 = packed & 15, p1 = (packed >> 4) & 15, p2 = (packed >> 8) & 15, p3 = (packed >> 12) & 15, p4 = (packed >> 16) & 15;
  const H = sH[g], M = sM[g], TW = sTw[g], FL = sFl[g], SL = sSl[g], P5 = sP5[g], PE = sPe[g], OE = sOe[g], ORD = sOrd[g], CP = sCp[g];
  let n = 0;
  const budget = bound - g - 1; // a child at depth g+1 needs h2 <= budget
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace || lastFace - f === 3) continue;
    const tw2 = TWIST_MOVE[twist * 18 + m];
    const fl2 = FLIP_MOVE[flip * 18 + m];
    const sl2 = SLICE_MOVE[slice * 18 + m];
    const p52 = PERM5_MOVE[perm5 * 18 + m];
    const hA2 = pdbA[p52 * 2187 + tw2];
    if (hA2 > budget) continue; // h2 >= hA2
    const hC2 = pdbC[tw2 * 2048 + fl2];
    if (hC2 > budget) continue;
    const hSF = pdbSF[sl2 * 2048 + fl2];
    const hST = pdbST[sl2 * 2187 + tw2];
    const h12 = hSF > hST ? hSF : hST;
    if (h12 > budget) continue;
    const pe2 = PERM5E_MOVE[perm5e * 18 + m];
    const pp = POS_PERM_E[m], ed = EO_DELTA[m];
    let oe2 = 0;
    oe2 |= (((oe >> 0) & 1) ^ ed[pp[p0]]) << 0;
    oe2 |= (((oe >> 1) & 1) ^ ed[pp[p1]]) << 1;
    oe2 |= (((oe >> 2) & 1) ^ ed[pp[p2]]) << 2;
    oe2 |= (((oe >> 3) & 1) ^ ed[pp[p3]]) << 3;
    oe2 |= (((oe >> 4) & 1) ^ ed[pp[p4]]) << 4;
    const hE2 = pdbE[pe2 * 32 + oe2];
    if (hE2 > budget) continue;
    const h2 = heurVal(hA2, hC2, hE2, h12);
    if (h2 > budget) continue;
    H[n] = h2; M[n] = m; TW[n] = tw2; FL[n] = fl2; SL[n] = sl2; P5[n] = p52; PE[n] = pe2; OE[n] = oe2;
    CP[n] = CP_MOVE[cp * 18 + m];
    ORD[n] = n; n++;
  }
  // insertion sort of ORD[0..n) by H ascending
  for (let i = 1; i < n; i++) {
    const t = ORD[i]; let j = i - 1;
    while (j >= 0 && H[ORD[j]] > H[t]) { ORD[j + 1] = ORD[j]; j--; }
    ORD[j + 1] = t;
  }
  for (let k = 0; k < n; k++) {
    const i = ORD[k];
    path[g] = M[i];
    if (dfs(g + 1, bound, H[i], TW[i], FL[i], SL[i], P5[i], PE[i], OE[i], CP[i], (M[i] / 3) | 0)) return true;
  }
  return false;
}

function solveIDA(facelets, twoPhaseLen) {
  rootFacelets = facelets;
  const co = pdbCoords(facelets);
  const perm5 = (co.a / 2187) | 0, perm5e = (co.e / 32) | 0, oe = co.e % 32;
  const hA0 = pdbA[co.a], hC0 = pdbC[co.c], hE0 = pdbE[co.e];
  const h10 = Math.max(pdbSF[co.slice * 2048 + co.flip], pdbST[co.slice * 2187 + co.twist]);
  const h0 = heurVal(hA0, hC0, hE0, h10);
  let best = twoPhaseLen;
  let bound = twoPhaseLen - 1;
  let totalNodes = 0;
  const tStart = Date.now();
  ttDepth.fill(-1); ttHits = 0; ttStores = 0; // fresh TT per cube
  while (bound >= h0) {
    nodes = 0;
    let ok = false;
    try {
      ok = dfs(0, bound, h0, co.twist, co.flip, co.slice, perm5, perm5e, oe, co.cp, -1);
    } catch (e) {
      if (e.message !== 'NODE_CAP') throw e;
      totalNodes += nodes;
      return { best, nodes: totalNodes, capped: true, ms: Date.now() - tStart, ttHits, ttStores };
    }
    totalNodes += nodes;
    if (ok) { best = foundLen; bound = foundLen - 1; }
    else break;
  }
  return { best, nodes: totalNodes, capped: false, ms: Date.now() - tStart, ttHits, ttStores };
}

const KIT = '/home/hatch/workspace/make-fun-submit/rubiks-kit/rubiks-cube-solver-01-run-20261206-kit';
const TP_LEN = { i001: 19, i002: 20, i003: 19, i004: 19, i005: 19, i006: 19, i007: 20, i008: 18, i009: 19, i010: 16 };
const ids = CUBES || Object.keys(TP_LEN);
console.log(`--- IDA* v3 (TT) HEU=${HEU} NODE_CAP=${NODE_CAP} cubes=${ids.join(',')} ---`);
for (const id of ids) {
  const s = readFileSync(`${KIT}/practice/input/${id}/cube.txt`, 'utf8').trim();
  const r = solveIDA(s, TP_LEN[id]);
  console.log(id, 'tp=' + TP_LEN[id], '-> best=' + r.best, 'nodes=' + r.nodes, 'capped=' + r.capped, 'ms=' + r.ms, 'ttHits=' + r.ttHits, 'ttStores=' + r.ttStores);
}

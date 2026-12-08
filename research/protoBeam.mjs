// Prototype Beam: beam search for near-optimal solutions, guided by h_sum.
// Beam search does not need an admissible heuristic: it keeps the K states with
// lowest h_sum at each level and expands them. Dedup by 48-bit state hash.
// Falls back to the two-phase length if nothing shorter is found.
import { buildMoveTables, bfs2, bfsEdge, pdbCoords, parseFacelets, cubeToFacelets, applyMove, permEncode, POS_PERM_E, EO_DELTA } from './pdb.mjs';
import { readFileSync } from 'node:fs';

const K = parseInt(process.argv[2] || '50000', 10);
const MAXD = parseInt(process.argv[3] || '18', 10);
const CUBES = process.argv[4] ? process.argv[4].split(',') : null;

const t0 = Date.now();
const { TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, CP_MOVE, PERM5_MOVE, PERM5E_MOVE } = buildMoveTables();
const pdbA = bfs2(6720, 2187, PERM5_MOVE, TWIST_MOVE, 'A');
const pdbC = bfs2(2187, 2048, TWIST_MOVE, FLIP_MOVE, 'C');
const pdbE = bfsEdge(PERM5E_MOVE, 'E');
const pdbSF = bfs2(495, 2048, SLICE_MOVE, FLIP_MOVE, 'SF');
const pdbST = bfs2(495, 2187, SLICE_MOVE, TWIST_MOVE, 'ST');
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

function hSum(twist, flip, slice, perm5, perm5e, oe) {
  const hA = pdbA[perm5 * 2187 + twist];
  const hC = pdbC[twist * 2048 + flip];
  const hSF = pdbSF[slice * 2048 + flip];
  const hST = pdbST[slice * 2187 + twist];
  const h1 = hSF > hST ? hSF : hST;
  // hE needs oe2; computed by caller when needed. Here approximate with max of cheap ones
  // for ranking we use the full sum; this helper is only used for the root.
  return Math.max(hA, hC, h1);
}
function hash48(twist, flip, slice, cp, perm5e, oe) {
  let h1 = (Math.imul(twist, 31) + flip) | 0;
  h1 = (Math.imul(h1, 31) + slice) | 0;
  h1 = (Math.imul(h1, 31) + cp) | 0;
  let h2 = (Math.imul(perm5e, 31) + oe) | 0;
  h2 = (Math.imul(h2, 31) + twist) | 0;
  h2 = (Math.imul(h2, 31) + flip) | 0;
  h1 = Math.imul(h1 ^ (h1 >>> 16), 0x45d9f3b); h1 ^= h1 >>> 16;
  h2 = Math.imul(h2 ^ (h2 >>> 16), 0x45d9f3b); h2 ^= h2 >>> 16;
  return ((h1 >>> 16) & 0xffff) * 4294967296 + (h2 >>> 0);
}

function beamSearch(facelets, maxDepth) {
  const tStart = Date.now();
  const co = pdbCoords(facelets);
  const perm5 = (co.a / 2187) | 0, perm5e = (co.e / 32) | 0, oe = co.e % 32;
  // beam level state: parallel typed arrays
  let cur = {
    tw: new Int32Array([co.twist]), fl: new Int32Array([co.flip]), sl: new Int32Array([co.slice]),
    p5: new Int32Array([perm5]), pe: new Int32Array([perm5e]), oe: new Int8Array([oe]),
    cp: new Int32Array([co.cp]), last: new Int8Array([-1]),
  };
  // parent pointers per level for reconstruction: levels[d] = {par: Int32Array, mv: Int8Array}
  const levels = [];
  let totalExpanded = 0;
  for (let d = 0; d < maxDepth; d++) {
    const n = cur.tw.length;
    totalExpanded += n;
    // generate children into arrays
    const cap = n * 18;
    const cH = new Int8Array(cap);
    const cTw = new Int32Array(cap), cFl = new Int32Array(cap), cSl = new Int32Array(cap);
    const cP5 = new Int32Array(cap), cPe = new Int32Array(cap), cOe = new Int8Array(cap), cCp = new Int32Array(cap);
    const cPar = new Int32Array(cap), cMv = new Int8Array(cap);
    let cn = 0;
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      const twist = cur.tw[i], flip = cur.fl[i], slice = cur.sl[i], p5 = cur.p5[i], pe = cur.pe[i], oeV = cur.oe[i], cpV = cur.cp[i], lastFace = cur.last[i];
      const packed = POS5E_DECODE[pe];
      const p0 = packed & 15, p1 = (packed >> 4) & 15, p2 = (packed >> 8) & 15, p3 = (packed >> 12) & 15, p4 = (packed >> 16) & 15;
      for (let m = 0; m < 18; m++) {
        const f = (m / 3) | 0;
        if (f === lastFace || lastFace - f === 3) continue;
        const tw2 = TWIST_MOVE[twist * 18 + m];
        const fl2 = FLIP_MOVE[flip * 18 + m];
        const sl2 = SLICE_MOVE[slice * 18 + m];
        const p52 = PERM5_MOVE[p5 * 18 + m];
        const hA2 = pdbA[p52 * 2187 + tw2];
        const hC2 = pdbC[tw2 * 2048 + fl2];
        const hSF = pdbSF[sl2 * 2048 + fl2];
        const hST = pdbST[sl2 * 2187 + tw2];
        const h12 = hSF > hST ? hSF : hST;
        const pe2 = PERM5E_MOVE[pe * 18 + m];
        const pp = POS_PERM_E[m], ed = EO_DELTA[m];
        let oe2 = 0;
        oe2 |= (((oeV >> 0) & 1) ^ ed[pp[p0]]) << 0;
        oe2 |= (((oeV >> 1) & 1) ^ ed[pp[p1]]) << 1;
        oe2 |= (((oeV >> 2) & 1) ^ ed[pp[p2]]) << 2;
        oe2 |= (((oeV >> 3) & 1) ^ ed[pp[p3]]) << 3;
        oe2 |= (((oeV >> 4) & 1) ^ ed[pp[p4]]) << 4;
        const hE2 = pdbE[pe2 * 32 + oe2];
        const h2 = Math.max(hA2 + hE2, hA2, hC2, hE2, h12);
        const cp2 = CP_MOVE[cpV * 18 + m];
        const key = hash48(tw2, fl2, sl2, cp2, pe2, oe2);
        if (seen.has(key)) continue;
        seen.add(key);
        cH[cn] = h2; cTw[cn] = tw2; cFl[cn] = fl2; cSl[cn] = sl2; cP5[cn] = p52; cPe[cn] = pe2; cOe[cn] = oe2; cCp[cn] = cp2;
        cPar[cn] = i; cMv[cn] = m; cn++;
      }
    }
    // h==0 does not imply solved (corners 5-7 / edges 5-11 unconstrained):
    // verify every h==0 child by replaying its path; return only a true solve.
    let minH = 99;
    for (let i = 0; i < cn; i++) if (cH[i] < minH) minH = cH[i];
    if (minH === 0) {
      levels.push({ par: cPar, mv: cMv });
      for (let zi = 0; zi < cn; zi++) {
        if (cH[zi] !== 0) continue;
        const path = new Int8Array(d + 1);
        let idx = zi;
        for (let dd = d; dd >= 0; dd--) { path[dd] = levels[dd].mv[idx]; idx = levels[dd].par[idx]; }
        const c = parseFacelets(facelets);
        for (let i = 0; i <= d; i++) applyMove(c, path[i]);
        let ok = true;
        for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) ok = false;
        for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) ok = false;
        if (ok) return { found: d + 1, verified: true, ms: Date.now() - tStart, expanded: totalExpanded, beamAtEnd: cn };
      }
      levels.pop(); // none verified: keep searching (h==0 states stay in the beam)
    }
    // sort children by h ascending, keep top K
    const order = new Int32Array(cn);
    for (let i = 0; i < cn; i++) order[i] = i;
    // counting sort by h (0..~20) for speed
    const cnt = new Int32Array(32);
    for (let i = 0; i < cn; i++) cnt[cH[i]]++;
    let acc = 0;
    for (let h = 0; h < 32; h++) { const t = cnt[h]; cnt[h] = acc; acc += t; }
    const sorted = new Int32Array(cn);
    for (let i = 0; i < cn; i++) sorted[cnt[cH[i]]++] = i;
    const keep = Math.min(K, cn);
    const nTw = new Int32Array(keep), nFl = new Int32Array(keep), nSl = new Int32Array(keep);
    const nP5 = new Int32Array(keep), nPe = new Int32Array(keep), nOe = new Int8Array(keep), nCp = new Int32Array(keep), nLast = new Int8Array(keep);
    const par = new Int32Array(keep), mv = new Int8Array(keep);
    for (let j = 0; j < keep; j++) {
      const i = sorted[j];
      nTw[j] = cTw[i]; nFl[j] = cFl[i]; nSl[j] = cSl[i]; nP5[j] = cP5[i]; nPe[j] = cPe[i]; nOe[j] = cOe[i]; nCp[j] = cCp[i];
      nLast[j] = (cMv[i] / 3) | 0; par[j] = cPar[i]; mv[j] = cMv[i];
    }
    levels.push({ par, mv });
    cur = { tw: nTw, fl: nFl, sl: nSl, p5: nP5, pe: nPe, oe: nOe, cp: nCp, last: nLast };
    if (d === 0 || (d + 1) % 5 === 0) console.log(`  depth ${d + 1}: generated=${cn} kept=${keep} minH=${minH}`);
  }
  return { found: 0, verified: false, ms: Date.now() - tStart, expanded: totalExpanded, beamAtEnd: cur.tw.length };
}

const KIT = '/home/hatch/workspace/make-fun-submit/rubiks-kit/rubiks-cube-solver-01-run-20261206-kit';
const TP_LEN = { i001: 19, i002: 20, i003: 19, i004: 19, i005: 19, i006: 19, i007: 20, i008: 18, i009: 19, i010: 16 };
const ids = CUBES || Object.keys(TP_LEN);
console.log(`--- Beam K=${K} MAXD=${MAXD} cubes=${ids.join(',')} ---`);
for (const id of ids) {
  const s = readFileSync(`${KIT}/practice/input/${id}/cube.txt`, 'utf8').trim();
  const r = beamSearch(s, MAXD);
  console.log(id, 'tp=' + TP_LEN[id], '-> found=' + (r.found || 'none'), 'verified=' + r.verified, 'ms=' + r.ms, 'expanded=' + r.expanded);
}

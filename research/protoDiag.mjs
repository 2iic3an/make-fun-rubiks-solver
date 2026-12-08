// Diagnostic: measure h_sum overestimation along a KNOWN solution path.
// Generate random cubes with a known scramble (length L), then walk the reverse
// scramble (a valid L-move solution) and report g + h_sum at each step.
// If g + h_sum > L at any step, the sum heuristic would prune that solution.
// Also sanity-check the IDA* dfs on a short (12-move) cube.
import { buildMoveTables, bfs2, bfsEdge, pdbCoords, parseFacelets, cubeToFacelets, applyMove, permEncode, POS_PERM_E, EO_DELTA } from './pdb.mjs';

const t0 = Date.now();
const { TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, PERM5_MOVE, PERM5E_MOVE } = buildMoveTables();
const pdbA = bfs2(6720, 2187, PERM5_MOVE, TWIST_MOVE, 'A');
const pdbC = bfs2(2187, 2048, TWIST_MOVE, FLIP_MOVE, 'C');
const pdbE = bfsEdge(PERM5E_MOVE, 'E');
const pdbSF = bfs2(495, 2048, SLICE_MOVE, FLIP_MOVE, 'SF');
const pdbST = bfs2(495, 2187, SLICE_MOVE, TWIST_MOVE, 'ST');
console.log('tables ready ms:', Date.now() - t0);

const INV = [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15]; // inverse move of m

function hSumOf(facelets) {
  const co = pdbCoords(facelets);
  const hA = pdbA[co.a], hC = pdbC[co.c], hE = pdbE[co.e];
  const h1 = Math.max(pdbSF[co.slice * 2048 + co.flip], pdbST[co.slice * 2187 + co.twist]);
  return { hA, hC, hE, h1, sum: Math.max(hA + hE, hA, hC, hE, h1), max: Math.max(hA, hC, hE, h1) };
}

function randScramble(L) {
  const moves = [];
  let last = -1;
  while (moves.length < L) {
    const m = Math.floor(Math.random() * 18);
    const f = (m / 3) | 0;
    if (last !== -1 && (f === last || f === last - 3)) continue;
    moves.push(m); last = f;
  }
  return moves;
}

function applyMoves(c, moves) {
  for (const m of moves) applyMove(c, m);
}
function solvedCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

console.log('--- h_sum along the reverse-scramble (known L-move solution) ---');
for (let trial = 0; trial < 10; trial++) {
  const L = 17 + (trial % 2); // 17 or 18
  const scr = randScramble(L);
  const c = solvedCube();
  applyMoves(c, scr);
  const sol = scr.map((m) => INV[m]).reverse(); // reverse scramble = solution
  // walk the solution from the scrambled cube, tracking g + h_sum
  let maxExcess = -99, worstG = -1;
  for (let g = 0; g <= L; g++) {
    const f = cubeToFacelets(c);
    const h = hSumOf(f);
    const excess = g + h.sum - L;
    if (excess > maxExcess) { maxExcess = excess; worstG = g; }
    if (g < L) applyMove(c, sol[g]);
  }
  console.log(`trial ${trial} L=${L} maxExcess(g+h_sum-L)=${maxExcess} at g=${worstG} ${maxExcess > 0 ? '=> SUM WOULD PRUNE the known solution' : '=> ok'}`);
}

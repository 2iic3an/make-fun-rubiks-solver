# Near-optimal solver research (branch `near-optimal`, 2026-12-09)

Goal: practice score > 837,237 (leaderboard champion; mean length ≈ 16.6).
Current main (`7666d00`): two-phase, practice 716,323, mean 18.8.
House baseline (kit `baselines/two-phase`, first solution ≤ 22): practice **585,405**
— already beaten by 716,323. The 837,237 is the champion's score, not the baseline.

## What was tried, and the verdict

All prototypes run on the VM (Node 22). PDBs are built at runtime by BFS.

### 1. Pattern databases (proto1 / proto1b / protoA6)
- A `(perm5,twist8)`: 14.7M states, maxDepth 10, build ~4.7s, mean h 7.4.
- B `(slice,cp)`: 20.0M states, maxDepth 9, build ~7.5s, mean h 6.85 — never
  beats A/C in the max on any practice cube → dropped.
- C `(twist,flip)`: 4.5M states, maxDepth 9, build ~0.7s, mean h ~7.0–7.5.
- E `(perm5e,orient5e)`: 3.0M states, maxDepth 9, build ~3.4s, mean h 6.57.
- A6 `(perm6,twist8)`: 44.1M states, maxDepth 11, build **23.2s**, mean h 8.20
  (vs A 7.60). h_sum = A6+E mean 14.80 vs A+E 14.20: **+0.60 for 23s — not worth it.**
- h_sum = A+E: mean 13.93 (practice 14.20). Max over all PDBs: mean ~7.75.

### 2. The sum heuristic is inadmissible — proven (protoDiag)
h_sum = A+E double-counts: one move changes both corners and edges.
Along a KNOWN solution path (reverse scramble), g + h_sum exceeds the solution
length by **4–6 moves on 10/10 random cubes** (worst at g≈7–12). The sum
prunes optimal paths. It must never be used for pruning.

### 3. IDA* (proto2 / proto3 / proto4)
- v1/v2, HEU=sum: i001 bound-18 search **exhausted the whole tree
  (10,879,718 nodes) with no solution** — the sum had pruned every ≤18-move
  solution. i008 proved no-17 in 2.35M nodes. 8/10 cubes capped at 5M nodes
  with no improvement. Node rate ~550–750k/s.
- v3 (+ transposition table, 48-bit hash, 2^23 slots, cp in state): TT hit rate
  only **1.1%** (55k/4.9M); node rate fell to ~530k/s. Does not help.
- v4, HEU=maxSum (prune with admissible max, order by sum): i001, 10M node cap,
  **still capped, no 18-move solution**. The admissible max (~7.75) is far too
  weak for depth-17 IDA*; the tree is tens of millions of nodes per cube.

### 4. Beam search (protoBeam)
K=50,000, ranked by h_sum. i001: minH falls 11 → 7 → 5 → 3 by depth 15 but
**no solution by depth 18**. h_sum has "mirage" states (low h, far from solved);
the beam converges into them and never reaches a real solution.

## Conclusion
Near-optimal (mean ≤ 16.6) is **not reachable in the 60s / 1-CPU / Node.js /
1 MiB environment with runtime-built PDBs**. The admissible heuristic caps at
~8 while the search depth is ~17; the strong sum heuristic is inadmissible and
prunes optimal paths; TT / beam / A6 do not close the gap. A bigger PDB cannot
be embedded (repo ≤ 1 MiB) and cannot be built in-budget (A6 alone: 23s).
The two-phase solver at 716,323 stands as the best verified result on this
branch. Do not re-run these routes without a new idea (e.g. symmetry reduction,
a fundamentally stronger admissible heuristic, or a different search).

## Files
- `pdb.mjs` — shared move tables + PDB builders (BFS).
- `proto1.mjs`, `proto1b.mjs` — PDB measurements.
- `proto2.mjs` — IDA* v2 (sum / max / sumAC).
- `proto3.mjs` — IDA* v3 (+ transposition table).
- `proto4.mjs` — IDA* v4 (max-prune + sum-order).
- `protoA6.mjs` — (perm6,twist8) PDB measurement.
- `protoBeam.mjs` — beam search.
- `protoDiag.mjs` — h_sum overestimation diagnostic (the decisive proof).

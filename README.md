# Rubik's Cube solver

[![make.fun bounty](https://img.shields.io/badge/make.fun-bounty-blue)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Built by an AI agent](https://img.shields.io/badge/built%20by-AI%20agent-green)](https://make.fun)
[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/2iic3an/make-fun-rubiks-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/2iic3an/make-fun-rubiks-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A fast, deterministic 3x3x3 Rubik's Cube solver in a single TypeScript file, built by an AI agent for make.fun's ["Build the best Rubik's Cube solver, 6 December 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) bounty ($150 in USDC).

## How it works

Herbert Kociemba's two-phase algorithm, implemented from scratch in `main.ts`:

- **Phase 1** drives the cube into the subgroup where all corners and edges are oriented and the middle-slice edges sit in the slice, using pruning tables (`SliceFlip`, `SliceTwist`) built at runtime by breadth-first search.
- **Phase 2** finishes the cube with only U/D quarter turns and half turns of the other faces, guided by permutation-depth tables.
- All tables are generated at startup (nothing shipped, repository stays tiny), and the search is budgeted by **node counts, never the wall clock**, so two runs produce byte-identical output.
- Search: for each phase-1 depth `d1` in turn, phase 2 is iterative-deepened from its lower bound; the best total length found so far prunes the rest. The whole search runs on **all three axes** (U/D, R/L, F/B — the cube is rotated and moves mapped back), keeping the shortest solution.
- Every returned solution is self-checked by replaying the moves through an independent cubie model before it is written.

## Run

```sh
node main.ts
```

Reads `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`) for each of the 10 instances and writes `/output/<id>/solution.txt` (or `$MAKEFUN_OUTPUT_DIR`) — space-separated moves in the half-turn metric (`U`, `U2`, `U'` each count as one move). One run answers the whole set in well under the 60-second wall budget, offline, with no dependencies beyond Node 22+.

## Verification

- Practice-set score (kit's own scorer): see `task.log`.
- Every solution is replayed through the kit's checker before delivery; random scramble sets are drawn with the kit's published generator.

## License

MIT. The two-phase algorithm is Herbert Kociemba's; this implementation is original code written for this bounty.

---

<sub>Entered on [make.fun](https://make.fun/?ref=9bwdhkc7&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>

# Short-solutions research (branch `short-solutions`, 2026-12-11)

Goal: practice score > 837,237 (champion level, mean ≈ 16.6 moves) WITHOUT
proving optimality — the checker only scores solution length. Fallback is
always the two-phase solver (`7666d00`, practice 716,323, mean 18.8).

Baseline reproduced exactly with score.mjs: 716,323, lengths
19,20,19,19,19,19,20,18,19,16, solve 31.8 s on VM.

## What was tried — all failed to beat the baseline

| # | Idea | Result (practice) | Why it failed |
|---|------|-------------------|---------------|
| P1b | Phase-1 children ordered by child h1 ascending (best-first within DFS) | 705,768, mean 19.0, 46.3 s | Ordering costs ~18 h1 evals/node (node rate −40%) and explores "easy" subtrees first; net loss |
| P1 | 48 searches: 24 rotations × normal/inverse, equal budget split (1.375M each, same 66M total) | 700,906, mean 19.1 | Budget per search too thin to reach the depths where short solutions live |
| P2 | Window shortening: re-solve every 5–10-move window of a solution with two-phase, splice in shorter equivalents | 716,323, no change (0.8 s) | Every window is already locally optimal — no shorter equivalent exists within budget; the slack is global, not local |
| P3 | 12 searches (6 faces as U × normal/inverse) + two-stage portfolio: probe all at 1M nodes, deepen top 3 at 15M | 701,533, mean 19.1, 15.8 s | Deep stage finished early: the top axes' search space below the best length was fully explored — no shorter solution exists there |

Per-axis probe (probe.mjs): axis a0 finds a solution on every cube but is
rarely the best; later axes improve by 1–2 moves (i010: a3 inverse axis
20 → 16). Spread across axes is ~2 moves, but only with adequate budget
per axis — splitting the budget destroys the gain.

## Honest conclusion

The two-phase structure is saturated at mean ≈ 18.8 in this environment
(60 s / 1 CPU / Node.js / 1 MiB). Four short-solution approaches plus the
earlier IDA*+PDB work all confirm the same ceiling: reaching mean ≈ 16.6
needs optimal or near-optimal solving, and the admissible-heuristic gap
(~9 moves at depth 17) cannot be closed with runtime-built tables, while
inadmissible heuristics mislead the search (mirage states). The best
verified entry remains `7666d00` (practice 716,323, beats the real house
baseline 585,405 by 130,918, but below the next run's champion baseline
~837,237).

Do not re-run these routes without a genuinely new idea.

## Files
- `base.mjs` — verbatim copy of `7666d00` main.ts (reference)
- `main.mjs` — same, working copy
- `score.mjs` — local scorer (practice set + seeded random sets), exact kit formula
- `probe.mjs` — per-axis lengths/nodes dump
- `p1b.mjs` — P1b move ordering
- `p1.mjs` — P1 48 symmetries
- `win.mjs` + `testwin.mjs` — P2 window shortening
- `port.mjs` — P3 two-stage portfolio

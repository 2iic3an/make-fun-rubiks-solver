// Per-axis probe: for each practice cube, run solveCube and dump passLog
// (axis, nodes used, length found) to see the spread across the 6 searches.
import { readFileSync } from 'node:fs';
import { initTables, solveCube, passLog } from './main.mjs';

const KIT = '/home/hatch/workspace/make-fun-submit/rubiks-kit/rubiks-cube-solver-01-run-20261206-kit';
const manifest = JSON.parse(readFileSync(KIT + '/practice/reference/manifest.json', 'utf8'));

initTables();
for (const inst of manifest.instances) {
  const facelets = readFileSync(`${KIT}/practice/input/${inst.id}/cube.txt`, 'utf8').trim();
  passLog.length = 0;
  const sol = solveCube(facelets);
  const len = sol ? sol.trim().split(/\s+/).length : null;
  const perAxis = passLog.map((p) => `a${p.axis}:${p.found}(${Math.round(p.nodesUsed / 1e6)}M)`).join(' ');
  console.log(`${inst.id} par=${inst.key.par} best=${len} | ${perAxis}`);
}

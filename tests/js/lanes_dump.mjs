// Calcule avec web/js/lanes.js les lignes vers l'avant de chaque scène (test de parité côté Python).
// Usage : node tests/js/lanes_dump.mjs web/data/candidates.json
import { readFileSync } from 'node:fs';
import { PARAMS, evaluatePosition, prepare } from '../../web/js/lanes.js';

const doc = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const scenes = {};
for (const scene of doc.scenes) {
  const sit = prepare(scene);
  const ev = evaluatePosition(sit.real, sit);
  scenes[scene.id] = { forwardOpen: ev.forwardOpen, forwardTotal: ev.forwardTotal };
}
process.stdout.write(JSON.stringify({ params: PARAMS, scenes }));

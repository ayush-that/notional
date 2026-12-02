// Prints what a mission's layout generates: hedges, trees, buildings, heights. Run: node --experimental-strip-types scripts/layout-stats.mts [missionIndex]
import { Layout } from '../src/world/layout.ts';
import { MISSIONS } from '../src/sim/missions.ts';

const which = process.argv[2] ? Number(process.argv[2]) : -1;
MISSIONS.forEach((m, i) => {
  if (which >= 0 && i !== which) return;
  const t0 = performance.now();
  const L = new Layout(m.layout).build();
  const ms = Math.round(performance.now() - t0);
  const hedgeLen = L.hedges.reduce((s, h) => s + h.length, 0);
  const roadLen = L.roads.reduce((s, r) => s + r.length, 0);
  // Field size: cells per km2 inside the play area.
  const cells = new Set<number>();
  for (let z = -160; z < 160; z += 4) for (let x = -160; x < 160; x += 4) { const id = L.fieldId[L.index(x, z)]; if (id >= 0) cells.add(id); }
  let blocked = 0;
  for (let i = 0; i < L.blocked.length; i++) blocked += L.blocked[i];
  console.log(`${i + 1} ${m.id}: ${ms} ms, fields ${L.fields.length} (${cells.size} in play area), hedges ${L.hedges.length} (${Math.round(hedgeLen)} m), roads ${L.roads.length} (${Math.round(roadLen)} m), trees ${L.trees.length}, buildings ${L.buildings.length}, rails ${L.rails.length}, blocked ${(100 * blocked / L.blocked.length).toFixed(1)}%, heights ${L.minY.toFixed(1)}..${L.maxY.toFixed(1)}`);
});

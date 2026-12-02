// Runs the headless simulation check (scripts/sim-test.ts). The sources are bundled first, because Node
// cannot load the game's TypeScript directly.
//   node scripts/sim-test.mjs [missionIndex] [--verbose]
import { rolldown } from 'rolldown';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await rolldown({
  input: path.join(root, 'scripts/sim-test.ts'),
  platform: 'node',
  external: (id) => id === 'three' || id.startsWith('three/'),
});
const { output } = await bundle.generate({ format: 'esm' });
// Kept inside the project so that `three` still resolves from the bundle.
const dir = path.join(root, 'node_modules/.cache');
mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'notional-sim-test.mjs');
writeFileSync(file, output[0].code);
await bundle.close();
process.argv = [process.argv[0], file, ...process.argv.slice(2)];
await import(pathToFileURL(file).href);

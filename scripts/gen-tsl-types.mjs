// Regenerates src/types/three.d.ts from the installed three.js build, after a three.js upgrade.
//   node scripts/gen-tsl-types.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'node_modules/three/build/three.tsl.js'), 'utf8');
const names = new Set();
for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
  for (const part of m[1].split(',')) {
    const n = part.trim().split(/\s+as\s+/).pop().trim();
    if (n) names.add(n);
  }
}
const body = [...names].sort().map((n) => `  export const ${n}: any;`).join('\n');
const header = `// @types/three does not map the \`three/webgpu\` and \`three/tsl\` entry points, so point them at the
// declaration files that ship for the same source modules.
declare module 'three/webgpu' {
  export * from 'three/src/Three.WebGPU.js';
}

// The published node types are unusable in application code: a \`uniform()\` is not assignable to \`Node<'vec4'>\`,
// swizzles on a \`VarNode\` collapse to \`never\`, and so on. Shader code here is therefore typed loosely, the
// way the three.js examples are; the rest of the game keeps full types. Generated from three's TSL exports
// (scripts/gen-tsl-types.mjs), so every name resolves.
declare module 'three/tsl' {
${body}
}
`;
fs.writeFileSync(path.join(root, 'src/types/three.d.ts'), header);
console.log(`wrote src/types/three.d.ts with ${names.size} names`);

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import nodeResolve from '@rollup/plugin-node-resolve';
import { rollup } from 'rollup';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const threeRoot = path.join(repo, 'node_modules/three');

// @pmndrs/upscaler pulls three 0.187. The path tracer in this repo is 0.0.27
// on three 0.185, and mixing them overflows the WebGPU compute update.
const forceRepoThree = {
  name: 'force-repo-three',
  resolveId(source) {
    if (source === 'three') {
      return path.join(threeRoot, 'build/three.module.js');
    }
    if (source === 'three/webgpu') {
      return path.join(threeRoot, 'build/three.webgpu.js');
    }
    if (source === 'three/tsl') {
      return path.join(threeRoot, 'build/three.tsl.js');
    }
    if (source.startsWith('three/addons/')) {
      return path.join(threeRoot, 'examples/jsm', source.slice('three/addons/'.length));
    }
    if (source.startsWith('three/examples/')) {
      return path.join(threeRoot, source.slice('three/'.length));
    }
    return null;
  },
};

const bundle = await rollup({
  input: path.join(here, 'index.js'),
  plugins: [
    forceRepoThree,
    nodeResolve({
      browser: true,
      exportConditions: ['browser', 'import', 'module', 'default'],
      modulePaths: [
        path.join(here, 'node_modules'),
        path.join(repo, 'packages/model-viewer/node_modules'),
        path.join(repo, 'node_modules'),
      ],
    }),
  ],
});

await bundle.write({
  file: path.join(here, 'bundle.js'),
  format: 'es',
  inlineDynamicImports: true,
});
await bundle.close();

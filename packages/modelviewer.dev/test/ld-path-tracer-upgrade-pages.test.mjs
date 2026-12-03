import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const settingsHtml = await readFile(
    resolve(root, 'examples/ld_path_tracer_settings/index.html'), 'utf8');
const upstreamHtml = await readFile(
    resolve(root, 'examples/ld_path_tracer_upstream/index.html'), 'utf8');
const upstreamPage = await readFile(
    resolve(root, 'examples/ld_path_tracer_upstream/page.js'), 'utf8');
const models = await readFile(
    resolve(root, 'examples/ld_path_tracer_upstream/models.js'), 'utf8');
const examples = JSON.parse(await readFile(
    resolve(root, 'data/examples.json'), 'utf8'));

const settingsAttributes = [
  'src',
  'environment-image',
  'skybox-image',
  'path-tracer',
  'path-tracer-samples',
  'path-tracer-samples-threshold',
  'path-tracer-bounces',
  'path-tracer-render-scale',
  'path-tracer-pixel-ratio',
  'path-tracer-tiles',
  'path-tracer-depth-of-field',
  'path-tracer-focal-length',
  'path-tracer-f-stop',
  'path-tracer-focus-distance',
  'path-tracer-aperture-blades',
  'path-tracer-aperture-rotation',
  'path-tracer-anamorphic-ratio',
  'path-tracer-denoise',
  'exposure',
  'tone-mapping',
  'environment-intensity',
  'shadow-intensity',
  'shadow-softness',
  'shadow-mode',
  'field-of-view',
  'camera-orbit',
];

for (const attribute of settingsAttributes) {
  assert.match(
      settingsHtml,
      new RegExp(attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `settings page should mention ${attribute}`);
}

assert.match(settingsHtml, /overflow:\s*hidden/);
assert.match(settingsHtml, /position:\s*fixed/);
assert.match(settingsHtml, /textContent = 'Load'/);
assert.match(settingsHtml, /event\.key === 'Enter'/);
assert.match(settingsHtml, /URLSearchParams/);
assert.match(settingsHtml, /resetPathTracer/);
assert.match(settingsHtml, /pathTracerRenderedSamples/);
assert.match(settingsHtml, /setPathTracerOptions/);
assert.match(settingsHtml, /Start trace/);
assert.match(settingsHtml, /Stop trace/);
assert.match(settingsHtml, /Reset trace/);
assert.match(settingsHtml, /<aside class="settings-bar"/);
assert.ok(
    settingsHtml.indexOf('<model-viewer') < settingsHtml.indexOf('<aside'),
    'model-viewer should come before the right-hand sidebar');

const settingsEntry = examples.find(
    (entry) => entry.htmlName === 'ld_path_tracer_settings');
const upstreamEntry = examples.find(
    (entry) => entry.htmlName === 'ld_path_tracer_upstream');
assert.ok(settingsEntry, 'examples.json should list the settings page');
assert.ok(upstreamEntry, 'examples.json should list the upstream page');

const upstreamControls = [
  'enable',
  'pause',
  'maxBounces',
  'renderScale',
  'frameBudget',
  'maxSamples',
  'multipleImportanceSampling',
  'randomStrategy',
  'cameraProjection',
  'denoise',
  'upscale',
  'sharpness',
  'bokehSize',
  'focusDistance',
  'environment',
  'stage',
  'background',
  'lighting',
];
for (const name of upstreamControls) {
  assert.match(upstreamPage, new RegExp(`\\b${name}\\b`), name);
}

for (const reason of [
  'WebGPUPathTracer',
  'OIDN',
  'Orthographic',
  'Rect area light',
  'shadow catcher',
  'unit sphere',
]) {
  const haystack = `${upstreamPage}\n${upstreamHtml}`;
  assert.ok(haystack.includes(reason), `missing note: ${reason}`);
}

assert.match(upstreamHtml, /gkjohnson\.github\.io\/three-gpu-pathtracer/);
assert.match(upstreamHtml, /--frame-size:\s*640px/);
assert.match(upstreamHtml, /id="vendor"/);
assert.match(upstreamHtml, /allow="webgpu"/);
assert.match(upstreamPage, /FRAME_MIN = 500/);
assert.match(upstreamPage, /FRAME_MAX = 1000/);
assert.match(upstreamPage, /FRAME_DEFAULT = 640/);
assert.match(upstreamPage, /vendorFrame\.src = next/);
assert.match(upstreamPage, /sidebar'\) === '0'/);
assert.match(upstreamHtml, /html\.embed #controls/);
assert.match(upstreamHtml, /id="vendor-pane"/);

const compareHtml = await readFile(
    resolve(root, 'examples/ld_path_tracer_compare/index.html'), 'utf8');
assert.match(compareHtml, /ld_path_tracer_upstream\/index\.html/);
assert.match(compareHtml, /ld_path_tracer_vendor\/index\.html/);
assert.match(compareHtml, /sidebar', '0'/);
assert.match(compareHtml, /allow="webgpu"/);
assert.match(compareHtml, /border:\s*1px solid #111/);
assert.match(compareHtml, /class="label">Path tracer/);
assert.match(compareHtml, /id="trace-intensity"/);
assert.match(compareHtml, /id="trace-exposure"/);
assert.match(compareHtml, /id="vendor-source"/);
assert.match(compareHtml, /value="reference"/);
assert.match(compareHtml, /value="vendor">Vendor/);
assert.match(compareHtml, /puzzle-reference\.png/);
assert.match(compareHtml, /id="trace-resolution"/);
assert.match(compareHtml, /94 seconds/);
assert.match(compareHtml, /Fit screen/);
assert.match(compareHtml, /id="ours-timing"/);
assert.match(compareHtml, /id="intensity"/);
assert.match(compareHtml, /id="exposure"/);
assert.match(compareHtml, /id="vendor-timing"/);
const compareEntry = examples.find(
    (entry) => entry.htmlName === 'ld_path_tracer_compare');
assert.ok(compareEntry, 'examples.json should list the side-by-side page');
assert.match(`${upstreamPage}\n${upstreamHtml}`, /tone-mapping/);
assert.match(models, /NASA JPL M2020 Rover/);
assert.match(models, /"name": "Puzzle"/);
assert.match(models, /ld_path_tracer_assets\/puzzle\.glb/);
assert.match(models, /Montana Angle 1f/);
assert.match(models, /Perseverance\.glb/);
assert.match(models, /\.dae/);
assert.match(models, /\.mpd/);
assert.doesNotMatch(models, /postProcess\s*\(/);
assert.equal(
    (models.match(/"url":/g) || []).length,
    48,
    'upstream model list should keep the demo models plus the local puzzle');
assert.match(models, /montana-angle-1f-lights\.json/);
assert.match(upstreamPage, /setPathTracerLightRig/);
const lightRig = JSON.parse(await readFile(
    resolve(root, 'examples/ld_path_tracer_assets/montana-angle-1f-lights.json'),
    'utf8'));
assert.equal(lightRig.environmentIntensity, 0);
assert.ok(Math.abs(lightRig.exposure - 0.6) < 1e-5);
assert.equal(lightRig.toneMapping, 'filmic-high-contrast');
assert.equal(lightRig.worldStrength, 0);
assert.equal(lightRig.lights.length, 3);
assert.ok(lightRig.lights.every((light) => Math.abs(light.spread - Math.PI) < 1e-3));
assert.equal(lightRig.surfaces.length, 1);
assert.equal(lightRig.surfaces[0].name, 'Backdrop-Light');
assert.deepEqual(lightRig.surfaces[0].color, [1, 1, 1]);
assert.equal(lightRig.surfaces[0].roughness, 1);
assert.equal(lightRig.surfaces[0].metalness, 0);
assert.ok(lightRig.surfaces[0].positions.length >= 12);
assert.ok(lightRig.surfaces[0].indices.length >= 6);

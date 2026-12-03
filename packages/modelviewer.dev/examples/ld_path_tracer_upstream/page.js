import {GUI} from 'https://cdn.jsdelivr.net/npm/lil-gui@0.20.0/dist/lil-gui.esm.min.js';

import {MODELS} from './models.js';

const PUBLISHED_UPSTREAM = 'https://gkjohnson.github.io/three-gpu-pathtracer/index.html';
const DEFAULT_ENV_NAME = 'Aristea Wreck Puresky';
const NO_ENVIRONMENT = 'none';
const FRAME_MIN = 500;
const FRAME_MAX = 1000;
const FRAME_DEFAULT = 640;

// Same HDR URLs as three-gpu-pathtracer v0.0.27 example/index.js.
const ENV_MAPS = {
  'none': NO_ENVIRONMENT,
  'Royal Esplanade': 'https://raw.githubusercontent.com/mrdoob/three.js/r150/examples/textures/equirectangular/royal_esplanade_1k.hdr',
  'Moonless Golf': 'https://raw.githubusercontent.com/mrdoob/three.js/r150/examples/textures/equirectangular/moonless_golf_1k.hdr',
  'Overpass': 'https://raw.githubusercontent.com/mrdoob/three.js/r150/examples/textures/equirectangular/pedestrian_overpass_1k.hdr',
  'Venice Sunset': 'https://raw.githubusercontent.com/mrdoob/three.js/r150/examples/textures/equirectangular/venice_sunset_1k.hdr',
  'Small Studio': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/studio_small_05_1k.hdr',
  'Pfalzer Forest': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/phalzer_forest_01_1k.hdr',
  'Leadenhall Market': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/leadenhall_market_1k.hdr',
  'Kloppenheim': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/kloppenheim_05_1k.hdr',
  'Hilly Terrain': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/hilly_terrain_01_1k.hdr',
  'Circus Arena': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/circus_arena_1k.hdr',
  'Chinese Garden': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/chinese_garden_1k.hdr',
  'Autoshop': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/autoshop_01_1k.hdr',
  'Measuring Lab': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/vintage_measuring_lab_2k.hdr',
  'Whale Skeleton': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/whale_skeleton_2k.hdr',
  'Hall of Mammals': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/hall_of_mammals_2k.hdr',
  'Drachenfels Cellar': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/drachenfels_cellar_2k.hdr',
  'Adams Place Bridge': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/adams_place_bridge_2k.hdr',
  'Sepulchral Chapel Rotunda': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/sepulchral_chapel_rotunda_2k.hdr',
  'Peppermint Powerplant': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/peppermint_powerplant_2k.hdr',
  'Noon Grass': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/noon_grass_2k.hdr',
  'Narrow Moonlit Road': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/narrow_moonlit_road_2k.hdr',
  'St Peters Square Night': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/st_peters_square_night_2k.hdr',
  'Brown Photostudio 01': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/brown_photostudio_01_2k.hdr',
  'Rainforest Trail': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/rainforest_trail_2k.hdr',
  'Brown Photostudio 07': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/brown_photostudio_07_2k.hdr',
  'Brown Photostudio 06': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/brown_photostudio_06_2k.hdr',
  'Dancing Hall': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/dancing_hall_2k.hdr',
  'Aristea Wreck Puresky': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/aristea_wreck_puresky_2k.hdr',
  'Montana Angle 1f': '../ld_path_tracer_assets/montana-angle-1f-scene.hdr',
  'Modern Buildings 2': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/modern_buildings_2_2k.hdr',
  'Thatch Chapel': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/thatch_chapel_2k.hdr',
  'Vestibule': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/vestibule_2k.hdr',
  'Blocky Photo Studio': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/blocky_photo_studio_1k.hdr',
  'Christmas Photo Studio 07': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/christmas_photo_studio_07_2k.hdr',
  'Aerodynamics Workshop': 'https://raw.githubusercontent.com/gkjohnson/3d-demo-data/master/hdri/aerodynamics_workshop_1k.hdr',
};

const LIGHT_RIGS = [
  'none',
  'three point',
  'softbox',
  'overhead',
  'side strips',
  'light box',
  'overhead strips',
];

// WebGPUPathTracer only. Denoise uses OIDN once path-tracer-samples is reached.
const UNSUPPORTED = {
  cameraProjection: 'model-viewer cameras are perspective. Orthographic is not a camera-orbit mode.',
  lighting: 'Rect area light presets are not exposed. Template lamps load through setPathTracerLightRig.',
};

const randomName = (value) => value === 'Sobol' ? 'sobol' : value === 'PCG' ? 'pcg' : 'blue-dither';

const viewer = document.querySelector('#viewer');
const statusNode = document.querySelector('#status');
const upstreamLink = document.querySelector('#upstream-link');
const vendorFrame = document.querySelector('#vendor');
const oursCaption = document.querySelector('#ours-caption');
const vendorCaption = document.querySelector('#vendor-caption');
const controls = document.querySelector('#controls');

const pageQuery = new URLSearchParams(location.search);
// sidebar=0 is the embed used by the side-by-side page: no notes, no gui,
// and no nested vendor frame.
const hideSidebar = pageQuery.get('sidebar') === '0';
if (hideSidebar) {
  document.documentElement.classList.add('embed');
}

const frameSize = (() => {
  const requested = Number(pageQuery.get('size'));
  if (!Number.isFinite(requested) || requested === 0) {
    return FRAME_DEFAULT;
  }
  // Presets stay 500–1000. Fit-screen on the side-by-side page can ask outside that.
  const min = Math.min(FRAME_MIN, 200);
  const max = Math.max(FRAME_MAX, 4096);
  return Math.round(Math.min(max, Math.max(min, requested)));
})();

document.documentElement.style.setProperty('--frame-size', `${frameSize}px`);
vendorFrame.width = String(frameSize);
vendorFrame.height = String(frameSize);

const params = {
  model: MODELS[0].name,
  enable: true,
  pause: false,
  maxBounces: 15,
  // The comparison frames are square, so keep the full buffer. The vendor
  // demo only drops renderScale when the window itself is a tall phone.
  renderScale: 1,
  frameBudget: 250000,
  maxSamples: 16,
  multipleImportanceSampling: true,
  randomStrategy: 'Blue Dither',
  cameraProjection: 'Perspective',
  denoise: true,
  upscale: true,
  sharpness: 1,
  bokehSize: 0,
  focusDistance: 1,
  envMap: ENV_MAPS[DEFAULT_ENV_NAME],
  stage: 'none',
  background: 'white',
  lighting: 'none',
};

let gui;
let currentModel = MODELS[0];
let lightGeneration = 0;

const modelByName = (name) => MODELS.find((model) => model.name === name);

const supportedFormat = (model) => model.format === 'glb' || model.format === 'gltf';

const envUrl = (value) => {
  if (value == null || value === '') {
    return ENV_MAPS[DEFAULT_ENV_NAME];
  }
  if (value === NO_ENVIRONMENT) {
    return '';
  }
  if (ENV_MAPS[value]) {
    return ENV_MAPS[value] === NO_ENVIRONMENT ? '' : ENV_MAPS[value];
  }
  if (/^https?:\/\//.test(value) || value.startsWith('/') || value.startsWith('.')) {
    return value;
  }
  return ENV_MAPS[DEFAULT_ENV_NAME];
};

const singleAxisOrientation = (rotation) => {
  if (rotation == null) {
    return '0deg 0deg 0deg';
  }
  const [x, y, z] = rotation;
  const axes = [x, y, z].filter((value) => Math.abs(value) > 1e-6).length;
  if (axes > 1) {
    return null;
  }
  return `${z}rad ${x}rad ${y}rad`;
};

const setStatus = (text) => {
  statusNode.textContent = text;
};

const notesFor = (model) => {
  const notes = [];
  if (!supportedFormat(model)) {
    notes.push(`model-viewer cannot load .${model.format}. The upstream demo can.`);
  }
  if (model.postProcess) {
    notes.push('Upstream edits materials or replaces emissive quads with area lights after load. This page loads the file as published.');
  }
  if (model.stage === 'pedestal' || model.stage === 'backdrop') {
    notes.push('Pedestal and backdrop meshes are not in model-viewer.');
  }
  if (model.rotation && singleAxisOrientation(model.rotation) == null) {
    notes.push('This model uses a multi-axis Euler. model-viewer orientation is YXZ, so it is left unrotated.');
  }
  if (!params.envMap || params.envMap === NO_ENVIRONMENT) {
    notes.push('With no environment URL, model-viewer applies neutral lighting instead of a black environment.');
  }
  return notes;
};

const applyBackground = () => {
  document.body.classList.toggle('checkerboard', params.background === 'transparent');
  document.body.classList.toggle('light-background', params.background === 'white');
  document.body.classList.toggle('dark-background', params.background === 'black');
};

const applyStage = () => {
  if (params.stage === 'floor') {
    viewer.setAttribute('shadow-mode', 'path-tracer');
    viewer.setAttribute('shadow-intensity', '1');
    return;
  }
  viewer.setAttribute('shadow-mode', 'none');
  viewer.setAttribute('shadow-intensity', '0');
};

const applyEnvironment = () => {
  const url = envUrl(params.envMap);
  if (url) {
    viewer.setAttribute('environment-image', url);
  } else {
    viewer.removeAttribute('environment-image');
  }
};

const applyDepthOfField = () => {
  if (params.bokehSize <= 0) {
    viewer.removeAttribute('path-tracer-depth-of-field');
    return;
  }
  const focal = Number(viewer.getAttribute('path-tracer-focal-length') || 50);
  viewer.setAttribute('path-tracer-depth-of-field', '');
  viewer.setAttribute('path-tracer-f-stop', String(Math.max(0.1, focal / params.bokehSize)));
  viewer.setAttribute('path-tracer-focus-distance', String(params.focusDistance));
};

const applyTracer = () => {
  if (params.enable && !realtimeCompare) {
    viewer.setAttribute('path-tracer', '');
  } else {
    viewer.removeAttribute('path-tracer');
  }
  viewer.setAttribute('path-tracer-bounces', String(params.maxBounces));
  viewer.setAttribute('path-tracer-render-scale', String(params.renderScale));
  const requestedPixelRatio = Number(pageQuery.get('pixelRatio'));
  if (Number.isFinite(requestedPixelRatio) && requestedPixelRatio > 0) {
    viewer.setAttribute(
        'path-tracer-pixel-ratio', String(Math.min(8, requestedPixelRatio)));
  }
  viewer.setAttribute('path-tracer-samples', String(Math.max(1, params.maxSamples)));
  viewer.setAttribute('path-tracer-random', randomName(params.randomStrategy));
  if (params.upscale) {
    viewer.setAttribute('path-tracer-upscale', '');
  } else {
    viewer.removeAttribute('path-tracer-upscale');
  }
  viewer.setAttribute('path-tracer-sharpness', String(params.sharpness));
  applyDepthOfField();
};

const refreshGui = () => {
  if (gui == null) {
    return;
  }
  const visit = (folder) => {
    for (const controller of folder.controllers) {
      controller.updateDisplay();
    }
    for (const child of folder.folders) {
      visit(child);
    }
  };
  visit(gui);
};

// Studio 2. The orbit looks down the camera's forward axis at fov 20.
const STUDIO_ORBIT = '-0.011022842rad 1.402062701rad 3.225m';
const STUDIO_TARGET = '-0.001703089m 0.240015203m 0.100077625m';

const applyCamera = (model) => {
  if (model.studioCamera) {
    viewer.setAttribute('field-of-view', '20deg');
    viewer.setAttribute('camera-orbit', STUDIO_ORBIT);
    viewer.setAttribute('camera-target', STUDIO_TARGET);
  } else {
    viewer.setAttribute('field-of-view', '45deg');
    viewer.setAttribute('camera-orbit', '-45deg 76deg auto');
    viewer.setAttribute('camera-target', 'auto');
  }
  if (typeof viewer.jumpCameraToGoal === 'function') {
    viewer.jumpCameraToGoal();
  }
};

let lightsReadyGeneration = -1;

// Model load sets every light's visible flag from the lights attribute, which
// is off. The studio rig is not one of those model lights. If it was attached
// before that pass, the tracer (environment intensity 0) draws a black model.
const revealPathTracerRig = () => {
  const sceneSymbol = Object.getOwnPropertySymbols(viewer).find(
      (symbol) => String(symbol) === 'Symbol(scene)');
  const scene = sceneSymbol != null ? viewer[sceneSymbol] : null;
  scene?.traverse((object) => {
    if (object.isLight === true &&
        object.parent?.name === 'path-tracer-light-rig') {
      object.visible = true;
    }
  });
};

const releaseInitialTrace = (generation) => {
  if (generation !== lightGeneration || lightsReadyGeneration !== generation) {
    return;
  }
  // `loaded` flips when the model is in the scene, before the deferred load
  // event. Sampling before that, or before the rig is attached, traces once
  // and then starts over. Revealing the rig here is after that load pass.
  if (!viewer.loaded || params.pause) {
    return;
  }
  revealPathTracerRig();
  viewer.removeAttribute('path-tracer-paused');
};

const applyStudioLights = async (model, generation) => {
  try {
    if (typeof viewer.setPathTracerLightRig !== 'function') {
      return;
    }
    if (model?.lights == null) {
      viewer.setPathTracerLightRig(null);
      return;
    }
    const response = await fetch(model.lights);
    if (generation !== lightGeneration) {
      return;
    }
    if (!response.ok) {
      viewer.setPathTracerLightRig(null);
      return;
    }
    const rig = await response.json();
    if (generation !== lightGeneration) {
      return;
    }
    viewer.setPathTracerLightRig(rig);
    lightsApplied = true;
    cacheAfter = performance.now();
    drawLightOverlay();
  } finally {
    if (generation === lightGeneration) {
      lightsReadyGeneration = generation;
      releaseInitialTrace(generation);
    }
  }
};

const showLightOverlay = pageQuery.has('overlay');
// Realtime comparison lights from the scene HDR. The rect rig still loads so
// the path tracer keeps its own intensity and exposure when it is turned on.
const realtimeCompare = pageQuery.get('realtime') === '1';

const lightOverlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
lightOverlay.setAttribute('aria-hidden', 'true');
lightOverlay.style.position = 'absolute';
lightOverlay.style.pointerEvents = 'none';
lightOverlay.style.overflow = 'visible';
viewer.parentElement.style.position = 'relative';
if (showLightOverlay) {
  viewer.parentElement.appendChild(lightOverlay);
}

const viewerScene = () => {
  const symbol = Object.getOwnPropertySymbols(viewer).find(
      (item) => String(item) === 'Symbol(scene)');
  return symbol ? viewer[symbol] : null;
};

const drawLightOverlay = () => {
  if (!showLightOverlay) {
    return;
  }
  const scene = viewerScene();
  const camera = scene?.getCamera?.();
  const rect = viewer.getBoundingClientRect();
  const parent = viewer.parentElement.getBoundingClientRect();
  lightOverlay.style.left = `${rect.left - parent.left}px`;
  lightOverlay.style.top = `${rect.top - parent.top}px`;
  lightOverlay.style.width = `${rect.width}px`;
  lightOverlay.style.height = `${rect.height}px`;
  lightOverlay.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
  lightOverlay.replaceChildren();
  if (scene == null || camera == null || rect.width < 1) {
    return;
  }
  camera.updateMatrixWorld();
  const colors = ['#e6b800', '#1aa6a6', '#d12c6f'];
  let index = 0;
  scene.traverse((object) => {
    if (object.isRectAreaLight !== true) {
      return;
    }
    const color = colors[index % colors.length];
    const labelY = 16 + index * 16;
    index += 1;
    const project = (sx, sy) => {
      const point = object.position.clone();
      point.set(sx * object.width * 0.5, sy * object.height * 0.5, 0);
      object.localToWorld(point);
      const world = point.clone();
      point.project(camera);
      return {world, ndc: point};
    };
    const center = project(0, 0);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(
        ([sx, sy]) => project(sx, sy));
    const inFront = (item) => item.ndc.z > 0 && item.ndc.z < 1;
    const toScreen = (ndc) => [
      (ndc.x * 0.5 + 0.5) * rect.width,
      (-ndc.y * 0.5 + 0.5) * rect.height,
    ];
    const inside = corners.filter(
        (item) => inFront(item) && Math.abs(item.ndc.x) <= 1 &&
            Math.abs(item.ndc.y) <= 1);
    if (inside.length >= 2) {
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      poly.setAttribute(
          'points',
          corners.filter(inFront).map((item) => toScreen(item.ndc).join(',')).join(' '));
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke', color);
      poly.setAttribute('stroke-width', '2');
      lightOverlay.appendChild(poly);
    }
    if (inFront(center) && Math.abs(center.ndc.x) <= 1.2 &&
        Math.abs(center.ndc.y) <= 1.2) {
      const [cx, cy] = toScreen(center.ndc);
      const mark = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      mark.setAttribute('d', `M ${cx - 8} ${cy} H ${cx + 8} M ${cx} ${cy - 8} V ${cy + 8}`);
      mark.setAttribute('stroke', color);
      mark.setAttribute('stroke-width', '2');
      lightOverlay.appendChild(mark);
    }
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    const where = inside.length === 4 ? 'in frame' :
        inside.length > 0 ? 'crosses frame' : 'outside frame';
    label.textContent =
        `${object.name} ${object.width.toFixed(2)}×${object.height.toFixed(2)} ${where}`;
    label.setAttribute('x', '8');
    label.setAttribute('y', String(labelY));
    label.setAttribute('fill', color);
    label.setAttribute('font-size', '12');
    label.setAttribute('font-family', 'ui-sans-serif, system-ui, sans-serif');
    lightOverlay.appendChild(label);
  });
};

const CACHE_DB = 'ld-path-tracer-upstream';
let cacheSaveStarted = false;
let lightsApplied = false;
let cacheAfter = 0;

const openCacheDb = () => new Promise((resolve, reject) => {
  const request = indexedDB.open(CACHE_DB, 1);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains('files')) {
      request.result.createObjectStore('files');
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const cacheKey = (model = currentModel) =>
  `${model?.url || viewer.getAttribute('src') || ''}|${model?.lights || ''}`;

const writeStoredCache = async (key, blob) => {
  const db = await openCacheDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

// The viewer records the cache after the first settled trace. This page only
// persists that blob. It does not turn the flags on or off.
const savePathTracerCache = async () => {
  const blob = await viewer.exportPathTracerCache();
  const key = cacheKey();
  await writeStoredCache(key, blob);
  window.__pathTraceCache = {
    restored: false,
    saved: true,
    deferred: true,
    key,
    bytes: blob.size,
  };
};

const maybeSaveCache = () => {
  if (!lightsApplied || cacheSaveStarted || window.__pathTraceTiming?.settled !== true) {
    return;
  }
  const status = viewer.getPathTracerCacheStatus?.();
  if (status?.recorded !== true) {
    return;
  }
  const finished = viewer.getPathTracerComposer?.()?.pathTracer?.denoiseFinishedAt;
  if (finished == null || finished < cacheAfter) {
    return;
  }
  if (typeof viewer.exportPathTracerCache !== 'function') {
    return;
  }
  cacheSaveStarted = true;
  savePathTracerCache().catch((error) => {
    window.__pathTraceCache = {saved: false, deferred: true, error: String(error)};
  });
};

const applyModel = (model) => {
  lightGeneration += 1;
  cacheSaveStarted = false;
  lightsApplied = false;
  viewer.setAttribute('path-tracer-paused', '');
  if (typeof viewer.setPathTracerLightRig === 'function') {
    viewer.setPathTracerLightRig(null);
  }
  currentModel = model;
  params.model = model.name;
  params.envMap = model.envMap ?? ENV_MAPS[DEFAULT_ENV_NAME];
  if (model.envMap && ENV_MAPS[model.envMap]) {
    params.envMap = ENV_MAPS[model.envMap];
  } else if (model.envMap) {
    params.envMap = model.envMap;
  }
  params.stage = 'none';
  params.background = 'white';
  params.lighting = 'none';
  params.bokehSize = model.bokehSize ?? 0;
  params.focusDistance = model.focusDistance ?? 1;
  applyCamera(model);
  viewer.setAttribute('environment-intensity', '1');
  if (realtimeCompare) {
    viewer.setAttribute('tone-mapping', 'filmic-high-contrast');
    viewer.setAttribute('exposure', '0.7');
  }

  if (supportedFormat(model)) {
    viewer.setAttribute('src', model.url);
  }

  applyEnvironment();
  applyStage();
  applyBackground();
  applyTracer();
  void applyStudioLights(model, lightGeneration);
  setStatus([model.credit, ...notesFor(model)].filter(Boolean).join(' '));
  syncVendor();
  refreshGui();
};

const publishedHref = () => {
  const url = new URL(PUBLISHED_UPSTREAM);
  url.searchParams.set('model', params.model);
  return url.href;
};

const localVendorHref = () => {
  const url = new URL('../ld_path_tracer_vendor/index.html', location.href);
  url.searchParams.set('model', params.model);
  url.searchParams.set('size', String(frameSize));
  return url.href;
};

const modelEnvironmentLabel = (model) => {
  if (model.envMap == null || model.envMap === '') {
    return DEFAULT_ENV_NAME;
  }
  if (model.envMap === NO_ENVIRONMENT) {
    return 'none';
  }
  if (ENV_MAPS[model.envMap]) {
    return model.envMap;
  }
  return model.envMap;
};

const activeEnvironmentLabel = () => {
  const url = envUrl(params.envMap);
  if (!url) {
    return 'none';
  }
  const match = Object.entries(ENV_MAPS).find(([, value]) => value === url);
  return match ? match[0] : url;
};

const updateCaptions = () => {
  const modelHdr = modelEnvironmentLabel(currentModel);
  const oursHdr = activeEnvironmentLabel();
  const oursHdrText = oursHdr === modelHdr ? oursHdr :
      `${oursHdr} (vendor stays on ${modelHdr})`;
  oursCaption.textContent =
      `model-viewer · ${frameSize}×${frameSize} · ${currentModel.name} · ${oursHdrText}`;
  vendorCaption.textContent =
      `local vendor copy · ${frameSize}×${frameSize} · ${currentModel.name} · ${modelHdr}`;
};

const syncVendor = () => {
  if (!hideSidebar) {
    const next = localVendorHref();
    if (vendorFrame.src !== next) {
      vendorFrame.src = next;
    }
  }
  upstreamLink.href = publishedHref();
  updateCaptions();
};

const onModelChange = (name) => {
  const model = modelByName(name) ?? MODELS[0];
  const page = new URL(location.href);
  page.searchParams.set('model', model.name);
  history.pushState({}, '', page);
  applyModel(model);
};

const disable = (controller, reason) => {
  controller.disable();
  controller.domElement.title = reason;
};

const buildGui = () => {
  gui = new GUI({title: 'Path tracer', container: controls});
  gui.add(params, 'model', MODELS.map((model) => model.name)).onChange(onModelChange);

  const pathTracingFolder = gui.addFolder('Path Tracer');
  pathTracingFolder.add(params, 'enable').onChange(applyTracer);
  pathTracingFolder.add(params, 'pause').onChange(() => {
    if (params.pause) {
      viewer.setAttribute('path-tracer-paused', '');
    } else {
      viewer.removeAttribute('path-tracer-paused');
    }
  });
  pathTracingFolder.add(params, 'maxBounces', 1, 50, 1).onChange(applyTracer);
  pathTracingFolder.add(params, 'renderScale', 0.1, 1.0, 0.01).onChange(applyTracer);
  pathTracingFolder.add(params, 'frameBudget', 50000, 2000000, 50000).onChange((value) => {
    viewer.setAttribute('path-tracer-frame-budget', String(value));
  });
  pathTracingFolder.add(params, 'maxSamples', 1, 500, 1)
      .name('maxSamples')
      .onChange(applyTracer);
  pathTracingFolder.add(params, 'multipleImportanceSampling').onChange(() => {
    if (params.multipleImportanceSampling) {
      viewer.setAttribute('path-tracer-multiple-importance-sampling', '');
    } else {
      viewer.removeAttribute('path-tracer-multiple-importance-sampling');
    }
  });
  pathTracingFolder.add(params, 'randomStrategy', ['Blue Dither', 'Sobol', 'PCG']).onChange((value) => {
    viewer.setAttribute('path-tracer-random', randomName(value));
  });
  disable(
      pathTracingFolder.add(params, 'cameraProjection', ['Perspective', 'Orthographic']),
      UNSUPPORTED.cameraProjection);
  pathTracingFolder.add({
    note: 'maxSamples 0 (unlimited) is not supported. The slider starts at 1.',
  }, 'note').name('maxSamples note').disable();
  pathTracingFolder.open();

  const postFolder = gui.addFolder('Denoise / Upscale');
  postFolder.add(params, 'denoise').onChange(() => {
    if (params.denoise) {
      viewer.setAttribute('path-tracer-denoise', '');
    } else {
      viewer.removeAttribute('path-tracer-denoise');
    }
  });
  postFolder.add(params, 'upscale').onChange(applyTracer);
  postFolder.add(params, 'sharpness', 0, 1, 0.01).onChange(applyTracer);

  const cameraFolder = gui.addFolder('Camera');
  cameraFolder.add(params, 'bokehSize', 0, 100, 0.5).onChange(applyDepthOfField);
  cameraFolder.add(params, 'focusDistance', 0.05, 10, 0.01).onChange(applyDepthOfField);

  const backdropFolder = gui.addFolder('Backdrop');
  backdropFolder.add(params, 'envMap', ENV_MAPS).name('environment').onChange(() => {
    applyEnvironment();
    updateCaptions();
    setStatus([currentModel.credit, ...notesFor(currentModel)].filter(Boolean).join(' '));
  });
  backdropFolder.add(params, 'stage', ['floor', 'pedestal', 'backdrop', 'none'])
      .name('stage')
      .onChange(() => {
        applyStage();
        setStatus([currentModel.credit, ...notesFor(currentModel)].filter(Boolean).join(' '));
      });
  backdropFolder.add(params, 'background', ['black', 'white', 'transparent'])
      .name('background')
      .onChange(applyBackground);
  disable(
      backdropFolder.add(params, 'lighting', LIGHT_RIGS).name('lighting'),
      UNSUPPORTED.lighting);
  backdropFolder.add({
    note: 'Background is the page behind a transparent canvas, not upstream\'s gradient environment. Floor is the path-tracer shadow catcher, not the radial floor texture. Pedestal and backdrop are not built.',
  }, 'note').name('stage note').disable();
  backdropFolder.open();

  gui.add({
    openUpstream() {
      window.open(upstreamHref(), '_blank', 'noopener');
    },
  }, 'openUpstream').name('Open upstream demo');
};

const readModelQuery = () => {
  const requested = new URLSearchParams(location.search).get('model');
  return modelByName(requested)?.name ?? MODELS[0].name;
};

if (!hideSidebar) {
  buildGui();
}
params.model = readModelQuery();
applyModel(modelByName(params.model));
window.addEventListener('popstate', () => {
  params.model = readModelQuery();
  applyModel(modelByName(params.model));
});

viewer.addEventListener('before-render', () => {
  releaseInitialTrace(lightGeneration);
});

viewer.addEventListener('error', () => {
  setStatus(`Failed to load ${viewer.getAttribute('src') || 'the model'}.`);
});

const publishTiming = () => {
  const sym = Object.getOwnPropertySymbols(viewer).find(
      (symbol) => String(symbol) === 'Symbol(pathTracerComposer)');
  const session = sym && viewer[sym] && viewer[sym].pathTracer;
  const maxSamples = session?.maxSamples ?? 0;
  const samples = session?.sampleMin ?? 0;
  window.__pathTraceTiming = {
    settled: session?.traceSettled === true,
    samples,
    maxSamples,
  };
  drawLightOverlay();
  maybeSaveCache();
  requestAnimationFrame(publishTiming);
};
publishTiming();

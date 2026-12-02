/* @license
 * Copyright 2026 London Dynamics. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the 'License');
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an 'AS IS' BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {ClampToEdgeWrapping, CustomToneMapping, Data3DTexture, DataTexture, FloatType, Material, NearestFilter, NoColorSpace, RGBAFormat, ShaderChunk} from 'three';
import {Fn, float, int, ivec2, ivec3, log2, max, min, mix, step, texture, texture3D, vec3} from 'three/tsl';

import {FILMIC_CONTRAST_B64, FILMIC_CONTRAST_SIZE, FILMIC_DESAT_B64, FILMIC_DESAT_SIZE} from './filmic-high-contrast-luts.js';

export const FILMIC_HIGH_CONTRAST_TONE_MAPPING = 'filmic-high-contrast';

// Blender 5.2 Filmic Log allocation, lg2 vars [-12.473931188, 12.526068812].
const LOG_MIN = -12.473931188;
const LOG_SPAN = 25;
const DESAT_EDGE = FILMIC_DESAT_SIZE - 1;
const CONTRAST_EDGE = FILMIC_CONTRAST_SIZE - 1;

const decodeTable = (encoded: string): Uint16Array => {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Uint16Array(bytes.buffer);
};

const tableUnit = (table: Uint16Array, index: number): number =>
    table[index] / 65535;

const desatAt = (table: Uint16Array, r: number, g: number, b: number):
    [number, number, number] => {
      const size = FILMIC_DESAT_SIZE;
      const ir = Math.max(0, Math.min(size - 1, r));
      const ig = Math.max(0, Math.min(size - 1, g));
      const ib = Math.max(0, Math.min(size - 1, b));
      const index = ((ib * size + ig) * size + ir) * 3;
      return [
        tableUnit(table, index),
        tableUnit(table, index + 1),
        tableUnit(table, index + 2),
      ];
    };

const sampleDesat = (
    table: Uint16Array, r: number, g: number, b: number):
    [number, number, number] => {
      const size = DESAT_EDGE;
      const pr = Math.min(Math.max(r, 0), 1) * size;
      const pg = Math.min(Math.max(g, 0), 1) * size;
      const pb = Math.min(Math.max(b, 0), 1) * size;
      const ir = Math.min(Math.floor(pr), size - 1);
      const ig = Math.min(Math.floor(pg), size - 1);
      const ib = Math.min(Math.floor(pb), size - 1);
      const tr = pr - ir;
      const tg = pg - ig;
      const tb = pb - ib;
      const lerp = (
          a: [number, number, number], b: [number, number, number],
          t: number): [number, number, number] => [
        a[0] * (1 - t) + b[0] * t,
        a[1] * (1 - t) + b[1] * t,
        a[2] * (1 - t) + b[2] * t,
      ];
      const c000 = desatAt(table, ir, ig, ib);
      const c100 = desatAt(table, ir + 1, ig, ib);
      const c010 = desatAt(table, ir, ig + 1, ib);
      const c110 = desatAt(table, ir + 1, ig + 1, ib);
      const c001 = desatAt(table, ir, ig, ib + 1);
      const c101 = desatAt(table, ir + 1, ig, ib + 1);
      const c011 = desatAt(table, ir, ig + 1, ib + 1);
      const c111 = desatAt(table, ir + 1, ig + 1, ib + 1);
      const c00 = lerp(c000, c100, tr);
      const c10 = lerp(c010, c110, tr);
      const c01 = lerp(c001, c101, tr);
      const c11 = lerp(c011, c111, tr);
      return lerp(lerp(c00, c10, tg), lerp(c01, c11, tg), tb);
    };

const sampleContrast = (table: Uint16Array, value: number): number => {
  const p = Math.min(Math.max(value, 0), 1) * CONTRAST_EDGE;
  const index = Math.min(Math.floor(p), CONTRAST_EDGE - 1);
  const t = p - index;
  const a = tableUnit(table, index);
  const b = tableUnit(table, index + 1);
  return a * (1 - t) + b * t;
};

const logAlloc = (value: number): number => {
  if (value <= 0) {
    return 0;
  }
  const encoded = (Math.log2(value) - LOG_MIN) / LOG_SPAN;
  return Math.min(Math.max(encoded, 0), 1);
};

let desatTable: Uint16Array|null = null;
let contrastTable: Uint16Array|null = null;

const tables = (): {desat: Uint16Array, contrast: Uint16Array} => {
  if (desatTable == null || contrastTable == null) {
    desatTable = decodeTable(FILMIC_DESAT_B64);
    contrastTable = decodeTable(FILMIC_CONTRAST_B64);
  }
  return {desat: desatTable, contrast: contrastTable};
};

/**
 * Blender Filmic view, High Contrast look, as sRGB code values. Exposure is
 * the linear multiplier applied before the curve. Cycles film exposure is
 * already that multiplier.
 */
export const filmicHighContrastDisplay = (
    red: number, green: number, blue: number, exposure = 1):
    [number, number, number] => {
      const {desat, contrast} = tables();
      const logged = [
        logAlloc(red * exposure),
        logAlloc(green * exposure),
        logAlloc(blue * exposure),
      ];
      const color = sampleDesat(desat, logged[0], logged[1], logged[2]);
      return [
        sampleContrast(contrast, color[0] / 0.66),
        sampleContrast(contrast, color[1] / 0.66),
        sampleContrast(contrast, color[2] / 0.66),
      ];
    };

let desatTexture: Data3DTexture|null = null;
let contrastTexture: DataTexture|null = null;

const ensureTextures = (): {desat: Data3DTexture, contrast: DataTexture} => {
  if (desatTexture != null && contrastTexture != null) {
    return {desat: desatTexture, contrast: contrastTexture};
  }
  const {desat, contrast} = tables();
  const desatData = new Float32Array(FILMIC_DESAT_SIZE ** 3 * 4);
  for (let index = 0; index < FILMIC_DESAT_SIZE ** 3; index++) {
    desatData[index * 4] = desat[index * 3] / 65535;
    desatData[index * 4 + 1] = desat[index * 3 + 1] / 65535;
    desatData[index * 4 + 2] = desat[index * 3 + 2] / 65535;
    desatData[index * 4 + 3] = 1;
  }
  const desatMap = new Data3DTexture(
      desatData, FILMIC_DESAT_SIZE, FILMIC_DESAT_SIZE, FILMIC_DESAT_SIZE);
  desatMap.format = RGBAFormat;
  desatMap.type = FloatType;
  desatMap.colorSpace = NoColorSpace;
  desatMap.magFilter = NearestFilter;
  desatMap.minFilter = NearestFilter;
  desatMap.wrapS = ClampToEdgeWrapping;
  desatMap.wrapT = ClampToEdgeWrapping;
  desatMap.wrapR = ClampToEdgeWrapping;
  desatMap.generateMipmaps = false;
  desatMap.needsUpdate = true;

  const contrastData = new Float32Array(FILMIC_CONTRAST_SIZE * 4);
  for (let index = 0; index < FILMIC_CONTRAST_SIZE; index++) {
    const value = contrast[index] / 65535;
    contrastData[index * 4] = value;
    contrastData[index * 4 + 1] = value;
    contrastData[index * 4 + 2] = value;
    contrastData[index * 4 + 3] = 1;
  }
  const contrastMap = new DataTexture(
      contrastData, FILMIC_CONTRAST_SIZE, 1, RGBAFormat, FloatType);
  contrastMap.colorSpace = NoColorSpace;
  contrastMap.magFilter = NearestFilter;
  contrastMap.minFilter = NearestFilter;
  contrastMap.wrapS = ClampToEdgeWrapping;
  contrastMap.wrapT = ClampToEdgeWrapping;
  contrastMap.generateMipmaps = false;
  contrastMap.needsUpdate = true;

  desatTexture = desatMap;
  contrastTexture = contrastMap;
  return {desat: desatMap, contrast: contrastMap};
};

const CUSTOM_TONE_MAPPING = /* glsl */ `
vec3 filmicSrgbToLinear(vec3 value) {
	return mix(
		value / 12.92,
		pow((value + 0.055) / 1.055, vec3(2.4)),
		step(vec3(0.04045), value)
	);
}

vec3 filmicDesatSample(vec3 logCoord) {
	vec3 p = clamp(logCoord, 0.0, 1.0) * 32.0;
	vec3 i = min(floor(p), vec3(31.0));
	vec3 f = p - i;
	ivec3 b = ivec3(i);
	vec3 c000 = texelFetch(filmicDesat, b, 0).rgb;
	vec3 c100 = texelFetch(filmicDesat, b + ivec3(1, 0, 0), 0).rgb;
	vec3 c010 = texelFetch(filmicDesat, b + ivec3(0, 1, 0), 0).rgb;
	vec3 c110 = texelFetch(filmicDesat, b + ivec3(1, 1, 0), 0).rgb;
	vec3 c001 = texelFetch(filmicDesat, b + ivec3(0, 0, 1), 0).rgb;
	vec3 c101 = texelFetch(filmicDesat, b + ivec3(1, 0, 1), 0).rgb;
	vec3 c011 = texelFetch(filmicDesat, b + ivec3(0, 1, 1), 0).rgb;
	vec3 c111 = texelFetch(filmicDesat, b + ivec3(1, 1, 1), 0).rgb;
	vec3 c00 = mix(c000, c100, f.x);
	vec3 c10 = mix(c010, c110, f.x);
	vec3 c01 = mix(c001, c101, f.x);
	vec3 c11 = mix(c011, c111, f.x);
	return mix(mix(c00, c10, f.y), mix(c01, c11, f.y), f.z);
}

float filmicContrastSample(float value) {
	float p = clamp(value, 0.0, 1.0) * 4095.0;
	float i = min(floor(p), 4094.0);
	float f = p - i;
	float a = texelFetch(filmicContrast, ivec2(int(i), 0), 0).r;
	float b = texelFetch(filmicContrast, ivec2(int(i) + 1, 0), 0).r;
	return mix(a, b, f);
}

vec3 CustomToneMapping(vec3 color) {
	vec3 safe = max(color * toneMappingExposure, vec3(0.0));
	vec3 logCoord = clamp((log2(max(safe, vec3(1e-20))) - vec3(-12.473931188)) / vec3(25.0), 0.0, 1.0);
	vec3 desat = filmicDesatSample(logCoord);
	vec3 encoded = vec3(
		filmicContrastSample(desat.r / 0.66),
		filmicContrastSample(desat.g / 0.66),
		filmicContrastSample(desat.b / 0.66)
	);
	return filmicSrgbToLinear(encoded);
}
`;

const previousOnBeforeCompile = Material.prototype.onBeforeCompile;
let webglInstalled = false;

/**
 * WebGL materials read CustomToneMapping from the shader chunk. The settled
 * path trace uses the WebGPU renderer instead; see installFilmicHighContrastWebGPU.
 */
export const installFilmicHighContrastPresentation = (): void => {
  if (webglInstalled) {
    return;
  }
  webglInstalled = true;
  const {desat, contrast} = ensureTextures();
  if (!ShaderChunk.tonemapping_pars_fragment.includes('filmicDesat')) {
    ShaderChunk.tonemapping_pars_fragment =
        ShaderChunk.tonemapping_pars_fragment
            .replace(
                'uniform float toneMappingExposure;',
                `uniform float toneMappingExposure;
uniform sampler3D filmicDesat;
uniform sampler2D filmicContrast;`)
            .replace(
                'vec3 CustomToneMapping( vec3 color ) { return color; }',
                CUSTOM_TONE_MAPPING);
  }
  Material.prototype.onBeforeCompile = function(shader, renderer) {
    shader.uniforms.filmicDesat = {value: desat};
    shader.uniforms.filmicContrast = {value: contrast};
    previousOnBeforeCompile.call(this, shader, renderer);
  };
};

const srgbChannelToLinear = (encoded: {div: (value: number) => any, add: (value: number) => any}) => {
  const low = encoded.div(12.92);
  const high = encoded.add(0.055).div(1.055).pow(2.4);
  return mix(low, high, step(float(0.04045), encoded as never));
};

const loadDesat = (x: unknown, y: unknown, z: unknown) => texture3D(
    desatTexture as Data3DTexture, ivec3(x as never, y as never, z as never))
    .setSampler(false).rgb;

const loadContrast = (index: unknown) => texture(
    contrastTexture as DataTexture, ivec2(index as never, int(0)))
    .setSampler(false).r;

export const filmicHighContrastToneMapping = (Fn as (fn: (inputs: any) => unknown) => any)(([color, exposure]: any[]) => {
  const safe = max(color.mul(exposure), float(0));
  const logCoord = log2(max(safe, float(1e-20)))
      .sub(LOG_MIN)
      .div(LOG_SPAN)
      .clamp(0, 1);
  const p = logCoord.mul(DESAT_EDGE);
  const i = min(p.floor(), vec3(DESAT_EDGE - 1));
  const f = p.sub(i);
  const ix = int(i.x);
  const iy = int(i.y);
  const iz = int(i.z);
  const c000 = loadDesat(ix, iy, iz);
  const c100 = loadDesat(ix.add(int(1)), iy, iz);
  const c010 = loadDesat(ix, iy.add(int(1)), iz);
  const c110 = loadDesat(ix.add(int(1)), iy.add(int(1)), iz);
  const c001 = loadDesat(ix, iy, iz.add(int(1)));
  const c101 = loadDesat(ix.add(int(1)), iy, iz.add(int(1)));
  const c011 = loadDesat(ix, iy.add(int(1)), iz.add(int(1)));
  const c111 = loadDesat(ix.add(int(1)), iy.add(int(1)), iz.add(int(1)));
  const c00 = mix(c000, c100, f.x);
  const c10 = mix(c010, c110, f.x);
  const c01 = mix(c001, c101, f.x);
  const c11 = mix(c011, c111, f.x);
  const desat = mix(mix(c00, c10, f.y), mix(c01, c11, f.y), f.z);
  const contrastOf = (channel: {mul: (value: number) => any}) => {
    const stretched = channel.mul(1 / 0.66).clamp(0, 1);
    const position = stretched.mul(CONTRAST_EDGE);
    const index = min(position.floor(), float(CONTRAST_EDGE - 1));
    const fraction = position.sub(index);
    return mix(
        loadContrast(int(index)), loadContrast(int(index).add(int(1))),
        fraction);
  };
  return vec3(
      srgbChannelToLinear(contrastOf(desat.r)),
      srgbChannelToLinear(contrastOf(desat.g)),
      srgbChannelToLinear(contrastOf(desat.b)));
}).setLayout({
  name: 'filmicHighContrastToneMapping',
  type: 'vec3',
  inputs: [
    {name: 'color', type: 'vec3'},
    {name: 'exposure', type: 'float'},
  ],
});

const webgpuInstalled = new WeakSet<object>();

export const installFilmicHighContrastWebGPU = (renderer: {
  library: {addToneMapping: (fn: unknown, toneMapping: number) => void}
}): void => {
  ensureTextures();
  if (webgpuInstalled.has(renderer)) {
    return;
  }
  webgpuInstalled.add(renderer);
  renderer.library.addToneMapping(
      filmicHighContrastToneMapping, CustomToneMapping);
};

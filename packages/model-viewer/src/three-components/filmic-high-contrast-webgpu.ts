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

import {CustomToneMapping, Data3DTexture, DataTexture} from 'three';
import {Fn, float, int, ivec2, ivec3, log2, max, min, mix, step, texture, texture3D, vec3} from 'three/tsl';

import {ensureFilmicTextures} from './filmic-high-contrast.js';

const LOG_MIN = -12.473931188;
const LOG_SPAN = 25;
const DESAT_EDGE = 32;
const CONTRAST_EDGE = 4095;

let desatTexture: Data3DTexture|null = null;
let contrastTexture: DataTexture|null = null;

const srgbChannelToLinear = (encoded: {div: (value: number) => any, add: (value: number) => any}) => {
  const low = encoded.div(12.92);
  const high = encoded.add(0.055).div(1.055).pow(2.4);
  return mix(low, high, step(float(0.04045), encoded as never));
};

const loadDesat = (x: unknown, y: unknown, z: unknown) => {
  if (desatTexture == null) {
    const textures = ensureFilmicTextures();
    desatTexture = textures.desat;
  }
  return texture3D(desatTexture as Data3DTexture, ivec3(x as never, y as never, z as never))
      .setSampler(false).rgb;
};

const loadContrast = (index: unknown) => {
  if (contrastTexture == null) {
    const textures = ensureFilmicTextures();
    contrastTexture = textures.contrast;
  }
  return texture(contrastTexture as DataTexture, ivec2(index as never, int(0)))
      .setSampler(false).r;
};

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
  ensureFilmicTextures();
  if (webgpuInstalled.has(renderer)) {
    return;
  }
  webgpuInstalled.add(renderer);
  renderer.library.addToneMapping(
      filmicHighContrastToneMapping, CustomToneMapping);
};

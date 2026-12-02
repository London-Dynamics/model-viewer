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

import {BufferAttribute, BufferGeometry, Group, LinearSRGBColorSpace, Matrix4, Mesh, MeshPhysicalMaterial, RectAreaLight, Vector3} from 'three';

export interface PathTracerRectLight {
  name?: string;
  color?: [number, number, number];
  width: number;
  height: number;
  intensity: number;
  position: [number, number, number];
  xAxis: [number, number, number];
  yAxis: [number, number, number];
  zAxis: [number, number, number];
}

export interface PathTracerBounceSurface {
  name?: string;
  color?: [number, number, number];
  roughness?: number;
  metalness?: number;
  /** Flat triangle vertices in three.js Y-up space. */
  positions: readonly number[];
  indices: readonly number[];
}

export interface PathTracerLightRig {
  environmentIntensity?: number;
  exposure?: number;
  /** Viewer tone-mapping value, for example filmic-high-contrast. */
  toneMapping?: string;
  worldStrength?: number;
  lights?: readonly PathTracerRectLight[];
  /** Bounce cards from the lighting file, such as the studio floor. */
  surfaces?: readonly PathTracerBounceSurface[];
}

const xAxis = new Vector3();
const yAxis = new Vector3();
const zAxis = new Vector3();
const basis = new Matrix4();

const finite = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);

const axis = (value: readonly number[]|undefined, target: Vector3): boolean => {
  if (value == null || value.length < 3 ||
      !value.slice(0, 3).every((component) => finite(component))) {
    return false;
  }
  target.set(value[0], value[1], value[2]);
  return target.lengthSq() > 0;
};

/**
 * Rect lights in three.js space. `zAxis` is local +Z. The path tracer emits
 * along -Z, matching `RectAreaLight`. `intensity` is nits.
 */
export const createStudioLightRig = (rig: PathTracerLightRig): Group => {
  const root = new Group();
  root.name = 'path-tracer-light-rig';
  for (const entry of rig.lights ?? []) {
    if (!finite(entry.width) || !finite(entry.height) ||
        !finite(entry.intensity) || entry.position == null ||
        !axis(entry.xAxis, xAxis) || !axis(entry.yAxis, yAxis) ||
        !axis(entry.zAxis, zAxis)) {
      continue;
    }
    const light = new RectAreaLight(
        0xffffff, entry.intensity, entry.width, entry.height);
    light.name = entry.name ?? 'rect-light';
    const color = entry.color;
    if (color != null && color.length >= 3 && color.every(finite)) {
      light.color.setRGB(color[0], color[1], color[2], LinearSRGBColorSpace);
    }
    light.position.set(entry.position[0], entry.position[1], entry.position[2]);
    basis.makeBasis(xAxis, yAxis, zAxis);
    light.quaternion.setFromRotationMatrix(basis);
    root.add(light);
  }
  for (const surface of rig.surfaces ?? []) {
    const mesh = createBounceSurface(surface);
    if (mesh != null) {
      root.add(mesh);
    }
  }
  return root;
};

const createBounceSurface = (surface: PathTracerBounceSurface): Mesh|null => {
  const positions = surface.positions;
  const indices = surface.indices;
  if (positions == null || indices == null || positions.length < 9 ||
      positions.length % 3 !== 0 || indices.length < 3 ||
      indices.length % 3 !== 0 ||
      !positions.every((value) => finite(value)) ||
      !indices.every((value) => Number.isInteger(value) && value >= 0 &&
              value < positions.length / 3)) {
    return null;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
      'position', new BufferAttribute(Float32Array.from(positions), 3));
  geometry.setIndex(Array.from(indices));
  geometry.computeVertexNormals();
  const roughness = surface.roughness;
  const metalness = surface.metalness;
  const material = new MeshPhysicalMaterial({
    roughness: finite(roughness) ? roughness : 1,
    metalness: finite(metalness) ? metalness : 0,
  });
  // Negative dispersion is the bounce-card flag read by the path tracer kernels.
  // A camera ray passes through the card. Later bounces still hit it, so the
  // white floor fills the shadow and stays out of the photo.
  (material as MeshPhysicalMaterial & {dispersion: number}).dispersion = -1;
  const color = surface.color;
  if (color != null && color.length >= 3 && color.every(finite)) {
    material.color.setRGB(color[0], color[1], color[2], LinearSRGBColorSpace);
  }
  const mesh = new Mesh(geometry, material);
  mesh.name = surface.name ?? 'bounce-surface';
  // Layer 1 is PATH_TRACER_FLOOR_LAYER. The raster camera does not draw it.
  mesh.layers.set(1);
  return mesh;
};

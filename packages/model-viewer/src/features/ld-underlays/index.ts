import {property} from 'lit/decorators.js';
import {BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, Object3D, SRGBColorSpace, Texture,} from 'three';

import ModelViewerElementBase, {$needsRender, $onModelLoad, $renderer, $scene,} from '../../model-viewer-base.js';
import {Constructor} from '../../utilities.js';
import {getGridLiftY} from '../ld-measure/grid.js';
import {$gridShapePlanOffset, $onGridShapeOffsetChange,} from '../ld-measure/index.js';

import {computeDownscaledSize, computeUnderlayCorners, PlanToImageMatrix, Underlay,} from './underlay-math.js';

export type{PlanToImageMatrix, Underlay};

export declare interface LDUnderlaysInterface {
  underlays?: Underlay[];
}

const UNDERLAYS_CONTAINER_NAME = 'ld-underlays';
/**
 * Underlays draw in array order starting at -100, below the procedural grid
 * and soft-shadow floor (renderOrder 0) and below model meshes (renderOrder 1000).
 */
const UNDERLAY_BASE_RENDER_ORDER = -100;

const $underlaysContainer = Symbol('underlaysContainer');
const $underlayEntries = Symbol('underlayEntries');

type UnderlayEntry = {
  id: string;
  src: string;
  width: number;
  height: number;
  planToImage: PlanToImageMatrix;
  visible: boolean;
  opacity: number;
  validGeometry: boolean;
  mesh: Mesh;
  geometry: BufferGeometry;
  material: MeshBasicMaterial;
  texture: Texture|null;
  loadToken: number;
};

function clampOpacity(value: number|undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 1;
  }
  return Math.min(1, Math.max(0, value));
}

function getUnderlayTargetObject(scene: {
  target?: Object3D;
  traverse?: (cb: (o: Object3D) => void) => void;
}): Object3D|null {
  let last: Object3D|null = null;
  scene?.traverse?.((child: Object3D) => {
    if (child.name === 'Target') {
      last = child;
    }
  });
  if (last) {
    return last;
  }
  if (scene?.target?.name === 'Target') {
    return scene.target;
  }
  return scene?.target ?? null;
}

function createUnderlayQuadGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();
  // 4 corners: TL, TR, BL, BR
  const positions = new Float32Array(4 * 3);
  // Three.js textures default to flipY = true, so v = 1 is image top (py = 0).
  const uvs = new Float32Array([
    0, 1,  // top-left
    1, 1,  // top-right
    0, 0,  // bottom-left
    1, 0,  // bottom-right
  ]);
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex([0, 2, 1, 1, 2, 3]);
  return geometry;
}

function createUnderlayMaterial(opacity: number): MeshBasicMaterial {
  return new MeshBasicMaterial({
    transparent: true,
    opacity,
    depthTest: true,
    depthWrite: false,
    side: DoubleSide,
    polygonOffset: true,
    // Same negative offset as the procedural grid to clear coplanar floor/shadow planes.
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    toneMapped: false,
    fog: false,
  });
}

function createTextureFromImage(
    image: HTMLImageElement,
    src: string,
    maxTextureSize: number): Texture {
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  const sized = computeDownscaledSize(
      naturalWidth, naturalHeight, maxTextureSize);

  let texture: Texture;
  if (sized.downscaled) {
    console.warn(
        `[model-viewer] Underlay image (${naturalWidth}x${naturalHeight}) ` +
        `exceeds WebGL maxTextureSize (${maxTextureSize}) and was downscaled ` +
        `to ${sized.width}x${sized.height}: ${src}`);
    const canvas = document.createElement('canvas');
    canvas.width = sized.width;
    canvas.height = sized.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, sized.width, sized.height);
    }
    texture = new CanvasTexture(canvas);
  } else {
    texture = new Texture(image);
  }

  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export const LDUnderlaysMixin = <T extends Constructor<ModelViewerElementBase>>(
    ModelViewerElement: T): Constructor<LDUnderlaysInterface>&T => {
  class LDUnderlaysModelViewerElement extends ModelViewerElement {
    @property({attribute: false}) underlays?: Underlay[];

    protected[$underlaysContainer]: Object3D|null = null;
    protected[$underlayEntries]: Map<string, UnderlayEntry> = new Map();

    private _getPlanOffset(): [number, number] {
      const offset = (this as unknown as {
        [$gridShapePlanOffset]?: [number, number];
      })[$gridShapePlanOffset];
      return offset ? [offset[0], offset[1]] : [0, 0];
    }

    private _getMaxTextureSize(): number {
      const threeRenderer = this[$renderer]?.threeRenderer;
      const cap = threeRenderer?.capabilities?.maxTextureSize;
      return typeof cap === 'number' && Number.isFinite(cap) && cap > 0
          ? cap
          : 4096;
    }

    private _getOrCreateUnderlaysContainer(): Object3D|null {
      const target = getUnderlayTargetObject(this[$scene]);
      if (!target) {
        return null;
      }

      const existing = this[$underlaysContainer];
      if (existing) {
        if (existing.parent !== target) {
          existing.parent?.remove(existing);
          target.add(existing);
        }
        return existing;
      }

      const container = new Object3D();
      container.name = UNDERLAYS_CONTAINER_NAME;
      container.castShadow = false;
      container.receiveShadow = false;
      container.userData.noHit = true;
      container.userData.skipShadow = true;
      this[$underlaysContainer] = container;
      target.add(container);
      return container;
    }

    private _updateEntryGeometry(entry: UnderlayEntry, liftY: number) {
      const corners = computeUnderlayCorners(
          entry.width,
          entry.height,
          entry.planToImage,
          this._getPlanOffset());
      if (!corners) {
        entry.validGeometry = false;
        entry.mesh.visible = false;
        return;
      }

      const posAttr = entry.geometry.getAttribute('position') as BufferAttribute;
      posAttr.setXYZ(0, corners.topLeft[0], liftY, corners.topLeft[1]);
      posAttr.setXYZ(1, corners.topRight[0], liftY, corners.topRight[1]);
      posAttr.setXYZ(2, corners.bottomLeft[0], liftY, corners.bottomLeft[1]);
      posAttr.setXYZ(3, corners.bottomRight[0], liftY, corners.bottomRight[1]);
      posAttr.needsUpdate = true;
      entry.geometry.computeBoundingSphere();

      entry.validGeometry = true;
      entry.mesh.visible = entry.visible && entry.texture != null;
    }

    private _loadEntryTexture(entry: UnderlayEntry, src: string) {
      const token = ++entry.loadToken;

      if (entry.texture) {
        entry.material.map = null;
        entry.material.needsUpdate = true;
        entry.texture.dispose();
        entry.texture = null;
      }
      entry.mesh.visible = false;

      if (!src) {
        return;
      }

      const isStale = () =>
          entry.loadToken !== token ||
          this[$underlayEntries].get(entry.id) !== entry;

      const applyLoadedImage = (img: HTMLImageElement) => {
        if (isStale()) {
          return;
        }
        const texture =
            createTextureFromImage(img, src, this._getMaxTextureSize());
        entry.texture = texture;
        entry.material.map = texture;
        entry.material.needsUpdate = true;
        entry.mesh.visible = entry.visible && entry.validGeometry;
        this[$needsRender]();
      };

      const failLoad = () => {
        if (isStale()) {
          return;
        }
        console.warn(`[model-viewer] Failed to load underlay image: ${src}`);
        entry.mesh.visible = false;
        this[$needsRender]();
      };

      const loadViaCorsFetch = () => {
        fetch(src, {mode: 'cors', credentials: 'omit', cache: 'reload'})
            .then((response) => {
              if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
              }
              return response.blob();
            })
            .then((blob) => {
              if (isStale()) {
                return;
              }
              const objectUrl = URL.createObjectURL(blob);
              const blobImage = new Image();
              blobImage.onload = () => {
                URL.revokeObjectURL(objectUrl);
                applyLoadedImage(blobImage);
              };
              blobImage.onerror = () => {
                URL.revokeObjectURL(objectUrl);
                failLoad();
              };
              blobImage.src = objectUrl;
            })
            .catch(() => {
              failLoad();
            });
      };

      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => applyLoadedImage(image);
      image.onerror = () => {
        if (isStale()) {
          return;
        }
        // Chrome can poison its HTTP cache when the host previously loaded the
        // same URL in a plain <img> without `crossOrigin="anonymous"`. Retrying
        // with `fetch(..., { mode: 'cors', cache: 'reload' })` bypasses that
        // cached no-cors entry and gets the CORS response cleanly.
        if (/^https?:\/\//i.test(src)) {
          loadViaCorsFetch();
        } else {
          failLoad();
        }
      };
      image.src = src;
    }

    private _disposeEntry(entry: UnderlayEntry) {
      entry.loadToken++;
      entry.mesh.parent?.remove(entry.mesh);
      entry.geometry.dispose();
      if (entry.texture) {
        entry.texture.dispose();
        entry.texture = null;
      }
      entry.material.map = null;
      entry.material.dispose();
    }

    private _clearUnderlays() {
      this[$underlayEntries].forEach((entry) => {
        this._disposeEntry(entry);
      });
      this[$underlayEntries].clear();

      if (this[$underlaysContainer]) {
        this[$underlaysContainer]!.parent?.remove(this[$underlaysContainer]!);
        this[$underlaysContainer] = null;
      }
    }

    private _refreshUnderlayGeometries() {
      if (this[$underlayEntries].size === 0) {
        return;
      }
      const container = this._getOrCreateUnderlaysContainer();
      if (!container) {
        return;
      }
      const liftY = getGridLiftY(this[$scene]);
      this[$underlayEntries].forEach((entry) => {
        this._updateEntryGeometry(entry, liftY);
      });
      this[$needsRender]();
    }

    private _syncUnderlays() {
      const list = Array.isArray(this.underlays) ? this.underlays : [];
      if (list.length === 0) {
        if (this[$underlayEntries].size > 0 || this[$underlaysContainer]) {
          this._clearUnderlays();
          this[$needsRender]();
        }
        return;
      }

      const container = this._getOrCreateUnderlaysContainer();
      if (!container) {
        return;
      }

      const liftY = getGridLiftY(this[$scene]);
      const seenIds = new Set<string>();

      list.forEach((item, index) => {
        if (!item || typeof item.id !== 'string') {
          return;
        }
        seenIds.add(item.id);

        const visible = item.visible !== false;
        const opacity = clampOpacity(item.opacity);
        const renderOrder = UNDERLAY_BASE_RENDER_ORDER + index;

        let entry = this[$underlayEntries].get(item.id);
        if (!entry) {
          const geometry = createUnderlayQuadGeometry();
          const material = createUnderlayMaterial(opacity);
          const mesh = new Mesh(geometry, material);
          mesh.name = `ld-underlay:${item.id}`;
          mesh.userData.noHit = true;
          mesh.userData.skipShadow = true;
          mesh.frustumCulled = false;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          mesh.visible = false;
          mesh.renderOrder = renderOrder;

          entry = {
            id: item.id,
            src: item.src,
            width: item.width,
            height: item.height,
            planToImage: [...item.planToImage] as PlanToImageMatrix,
            visible,
            opacity,
            validGeometry: false,
            mesh,
            geometry,
            material,
            texture: null,
            loadToken: 0,
          };

          container.add(mesh);
          this[$underlayEntries].set(item.id, entry);
          this._updateEntryGeometry(entry, liftY);
          this._loadEntryTexture(entry, item.src);
        } else {
          const srcChanged = entry.src !== item.src;
          entry.src = item.src;
          entry.width = item.width;
          entry.height = item.height;
          entry.planToImage = [...item.planToImage] as PlanToImageMatrix;
          entry.visible = visible;
          entry.opacity = opacity;
          entry.material.opacity = opacity;
          entry.mesh.renderOrder = renderOrder;

          if (entry.mesh.parent !== container) {
            container.add(entry.mesh);
          }

          this._updateEntryGeometry(entry, liftY);

          if (srcChanged) {
            this._loadEntryTexture(entry, item.src);
          } else {
            entry.mesh.visible =
                entry.visible && entry.validGeometry && entry.texture != null;
          }
        }
      });

      const removedIds: string[] = [];
      this[$underlayEntries].forEach((_entry, id) => {
        if (!seenIds.has(id)) {
          removedIds.push(id);
        }
      });
      for (const id of removedIds) {
        const entry = this[$underlayEntries].get(id);
        if (entry) {
          this._disposeEntry(entry);
          this[$underlayEntries].delete(id);
        }
      }

      this[$needsRender]();
    }

    updated(changedProperties: Map<string|number|symbol, unknown>) {
      super.updated(changedProperties);

      if (changedProperties.has('underlays')) {
        this._syncUnderlays();
      }
    }

    connectedCallback() {
      super.connectedCallback();

      if (Array.isArray(this.underlays) && this.underlays.length > 0 &&
          this[$underlayEntries].size === 0) {
        this._syncUnderlays();
      }
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      this._clearUnderlays();
    }

    [$onModelLoad]() {
      super[$onModelLoad]();
      this._refreshUnderlayGeometries();
    }

    [$onGridShapeOffsetChange](offset: [number, number]) {
      const parentProto =
          Object.getPrototypeOf(LDUnderlaysModelViewerElement.prototype) as
          Record<symbol, ((offset: [number, number]) => void)|undefined>|null;
      parentProto?.[$onGridShapeOffsetChange]?.call(this, offset);
      this._refreshUnderlayGeometries();
    }
  }

  return LDUnderlaysModelViewerElement;
};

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

import {property} from 'lit/decorators.js';
import {Texture, Vector2} from 'three';

import {$awaitInitialPathTrace, $clearInitialPathTraceCover, $coverInitialPathTrace, $needsRender, $onModelLoad, $renderer, $scene, $userInputElement, EffectComposerInterface,} from '../model-viewer-base.js';
import {$modelIsRevealed} from './loading.js';
import ModelViewerElementBase from '../model-viewer-base.js';
import {PathTracerCacheLoadResult} from '../three-components/postprocessing/ld-path-tracer/cache/path-tracer-cache-store.js';
import {PathTracerCacheType} from '../three-components/postprocessing/ld-path-tracer/cache/path-tracer-cache-types.js';
import {createStudioLightRig, PathTracerLightRig} from '../three-components/postprocessing/ld-path-tracer/studio-light-rig.js';
import {DEFAULT_PATH_TRACER_BUILD_OPTIONS, DEFAULT_PATH_TRACER_OPTIONS, LDPathTracerComposer, normalizePathTracerDisplay, normalizePathTracerFloorColor, PathTracerBuildOptions, PathTracerOptions, PathTracerPresentedFrame, resolvePathTracerBuildOptions,} from '../three-components/postprocessing/ld-path-tracer/LDPathTracerComposer.js';
import {Constructor, deserializeUrl} from '../utilities.js';

import {LDAmbientOcclusionInterface} from './ld-ambient-occlusion.js';

let pathTracerCaptureQueue: Promise<unknown> = Promise.resolve();

const deferLoad = {
  fromAttribute(value: string|null): boolean {
    return value == null || value === '' || value === 'true';
  },
  toAttribute(value: boolean): string|null {
    return value ? null : 'false';
  },
};

const optionalNumber = {
  fromAttribute(value: string|null): number|null {
    if (value == null || value.trim() === '') {
      return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  },
  toAttribute(value: number|null): string|null {
    return value == null ? null : String(value);
  },
};

const enqueuePathTracerCapture = <T>(task: () => Promise<T>| T): Promise<T> => {
  const next = pathTracerCaptureQueue.then(task, task);
  pathTracerCaptureQueue = next.then(() => undefined, () => undefined);
  return next;
};

const $pathTracerComposer = Symbol('pathTracerComposer');
const $pathTracerLightRig = Symbol('pathTracerLightRig');
const toneMappingBeforeRig = new WeakMap<object, string|null>();
const PATH_TRACER_BACKEND_CHANGE_EVENT = 'ld-path-tracer-backend-change';

export declare interface LDPathTracerInterface {
  pathTracer: boolean;
  pathTracerSamples: number;
  pathTracerSamplesThreshold: number;
  pathTracerDisplay: string;
  pathTracerFade: number;
  pathTracerOpacity: number;
  pathTracerFreezeRealtime: boolean;
  pathTracerCoverage: boolean;
  pathTracerShowRegion: boolean;
  pathTracerBounces: number;
  pathTracerRenderScale: number;
  pathTracerPixelRatio: number;
  pathTracerTiles: string;
  pathTracerDepthOfField: boolean;
  pathTracerFocalLength: number;
  pathTracerFStop: number;
  pathTracerFocusDistance: number;
  pathTracerApertureBlades: number;
  pathTracerApertureRotation: number;
  pathTracerAnamorphicRatio: number;
  pathTracerDenoise: boolean;
  pathTracerDenoiseSigma: number;
  pathTracerDenoiseThreshold: number;
  pathTracerDenoiseKSigma: number;
  pathTracerFloor: boolean;
  pathTracerSoftShadow: boolean;
  pathTracerFloorColor: string;
  pathTracerFloorRoughness: number;
  pathTracerFloorMetalness: number;
  pathTracerFloorOpacity: number;
  pathTracerPaused: boolean;
  pathTracerFrameBudget: number;
  pathTracerMultipleImportanceSampling: boolean;
  pathTracerRandom: 'blue-dither'|'sobol'|'pcg';
  pathTracerUpscale: boolean;
  pathTracerSharpness: number;
  readonly pathTracerRenderedSamples: number;
  readonly pathTracerDenoiseStatus: string;
  readonly isPathTracerReady: boolean;
  getPathTracerComposer(): LDPathTracerComposer|null;
  setPathTracerOptions(options: Partial<PathTracerBuildOptions>): void;
  setPathTracerLightRig(rig: PathTracerLightRig|null): void;
  getPathTracerOptions(): PathTracerBuildOptions;
  resetPathTracer(): void;
  capturePathTracerFrame(options?: CapturePathTracerFrameOptions):
      Promise<PathTracerPresentedFrame>;
  pathTracerDeferLoad: boolean;
  pathTracerEnvironmentImage: string;
  pathTracerEnvironmentIntensity: number|null;
  pathTracerExposure: number|null;
  pathTracerCacheUrl: string;
  pathTracerCacheVerify: boolean;
  pathTracerCacheBvh: boolean;
  pathTracerCacheIrradiance: boolean;
  pathTracerCacheMaterials: boolean;
  pathTracerCacheLoadBvh: boolean;
  pathTracerCacheLoadIrradiance: boolean;
  pathTracerCacheLoadMaterials: boolean;
  exportPathTracerCache(types?: readonly PathTracerCacheType[]): Promise<Blob>;
  loadPathTracerCache(
      source: string|Blob|ArrayBuffer,
      options?:
          {types?: readonly PathTracerCacheType[]; respectLoadFlags?: boolean},
      ): Promise<PathTracerCacheLoadResult>;
  clearPathTracerCache(types?: PathTracerCacheType|
                       readonly PathTracerCacheType[]): void;
  getPathTracerCacheStatus():
      ReturnType<LDPathTracerComposer['getPathTracerCacheStatus']>;
  notePathTracerMaterialChange(kind: 'material-swap'|'material-adjust'): void;
  readonly pathTracerUnavailableReason: string;
}

export interface CapturePathTracerFrameOptions {
  fileType?: string;
  encoderOptions?: number;
  /**
   * Not supported. A one-off offscreen trace would resize or rebuild the
   * live accumulator. Set `path-tracer-pixel-ratio` instead.
   */
  minPixelRatio?: number;
  /** Not supported. See `minPixelRatio`. */
  minShortSide?: number;
}

const clampPathTracerUnit = (value: number, fallback: number): number => {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, value));
};

const parseTiles = (value: string): Vector2 => {
  const [x = DEFAULT_PATH_TRACER_OPTIONS.tiles.x,
    y = DEFAULT_PATH_TRACER_OPTIONS.tiles.y] =
      value.split(/[,\s]+/)
          .map((part) => Number(part))
          .filter((part) => Number.isFinite(part) && part > 0);

  return new Vector2(Math.max(1, Math.floor(x)), Math.max(1, Math.floor(y)));
};

export const LDPathTracerMixin = <
    T extends Constructor<ModelViewerElementBase>>(ModelViewerElement: T) => {
  class LDPathTracerModelViewerElement extends ModelViewerElement {
    @property({type: Boolean, attribute: 'path-tracer'}) pathTracer = false;

    /**
     * When true, a model that starts with path tracing on holds `load` until
     * that trace finishes. `false` fires `load` when the model is ready.
     */
    @property({attribute: 'path-tracer-defer-load', converter: deferLoad})
    pathTracerDeferLoad = true;

    @property({type: Number, attribute: 'path-tracer-samples'})
    pathTracerSamples = DEFAULT_PATH_TRACER_OPTIONS.samples;

    @property({type: Number, attribute: 'path-tracer-samples-threshold'})
    pathTracerSamplesThreshold = DEFAULT_PATH_TRACER_OPTIONS.samplesThreshold;

    @property({type: String, attribute: 'path-tracer-display'})
    pathTracerDisplay = DEFAULT_PATH_TRACER_OPTIONS.display;

    @property({type: Number, attribute: 'path-tracer-fade'})
    pathTracerFade = DEFAULT_PATH_TRACER_OPTIONS.fadeSeconds;

    @property({type: Number, attribute: 'path-tracer-opacity'})
    pathTracerOpacity = DEFAULT_PATH_TRACER_OPTIONS.opacity;

    @property({type: Boolean, attribute: 'path-tracer-freeze-realtime'})
    pathTracerFreezeRealtime = DEFAULT_PATH_TRACER_OPTIONS.freezeRealtime;

    @property({type: Boolean, attribute: 'path-tracer-coverage'})
    pathTracerCoverage = DEFAULT_PATH_TRACER_OPTIONS.coverage;

    @property({type: Boolean, attribute: 'path-tracer-show-region'})
    pathTracerShowRegion = DEFAULT_PATH_TRACER_OPTIONS.showRegion;

    @property({type: Number, attribute: 'path-tracer-bounces'})
    pathTracerBounces = DEFAULT_PATH_TRACER_OPTIONS.bounces;

    @property({type: Number, attribute: 'path-tracer-render-scale'})
    pathTracerRenderScale = DEFAULT_PATH_TRACER_OPTIONS.renderScale;

    @property({type: Number, attribute: 'path-tracer-pixel-ratio'})
    pathTracerPixelRatio = DEFAULT_PATH_TRACER_OPTIONS.pixelRatio;

    @property({type: String, attribute: 'path-tracer-tiles'})
    pathTracerTiles = `${DEFAULT_PATH_TRACER_OPTIONS.tiles.x} ${
        DEFAULT_PATH_TRACER_OPTIONS.tiles.y}`;

    @property({type: Boolean, attribute: 'path-tracer-depth-of-field'})
    pathTracerDepthOfField = DEFAULT_PATH_TRACER_OPTIONS.depthOfField;

    @property({type: Number, attribute: 'path-tracer-focal-length'})
    pathTracerFocalLength = DEFAULT_PATH_TRACER_OPTIONS.focalLength;

    @property({type: Number, attribute: 'path-tracer-f-stop'})
    pathTracerFStop = DEFAULT_PATH_TRACER_OPTIONS.fStop;

    @property({type: Number, attribute: 'path-tracer-focus-distance'})
    pathTracerFocusDistance = DEFAULT_PATH_TRACER_OPTIONS.focusDistance;

    @property({type: Number, attribute: 'path-tracer-aperture-blades'})
    pathTracerApertureBlades = DEFAULT_PATH_TRACER_OPTIONS.apertureBlades;

    @property({type: Number, attribute: 'path-tracer-aperture-rotation'})
    pathTracerApertureRotation = DEFAULT_PATH_TRACER_OPTIONS.apertureRotation;

    @property({type: Number, attribute: 'path-tracer-anamorphic-ratio'})
    pathTracerAnamorphicRatio = DEFAULT_PATH_TRACER_OPTIONS.anamorphicRatio;

    @property({type: Boolean, attribute: 'path-tracer-denoise'})
    pathTracerDenoise = DEFAULT_PATH_TRACER_OPTIONS.denoise;

    @property({type: Number, attribute: 'path-tracer-denoise-sigma'})
    pathTracerDenoiseSigma = DEFAULT_PATH_TRACER_OPTIONS.denoiseSigma;

    @property({type: Number, attribute: 'path-tracer-denoise-threshold'})
    pathTracerDenoiseThreshold = DEFAULT_PATH_TRACER_OPTIONS.denoiseThreshold;

    @property({type: Number, attribute: 'path-tracer-denoise-k-sigma'})
    pathTracerDenoiseKSigma = DEFAULT_PATH_TRACER_OPTIONS.denoiseKSigma;

    @property({type: Boolean, attribute: 'path-tracer-floor'})
    pathTracerFloor = DEFAULT_PATH_TRACER_OPTIONS.floor;

    @property({type: Boolean, attribute: 'path-tracer-soft-shadow'})
    pathTracerSoftShadow = DEFAULT_PATH_TRACER_OPTIONS.softShadow;

    @property({type: String, attribute: 'path-tracer-floor-color'})
    pathTracerFloorColor = DEFAULT_PATH_TRACER_OPTIONS.floorColor;

    @property({type: Number, attribute: 'path-tracer-floor-roughness'})
    pathTracerFloorRoughness = DEFAULT_PATH_TRACER_OPTIONS.floorRoughness;

    @property({type: Number, attribute: 'path-tracer-floor-metalness'})
    pathTracerFloorMetalness = DEFAULT_PATH_TRACER_OPTIONS.floorMetalness;

    @property({type: Number, attribute: 'path-tracer-floor-opacity'})
    pathTracerFloorOpacity = DEFAULT_PATH_TRACER_OPTIONS.floorOpacity;

    @property({type: Boolean, attribute: 'path-tracer-paused'})
    pathTracerPaused = DEFAULT_PATH_TRACER_OPTIONS.paused;

    @property({type: Number, attribute: 'path-tracer-frame-budget'})
    pathTracerFrameBudget = DEFAULT_PATH_TRACER_OPTIONS.frameBudget;

    @property(
        {type: Boolean, attribute: 'path-tracer-multiple-importance-sampling'})
    pathTracerMultipleImportanceSampling =
        DEFAULT_PATH_TRACER_OPTIONS.multipleImportanceSampling;

    @property({type: String, attribute: 'path-tracer-random'})
    pathTracerRandom = DEFAULT_PATH_TRACER_OPTIONS.randomStrategy;

    @property({type: Boolean, attribute: 'path-tracer-upscale'})
    pathTracerUpscale = DEFAULT_PATH_TRACER_OPTIONS.upscale;

    @property({type: Number, attribute: 'path-tracer-sharpness'})
    pathTracerSharpness = DEFAULT_PATH_TRACER_OPTIONS.sharpness;

    /** Empty uses the viewer's environment-image. */
    @property({type: String, attribute: 'path-tracer-environment-image'})
    pathTracerEnvironmentImage = '';

    /** Unset uses the viewer's environment-intensity. */
    @property({attribute: 'path-tracer-environment-intensity', converter: optionalNumber})
    pathTracerEnvironmentIntensity: number|null = null;

    /** Unset uses the viewer's exposure. */
    @property({attribute: 'path-tracer-exposure', converter: optionalNumber})
    pathTracerExposure: number|null = null;

    private pathTracerEnvironmentToken = 0;
    private pathTracerEnvironmentLoadedUrl = '';
    private pathTracerEnvironmentMap: Texture|null = null;
    private pathTracerEnvironmentHold = '';

    @property({type: String, attribute: 'path-tracer-cache-url'})
    pathTracerCacheUrl = '';

    /**
     * Off by default: a cache file is used without checking the GLB/HDRI
     * fingerprint.
     */
    @property({type: Boolean, attribute: 'path-tracer-cache-verify'})
    pathTracerCacheVerify = false;

    @property({type: Boolean, attribute: 'path-tracer-cache-bvh'})
    pathTracerCacheBvh = false;

    @property({type: Boolean, attribute: 'path-tracer-cache-irradiance'})
    pathTracerCacheIrradiance = false;

    @property({type: Boolean, attribute: 'path-tracer-cache-materials'})
    pathTracerCacheMaterials = false;

    @property({type: Boolean, attribute: 'path-tracer-cache-load-bvh'})
    pathTracerCacheLoadBvh = true;

    @property({type: Boolean, attribute: 'path-tracer-cache-load-irradiance'})
    pathTracerCacheLoadIrradiance = true;

    @property({type: Boolean, attribute: 'path-tracer-cache-load-materials'})
    pathTracerCacheLoadMaterials = true;

    protected[$pathTracerComposer]: EffectComposerInterface|null = null;

    private[$pathTracerLightRig]: ReturnType<typeof createStudioLightRig>|null =
        null;
    private pathTracerCacheSrc = '';
    private pathTracerCacheLoadedUrl = '';
    private pathTraceLoadFrame: number|null = null;
    private pathTraceCovered = false;
    private pathTracerBuildOptions: PathTracerBuildOptions = {
      ...DEFAULT_PATH_TRACER_BUILD_OPTIONS,
    };

    get pathTracerRenderedSamples() {
      if (this[$pathTracerComposer] instanceof LDPathTracerComposer) {
        return this[$pathTracerComposer].getSamples();
      }

      return 0;
    }

    get pathTracerDenoiseStatus() {
      if (this[$pathTracerComposer] instanceof LDPathTracerComposer) {
        return this[$pathTracerComposer].getDenoiseStatus();
      }

      return '';
    }

    get pathTracerUnavailableReason() {
      const session = this.getPathTracerComposer();
      return session == null ? '' : session.unavailableReason;
    }

    get isPathTracerReady() {
      return this.getPathTracerComposer()?.isReady === true;
    }

    getPathTracerComposer(): LDPathTracerComposer|null {
      return this[$pathTracerComposer] instanceof LDPathTracerComposer ?
          this[$pathTracerComposer] :
          null;
    }

    setPathTracerOptions(options: Partial<PathTracerBuildOptions>) {
      this.pathTracerBuildOptions =
          resolvePathTracerBuildOptions(this.pathTracerBuildOptions, options);
      this.getPathTracerComposer()?.setBuildOptions(
          this.pathTracerBuildOptions);
    }

    getPathTracerOptions(): PathTracerBuildOptions {
      return this.getPathTracerComposer()?.getBuildOptions() ??
          {...this.pathTracerBuildOptions};
    }

    resetPathTracer() {
      this.getPathTracerComposer()?.resetSamples();
    }

    exportPathTracerCache(types?: readonly PathTracerCacheType[]) {
      const composer = this.getPathTracerComposer();
      if (composer == null) {
        return Promise.reject(new Error('Path tracer is not active'));
      }
      return composer.exportPathTracerCache(types);
    }

    loadPathTracerCache(
        source: string|Blob|ArrayBuffer,
        options?: {
          types?: readonly PathTracerCacheType[];
          respectLoadFlags?: boolean
        },
    ) {
      const composer = this.getPathTracerComposer();
      if (composer == null) {
        return Promise.reject(new Error('Path tracer is not active'));
      }
      return composer.loadPathTracerCache(source, options);
    }

    clearPathTracerCache(types?: PathTracerCacheType|
                         readonly PathTracerCacheType[]) {
      this.getPathTracerComposer()?.clearPathTracerCache(types);
    }

    getPathTracerCacheStatus() {
      return this.getPathTracerComposer()?.getPathTracerCacheStatus() ?? {
        flags: {
          enabled: {
            bvh: this.pathTracerCacheBvh,
            irradiance: this.pathTracerCacheIrradiance,
            materials: this.pathTracerCacheMaterials,
          },
          load: {
            bvh: this.pathTracerCacheLoadBvh,
            irradiance: this.pathTracerCacheLoadIrradiance,
            materials: this.pathTracerCacheLoadMaterials,
          },
          verifyFingerprint: this.pathTracerCacheVerify,
        },
        sizes: {bvh: 0, irradiance: 0, materials: 0},
        timings: {
          bvhBuildMs: null,
          bvhRestored: 0,
          bvhBuilt: 0,
          firstSampleMs: null,
          convergedMs: null,
        },
        lastLoad: null,
        fingerprint: {glb: '', environment: '', settings: ''},
      };
    }

    notePathTracerMaterialChange(kind: 'material-swap'|'material-adjust') {
      this.getPathTracerComposer()?.invalidatePathTracerCache(kind);
    }

    capturePathTracerFrame(options: CapturePathTracerFrameOptions = {}):
        Promise<PathTracerPresentedFrame> {
      return enqueuePathTracerCapture(
          () => this.capturePathTracerFrameNow(options));
    }

    override connectedCallback() {
      super.connectedCallback();
      if (this.pathTracer) {
        this.setupPathTracer();
      }
    }

    override disconnectedCallback() {
      super.disconnectedCallback();
      this.teardownPathTracer();
    }

    override updated(changedProperties: Map<string|number|symbol, unknown>) {
      super.updated(changedProperties);

      if (this.pathTracer) {
        if (this[$pathTracerComposer] == null) {
          this.setupPathTracer();
        }
      } else if (this[$pathTracerComposer] != null) {
        this.teardownPathTracer();
      }

      const knobs = [
        'pathTracerSamples',
        'pathTracerSamplesThreshold',
        'pathTracerDisplay',
        'pathTracerFade',
        'pathTracerOpacity',
        'pathTracerFreezeRealtime',
        'pathTracerCoverage',
        'pathTracerShowRegion',
        'pathTracerBounces',
        'pathTracerRenderScale',
        'pathTracerPixelRatio',
        'pathTracerTiles',
        'pathTracerDepthOfField',
        'pathTracerFocalLength',
        'pathTracerFStop',
        'pathTracerFocusDistance',
        'pathTracerApertureBlades',
        'pathTracerApertureRotation',
        'pathTracerAnamorphicRatio',
        'pathTracerDenoise',
        'pathTracerDenoiseSigma',
        'pathTracerDenoiseThreshold',
        'pathTracerDenoiseKSigma',
        'pathTracerFloor',
        'pathTracerSoftShadow',
        'pathTracerFloorColor',
        'pathTracerFloorRoughness',
        'pathTracerFloorMetalness',
        'pathTracerFloorOpacity',
        'pathTracerPaused',
        'pathTracerFrameBudget',
        'pathTracerMultipleImportanceSampling',
        'pathTracerRandom',
        'pathTracerUpscale',
        'pathTracerSharpness',
        'ambientOcclusion',
        'aoAlgorithm',
        'aoRadius',
        'aoIntensity',
        'aoBias',
        'aoThickness',
        'aoDistanceExponent',
        'aoDistanceFalloff',
        'aoSamples',
        'aoScreenSpaceRadius',
        'aoNoise',
        'aoOutput',
        'aoDenoiseRadius',
        'aoDenoiseRadiusExponent',
        'aoDenoiseRings',
        'aoDenoiseSamples',
        'aoDenoiseLumaPhi',
        'aoDenoiseDepthPhi',
        'aoDenoiseNormalPhi',
      ];

      const cacheKnobs = [
        'pathTracerCacheUrl',
        'pathTracerCacheVerify',
        'pathTracerCacheBvh',
        'pathTracerCacheIrradiance',
        'pathTracerCacheMaterials',
        'pathTracerCacheLoadBvh',
        'pathTracerCacheLoadIrradiance',
        'pathTracerCacheLoadMaterials',
      ];
      if (cacheKnobs.some((prop) => changedProperties.has(prop))) {
        this.syncPathTracerCache();
        if (changedProperties.has('pathTracerCacheUrl')) {
          this.pathTracerCacheLoadedUrl = '';
          this.maybeLoadPathTracerCacheUrl();
        }
      }

      if (changedProperties.has('pathTracerEnvironmentImage') ||
          changedProperties.has('pathTracerEnvironmentIntensity') ||
          changedProperties.has('pathTracerExposure')) {
        this.syncPathTracerLighting();
      }

      if (knobs.some((prop) => changedProperties.has(prop))) {
        const options = this.readAttributePathTracerOptions();
        if (this[$pathTracerComposer] instanceof LDPathTracerComposer) {
          this[$pathTracerComposer].updateOptions(options);
          (this as any)[$needsRender]();
        }
      }
    }

    [$coverInitialPathTrace]() {
      this.coverRealtimeUntilTrace();
    }

    [$clearInitialPathTraceCover]() {
      this.clearTraceCover();
    }

    [$awaitInitialPathTrace](
        hold: boolean, isCancelled: () => boolean, ignoreCurrent = false):
        Promise<void> {
      if (!hold || isCancelled() || !this.pathTracer ||
          !this.pathTracerDeferLoad) {
        return Promise.resolve();
      }
      this.coverRealtimeUntilTrace();
      return new Promise((resolve) => {
        const finish = () => {
          if (this.pathTraceLoadFrame != null) {
            cancelAnimationFrame(this.pathTraceLoadFrame);
            this.pathTraceLoadFrame = null;
          }
          if (isCancelled()) {
            this.clearTraceCover();
          }
          resolve();
        };
        let skipSettled = ignoreCurrent;
        const step = () => {
          this.pathTraceLoadFrame = null;
          if (isCancelled() || !this.pathTracer ||
              !this.pathTracerDeferLoad) {
            finish();
            return;
          }
          const composer = this.getPathTracerComposer();
          if (composer != null && composer.unavailableReason !== '') {
            finish();
            return;
          }
          if (skipSettled) {
            skipSettled = false;
          } else if (composer != null && composer.showSettledTrace()) {
            finish();
            return;
          }
          (this as any)[$needsRender]();
          this.pathTraceLoadFrame = requestAnimationFrame(step);
        };
        step();
      });
    }

    private coverRealtimeUntilTrace() {
      const slot = this.shadowRoot?.querySelector('.slot.poster') as
          HTMLElement |
          null;
      if (slot == null || this.pathTraceCovered) {
        return;
      }
      // The poster stays up until the trace is the frame on screen. Showing
      // it also marks the model hidden, and the renderer then stops after
      // the first frame, so the trace would never finish. Keep drawing
      // underneath, and stack the poster above the path-tracer canvas.
      slot.style.backgroundColor = this.traceCoverColor();
      slot.style.zIndex = '3';
      const bar = this.shadowRoot?.querySelector('.slot.progress-bar') as
          HTMLElement |
          null;
      if (bar != null) {
        bar.style.zIndex = '4';
      }
      (this as unknown as {[$modelIsRevealed]: boolean})[$modelIsRevealed] =
          true;
      this[$userInputElement].classList.add('show');
      this.pathTraceCovered = true;
      (this as any)[$needsRender]();
    }

    private clearTraceCover() {
      if (!this.pathTraceCovered) {
        return;
      }
      const slot = this.shadowRoot?.querySelector('.slot.poster') as
          HTMLElement |
          null;
      if (slot != null) {
        slot.style.backgroundColor = '';
        slot.style.zIndex = '';
      }
      const bar = this.shadowRoot?.querySelector('.slot.progress-bar') as
          HTMLElement |
          null;
      if (bar != null) {
        bar.style.zIndex = '';
      }
      this.pathTraceCovered = false;
    }

    private traceCoverColor(): string {
      let node: HTMLElement|null = this;
      while (node != null) {
        const color = getComputedStyle(node).backgroundColor;
        if (color !== '' && color !== 'transparent' &&
            color !== 'rgba(0, 0, 0, 0)') {
          return color;
        }
        node = node.parentElement;
      }
      return '#fff';
    }

    [$onModelLoad]() {
      super[$onModelLoad]();
      const src = this.src ?? '';
      if (this.pathTracerCacheSrc !== '' && this.pathTracerCacheSrc !== src &&
          this[$pathTracerComposer] instanceof LDPathTracerComposer) {
        this[$pathTracerComposer].invalidatePathTracerCache('geometry');
        this.pathTracerCacheLoadedUrl = '';
      }
      this.pathTracerCacheSrc = src;
      if (this[$pathTracerComposer] instanceof LDPathTracerComposer) {
        this[$pathTracerComposer].markSceneDirty();
      }
      if (this.pathTracer) {
        this.setupPathTracer();
        this.maybeLoadPathTracerCacheUrl();
      }
    }

    private syncPathTracerLighting() {
      const intensity = this.pathTracerEnvironmentIntensity;
      const exposure = this.pathTracerExposure;
      const url = this.pathTracerEnvironmentImage.trim();
      const apply = (environmentMap: Texture|null, environmentUrl: string) => {
        this.getPathTracerComposer()?.setPathTracerLighting({
          environmentMap,
          environmentUrl,
          environmentIntensity: intensity,
          exposure,
        });
      };
      if (url === '') {
        this.pathTracerEnvironmentToken++;
        this.releasePathTracerEnvironment();
        apply(null, '');
        return;
      }
      if (url === this.pathTracerEnvironmentLoadedUrl &&
          this.pathTracerEnvironmentMap != null) {
        apply(this.pathTracerEnvironmentMap, url);
        return;
      }
      const token = ++this.pathTracerEnvironmentToken;
      void this.loadPathTracerEnvironment(url, token);
    }

    private releasePathTracerEnvironment() {
      const renderer = (this as unknown as {
        [$renderer]: {textureUtils?: {releaseEnvironmentImage(url: string): void}};
      })[$renderer];
      const textureUtils = renderer?.textureUtils;
      if (textureUtils != null && this.pathTracerEnvironmentHold !== '') {
        textureUtils.releaseEnvironmentImage(this.pathTracerEnvironmentHold);
      }
      this.pathTracerEnvironmentHold = '';
      this.pathTracerEnvironmentLoadedUrl = '';
      this.pathTracerEnvironmentMap = null;
    }

    private async loadPathTracerEnvironment(url: string, token: number) {
      const renderer = (this as unknown as {
        [$renderer]: {
          textureUtils?: {
            retainEnvironmentImage(url: string): void,
            releaseEnvironmentImage(url: string): void,
            generateEnvironmentMapAndSkybox(
                skyboxUrl: string|null, environmentMapUrl: string|null,
                progressCallback: (progress: number) => void,
                withCredentials: boolean): Promise<{environmentMap: Texture}>,
          },
        },
        withCredentials?: boolean,
      })[$renderer];
      const textureUtils = renderer?.textureUtils;
      if (textureUtils == null) {
        return;
      }
      const retained = deserializeUrl(url) ?? url;
      textureUtils.retainEnvironmentImage(retained);
      try {
        const withCredentials =
            (this as {withCredentials?: boolean}).withCredentials === true;
        const {environmentMap} = await textureUtils.generateEnvironmentMapAndSkybox(
            null, url, () => {}, withCredentials);
        if (token !== this.pathTracerEnvironmentToken) {
          textureUtils.releaseEnvironmentImage(retained);
          return;
        }
        if (this.pathTracerEnvironmentHold !== '' &&
            this.pathTracerEnvironmentHold !== retained) {
          textureUtils.releaseEnvironmentImage(this.pathTracerEnvironmentHold);
        }
        this.pathTracerEnvironmentHold = retained;
        this.pathTracerEnvironmentLoadedUrl = url;
        this.pathTracerEnvironmentMap = environmentMap;
        this.getPathTracerComposer()?.setPathTracerLighting({
          environmentMap,
          environmentUrl: url,
          environmentIntensity: this.pathTracerEnvironmentIntensity,
          exposure: this.pathTracerExposure,
        });
      } catch (error) {
        textureUtils.releaseEnvironmentImage(retained);
        if (token === this.pathTracerEnvironmentToken) {
          console.warn(
              '[model-viewer] Path tracer environment image could not be loaded.',
              error);
        }
      }
    }

    private syncPathTracerCache() {
      this.getPathTracerComposer()?.setPathTracerCacheFlags({
        verifyFingerprint: this.pathTracerCacheVerify,
        enabled: {
          bvh: this.pathTracerCacheBvh,
          irradiance: this.pathTracerCacheIrradiance,
          materials: this.pathTracerCacheMaterials,
        },
        load: {
          bvh: this.pathTracerCacheLoadBvh,
          irradiance: this.pathTracerCacheLoadIrradiance,
          materials: this.pathTracerCacheLoadMaterials,
        },
      });
    }

    private maybeLoadPathTracerCacheUrl() {
      const url = this.pathTracerCacheUrl;
      if (url === '' || url === this.pathTracerCacheLoadedUrl) {
        return;
      }
      this.pathTracerCacheLoadedUrl = url;
      void this.loadPathTracerCache(url, {respectLoadFlags: true})
          .catch((error: unknown) => {
            console.warn(
                '[model-viewer] Path tracer cache URL could not be loaded.',
                error);
          });
    }

    private setupPathTracer() {
      const currentEffect = (this as any)[$scene].effectRenderer;
      if (currentEffect != null &&
          currentEffect !== this[$pathTracerComposer] &&
          !this.isRenderPipeline(currentEffect)) {
        console.warn(
            '[model-viewer] path-tracer requires control over the effect composer. Please remove other custom composers before enabling.');
        this.pathTracer = false;
        return;
      }

      if (!this[$pathTracerComposer]) {
        const composer =
            new LDPathTracerComposer(this.readAttributePathTracerOptions());
        composer.setBuildOptions(this.pathTracerBuildOptions);
        this[$pathTracerComposer] = composer;
        this.syncPathTracerCache();
        this.syncPathTracerLighting();
      }
      if (!this.isRenderPipeline(currentEffect)) {
        this.registerEffectComposer(this[$pathTracerComposer]!);
      }
      this.dispatchEvent(new CustomEvent(PATH_TRACER_BACKEND_CHANGE_EVENT));
      (this as any)[$needsRender]();
    }

    private teardownPathTracer() {
      if (this[$pathTracerComposer]) {
        if ((this as any)[$scene].effectRenderer ===
            this[$pathTracerComposer]) {
          this.unregisterEffectComposer();
        }
        (this[$pathTracerComposer] as LDPathTracerComposer).dispose();
        this[$pathTracerComposer] = null;
        this.dispatchEvent(new CustomEvent(PATH_TRACER_BACKEND_CHANGE_EVENT));
        (this as any)[$needsRender]();
      }
    }

    private readAttributePathTracerOptions(): PathTracerOptions {
      return {
        samples: Math.max(1, Math.floor(this.pathTracerSamples)),
        samplesThreshold:
            Math.max(1, Math.floor(this.pathTracerSamplesThreshold)),
        display: normalizePathTracerDisplay(this.pathTracerDisplay),
        fadeSeconds: Math.max(
            0,
            Number.isFinite(this.pathTracerFade) ?
                this.pathTracerFade :
                DEFAULT_PATH_TRACER_OPTIONS.fadeSeconds),
        opacity: Math.min(
            1,
            Math.max(
                0,
                Number.isFinite(this.pathTracerOpacity) ?
                    this.pathTracerOpacity :
                    DEFAULT_PATH_TRACER_OPTIONS.opacity)),
        freezeRealtime: this.pathTracerFreezeRealtime,
        coverage: this.pathTracerCoverage,
        showRegion: this.pathTracerShowRegion,
        bounces: Math.max(1, Math.floor(this.pathTracerBounces)),
        renderScale: this.pathTracerRenderScale,
        pixelRatio: this.pathTracerPixelRatio,
        tiles: parseTiles(this.pathTracerTiles),
        depthOfField: this.pathTracerDepthOfField,
        focalLength: this.pathTracerFocalLength,
        fStop: this.pathTracerFStop,
        focusDistance: this.pathTracerFocusDistance,
        apertureBlades: this.pathTracerApertureBlades,
        apertureRotation: this.pathTracerApertureRotation,
        anamorphicRatio: this.pathTracerAnamorphicRatio,
        denoise: this.pathTracerDenoise,
        denoiseSigma: this.pathTracerDenoiseSigma,
        denoiseThreshold: this.pathTracerDenoiseThreshold,
        denoiseKSigma: this.pathTracerDenoiseKSigma,
        floor: this.pathTracerFloor,
        softShadow: this.pathTracerSoftShadow,
        floorColor: normalizePathTracerFloorColor(this.pathTracerFloorColor),
        floorRoughness: clampPathTracerUnit(
            this.pathTracerFloorRoughness,
            DEFAULT_PATH_TRACER_OPTIONS.floorRoughness),
        floorMetalness: clampPathTracerUnit(
            this.pathTracerFloorMetalness,
            DEFAULT_PATH_TRACER_OPTIONS.floorMetalness),
        floorOpacity: clampPathTracerUnit(
            this.pathTracerFloorOpacity,
            DEFAULT_PATH_TRACER_OPTIONS.floorOpacity),
        paused: this.pathTracerPaused,
        frameBudget: Math.max(1, Math.floor(this.pathTracerFrameBudget)),
        multipleImportanceSampling: this.pathTracerMultipleImportanceSampling,
        randomStrategy: this.pathTracerRandom === 'sobol' ||
                this.pathTracerRandom === 'pcg' ?
            this.pathTracerRandom :
            'blue-dither',
        upscale: this.pathTracerUpscale,
        sharpness: clampPathTracerUnit(
            this.pathTracerSharpness, DEFAULT_PATH_TRACER_OPTIONS.sharpness),
        ambientOcclusionPreviewOptions:
            this.getAmbientOcclusionPreviewOptions(),
      };
    }

    private getAmbientOcclusionPreviewOptions() {
      const host = this as unknown as LDAmbientOcclusionInterface;
      if (!host.ambientOcclusion ||
          typeof host.getAmbientOcclusionOptions !== 'function') {
        return null;
      }

      return host.getAmbientOcclusionOptions();
    }

    private capturePathTracerFrameNow(options: CapturePathTracerFrameOptions):
        PathTracerPresentedFrame {
      if ((options.minPixelRatio != null && options.minPixelRatio > 0) ||
          (options.minShortSide != null && options.minShortSide > 0)) {
        throw new Error(
            'capturePathTracerFrame cannot trace a separate resolution. minPixelRatio and minShortSide would rebuild or resize the live accumulator. Set path-tracer-pixel-ratio so the on-screen trace is already that size.');
      }

      const composer = this.getPathTracerComposer();
      if (!this.pathTracer || composer == null || !composer.isReady) {
        throw new Error('Path tracer is not ready');
      }

      return composer.capturePresentedFrame({
        fileType: options.fileType,
        encoderOptions: options.encoderOptions,
      });
    }

    setPathTracerLightRig(rig: PathTracerLightRig|null): void {
      const scene = this[$scene];
      if (this[$pathTracerLightRig] != null) {
        scene.remove(this[$pathTracerLightRig]);
        this[$pathTracerLightRig] = null;
      }
      if (rig != null) {
        const root = createStudioLightRig(rig);
        scene.add(root);
        root.updateWorldMatrix(true, true);
        this[$pathTracerLightRig] = root;
        if (typeof rig.environmentIntensity === 'number' &&
            Number.isFinite(rig.environmentIntensity)) {
          this.setAttribute(
              'path-tracer-environment-intensity',
              String(rig.environmentIntensity));
        }
        if (typeof rig.exposure === 'number' && Number.isFinite(rig.exposure)) {
          this.setAttribute('path-tracer-exposure', String(rig.exposure));
        }
        if (typeof rig.toneMapping === 'string' && rig.toneMapping.length > 0) {
          if (!toneMappingBeforeRig.has(this)) {
            toneMappingBeforeRig.set(this, this.getAttribute('tone-mapping'));
          }
          if (this.getAttribute('tone-mapping') !== rig.toneMapping) {
            this.setAttribute('tone-mapping', rig.toneMapping);
          }
        }
      } else if (toneMappingBeforeRig.has(this)) {
        const previous = toneMappingBeforeRig.get(this);
        toneMappingBeforeRig.delete(this);
        if (previous == null) {
          this.removeAttribute('tone-mapping');
        } else {
          this.setAttribute('tone-mapping', previous);
        }
        this.removeAttribute('path-tracer-environment-intensity');
        this.removeAttribute('path-tracer-exposure');
      }
      if (this[$pathTracerComposer] instanceof LDPathTracerComposer) {
        this[$pathTracerComposer].markSceneDirty();
      }
      (this as any)[$needsRender]();
    }

    private isRenderPipeline(effect: unknown): boolean {
      return typeof (effect as {
               hasAmbientOcclusion?: unknown
             })?.hasAmbientOcclusion === 'function' &&
          typeof (effect as {hasPathTracer?: unknown})?.hasPathTracer ===
          'function';
    }
  }

  return LDPathTracerModelViewerElement as Constructor<LDPathTracerInterface>&
      T;
};

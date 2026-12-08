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

import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  CineonToneMapping,
  ColorManagement,
  CustomToneMapping,
  GLSL3,
  LinearToneMapping,
  NeutralToneMapping,
  RawShaderMaterial,
  ReinhardToneMapping,
  SRGBColorSpace,
  SRGBTransfer,
  ToneMapping,
  Uniform,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import {FullScreenQuad, Pass} from 'three/examples/jsm/postprocessing/Pass.js';

import {buildFilmicToneMappingPars, ensureFilmicTextures} from '../filmic-high-contrast.js';

const vertexShader = /* glsl */ `
precision highp float;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;

in vec3 position;
in vec2 uv;

out vec2 vUv;

void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const buildFragmentShader = (useFilmic: boolean): string => /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
${useFilmic ? 'precision highp sampler3D;' : ''}

uniform sampler2D tDiffuse;

${useFilmic ? buildFilmicToneMappingPars() : '#include <tonemapping_pars_fragment>'}
#include <colorspace_pars_fragment>

in vec2 vUv;
out vec4 fragColor;

void main() {
	fragColor = texture( tDiffuse, vUv );

	#ifdef LINEAR_TONE_MAPPING
		fragColor.rgb = LinearToneMapping( fragColor.rgb );
	#elif defined( REINHARD_TONE_MAPPING )
		fragColor.rgb = ReinhardToneMapping( fragColor.rgb );
	#elif defined( CINEON_TONE_MAPPING )
		fragColor.rgb = CineonToneMapping( fragColor.rgb );
	#elif defined( ACES_FILMIC_TONE_MAPPING )
		fragColor.rgb = ACESFilmicToneMapping( fragColor.rgb );
	#elif defined( AGX_TONE_MAPPING )
		fragColor.rgb = AgXToneMapping( fragColor.rgb );
	#elif defined( NEUTRAL_TONE_MAPPING )
		fragColor.rgb = NeutralToneMapping( fragColor.rgb );
	#elif defined( CUSTOM_TONE_MAPPING )
		fragColor.rgb = CustomToneMapping( fragColor.rgb );
	#endif

	#ifdef SRGB_TRANSFER
		fragColor = sRGBTransferOETF( fragColor );
	#endif
}
`;

const usesSRGBTransfer = (colorSpace: string): boolean => {
  const cm = ColorManagement as unknown as {
    getTransfer?: (cs: string) => unknown;
  };
  if (typeof cm.getTransfer === 'function') {
    return cm.getTransfer(colorSpace) === SRGBTransfer;
  }
  return colorSpace === SRGBColorSpace;
};

export class LDOutputPass extends Pass {
  readonly isOutputPass = true;
  uniforms: {[uniform: string]: Uniform};
  material: RawShaderMaterial;
  _fsQuad: FullScreenQuad;

  private _outputColorSpace: string | null = null;
  private _toneMapping: ToneMapping | null = null;

  constructor() {
    super();

    this.uniforms = {
      tDiffuse: new Uniform(null),
      toneMappingExposure: new Uniform(1),
    };

    this.material = new RawShaderMaterial({
      name: 'LDOutputShader',
      glslVersion: GLSL3,
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader: buildFragmentShader(false),
    });

    this._fsQuad = new FullScreenQuad(this.material);
  }

  get fsQuad(): FullScreenQuad {
    return this._fsQuad;
  }

  render(
      renderer: WebGLRenderer,
      writeBuffer: WebGLRenderTarget,
      readBuffer: WebGLRenderTarget,
      _deltaTime?: number,
      _maskActive?: boolean): void {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;

    if (this._outputColorSpace !== renderer.outputColorSpace ||
        this._toneMapping !== renderer.toneMapping) {
      const wasFilmic = this._toneMapping === CustomToneMapping;
      this._outputColorSpace = renderer.outputColorSpace;
      this._toneMapping = renderer.toneMapping;
      const isFilmic = this._toneMapping === CustomToneMapping;

      const defines: Record<string, string> = {};

      if (usesSRGBTransfer(this._outputColorSpace)) {
        defines.SRGB_TRANSFER = '';
      }

      if (this._toneMapping === LinearToneMapping) {
        defines.LINEAR_TONE_MAPPING = '';
      } else if (this._toneMapping === ReinhardToneMapping) {
        defines.REINHARD_TONE_MAPPING = '';
      } else if (this._toneMapping === CineonToneMapping) {
        defines.CINEON_TONE_MAPPING = '';
      } else if (this._toneMapping === ACESFilmicToneMapping) {
        defines.ACES_FILMIC_TONE_MAPPING = '';
      } else if (this._toneMapping === AgXToneMapping) {
        defines.AGX_TONE_MAPPING = '';
      } else if (this._toneMapping === NeutralToneMapping) {
        defines.NEUTRAL_TONE_MAPPING = '';
      } else if (this._toneMapping === CustomToneMapping) {
        defines.CUSTOM_TONE_MAPPING = '';
      }

      this.material.defines = defines;
      if (isFilmic !== wasFilmic) {
        this.material.fragmentShader = buildFragmentShader(isFilmic);
      }
      this.material.needsUpdate = true;
    }

    if (this._toneMapping === CustomToneMapping) {
      const {desat, contrast} = ensureFilmicTextures();
      if (!this.uniforms.filmicDesat) {
        this.uniforms.filmicDesat = new Uniform(desat);
      } else {
        this.uniforms.filmicDesat.value = desat;
      }
      if (!this.uniforms.filmicContrast) {
        this.uniforms.filmicContrast = new Uniform(contrast);
      } else {
        this.uniforms.filmicContrast.value = contrast;
      }
    }

    if (this.renderToScreen === true) {
      renderer.setRenderTarget(null);
      this._fsQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) {
        renderer.clear(
            renderer.autoClearColor,
            renderer.autoClearDepth,
            renderer.autoClearStencil);
      }
      this._fsQuad.render(renderer);
    }
  }

  dispose(): void {
    this.material.dispose();
    this._fsQuad.dispose();
  }
}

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

import {GLSL3, NoToneMapping, RawShaderMaterial, Texture, Uniform, WebGLRenderTarget} from 'three';
import {FullScreenQuad, Pass} from 'three/examples/jsm/postprocessing/Pass.js';

import {ensureFilmicTextures} from '../filmic-high-contrast.js';

const vertexShader = /* glsl */ `
#version 300 es
precision highp float;
precision highp int;

in vec3 position;
in vec2 uv;

out vec2 vUv;

void main() {
	vUv = uv;
	gl_Position = vec4(position, 1.0);
}
`;

const fragmentShaderBase = /* glsl */ `
#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;

uniform sampler2D tDiffuse;
uniform float toneMappingExposure;

in vec2 vUv;
out vec4 fragColor;
`;

const filmicUniforms = /* glsl */ `
uniform sampler3D filmicDesat;
uniform sampler2D filmicContrast;
`;

const filmicFunction = /* glsl */ `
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

const toneMappingFunctions = /* glsl */ `
vec3 LinearToneMapping(vec3 color) {
	return toneMappingExposure * color;
}

vec3 ReinhardToneMapping(vec3 color) {
	color *= toneMappingExposure;
	return clamp(color / (vec3(1.0) + color), vec3(0.0), vec3(1.0));
}

vec3 CineonToneMapping(vec3 color) {
	color *= toneMappingExposure;
	color = max(vec3(0.0), color - 0.004);
	return pow((color * (6.2 * color + 0.5)) / (color * (6.2 * color + 1.7) + 0.06), vec3(2.2));
}

vec3 ACESFilmicToneMapping(vec3 color) {
	color *= toneMappingExposure;
	return clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), vec3(0.0), vec3(1.0));
}

vec3 AgXToneMapping(vec3 color) {
	const mat3 AgXInsetMatrix = mat3(
		vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
		vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
		vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859)
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
		vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
		vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405)
	);
	const float AgxMinEv = -12.47393;
	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = AgXInsetMatrix * color;
	color = max(color, 1e-10);
	color = log2(color);
	color = (color - AgxMinEv) / (AgxMaxEv - AgxMinEv);
	color = clamp(color, 0.0, 1.0);
	color = pow(color, vec3(2.2));
	color = AgXOutsetMatrix * color;
	color = pow(max(vec3(0.0), color), vec3(2.2));
	return color;
}

vec3 NeutralToneMapping(vec3 color) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min(color.r, min(color.g, color.b));
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max(color.r, max(color.g, color.b));
	if (peak < StartCompression) return color;
	float d = 1.0 - StartCompression;
	float newPeak = 1.0 - d * d / (peak + d - StartCompression);
	color *= newPeak / peak;
	float g = 1.0 - 1.0 / (Desaturation * (peak - newPeak) + 1.0);
	return mix(color, vec3(newPeak), g);
}
`;

const srgbTransfer = /* glsl */ `
vec3 LinearTosRGB(vec3 value) {
	return mix(
		value * 12.92,
		pow(value, vec3(1.0 / 2.4)) * 1.055 - 0.055,
		step(vec3(0.0031308), value)
	);
}
`;

export class LDOutputPass extends Pass {
  material: RawShaderMaterial;
  _fsQuad: FullScreenQuad;

  constructor() {
    super();

    this.material = new RawShaderMaterial({
      glslVersion: GLSL3,
      uniforms: {
        tDiffuse: new Uniform(null),
        toneMappingExposure: new Uniform(1),
      },
      vertexShader,
      fragmentShader: fragmentShaderBase + toneMappingFunctions + srgbTransfer +
          `
void main() {
	vec4 texel = texture(tDiffuse, vUv);
	#ifdef LINEAR_TONE_MAPPING
		vec3 color = LinearToneMapping(texel.rgb);
	#elif defined(REINHARD_TONE_MAPPING)
		vec3 color = ReinhardToneMapping(texel.rgb);
	#elif defined(CINEON_TONE_MAPPING)
		vec3 color = CineonToneMapping(texel.rgb);
	#elif defined(ACES_FILMIC_TONE_MAPPING)
		vec3 color = ACESFilmicToneMapping(texel.rgb);
	#elif defined(AGX_TONE_MAPPING)
		vec3 color = AgXToneMapping(texel.rgb);
	#elif defined(NEUTRAL_TONE_MAPPING)
		vec3 color = NeutralToneMapping(texel.rgb);
	#else
		vec3 color = texel.rgb;
	#endif
	#ifdef SRGB_TRANSFER
		color = LinearTosRGB(color);
	#endif
	fragColor = vec4(color, texel.a);
}
`,
    });

    this._fsQuad = new FullScreenQuad(this.material);
  }

  get fsQuad(): FullScreenQuad {
    return this._fsQuad;
  }

  render(
      renderer: any, writeBuffer: WebGLRenderTarget,
      readBuffer: WebGLRenderTarget): void {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.toneMappingExposure.value =
        renderer.toneMappingExposure;

    const toneMapping = renderer.toneMapping;
    const outputColorSpace = renderer.outputColorSpace;
    const defines = this.material.defines || {};

    delete defines.LINEAR_TONE_MAPPING;
    delete defines.REINHARD_TONE_MAPPING;
    delete defines.CINEON_TONE_MAPPING;
    delete defines.ACES_FILMIC_TONE_MAPPING;
    delete defines.AGX_TONE_MAPPING;
    delete defines.NEUTRAL_TONE_MAPPING;
    delete defines.CUSTOM_TONE_MAPPING;
    delete defines.SRGB_TRANSFER;

    if (toneMapping === 1) {
      defines.LINEAR_TONE_MAPPING = '';
    } else if (toneMapping === 2) {
      defines.REINHARD_TONE_MAPPING = '';
    } else if (toneMapping === 3) {
      defines.CINEON_TONE_MAPPING = '';
    } else if (toneMapping === 4) {
      defines.ACES_FILMIC_TONE_MAPPING = '';
    } else if (toneMapping === 5) {
      defines.AGX_TONE_MAPPING = '';
    } else if (toneMapping === 6) {
      defines.NEUTRAL_TONE_MAPPING = '';
    } else if (toneMapping === 7) {
      defines.CUSTOM_TONE_MAPPING = '';
    }

    if (outputColorSpace === 'srgb') {
      defines.SRGB_TRANSFER = '';
    }

    const needsRebuild = !this.material.defines ||
        JSON.stringify(defines) !== JSON.stringify(this.material.defines);

    if (needsRebuild) {
      this.material.defines = defines;
      if (toneMapping === 7) {
        this.material.fragmentShader = fragmentShaderBase + filmicUniforms +
            filmicFunction + toneMappingFunctions + srgbTransfer +
            `
void main() {
	vec4 texel = texture(tDiffuse, vUv);
	#ifdef CUSTOM_TONE_MAPPING
		vec3 color = CustomToneMapping(texel.rgb);
	#else
		vec3 color = texel.rgb;
	#endif
	#ifdef SRGB_TRANSFER
		color = LinearTosRGB(color);
	#endif
	fragColor = vec4(color, texel.a);
}
`;
      } else {
        this.material.fragmentShader = fragmentShaderBase +
            toneMappingFunctions + srgbTransfer +
            `
void main() {
	vec4 texel = texture(tDiffuse, vUv);
	#ifdef LINEAR_TONE_MAPPING
		vec3 color = LinearToneMapping(texel.rgb);
	#elif defined(REINHARD_TONE_MAPPING)
		vec3 color = ReinhardToneMapping(texel.rgb);
	#elif defined(CINEON_TONE_MAPPING)
		vec3 color = CineonToneMapping(texel.rgb);
	#elif defined(ACES_FILMIC_TONE_MAPPING)
		vec3 color = ACESFilmicToneMapping(texel.rgb);
	#elif defined(AGX_TONE_MAPPING)
		vec3 color = AgXToneMapping(texel.rgb);
	#elif defined(NEUTRAL_TONE_MAPPING)
		vec3 color = NeutralToneMapping(texel.rgb);
	#else
		vec3 color = texel.rgb;
	#endif
	#ifdef SRGB_TRANSFER
		color = LinearTosRGB(color);
	#endif
	fragColor = vec4(color, texel.a);
}
`;
      }
      this.material.needsUpdate = true;
    }

    if (toneMapping === 7) {
      const {desat, contrast} = ensureFilmicTextures();
      if (!this.material.uniforms.filmicDesat) {
        this.material.uniforms.filmicDesat = new Uniform(desat);
      } else {
        this.material.uniforms.filmicDesat.value = desat;
      }
      if (!this.material.uniforms.filmicContrast) {
        this.material.uniforms.filmicContrast = new Uniform(contrast);
      } else {
        this.material.uniforms.filmicContrast.value = contrast;
      }
    }

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
      this._fsQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
      this._fsQuad.render(renderer);
    }
  }

  dispose(): void {
    this.material.dispose();
    this._fsQuad.dispose();
  }
}

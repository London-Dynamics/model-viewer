/* @license
 * Copyright 2026 London Dynamics. All Rights Reserved.
 */

import {expect} from 'chai';
import {MeshStandardMaterial, ShaderChunk} from 'three';

import {applyFilmicToMaterial, buildFilmicToneMappingPars} from '../../three-components/filmic-high-contrast.js';

suite('filmic-high-contrast', () => {
  test('importing does not mutate global ShaderChunk', () => {
    const original = ShaderChunk.tonemapping_pars_fragment;
    expect(original).to.not.include('filmicDesat');
    expect(original).to.not.include('filmicContrast');
  });

  test('importing does not mutate Material.prototype.onBeforeCompile', () => {
    const material = new MeshStandardMaterial();
    const original = material.onBeforeCompile;
    expect(original.toString()).to.not.include('filmicDesat');
    expect(original.toString()).to.not.include('filmicContrast');
  });

  test('buildFilmicToneMappingPars finds CustomToneMapping stub', () => {
    expect(() => buildFilmicToneMappingPars()).to.not.throw();
    const chunk = buildFilmicToneMappingPars();
    expect(chunk).to.include('uniform sampler3D filmicDesat');
    expect(chunk).to.include('uniform sampler2D filmicContrast');
    expect(chunk).to.include('filmicDesatSample');
    expect(chunk).to.include('filmicContrastSample');
    expect(chunk).to.not.include(
        'vec3 CustomToneMapping( vec3 color ) { return color; }');
  });

  test('applyFilmicToMaterial is idempotent', () => {
    const material = new MeshStandardMaterial();
    const beforeCompile1 = material.onBeforeCompile;
    const cacheKey1 = material.customProgramCacheKey();

    applyFilmicToMaterial(material);
    const beforeCompile2 = material.onBeforeCompile;
    const cacheKey2 = material.customProgramCacheKey();

    expect(beforeCompile2).to.not.equal(beforeCompile1);
    expect(cacheKey2).to.not.equal(cacheKey1);
    expect(cacheKey2).to.include('|ld-filmic');

    applyFilmicToMaterial(material);
    const beforeCompile3 = material.onBeforeCompile;
    const cacheKey3 = material.customProgramCacheKey();

    expect(beforeCompile3).to.equal(beforeCompile2);
    expect(cacheKey3).to.equal(cacheKey2);
  });

  test('applyFilmicToMaterial chains existing onBeforeCompile', () => {
    const material = new MeshStandardMaterial();
    let called = false;
    material.onBeforeCompile = () => {
      called = true;
    };
    applyFilmicToMaterial(material);

    material.onBeforeCompile({} as any, {} as any);
    expect(called).to.equal(true);
  });

  test('applyFilmicToMaterial skips toneMapped false', () => {
    const material = new MeshStandardMaterial();
    material.toneMapped = false;
    const beforeCompile = material.onBeforeCompile;
    applyFilmicToMaterial(material);
    expect(material.onBeforeCompile).to.equal(beforeCompile);
  });
});

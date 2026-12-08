/* @license
 * Copyright 2026 London Dynamics. All Rights Reserved.
 */

import {expect} from 'chai';
import {ACESFilmicToneMapping, AgXToneMapping, BoxGeometry, CustomToneMapping, Mesh, MeshStandardMaterial, NeutralToneMapping, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer, WebGLRenderTarget} from 'three';

import {LDOutputPass} from '../../../three-components/postprocessing/LDOutputPass.js';

const checkCompileStatus = (renderer: WebGLRenderer): {
  valid: boolean,
  failed: string[]
} => {
  const info = renderer.info;
  const programs = (info as any).programs || [];
  const failed: string[] = [];

  for (const program of programs) {
    const webglProgram = (program as any).program;
    if (!webglProgram) {
      continue;
    }
    const gl = renderer.getContext();
    const linked = gl.getProgramParameter(webglProgram, gl.LINK_STATUS);
    if (!linked) {
      const name = (program as any).name || 'unknown';
      failed.push(name);
    }
  }

  return {valid: failed.length === 0, failed};
};

const checkGLError = (renderer: WebGLRenderer): {
  hasError: boolean,
  errorCode: number | null
} => {
  const gl = renderer.getContext();
  const error = gl.getError();
  return {hasError: error !== gl.NO_ERROR, errorCode: error};
};

suite('LDOutputPass compile', () => {
  let renderer: WebGLRenderer;
  let scene: Scene;
  let camera: PerspectiveCamera;
  let renderTarget: WebGLRenderTarget;
  let writeTarget: WebGLRenderTarget;

  setup(() => {
    renderer = new WebGLRenderer();
    renderer.setSize(64, 64);
    scene = new Scene();
    camera = new PerspectiveCamera(50, 1, 0.1, 10);
    camera.position.z = 2;

    const geometry = new BoxGeometry(0.5, 0.5, 0.5);
    const material = new MeshStandardMaterial({color: 0x888888});
    const mesh = new Mesh(geometry, material);
    scene.add(mesh);

    renderTarget = new WebGLRenderTarget(64, 64);
    writeTarget = new WebGLRenderTarget(64, 64);
  });

  teardown(() => {
    writeTarget.dispose();
    renderTarget.dispose();
    renderer.dispose();
  });

  test('renders Neutral without GL errors', () => {
    renderer.toneMapping = NeutralToneMapping;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMappingExposure = 1;

    const outputPass = new LDOutputPass();
    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);

    outputPass.render(renderer, writeTarget, renderTarget);

    const compileResult = checkCompileStatus(renderer);
    expect(compileResult.valid).to.equal(
        true, `Failed programs: ${compileResult.failed.join(', ')}`);

    const errorResult = checkGLError(renderer);
    expect(errorResult.hasError).to.equal(
        false, `GL error code: ${errorResult.errorCode}`);

    outputPass.dispose();
  });

  test('renders ACES Filmic without GL errors', () => {
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMappingExposure = 1;

    const outputPass = new LDOutputPass();
    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);

    outputPass.render(renderer, writeTarget, renderTarget);

    const compileResult = checkCompileStatus(renderer);
    expect(compileResult.valid).to.equal(
        true, `Failed programs: ${compileResult.failed.join(', ')}`);

    const errorResult = checkGLError(renderer);
    expect(errorResult.hasError).to.equal(
        false, `GL error code: ${errorResult.errorCode}`);

    outputPass.dispose();
  });

  test('renders AgX without GL errors', () => {
    renderer.toneMapping = AgXToneMapping;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMappingExposure = 1;

    const outputPass = new LDOutputPass();
    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);

    outputPass.render(renderer, writeTarget, renderTarget);

    const compileResult = checkCompileStatus(renderer);
    expect(compileResult.valid).to.equal(
        true, `Failed programs: ${compileResult.failed.join(', ')}`);

    const errorResult = checkGLError(renderer);
    expect(errorResult.hasError).to.equal(
        false, `GL error code: ${errorResult.errorCode}`);

    outputPass.dispose();
  });

  test('renders Custom (filmic) without GL errors', () => {
    renderer.toneMapping = CustomToneMapping;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMappingExposure = 1;

    const outputPass = new LDOutputPass();
    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);

    outputPass.render(renderer, writeTarget, renderTarget);

    const compileResult = checkCompileStatus(renderer);
    expect(compileResult.valid).to.equal(
        true, `Failed programs: ${compileResult.failed.join(', ')}`);

    const errorResult = checkGLError(renderer);
    expect(errorResult.hasError).to.equal(
        false, `GL error code: ${errorResult.errorCode}`);

    outputPass.dispose();
  });
});

/* @license
 * Copyright 2026 London Dynamics. All Rights Reserved.
 */

import {expect} from 'chai';

import {$renderer} from '../../model-viewer-base.js';
import {ModelViewerElement} from '../../model-viewer.js';
import {waitForEvent} from '../../utilities.js';
import {assetPath, rafPasses} from '../helpers.js';

const waitFrames = async (count: number = 6) => {
  for (let i = 0; i < count; i++) {
    await rafPasses();
  }
};

const readPixels = (element: ModelViewerElement): Uint8Array => {
  const context = element[$renderer].threeRenderer.getContext();
  const width = context.drawingBufferWidth;
  const height = context.drawingBufferHeight;
  const pixels = new Uint8Array(width * height * 4);
  context.readPixels(
      0, 0, width, height, context.RGBA, context.UNSIGNED_BYTE, pixels);
  return pixels;
};

const averageRgbDiff = (left: Uint8Array, right: Uint8Array): number => {
  expect(left.length).to.equal(right.length);

  let total = 0;
  for (let i = 0; i < left.length; i += 4) {
    total += Math.abs(left[i] - right[i]);
    total += Math.abs(left[i + 1] - right[i + 1]);
    total += Math.abs(left[i + 2] - right[i + 2]);
  }

  return total / ((left.length / 4) * 3);
};

const averageLuminance = (pixels: Uint8Array): number => {
  let total = 0;
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) {
      continue;
    }
    total += pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 +
        pixels[i + 2] * 0.0722;
    count++;
  }
  return count === 0 ? 0 : total / count;
};

const checkGLError = (element: ModelViewerElement):
    {hasError: boolean, errorCode: number | null} => {
      const gl = element[$renderer].threeRenderer.getContext();
      const error = gl.getError();
      return {hasError: error !== gl.NO_ERROR, errorCode: error};
    };

const checkCompileStatus = (element: ModelViewerElement): {
  valid: boolean,
  failed: string[]
} => {
  const info = element[$renderer].threeRenderer.info;
  const programs = (info as any).programs || [];
  const failed: string[] = [];

  for (const program of programs) {
    const webglProgram = (program as any).program;
    if (!webglProgram) {
      continue;
    }
    const gl = element[$renderer].threeRenderer.getContext();
    const linked = gl.getProgramParameter(webglProgram, gl.LINK_STATUS);
    if (!linked) {
      const name = (program as any).name || 'unknown';
      failed.push(name);
    }
  }

  return {valid: failed.length === 0, failed};
};

suite('LD Bloom Render', () => {
  let element: ModelViewerElement;

  setup(() => {
    element = new ModelViewerElement();
    element.style.width = '100px';
    element.style.height = '100px';
    document.body.appendChild(element);
  });

  teardown(() => {
    element.remove();
  });

  test('neutral tone mapping with bloom off renders without GL errors',
       async () => {
         element.src = assetPath('models/Astronaut.glb');
         element.setAttribute('tone-mapping', 'neutral');
         element.bloom = true;
         element.bloomStrength = 0;

         await waitForEvent(element, 'load');
         await waitFrames();

         const errorResult = checkGLError(element);
         expect(errorResult.hasError).to.equal(
             false, `GL error code: ${errorResult.errorCode}`);

         const compileResult = checkCompileStatus(element);
         expect(compileResult.valid).to.equal(
             true, `Failed programs: ${compileResult.failed.join(', ')}`);

         const pixels = readPixels(element);
         const luminance = averageLuminance(pixels);
         expect(luminance).to.be.greaterThan(0, 'Canvas is blank');
       });

  test('neutral tone mapping with bloom default renders without GL errors',
       async () => {
         element.src = assetPath('models/Astronaut.glb');
         element.setAttribute('tone-mapping', 'neutral');
         element.bloom = true;

         await waitForEvent(element, 'load');
         await waitFrames();

         const errorResult = checkGLError(element);
         expect(errorResult.hasError).to.equal(
             false, `GL error code: ${errorResult.errorCode}`);

         const compileResult = checkCompileStatus(element);
         expect(compileResult.valid).to.equal(
             true, `Failed programs: ${compileResult.failed.join(', ')}`);

         const pixels = readPixels(element);
         const luminance = averageLuminance(pixels);
         expect(luminance).to.be.greaterThan(0, 'Canvas is blank');
       });

  test('filmic tone mapping with bloom off renders without GL errors',
       async () => {
         element.src = assetPath('models/Astronaut.glb');
         element.setAttribute('tone-mapping', 'filmic-high-contrast');
         element.bloom = true;
         element.bloomStrength = 0;

         await waitForEvent(element, 'load');
         await waitFrames();

         const errorResult = checkGLError(element);
         expect(errorResult.hasError).to.equal(
             false, `GL error code: ${errorResult.errorCode}`);

         const compileResult = checkCompileStatus(element);
         expect(compileResult.valid).to.equal(
             true, `Failed programs: ${compileResult.failed.join(', ')}`);

         const pixels = readPixels(element);
         const luminance = averageLuminance(pixels);
         expect(luminance).to.be.greaterThan(0, 'Canvas is blank');
       });

  test('filmic tone mapping with bloom default renders without GL errors',
       async () => {
         element.src = assetPath('models/Astronaut.glb');
         element.setAttribute('tone-mapping', 'filmic-high-contrast');
         element.bloom = true;

         await waitForEvent(element, 'load');
         await waitFrames();

         const errorResult = checkGLError(element);
         expect(errorResult.hasError).to.equal(
             false, `GL error code: ${errorResult.errorCode}`);

         const compileResult = checkCompileStatus(element);
         expect(compileResult.valid).to.equal(
             true, `Failed programs: ${compileResult.failed.join(', ')}`);

         const pixels = readPixels(element);
         const luminance = averageLuminance(pixels);
         expect(luminance).to.be.greaterThan(0, 'Canvas is blank');
       });

  test('bloom strength 0 approximates bloom off', async () => {
    element.src = assetPath('models/Astronaut.glb');
    element.setAttribute('tone-mapping', 'neutral');

    await waitForEvent(element, 'load');

    element.bloom = false;
    await waitFrames();
    const bloomOffPixels = readPixels(element);

    element.bloom = true;
    element.bloomStrength = 0;
    await waitFrames();
    const bloomStrength0Pixels = readPixels(element);

    const diff = averageRgbDiff(bloomOffPixels, bloomStrength0Pixels);
    expect(diff).to.be.lessThan(5, 'Bloom strength 0 differs from bloom off');
  });

  test('filmic differs from neutral', async () => {
    element.src = assetPath('models/Astronaut.glb');
    element.bloom = true;

    await waitForEvent(element, 'load');

    element.setAttribute('tone-mapping', 'neutral');
    await waitFrames();
    const neutralPixels = readPixels(element);

    element.setAttribute('tone-mapping', 'filmic-high-contrast');
    await waitFrames();
    const filmicPixels = readPixels(element);

    const diff = averageRgbDiff(neutralPixels, filmicPixels);
    expect(diff).to.be.greaterThan(
        10, 'Filmic should differ from neutral tone mapping');
  });

  test('filmic with bloom, AO, and outline renders without GL errors',
       async () => {
         element.src = assetPath('models/Astronaut.glb');
         element.setAttribute('tone-mapping', 'filmic-high-contrast');
         element.bloom = true;
         element.ambientOcclusion = true;
         (element as unknown as {selectionOutlineMode: string})
             .selectionOutlineMode = 'always';

         await waitForEvent(element, 'load');
         await waitFrames();

         const errorResult = checkGLError(element);
         expect(errorResult.hasError).to.equal(
             false, `GL error code: ${errorResult.errorCode}`);

         const compileResult = checkCompileStatus(element);
         expect(compileResult.valid).to.equal(
             true, `Failed programs: ${compileResult.failed.join(', ')}`);

         const pixels = readPixels(element);
         const luminance = averageLuminance(pixels);
         expect(luminance).to.be.greaterThan(0, 'Canvas is blank');
       });
});

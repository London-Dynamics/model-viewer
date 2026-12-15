/* @license
 * Copyright 2026 London Dynamics. All Rights Reserved.
 */

import {expect} from 'chai';
import {BufferAttribute, CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, Object3D,} from 'three';

import {LDUnderlaysMixin} from '../../features/ld-underlays/index.js';
import {computeDownscaledSize, computeUnderlayCorners, invertPlanToImage, PlanToImageMatrix, Underlay,} from '../../features/ld-underlays/underlay-math.js';
import {$renderer, $scene} from '../../model-viewer-base.js';
import {ModelViewerElement} from '../../model-viewer.js';

function makeDataUrl(width: number, height: number, fill: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, width, height);
  return canvas.toDataURL('image/png');
}

async function waitUntil(
    predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = performance.now();
  while (!predicate()) {
    if (performance.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for underlay condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

function getUnderlaysContainer(element: ModelViewerElement): Object3D|null {
  const scene = (element as any)[$scene];
  return scene.target.children.find(
             (child: Object3D) => child.name === 'ld-underlays') ??
      null;
}

function getUnderlayMesh(element: ModelViewerElement, id: string): Mesh|null {
  const container = getUnderlaysContainer(element);
  if (!container) {
    return null;
  }
  return (container.children.find(
              (child: Object3D) => child.name === `ld-underlay:${id}`) as
          Mesh) ??
      null;
}

suite('ld-underlays math', () => {
  test('inverts axis-aligned and y-flipped planToImage matrices', () => {
    // px = 40*x - 40, py = -40*y + 600
    const m: PlanToImageMatrix = [40, 0, 0, -40, -40, 600];
    const inv = invertPlanToImage(m);
    expect(inv).to.not.equal(null);

    const corners = computeUnderlayCorners(240, 240, m);
    expect(corners).to.not.equal(null);
    // (0, 0) -> x = 1, y = 15
    expect(corners!.topLeft[0]).to.be.closeTo(1, 1e-6);
    expect(corners!.topLeft[1]).to.be.closeTo(15, 1e-6);
    // (240, 240) -> x = 7, y = 9
    expect(corners!.bottomRight[0]).to.be.closeTo(7, 1e-6);
    expect(corners!.bottomRight[1]).to.be.closeTo(9, 1e-6);
  });

  test('inverts general affine matrices with rotation and shear', () => {
    const theta = Math.PI / 6;  // 30 deg
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const scaleX = 20;
    const scaleY = 25;
    const shear = 5;
    // Linear part: [a, c; b, d]
    const a = cos * scaleX;
    const b = sin * scaleX;
    const c = -sin * scaleY + shear;
    const d = cos * scaleY;
    const e = 12;
    const f = -30;
    const m: PlanToImageMatrix = [a, b, c, d, e, f];

    const inv = invertPlanToImage(m);
    expect(inv).to.not.equal(null);

    // Round-trip test: plan -> image -> plan
    const [ia, ib, ic, id, ie, ifVal] = inv!;
    const planPoints: Array<[number, number]> = [
      [0, 0],
      [3.5, -2.25],
      [-7, 4.1],
    ];
    for (const [x, y] of planPoints) {
      const px = a * x + c * y + e;
      const py = b * x + d * y + f;
      const rx = ia * px + ic * py + ie;
      const ry = ib * px + id * py + ifVal;
      expect(rx).to.be.closeTo(x, 1e-6);
      expect(ry).to.be.closeTo(y, 1e-6);
    }
  });

  test('returns null for singular matrices or invalid dimensions', () => {
    expect(invertPlanToImage([10, 20, 5, 10, 0, 0])).to.equal(null);
    expect(invertPlanToImage([0, 0, 0, 0, 1, 2])).to.equal(null);
    expect(computeUnderlayCorners(0, 100, [10, 0, 0, 10, 0, 0])).to.equal(null);
    expect(computeUnderlayCorners(100, -5, [10, 0, 0, 10, 0, 0]))
        .to.equal(null);
  });

  test('applies plan-to-world centring offset to mapped corners', () => {
    const m: PlanToImageMatrix = [10, 0, 0, 10, 0, 0];
    const corners = computeUnderlayCorners(100, 50, m, [-5, -2.5]);
    expect(corners).to.not.equal(null);
    expect(corners!.topLeft).to.deep.equal([-5, -2.5]);
    expect(corners!.topRight).to.deep.equal([5, -2.5]);
    expect(corners!.bottomLeft).to.deep.equal([-5, 2.5]);
    expect(corners!.bottomRight).to.deep.equal([5, 2.5]);
  });

  test('computes aspect-preserving downscaled size when exceeding maxTextureSize',
       () => {
         expect(computeDownscaledSize(8192, 4096, 4096)).to.deep.equal({
           width: 4096,
           height: 2048,
           downscaled: true,
         });
         expect(computeDownscaledSize(2048, 1024, 4096)).to.deep.equal({
           width: 2048,
           height: 1024,
           downscaled: false,
         });
       });
});

suite('LDUnderlaysMixin', () => {
  let element: ModelViewerElement;
  const redUrl = makeDataUrl(32, 16, '#cc3333');
  const blueUrl = makeDataUrl(32, 16, '#3366cc');

  setup(() => {
    element = new ModelViewerElement();
    document.body.appendChild(element);
  });

  teardown(() => {
    if (element.parentElement) {
      element.parentElement.removeChild(element);
    }
  });

  test('exposes underlays as a JS-only property not reflected to attributes',
       async () => {
         element.setAttribute('underlays', '[]');
         await element.updateComplete;
         expect(element.underlays).to.equal(undefined);

         const items: Underlay[] = [
           {
             id: 'plan-1',
             src: redUrl,
             width: 32,
             height: 16,
             planToImage: [10, 0, 0, 10, 0, 0],
           },
         ];
         element.underlays = items;
         await element.updateComplete;
         expect(element.getAttribute('underlays')).to.equal('[]');
       });

  test('handles pre-upgrade property assignment before customElements.define',
       async () => {
         const tag = `mv-underlay-preupgrade-${Date.now()}-${
             Math.floor(Math.random() * 10000)}`;
         const el = document.createElement(tag) as ModelViewerElement;
         const preItems: Underlay[] = [
           {
             id: 'pre-1',
             src: redUrl,
             width: 32,
             height: 16,
             planToImage: [10, 0, 0, 10, 0, 0],
           },
         ];
         el.underlays = preItems;
         document.body.appendChild(el);

         class PreUpgradeModelViewer extends LDUnderlaysMixin(
             ModelViewerElement) {}
         customElements.define(tag, PreUpgradeModelViewer);
         await el.updateComplete;
         await waitUntil(() => {
           const mesh = getUnderlayMesh(el, 'pre-1');
           return mesh != null && mesh.visible;
         });

         const mesh = getUnderlayMesh(el, 'pre-1');
         expect(mesh).to.not.equal(null);
         expect(mesh!.visible).to.equal(true);
         el.remove();
       });

  test('re-renders on array reassignment, not on in-place mutation',
       async () => {
         const list: Underlay[] = [
           {
             id: 'u1',
             src: redUrl,
             width: 32,
             height: 16,
             planToImage: [10, 0, 0, 10, 0, 0],
           },
         ];
         element.underlays = list;
         await element.updateComplete;
         await waitUntil(() => getUnderlayMesh(element, 'u1')?.visible === true);

         // Mutate in place — should NOT trigger a sync
         list.push({
           id: 'u2',
           src: blueUrl,
           width: 32,
           height: 16,
           planToImage: [10, 0, 0, 10, 0, 0],
         });
         await element.updateComplete;
         expect(getUnderlayMesh(element, 'u2')).to.equal(null);

         // Reassign — SHOULD create u2
         element.underlays = [...list];
         await element.updateComplete;
         await waitUntil(() => getUnderlayMesh(element, 'u2')?.visible === true);
         expect(getUnderlayMesh(element, 'u2')).to.not.equal(null);
       });

  test('diffs by id, keeps texture when src is unchanged, and disposes removed entries',
       async () => {
         element.underlays = [
           {
             id: 'u1',
             src: redUrl,
             width: 32,
             height: 16,
             planToImage: [10, 0, 0, 10, 0, 0],
             opacity: 1,
             visible: true,
           },
         ];
         await element.updateComplete;
         await waitUntil(() => getUnderlayMesh(element, 'u1')?.visible === true);

         const mesh1 = getUnderlayMesh(element, 'u1')!;
         const mat1 = mesh1.material as MeshBasicMaterial;
         const tex1 = mat1.map!;
         expect(tex1).to.not.equal(null);

         // Update opacity & visibility with same src -> same texture instance
         element.underlays = [
           {
             id: 'u1',
             src: redUrl,
             width: 32,
             height: 16,
             planToImage: [10, 0, 0, 10, 0, 0],
             opacity: 0.4,
             visible: false,
           },
         ];
         await element.updateComplete;
         expect(mat1.map).to.equal(tex1);
         expect(mat1.opacity).to.be.closeTo(0.4, 1e-6);
         expect(mesh1.visible).to.equal(false);

         // Change src -> disposes old texture and loads a new one
         let oldDisposed = false;
         const origDispose = tex1.dispose.bind(tex1);
         tex1.dispose = () => {
           oldDisposed = true;
           origDispose();
         };

         element.underlays = [
           {
             id: 'u1',
             src: blueUrl,
             width: 32,
             height: 16,
             planToImage: [10, 0, 0, 10, 0, 0],
             opacity: 0.8,
             visible: true,
           },
         ];
         await element.updateComplete;
         await waitUntil(() => mat1.map != null && mat1.map !== tex1);
         expect(oldDisposed).to.equal(true);
         const tex2 = mat1.map!;

         // Remove underlay -> disposes geometry, material, and texture
         let geoDisposed = false;
         let matDisposed = false;
         let tex2Disposed = false;
         const origGeoDispose = mesh1.geometry.dispose.bind(mesh1.geometry);
         mesh1.geometry.dispose = () => {
           geoDisposed = true;
           origGeoDispose();
         };
         const origMatDispose = mat1.dispose.bind(mat1);
         mat1.dispose = () => {
           matDisposed = true;
           origMatDispose();
         };
         const origTex2Dispose = tex2.dispose.bind(tex2);
         tex2.dispose = () => {
           tex2Disposed = true;
           origTex2Dispose();
         };

         element.underlays = [];
         await element.updateComplete;
         expect(getUnderlayMesh(element, 'u1')).to.equal(null);
         expect(geoDisposed).to.equal(true);
         expect(matDisposed).to.equal(true);
         expect(tex2Disposed).to.equal(true);
       });

  test('renders in array order using grid depth, polygonOffset, noHit, and skipShadow',
       async () => {
         element.underlays = [
           {
             id: 'first',
             src: redUrl,
             width: 32,
             height: 16,
             planToImage: [10, 0, 0, 10, 0, 0],
           },
           {
             id: 'second',
             src: blueUrl,
             width: 32,
             height: 16,
             planToImage: [10, 0, 0, 10, 0, 0],
           },
         ];
         await element.updateComplete;
         await waitUntil(
             () => getUnderlayMesh(element, 'first')?.visible === true &&
                 getUnderlayMesh(element, 'second')?.visible === true);

         const first = getUnderlayMesh(element, 'first')!;
         const second = getUnderlayMesh(element, 'second')!;
         expect(first.renderOrder).to.be.below(second.renderOrder);
         expect(second.renderOrder).to.be.below(0);
         expect(first.userData.noHit).to.equal(true);
         expect(first.userData.skipShadow).to.equal(true);
         expect(first.castShadow).to.equal(false);
         expect(first.receiveShadow).to.equal(false);

         const mat = first.material as MeshBasicMaterial;
         expect(mat.transparent).to.equal(true);
         expect(mat.depthTest).to.equal(true);
         expect(mat.depthWrite).to.equal(false);
         expect(mat.side).to.equal(DoubleSide);
         expect(mat.polygonOffset).to.equal(true);
         expect(mat.polygonOffsetFactor).to.equal(-2);
         expect(mat.polygonOffsetUnits).to.equal(-2);
       });

  test('reuses addGridShapeLines centring offset', async () => {
    // Room from [2, 10] to [6, 14] -> centre is [4, 12], offset is [-4, -12]
    element.addGridShapeLines(
        [
          {points: [[2, 10], [6, 10]], thickness: 0.2, closed: false},
          {points: [[6, 10], [6, 14]], thickness: 0.2, closed: false},
          {points: [[6, 14], [2, 14]], thickness: 0.2, closed: false},
          {points: [[2, 14], [2, 10]], thickness: 0.2, closed: false},
        ],
        {id: 'room'});

    element.underlays = [
      {
        id: 'plan',
        src: redUrl,
        width: 40,
        height: 40,
        // plan [2..6, 10..14] -> image [0..40, 0..40]
        planToImage: [10, 0, 0, 10, -20, -100],
      },
    ];
    await element.updateComplete;
    await waitUntil(() => getUnderlayMesh(element, 'plan')?.visible === true);

    const mesh = getUnderlayMesh(element, 'plan')!;
    const pos = mesh.geometry.getAttribute('position') as BufferAttribute;
    // Top-left plan (2, 10) + offset (-4, -12) = world (-2, -2)
    expect(pos.getX(0)).to.be.closeTo(-2, 1e-6);
    expect(pos.getZ(0)).to.be.closeTo(-2, 1e-6);
    // Bottom-right plan (6, 14) + offset (-4, -12) = world (2, 2)
    expect(pos.getX(3)).to.be.closeTo(2, 1e-6);
    expect(pos.getZ(3)).to.be.closeTo(2, 1e-6);
  });

  test('downscales images exceeding renderer.capabilities.maxTextureSize',
       async () => {
         const threeRenderer = (element as any)[$renderer]?.threeRenderer;
         const origMax = threeRenderer?.capabilities?.maxTextureSize;
         if (threeRenderer?.capabilities) {
           threeRenderer.capabilities.maxTextureSize = 16;
         }

         try {
           element.underlays = [
             {
               id: 'big',
               src: redUrl,  // 32x16 exceeds mocked maxTextureSize=16
               width: 32,
               height: 16,
               planToImage: [10, 0, 0, 10, 0, 0],
             },
           ];
           await element.updateComplete;
           await waitUntil(
               () => getUnderlayMesh(element, 'big')?.visible === true);

           const mesh = getUnderlayMesh(element, 'big')!;
           const mat = mesh.material as MeshBasicMaterial;
           expect(mat.map).to.be.instanceOf(CanvasTexture);
           const canvas = mat.map!.image as HTMLCanvasElement;
           expect(canvas.width).to.equal(16);
           expect(canvas.height).to.equal(8);
         } finally {
           if (threeRenderer?.capabilities && origMax !== undefined) {
             threeRenderer.capabilities.maxTextureSize = origMax;
           }
         }
       });
});

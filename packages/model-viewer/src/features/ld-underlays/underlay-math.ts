/**
 * Affine map from plan metres `(x, y)` to image pixels `(px, py)`:
 * `px = a * x + c * y + e`
 * `py = b * x + d * y + f`
 * Pixel origin `(0, 0)` is the image's top-left corner.
 */
export type PlanToImageMatrix = [
  number,
  number,
  number,
  number,
  number,
  number,
];

export type Underlay = {
  id: string;
  src: string;
  width: number;
  height: number;
  planToImage: PlanToImageMatrix;
  visible?: boolean;
  opacity?: number;
};

export type UnderlayCorners = {
  topLeft: [number, number];
  topRight: [number, number];
  bottomLeft: [number, number];
  bottomRight: [number, number];
};

const SINGULAR_EPSILON = 1e-12;

/**
 * Inverts a 2D affine matrix `[a, b, c, d, e, f]` mapping plan metres to image
 * pixels into `[ia, ib, ic, id, ie, if]` mapping image pixels to plan metres.
 * Supports arbitrary scale, rotation, shear, and reflection.
 * Returns `null` when the matrix is singular or contains non-finite values.
 */
export function invertPlanToImage(
    matrix: readonly number[]): PlanToImageMatrix|null {
  if (!Array.isArray(matrix) || matrix.length < 6) {
    return null;
  }
  const [a, b, c, d, e, f] = matrix;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c) ||
      !Number.isFinite(d) || !Number.isFinite(e) || !Number.isFinite(f)) {
    return null;
  }

  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < SINGULAR_EPSILON) {
    return null;
  }

  const invA = d / det;
  const invB = -b / det;
  const invC = -c / det;
  const invD = a / det;
  const invE = -(invA * e + invC * f);
  const invF = -(invB * e + invD * f);

  return [invA, invB, invC, invD, invE, invF];
}

/**
 * Maps the four pixel corners of an underlay image through `invertPlanToImage`
 * into plan metres `(x, y)` and then into world XZ `(x + offsetX, y + offsetZ)`.
 */
export function computeUnderlayCorners(
    width: number,
    height: number,
    planToImage: readonly number[],
    offset: readonly [number, number] = [0, 0]): UnderlayCorners|null {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) ||
      height <= 0) {
    return null;
  }
  const inv = invertPlanToImage(planToImage);
  if (!inv) {
    return null;
  }

  const [ia, ib, ic, id, ie, ifVal] = inv;
  const offsetX = Number.isFinite(offset[0]) ? offset[0] : 0;
  const offsetZ = Number.isFinite(offset[1]) ? offset[1] : 0;

  const mapPixel = (px: number, py: number): [number, number] => [
    ia * px + ic * py + ie + offsetX,
    ib * px + id * py + ifVal + offsetZ,
  ];

  return {
    topLeft: mapPixel(0, 0),
    topRight: mapPixel(width, 0),
    bottomLeft: mapPixel(0, height),
    bottomRight: mapPixel(width, height),
  };
}

/**
 * Computes target texture dimensions that fit within `maxTextureSize` while
 * preserving aspect ratio.
 */
export function computeDownscaledSize(
    naturalWidth: number,
    naturalHeight: number,
    maxTextureSize: number): {
  width: number;
  height: number;
  downscaled: boolean;
} {
  if (!Number.isFinite(maxTextureSize) || maxTextureSize <= 0 ||
      !Number.isFinite(naturalWidth) || naturalWidth <= 0 ||
      !Number.isFinite(naturalHeight) || naturalHeight <= 0) {
    return {width: naturalWidth, height: naturalHeight, downscaled: false};
  }

  const longestSide = Math.max(naturalWidth, naturalHeight);
  if (longestSide <= maxTextureSize) {
    return {width: naturalWidth, height: naturalHeight, downscaled: false};
  }

  const ratio = maxTextureSize / longestSide;
  return {
    width: Math.max(1, Math.floor(naturalWidth * ratio)),
    height: Math.max(1, Math.floor(naturalHeight * ratio)),
    downscaled: true,
  };
}

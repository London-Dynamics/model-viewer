import {
  Box3,
  Camera,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Ray,
  Raycaster,
  Vector2,
  Vector3,
} from 'three';
import type { SnapPoint } from '@london-dynamics/types/planner';
import {
  allowsSurfaceType,
  getMaxFromFloorConstraint,
  getMinFromFloorConstraint,
  getPrimarySurfaceSnapPoint,
  getSnappingPointWorldPosition,
  getSurfaceSnapOffset,
  requiresSurfaceSnap,
  type SurfaceType,
} from './snapping-points.js';

const WORLD_UP = new Vector3(0, 1, 0);
const LOCAL_FORWARD = new Vector3(0, 0, 1);
const EPSILON = 1e-6;
const AXES: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];

export type SurfaceSnapHit = {
  point: Vector3;
  normal: Vector3;
  surfaceType: SurfaceType;
  object: Object3D;
};

type ClearanceRange = {
  min?: number;
  max?: number;
};

type AxisDistanceContext = {
  localValue: number;
  min: number;
  max: number;
};

const LOCAL_AXIS_X = new Vector3(1, 0, 0);
const LOCAL_AXIS_Y = new Vector3(0, 1, 0);
const LOCAL_AXIS_Z = new Vector3(0, 0, 1);
const OBJECT_LOCAL_BOUNDS_CACHE = new WeakMap<Object3D, Box3>();
const ROOM_SURFACE_INDEX_CACHE = new WeakMap<Object3D, RoomSurfaceIndex>();
const ROOM_CEILING_Y_CACHE = new WeakMap<Object3D, number | null>();
const TMP_ROOT_INV = new Matrix4();
const TMP_CHILD_TO_OBJECT = new Matrix4();
const TMP_HIT_LOCAL_POINT = new Vector3();
const TMP_HIT_LOCAL_NORMAL = new Vector3();
const TMP_WORLD_NORMAL = new Vector3();
const TMP_WORLD_QUAT = new Quaternion();
const TMP_WORLD_QUAT_INV = new Quaternion();
const TMP_WALL_WORLD_QUAT = new Quaternion();
const TMP_OBJECT_TO_WALL_QUAT = new Quaternion();
const TMP_AXIS_IN_OBJECT_X = new Vector3();
const TMP_AXIS_IN_OBJECT_Y = new Vector3();
const TMP_AXIS_IN_OBJECT_Z = new Vector3();
const TMP_BOX = new Box3();
const SHARED_RAYCASTER = new Raycaster();

type RoomSurfaceIndex = {
  all: Object3D[];
  wallTagged: Object3D[];
  floorTagged: Object3D[];
  ceilingTagged: Object3D[];
  untagged: Object3D[];
};

export function invalidateRoomSurfaceIndexCache(
  roomObject: Object3D | null | undefined
): void {
  if (!roomObject) return;
  ROOM_SURFACE_INDEX_CACHE.delete(roomObject);
  ROOM_LEVEL_SURFACES_CACHE.delete(roomObject);
  ROOM_CEILING_Y_CACHE.delete(roomObject);
}

function getSnapPointLocalPosition(snapPoint: SnapPoint): Vector3 {
  const pos = snapPoint.transform?.position ?? [0, 0, 0];
  return new Vector3(pos[0], pos[1], pos[2]);
}

function getSurfaceTypeFromMetadata(object: Object3D): SurfaceType | null {
  const objectName = (object.name || '').toLowerCase();
  if (objectName.startsWith('wall_')) return 'wall';
  if (objectName.startsWith('floor_')) return 'floor';
  if (objectName.startsWith('ceiling_')) return 'ceiling';

  const labels: string[] = [];
  if (objectName) labels.push(objectName);

  const userDataSurfaceType = (object.userData as any)?.surfaceType;
  if (typeof userDataSurfaceType === 'string') {
    labels.push(userDataSurfaceType.toLowerCase());
  }

  const materialName = (object as any)?.material?.name;
  if (typeof materialName === 'string' && materialName.length > 0) {
    labels.push(materialName.toLowerCase());
  }

  if (labels.some((label) => label.includes('wall'))) return 'wall';
  if (labels.some((label) => label.includes('ceiling'))) return 'ceiling';
  if (labels.some((label) => label.includes('floor'))) return 'floor';
  return null;
}

function getWallAttachmentTarget(object: Object3D): Object3D | null {
  let current: Object3D | null = object;
  while (current) {
    if (isRoomWallNode(current.name)) return current;
    current = current.parent || null;
  }
  return null;
}

export function classifySurfaceType(
  hitObject: Object3D,
  worldNormal: Vector3
): SurfaceType {
  const metadataType = getSurfaceTypeFromMetadata(hitObject);
  if (metadataType) return metadataType;

  const y = worldNormal.y;
  const absY = Math.abs(y);
  if (absY < 0.6) return 'wall';
  return y >= 0 ? 'floor' : 'ceiling';
}

export function getBaseModelObject(sceneRoot: Object3D): Object3D | null {
  let baseModel: Object3D | null = null;
  sceneRoot.traverse((child) => {
    if (!baseModel && child.userData?.isBaseModel) {
      baseModel = child;
    }
  });
  return baseModel;
}

export function getRoomFloorY(baseModel: Object3D | null): number | null {
  if (!baseModel) return null;
  const bbox = new Box3().setFromObject(baseModel);
  if (!Number.isFinite(bbox.min.y)) return null;
  return bbox.min.y;
}

const ROOM_WALL_REVEAL = /^wall_.+_reveal$/i;

/** Opening reveal mesh attached to a perimeter wall (`wall_*_reveal`). */
export function isRoomWallRevealNode(name: string | undefined): boolean {
  return ROOM_WALL_REVEAL.test(name || '');
}

/** A single wall: any `wall_*` node except opening reveals (`wall_*_reveal`). */
export function isRoomWallNode(name: string | undefined): boolean {
  const n = (name || '').toLowerCase();
  return n.startsWith('wall_') && !isRoomWallRevealNode(n);
}

/**
 * Wall shell naming: `walls` / `wall_*` (excluding `wall_*_reveal`), and
 * interior shells `innerWalls` / `innerWall_*` plus the cutaway group and
 * meshes. The walls toggle hides these. Inner-wall mode still owns which inner
 * meshes are shown while walls are on.
 */
export function isRoomWallShellNode(name: string | undefined): boolean {
  const n = (name || '').toLowerCase();
  return (
    n === 'walls' ||
    isRoomWallNode(n) ||
    n === 'innerwalls' ||
    n.startsWith('innerwall_') ||
    n === 'innerwallscutaway' ||
    n.startsWith('innerwallcutaway_')
  );
}

/**
 * Outer (perimeter) wall shell: a `walls` group or any `wall_*` node
 * (excluding `wall_*_reveal`, which follows its parent wall and backface
 * culling). Inner wall shells (`innerWalls`, `innerWall_*`, cutaway) are not
 * included.
 */
export function isRoomPerimeterWallShellNode(name: string | undefined): boolean {
  const n = (name || '').toLowerCase();
  return n === 'walls' || isRoomWallNode(n);
}

const INNER_WALL_PART =
  /^(?:innerWall_(\d+)_(left|right|top|cap_start|cap_end|reveal)|inner(?:Skirting|Panelling)_(\d+)_(left|right))$/i;

/**
 * An inner-wall surface: side skins, top, caps, reveal, and the skirting or
 * panelling on a side. The `innerWall_<n>` group and perimeter `wall_*` nodes
 * are not included.
 */
export function isInnerWallPart(name: string | undefined): boolean {
  return INNER_WALL_PART.test(name || '');
}

const INNER_WALL_CUTAWAY =
  /^innerWallCutaway_\d+_(left|right|top|cap_start|cap_end|jamb)$/i;

/** A mesh in the low inner-wall representation. Not a full-height part. */
export function isInnerWallCutaway(name: string | undefined): boolean {
  return INNER_WALL_CUTAWAY.test(name || '');
}

function isCutawayRepresentation(object: Object3D): boolean {
  let current: Object3D | null = object;
  while (current) {
    if ((current.name || '').toLowerCase() === 'innerwallscutaway') return true;
    if (isInnerWallCutaway(current.name)) return true;
    current = current.parent;
  }
  return false;
}

/** Floor shell naming: `floor` group/mesh or any `floor_*` node. */
export function isRoomFloorShellNode(name: string | undefined): boolean {
  const n = (name || '').toLowerCase();
  return n === 'floor' || n.startsWith('floor_');
}

/** Counts wall and floor shell nodes in a room model. */
export function countRoomShellNodes(baseModel: Object3D | null | undefined): {
  walls: number;
  floors: number;
} {
  const counts = {walls: 0, floors: 0};
  baseModel?.traverse((child) => {
    if (isRoomWallShellNode(child.name)) counts.walls += 1;
    else if (isRoomFloorShellNode(child.name)) counts.floors += 1;
  });
  return counts;
}

/**
 * Collects floor shell meshes from a room base model for soft-shadow
 * projection. Groups named `floor` contribute descendant meshes with
 * geometry (skipping wall_/ceiling_ named subtrees); meshes named
 * `floor` / `floor_*` are included directly. Dedupes by UUID.
 * Optionally reuses `out` to avoid allocating.
 */
export function collectRoomFloorMeshes(
  baseModel: Object3D | null | undefined,
  out: Mesh[] = []
): Mesh[] {
  out.length = 0;
  if (!baseModel) return out;

  const seen = new Set<string>();

  const isWallOrCeilingShell = (name: string | undefined): boolean => {
    const n = (name || '').toLowerCase();
    return (
      n === 'walls' ||
      n.startsWith('wall_') ||
      n === 'ceiling' ||
      n.startsWith('ceiling_')
    );
  };

  const addMesh = (mesh: Mesh) => {
    if (!mesh.geometry || seen.has(mesh.uuid)) return;
    if (isWallOrCeilingShell(mesh.name)) return;
    seen.add(mesh.uuid);
    out.push(mesh);
  };

  baseModel.traverse((child) => {
    if (!isRoomFloorShellNode(child.name)) return;
    const mesh = child as Mesh;
    if ((mesh as any).isMesh && mesh.geometry) {
      addMesh(mesh);
      return;
    }
    // Group (or other non-mesh) named floor / floor_*: gather child meshes.
    child.traverse((desc) => {
      if (desc === child) return;
      if (isWallOrCeilingShell(desc.name)) return;
      const descMesh = desc as Mesh;
      if ((descMesh as any).isMesh && descMesh.geometry) {
        addMesh(descMesh);
      }
    });
  });

  return out;
}

export function clientToNdc(
  clientX: number,
  clientY: number,
  rect: DOMRect
): Vector2 | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
  return new Vector2(ndcX, ndcY);
}

export function findSurfaceSnapHitForNdc(
  camera: Camera,
  ndc: Vector2,
  roomObject: Object3D,
  snapPoint: SnapPoint,
  snappedObject: Object3D
): SurfaceSnapHit | null {
  SHARED_RAYCASTER.setFromCamera(ndc, camera);
  const candidates = getCandidateRoomObjects(roomObject, snapPoint);
  const intersections = SHARED_RAYCASTER.intersectObjects(candidates, false);

  for (const intersection of intersections) {
    if (!intersection.face) continue;
    TMP_WORLD_NORMAL
      .copy(intersection.face.normal)
      .transformDirection(intersection.object.matrixWorld)
      .normalize();
    const surfaceType = classifySurfaceType(intersection.object, TMP_WORLD_NORMAL);
    if (!allowsSurfaceType(snapPoint, surfaceType)) continue;
    if (
      !passesEdgeClearance(
        snapPoint,
        intersection.object,
        intersection.point,
        TMP_WORLD_NORMAL,
        snappedObject
      )
    )
      continue;
    return {
      point: intersection.point.clone(),
      normal: TMP_WORLD_NORMAL.clone(),
      surfaceType,
      object: intersection.object,
    };
  }

  return null;
}

/** Raycast room geometry at NDC without snap-point constraints. */
export function findRoomSurfaceHitForNdc(
  camera: Camera,
  ndc: Vector2,
  roomObject: Object3D
): SurfaceSnapHit | null {
  SHARED_RAYCASTER.setFromCamera(ndc, camera);
  const index = getRoomSurfaceIndex(roomObject);
  const intersections = SHARED_RAYCASTER.intersectObjects(index.all, false);

  for (const intersection of intersections) {
    if (!intersection.face) continue;
    TMP_WORLD_NORMAL.copy(intersection.face.normal)
      .transformDirection(intersection.object.matrixWorld)
      .normalize();
    const surfaceType = classifySurfaceType(
      intersection.object,
      TMP_WORLD_NORMAL
    );
    return {
      point: intersection.point.clone(),
      normal: TMP_WORLD_NORMAL.clone(),
      surfaceType,
      object: intersection.object,
    };
  }

  return null;
}

/** Minimum world-up component for a face to count as a standable level. */
const LEVEL_SURFACE_MIN_UP = 0.5;
/** Footprint corners are pulled inwards so samples do not graze edges. */
const SUPPORT_FOOTPRINT_INSET = 0.02;
const SUPPORT_RAY_START_EPSILON = 1e-3;
const DOWN = new Vector3(0, -1, 0);
const TMP_SUPPORT_ORIGIN = new Vector3();

const ROOM_LEVEL_SURFACES_CACHE = new WeakMap<Object3D, Object3D[]>();

/**
 * Surfaces objects can stand on: floor shell meshes (`floor` / `floor_*` by
 * node name) when the room has any, otherwise untagged geometry (filtered by
 * face orientation at hit time). Material names are deliberately ignored so
 * furniture baked into a room (e.g. a car's "interior_floor") is not a level.
 */
function getRoomLevelSurfaces(roomObject: Object3D): Object3D[] {
  const cached = ROOM_LEVEL_SURFACES_CACHE.get(roomObject);
  if (cached) return cached;
  const shellFloors = collectRoomFloorMeshes(roomObject, []);
  let surfaces: Object3D[] = shellFloors;
  if (surfaces.length === 0) {
    const index = getRoomSurfaceIndex(roomObject);
    surfaces = [...index.floorTagged, ...index.untagged];
  }
  ROOM_LEVEL_SURFACES_CACHE.set(roomObject, surfaces);
  return surfaces;
}

function firstLevelSurfaceHit(
  raycaster: Raycaster,
  surfaces: Object3D[]
): SurfaceSnapHit | null {
  if (surfaces.length === 0) return null;
  const direction = raycaster.ray.direction;
  const intersections = raycaster.intersectObjects(surfaces, false);
  for (const intersection of intersections) {
    if (!intersection.face) continue;
    TMP_WORLD_NORMAL.copy(intersection.face.normal)
      .transformDirection(intersection.object.matrixWorld)
      .normalize();
    if (TMP_WORLD_NORMAL.y < LEVEL_SURFACE_MIN_UP) continue;
    if (TMP_WORLD_NORMAL.dot(direction) >= 0) continue;
    return {
      point: intersection.point.clone(),
      normal: TMP_WORLD_NORMAL.clone(),
      surfaceType: 'floor',
      object: intersection.object,
    };
  }
  return null;
}

/** First standable room surface along a world-space ray (e.g. the camera ray at the cursor). */
export function findRoomFloorHitForRay(
  ray: Ray,
  roomObject: Object3D
): SurfaceSnapHit | null {
  roomObject.updateMatrixWorld(true);
  SHARED_RAYCASTER.ray.copy(ray);
  SHARED_RAYCASTER.near = 0;
  SHARED_RAYCASTER.far = Infinity;
  return firstLevelSurfaceHit(SHARED_RAYCASTER, getRoomLevelSurfaces(roomObject));
}

/**
 * World Y of the highest standable room surface under a world-space footprint.
 * Rays start at `fromY` (defaults to the footprint top) so a level above the
 * object, such as a mezzanine, is ignored. Returns null when nothing is hit.
 */
export function findRoomSupportY(
  roomObject: Object3D,
  footprint: Box3,
  fromY: number = footprint.max.y
): number | null {
  if (
    !Number.isFinite(footprint.min.x) ||
    !Number.isFinite(footprint.max.x) ||
    !Number.isFinite(fromY)
  ) {
    return null;
  }
  const surfaces = getRoomLevelSurfaces(roomObject);
  if (surfaces.length === 0) return null;
  roomObject.updateMatrixWorld(true);

  const insetX = (footprint.max.x - footprint.min.x) * SUPPORT_FOOTPRINT_INSET;
  const insetZ = (footprint.max.z - footprint.min.z) * SUPPORT_FOOTPRINT_INSET;
  const minX = footprint.min.x + insetX;
  const maxX = footprint.max.x - insetX;
  const minZ = footprint.min.z + insetZ;
  const maxZ = footprint.max.z - insetZ;
  const samples: Array<[number, number]> = [
    [(minX + maxX) * 0.5, (minZ + maxZ) * 0.5],
    [minX, minZ],
    [minX, maxZ],
    [maxX, minZ],
    [maxX, maxZ],
  ];

  let best: number | null = null;
  SHARED_RAYCASTER.near = 0;
  SHARED_RAYCASTER.far = Infinity;
  for (const [x, z] of samples) {
    TMP_SUPPORT_ORIGIN.set(x, fromY + SUPPORT_RAY_START_EPSILON, z);
    SHARED_RAYCASTER.set(TMP_SUPPORT_ORIGIN, DOWN);
    const hit = firstLevelSurfaceHit(SHARED_RAYCASTER, surfaces);
    if (hit && (best == null || hit.point.y > best)) {
      best = hit.point.y;
    }
  }
  return best;
}

function getGeometryBounds(object: Object3D): Box3 | null {
  const geometry = (object as any)?.geometry;
  if (!geometry) return null;
  if (!geometry.boundingBox) {
    try {
      geometry.computeBoundingBox();
    } catch (e) {
      return null;
    }
  }
  return (geometry.boundingBox as Box3 | null) || null;
}

function getLocalSurfaceNormal(object: Object3D, worldNormal: Vector3): Vector3 {
  object.getWorldQuaternion(TMP_WORLD_QUAT);
  TMP_WORLD_QUAT_INV.copy(TMP_WORLD_QUAT).invert();
  return TMP_HIT_LOCAL_NORMAL
    .copy(worldNormal)
    .applyQuaternion(TMP_WORLD_QUAT_INV)
    .normalize();
}

function getHorizontalAxis(
  object: Object3D,
  worldNormal: Vector3,
  bounds: Box3
): 'x' | 'y' | 'z' {
  const localNormal = getLocalSurfaceNormal(object, worldNormal);
  let depthAxis: 'x' | 'y' | 'z' = 'z';
  let maxAbs = Math.abs(localNormal.z);
  if (Math.abs(localNormal.x) > maxAbs) {
    depthAxis = 'x';
    maxAbs = Math.abs(localNormal.x);
  }
  if (Math.abs(localNormal.y) > maxAbs) {
    depthAxis = 'y';
  }

  const candidates = AXES.filter((axis) => axis !== depthAxis && axis !== 'y');
  const fallbackCandidates =
    candidates.length > 0 ? candidates : AXES.filter((axis) => axis !== depthAxis);
  let chosen = fallbackCandidates[0] || 'x';
  let bestSize = -Infinity;
  fallbackCandidates.forEach((axis) => {
    const size = bounds.max[axis] - bounds.min[axis];
    if (size > bestSize) {
      bestSize = size;
      chosen = axis;
    }
  });
  return chosen;
}

function getAxisDistanceContext(
  localPoint: Vector3,
  bounds: Box3,
  axis: 'x' | 'y' | 'z'
): AxisDistanceContext {
  return {
    localValue: localPoint[axis],
    min: bounds.min[axis],
    max: bounds.max[axis],
  };
}

function passesRangeClearance(
  range: ClearanceRange | undefined,
  context: AxisDistanceContext,
  objectInset: number
): boolean {
  if (!range) return true;
  const distToMin = context.localValue - context.min;
  const distToMax = context.max - context.localValue;
  const nearestEdgeDistance = Math.min(distToMin, distToMax);

  if (
    typeof range.min === 'number' &&
    Number.isFinite(range.min) &&
    nearestEdgeDistance < range.min + objectInset
  ) {
    return false;
  }
  if (
    typeof range.max === 'number' &&
    Number.isFinite(range.max) &&
    nearestEdgeDistance > range.max + objectInset
  ) {
    return false;
  }
  return true;
}

export function getObjectLocalBounds(object: Object3D): Box3 | null {
  const cached = OBJECT_LOCAL_BOUNDS_CACHE.get(object);
  if (cached) return cached;

  let hasBounds = false;
  const out = new Box3();
  try {
    object.updateMatrixWorld(true);
    TMP_ROOT_INV.copy(object.matrixWorld).invert();

    object.traverse((child) => {
      if (!(child as any).isMesh) return;
      const geometry = (child as any).geometry;
      if (!geometry) return;
      if (!geometry.boundingBox) {
        try {
          geometry.computeBoundingBox();
        } catch (e) {
          return;
        }
      }
      const childBounds = geometry.boundingBox as Box3 | null;
      if (!childBounds) return;

      TMP_CHILD_TO_OBJECT.multiplyMatrices(TMP_ROOT_INV, child.matrixWorld);
      const transformed = TMP_BOX.copy(childBounds).applyMatrix4(TMP_CHILD_TO_OBJECT);
      if (!hasBounds) {
        out.copy(transformed);
        hasBounds = true;
      } else {
        out.union(transformed);
      }
    });
  } catch (e) {
    return null;
  }

  if (!hasBounds || !Number.isFinite(out.min.x) || !Number.isFinite(out.max.x)) {
    return null;
  }

  const finalBounds = out.clone();
  OBJECT_LOCAL_BOUNDS_CACHE.set(object, finalBounds);
  return finalBounds;
}

function getWallAxisUnit(axis: 'x' | 'y' | 'z'): Vector3 {
  if (axis === 'x') return LOCAL_AXIS_X;
  if (axis === 'y') return LOCAL_AXIS_Y;
  return LOCAL_AXIS_Z;
}

function getInsetForWallAxis(
  wallAxisUnit: Vector3,
  wallAxisInObjectX: Vector3,
  wallAxisInObjectY: Vector3,
  wallAxisInObjectZ: Vector3,
  halfX: number,
  halfY: number,
  halfZ: number
): number {
  const inset =
    Math.abs(wallAxisUnit.dot(wallAxisInObjectX)) * halfX +
    Math.abs(wallAxisUnit.dot(wallAxisInObjectY)) * halfY +
    Math.abs(wallAxisUnit.dot(wallAxisInObjectZ)) * halfZ;
  return Number.isFinite(inset) ? inset : 0;
}

function getAxisInsetsFromObjectEdge(
  object: Object3D,
  snapPoint: SnapPoint,
  hitObject: Object3D,
  worldNormal: Vector3,
  horizontalAxis: 'x' | 'y' | 'z',
  verticalAxis: 'x' | 'y' | 'z'
): { horizontalInset: number; verticalInset: number } {
  const bounds = getObjectLocalBounds(object);
  if (!bounds) {
    return { horizontalInset: 0, verticalInset: 0 };
  }

  const desiredForward = getDesiredForward(snapPoint, worldNormal);
  const worldQuaternion = getDesiredQuaternion(
    snapPoint,
    desiredForward,
    object.quaternion
  );

  hitObject.getWorldQuaternion(TMP_WALL_WORLD_QUAT);
  TMP_OBJECT_TO_WALL_QUAT
    .copy(TMP_WALL_WORLD_QUAT)
    .invert()
    .multiply(worldQuaternion);

  TMP_AXIS_IN_OBJECT_X.copy(LOCAL_AXIS_X).applyQuaternion(TMP_OBJECT_TO_WALL_QUAT);
  TMP_AXIS_IN_OBJECT_Y.copy(LOCAL_AXIS_Y).applyQuaternion(TMP_OBJECT_TO_WALL_QUAT);
  TMP_AXIS_IN_OBJECT_Z.copy(LOCAL_AXIS_Z).applyQuaternion(TMP_OBJECT_TO_WALL_QUAT);

  const halfX = ((bounds.max.x - bounds.min.x) * Math.abs(object.scale.x)) / 2;
  const halfY = ((bounds.max.y - bounds.min.y) * Math.abs(object.scale.y)) / 2;
  const halfZ = ((bounds.max.z - bounds.min.z) * Math.abs(object.scale.z)) / 2;

  return {
    horizontalInset: getInsetForWallAxis(
      getWallAxisUnit(horizontalAxis),
      TMP_AXIS_IN_OBJECT_X,
      TMP_AXIS_IN_OBJECT_Y,
      TMP_AXIS_IN_OBJECT_Z,
      halfX,
      halfY,
      halfZ
    ),
    verticalInset: getInsetForWallAxis(
      getWallAxisUnit(verticalAxis),
      TMP_AXIS_IN_OBJECT_X,
      TMP_AXIS_IN_OBJECT_Y,
      TMP_AXIS_IN_OBJECT_Z,
      halfX,
      halfY,
      halfZ
    ),
  };
}

function passesEdgeClearance(
  snapPoint: SnapPoint,
  hitObject: Object3D,
  worldPoint: Vector3,
  worldNormal: Vector3,
  snappedObject: Object3D
): boolean {
  const edgeClearance = (snapPoint as any)?.surfaceSnap?.edgeClearance;
  if (!edgeClearance) return true;

  const bounds = getGeometryBounds(hitObject);
  if (!bounds) return true;

  const localPoint = hitObject.worldToLocal(TMP_HIT_LOCAL_POINT.copy(worldPoint));
  const horizontalAxis = getHorizontalAxis(hitObject, worldNormal, bounds);
  const verticalAxis: 'x' | 'y' | 'z' = 'y';

  const horizontalContext = getAxisDistanceContext(localPoint, bounds, horizontalAxis);
  const verticalContext = getAxisDistanceContext(localPoint, bounds, verticalAxis);
  const { horizontalInset, verticalInset } = getAxisInsetsFromObjectEdge(
    snappedObject,
    snapPoint,
    hitObject,
    worldNormal,
    horizontalAxis,
    verticalAxis
  );

  return (
    passesRangeClearance(edgeClearance.horizontal, horizontalContext, horizontalInset) &&
    passesRangeClearance(edgeClearance.vertical, verticalContext, verticalInset)
  );
}

function getRoomSurfaceIndex(roomObject: Object3D): RoomSurfaceIndex {
  const cached = ROOM_SURFACE_INDEX_CACHE.get(roomObject);
  if (cached) return cached;

  const index: RoomSurfaceIndex = {
    all: [],
    wallTagged: [],
    floorTagged: [],
    ceilingTagged: [],
    untagged: [],
  };

  roomObject.traverse((child) => {
    if (isCutawayRepresentation(child)) return;
    const geometry = (child as any)?.geometry;
    if (!geometry) return;
    index.all.push(child);
    const taggedType = getSurfaceTypeFromMetadata(child);
    if (taggedType === 'wall') {
      index.wallTagged.push(child);
    } else if (taggedType === 'floor') {
      index.floorTagged.push(child);
    } else if (taggedType === 'ceiling') {
      index.ceilingTagged.push(child);
    } else {
      index.untagged.push(child);
    }
  });

  ROOM_SURFACE_INDEX_CACHE.set(roomObject, index);
  return index;
}

function getCandidateRoomObjects(
  roomObject: Object3D,
  snapPoint: SnapPoint
): Object3D[] {
  const index = getRoomSurfaceIndex(roomObject);
  const allowed = (snapPoint as any)?.allowedSurfaces as SurfaceType[] | undefined;
  if (!allowed || allowed.length === 0) {
    return index.all;
  }

  const out: Object3D[] = [];
  const seen = new Set<string>();
  const pushUnique = (objects: Object3D[]) => {
    for (const object of objects) {
      const key = object.uuid;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(object);
    }
  };

  for (const surfaceType of allowed) {
    if (surfaceType === 'wall') pushUnique(index.wallTagged);
    if (surfaceType === 'floor') pushUnique(index.floorTagged);
    if (surfaceType === 'ceiling') pushUnique(index.ceilingTagged);
  }

  // Keep normal-heuristic fallback working for untagged geometry.
  pushUnique(index.untagged);

  return out.length > 0 ? out : index.all;
}

function getDesiredForward(
  snapPoint: SnapPoint,
  surfaceNormal: Vector3
): Vector3 {
  const normalMode = (snapPoint as any)?.surfaceSnap?.normal ?? 'outward';
  const normal = surfaceNormal.clone().normalize();

  switch (normalMode) {
    case 'inward':
    case 'outward':
      // "inward/outward" determines which side of the wall to place on.
      // It should not flip facing direction.
      return normal;
    case 'up':
      return WORLD_UP.clone();
    case 'down':
      return WORLD_UP.clone().multiplyScalar(-1);
    default:
      return normal;
  }
}

function getSurfaceOffsetDirection(
  snapPoint: SnapPoint,
  surfaceNormal: Vector3
): Vector3 {
  const normalMode = (snapPoint as any)?.surfaceSnap?.normal ?? 'outward';
  const normal = surfaceNormal.clone().normalize();

  if (normalMode === 'inward') {
    return normal.multiplyScalar(-1);
  }
  if (normalMode === 'down') {
    return WORLD_UP.clone().multiplyScalar(-1);
  }
  if (normalMode === 'up') {
    return WORLD_UP.clone();
  }
  return normal;
}

function getDesiredQuaternion(
  snapPoint: SnapPoint,
  desiredForward: Vector3,
  fallbackQuaternion: Quaternion
): Quaternion {
  const alignMode = (snapPoint as any)?.surfaceSnap?.align ?? 'keep-upright';
  const safeForward = desiredForward.clone().normalize();
  if (safeForward.lengthSq() < EPSILON) {
    return fallbackQuaternion.clone();
  }

  if (alignMode === 'keep-upright') {
    const planarForward = new Vector3(safeForward.x, 0, safeForward.z);
    if (planarForward.lengthSq() < EPSILON) {
      return fallbackQuaternion.clone();
    }
    planarForward.normalize();
    const yaw = Math.atan2(planarForward.x, planarForward.z);
    return new Quaternion().setFromAxisAngle(WORLD_UP, yaw);
  }

  return new Quaternion().setFromUnitVectors(LOCAL_FORWARD, safeForward);
}

function clampToVerticalConstraint(
  object: Object3D,
  snapPoint: SnapPoint,
  floorY: number | null
) {
  if (floorY == null) return;

  const minFromFloor = getMinFromFloorConstraint(snapPoint);
  const maxFromFloor = getMaxFromFloorConstraint(snapPoint);
  if (minFromFloor == null && maxFromFloor == null) return;

  const bbox = new Box3().setFromObject(object);
  if (!Number.isFinite(bbox.min.y) || !Number.isFinite(bbox.max.y)) return;

  const reference = (snapPoint as any)?.verticalConstraint?.reference ?? 'bottom';
  let referenceY = bbox.min.y;
  if (reference === 'center') referenceY = (bbox.min.y + bbox.max.y) / 2;
  if (reference === 'top') referenceY = bbox.max.y;

  let worldDeltaY = 0;
  if (typeof minFromFloor === 'number' && referenceY < floorY + minFromFloor) {
    worldDeltaY = floorY + minFromFloor - referenceY;
  }
  if (typeof maxFromFloor === 'number' && referenceY > floorY + maxFromFloor) {
    worldDeltaY = floorY + maxFromFloor - referenceY;
  }

  if (Math.abs(worldDeltaY) <= EPSILON) return;
  object.position.y += worldDeltaY;
}

export function applySurfaceSnapTransform(
  object: Object3D,
  snapPoint: SnapPoint,
  hit: SurfaceSnapHit,
  floorY: number | null
): void {
  const desiredForward = getDesiredForward(snapPoint, hit.normal);
  const worldQuaternion = getDesiredQuaternion(
    snapPoint,
    desiredForward,
    object.quaternion
  );

  const offsetDistance = getSurfaceSnapOffset(snapPoint);
  const sideDirection = getSurfaceOffsetDirection(snapPoint, hit.normal);
  const anchorPoint = hit.point
    .clone()
    .add(sideDirection.multiplyScalar(offsetDistance));

  const localSnapPosition = getSnapPointLocalPosition(snapPoint);
  const scaledLocalSnap = localSnapPosition.multiply(object.scale);
  const worldSnapOffset = scaledLocalSnap.applyQuaternion(worldQuaternion);
  const worldPosition = anchorPoint.sub(worldSnapOffset);

  const parent = object.parent;
  if (parent) {
    const parentWorldQuat = new Quaternion();
    parent.getWorldQuaternion(parentWorldQuat);
    const parentWorldQuatInv = parentWorldQuat.clone().invert();

    const localPosition = parent.worldToLocal(worldPosition.clone());
    object.position.copy(localPosition);
    object.quaternion.copy(parentWorldQuatInv.multiply(worldQuaternion));
  } else {
    object.position.copy(worldPosition);
    object.quaternion.copy(worldQuaternion);
  }

  object.updateMatrixWorld(true);
  clampToVerticalConstraint(object, snapPoint, floorY);
  object.updateMatrixWorld(true);
  object.userData = object.userData || {};
  object.userData.isSurfaceSnapped = true;
  object.userData.attachedSurfaceType = hit.surfaceType;
  object.userData.attachedSurfaceName = hit.object.name || '';
  object.userData.attachedSurfaceUuid = hit.object.uuid || '';
  if (hit.surfaceType === 'wall') {
    const wallTarget = getWallAttachmentTarget(hit.object) || hit.object;
    object.userData.attachedWallName = wallTarget.name || '';
    object.userData.attachedWallUuid = wallTarget.uuid || '';
  } else {
    delete object.userData.attachedWallName;
    delete object.userData.attachedWallUuid;
  }
}

export function inferWallNormalWorld(wall: Object3D): Vector3 {
  const mesh = (wall as any).isMesh
    ? wall
    : ((wall as any).getObjectByProperty?.('isMesh', true) as Object3D | null);
  const fallback = new Vector3(0, 0, 1);
  const meshGeometry = (mesh as any)?.geometry;
  if (!meshGeometry?.attributes?.normal?.array) {
    wall.updateMatrixWorld(true);
    wall.getWorldDirection(fallback);
    return fallback.normalize();
  }

  const normalAttr = meshGeometry.attributes.normal.array as ArrayLike<number>;
  if (normalAttr.length < 3) {
    return fallback;
  }

  const normal = new Vector3(normalAttr[0], normalAttr[1], normalAttr[2]);
  if (normal.lengthSq() <= 1e-8) {
    return fallback;
  }

  if (!mesh) {
    return fallback;
  }

  mesh.updateMatrixWorld(true);
  mesh.getWorldQuaternion(TMP_WORLD_QUAT);
  return normal.applyQuaternion(TMP_WORLD_QUAT).normalize();
}

function collectWallMeshes(wall: Object3D, out: Object3D[]): void {
  if ((wall as any).isMesh) {
    out.push(wall);
  }
  wall.traverse((child) => {
    if ((child as any).isMesh) {
      out.push(child);
    }
  });
}

export function findSurfaceSnapHitOnWall(
  wall: Object3D,
  worldPoint: Vector3,
  worldNormal: Vector3,
  snapPoint: SnapPoint,
  snappedObject: Object3D
): SurfaceSnapHit | null {
  const candidates: Object3D[] = [];
  collectWallMeshes(wall, candidates);
  if (candidates.length === 0) {
    return null;
  }

  const rayOrigin = worldPoint
    .clone()
    .add(worldNormal.clone().multiplyScalar(0.5));
  const rayDirection = worldNormal.clone().negate().normalize();
  SHARED_RAYCASTER.set(rayOrigin, rayDirection);
  const intersections = SHARED_RAYCASTER.intersectObjects(candidates, false);

  for (const intersection of intersections) {
    if (!intersection.face) continue;
    TMP_WORLD_NORMAL.copy(intersection.face.normal)
      .transformDirection(intersection.object.matrixWorld)
      .normalize();
    const surfaceType = classifySurfaceType(intersection.object, TMP_WORLD_NORMAL);
    if (!allowsSurfaceType(snapPoint, surfaceType)) continue;
    if (
      !passesEdgeClearance(
        snapPoint,
        intersection.object,
        intersection.point,
        TMP_WORLD_NORMAL,
        snappedObject
      )
    ) {
      continue;
    }
    return {
      point: intersection.point.clone(),
      normal: TMP_WORLD_NORMAL.clone(),
      surfaceType,
      object: intersection.object,
    };
  }

  return null;
}

/**
 * Snap a wall item at an approximate transform onto the nearest valid room
 * wall surface (used after immediate placement via placeGlb).
 */
export function tryResnapToNearestWall(
  object: Object3D,
  roomObject: Object3D
): boolean {
  if (!requiresSurfaceSnap(object)) {
    return false;
  }

  const snapPoint = getPrimarySurfaceSnapPoint(object);
  if (!snapPoint) {
    return false;
  }

  const worldPoint = new Vector3();
  object.updateMatrixWorld(true);
  object.getWorldPosition(worldPoint);

  let bestHit: SurfaceSnapHit | null = null;
  let bestDistanceSq = Infinity;

  roomObject.traverse((child) => {
    if (!isRoomWallNode(child.name)) {
      return;
    }

    const wallNormal = inferWallNormalWorld(child);
    const hit = findSurfaceSnapHitOnWall(
      child,
      worldPoint,
      wallNormal,
      snapPoint,
      object
    );
    if (!hit) {
      return;
    }

    const distanceSq = hit.point.distanceToSquared(worldPoint);
    if (distanceSq < bestDistanceSq) {
      bestDistanceSq = distanceSq;
      bestHit = hit;
    }
  });

  if (!bestHit) {
    return false;
  }

  const floorY = getRoomFloorY(roomObject);
  applySurfaceSnapTransform(object, snapPoint, bestHit, floorY);
  return true;
}

/** Default gap between a ceiling-height part's origin and the wall top, in meters (1 mm). */
export const CEILING_HEIGHT_CLEARANCE_DEFAULT = 0.001;

/**
 * True when the snap point is restricted to ceiling surfaces and not walls,
 * e.g. ceiling lamps. Such parts follow the floor in XZ and lock to the wall top.
 */
export function isCeilingHeightSnapPoint(
  snapPoint: SnapPoint | null | undefined
): boolean {
  const allowed = (snapPoint as any)?.allowedSurfaces as SurfaceType[] | undefined;
  if (!Array.isArray(allowed)) return false;
  return allowed.includes('ceiling') && !allowed.includes('wall');
}

/** True when the object's primary surface snap point is ceiling-height. */
export function isCeilingHeightObject(object: Object3D): boolean {
  return isCeilingHeightSnapPoint(getPrimarySurfaceSnapPoint(object));
}

/** Clearance below the wall top: `surfaceSnap.offset` when set, else the 1 mm default. */
export function getCeilingHeightClearance(snapPoint: SnapPoint): number {
  const offset = (snapPoint as any)?.surfaceSnap?.offset;
  if (typeof offset === 'number' && Number.isFinite(offset)) {
    return Math.max(offset, 0);
  }
  return CEILING_HEIGHT_CLEARANCE_DEFAULT;
}

function isRoomCeilingHeightShellNode(name: string | undefined): boolean {
  const n = (name || '').toLowerCase();
  return n.startsWith('wall_') || n.startsWith('innerwall_');
}

/**
 * World Y of the room's wall top: the highest `wall_*` / `innerWall_*` shell
 * bounds. Falls back to the room bounding box top when there are no wall shells
 * (e.g. custom GLBs). Cached per room until invalidateRoomSurfaceIndexCache.
 */
export function getRoomCeilingY(roomObject: Object3D): number | null {
  if (ROOM_CEILING_Y_CACHE.has(roomObject)) {
    return ROOM_CEILING_Y_CACHE.get(roomObject) ?? null;
  }

  roomObject.updateMatrixWorld(true);
  let wallTop = -Infinity;
  roomObject.traverse((child) => {
    if (!isRoomCeilingHeightShellNode(child.name)) return;
    const bounds = new Box3().setFromObject(child);
    if (!bounds.isEmpty() && Number.isFinite(bounds.max.y)) {
      wallTop = Math.max(wallTop, bounds.max.y);
    }
  });

  let ceilingY: number | null = Number.isFinite(wallTop) ? wallTop : null;
  if (ceilingY == null) {
    const bounds = new Box3().setFromObject(roomObject);
    if (!bounds.isEmpty() && Number.isFinite(bounds.max.y)) {
      ceilingY = bounds.max.y;
    }
  }

  ROOM_CEILING_Y_CACHE.set(roomObject, ceilingY);
  return ceilingY;
}

/**
 * Moves a ceiling-height part vertically so its snap point sits `clearance`
 * below the room's wall top. XZ and rotation are left as the caller set them.
 * Returns the snap point's world position, or null when no ceiling height exists.
 */
export function applyCeilingHeightSnapTransform(
  object: Object3D,
  snapPoint: SnapPoint,
  roomObject: Object3D
): Vector3 | null {
  const ceilingY = getRoomCeilingY(roomObject);
  if (ceilingY == null) return null;

  object.updateMatrixWorld(true);
  const targetY = ceilingY - getCeilingHeightClearance(snapPoint);
  const deltaY = targetY - getSnappingPointWorldPosition(object, snapPoint).y;
  if (Math.abs(deltaY) > EPSILON) {
    const worldPos = object.getWorldPosition(new Vector3());
    worldPos.y += deltaY;
    if (object.parent) {
      object.parent.updateMatrixWorld(true);
      object.parent.worldToLocal(worldPos);
    }
    object.position.copy(worldPos);
    object.updateMatrixWorld(true);
  }

  object.userData = object.userData || {};
  object.userData.isSurfaceSnapped = true;
  object.userData.attachedSurfaceType = 'ceiling';
  delete object.userData.attachedSurfaceName;
  delete object.userData.attachedSurfaceUuid;
  delete object.userData.attachedWallName;
  delete object.userData.attachedWallUuid;

  return getSnappingPointWorldPosition(object, snapPoint);
}

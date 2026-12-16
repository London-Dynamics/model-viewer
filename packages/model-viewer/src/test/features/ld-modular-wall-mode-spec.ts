/* @license
 * Copyright 2026 London Dynamics. All Rights Reserved.
 */

import {expect} from 'chai';
import {BufferAttribute, BufferGeometry, Group, Mesh, Object3D, PerspectiveCamera} from 'three';

import {$scene} from '../../model-viewer-base.js';
import {ModelViewerElement} from '../../model-viewer.js';

function named(parent: Object3D, name: string): Mesh {
  const mesh = new Mesh();
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function wallPlaneMesh(
    parent: Object3D, name: string, z: number, nz: number): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
      'position',
      new BufferAttribute(
          new Float32Array([0, 0, z, 4, 0, z, 4, 3, z, 0, 3, z]), 3));
  geometry.setAttribute(
      'normal',
      new BufferAttribute(
          new Float32Array([0, 0, nz, 0, 0, nz, 0, 0, nz, 0, 0, nz]), 3));
  const mesh = new Mesh(geometry);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

suite('ld-modular wall mode', () => {
  test('hides only outer walls and needs walls to be on', () => {
    const element = new ModelViewerElement();
    const scene = new Group();
    const room = new Group();
    room.userData.isBaseModel = true;
    scene.add(room);
    (scene as Group & {queueRender(): void}).queueRender = () => {};
    (element as unknown as {[$scene]: Object3D})[$scene] = scene;
    const apply =
        () => (element as unknown as {_applyRoomTaggedSurfaceVisibility(): void})
                  ._applyRoomTaggedSurfaceVisibility();

    const outer = named(room, 'wall_0');
    const outerGroup = new Group();
    outerGroup.name = 'walls';
    room.add(outerGroup);
    const inner = named(room, 'innerWall_0');
    const floor = named(room, 'floor');

    element.srcIsRoom = true;
    element.floor = true;
    element.walls = true;
    apply();
    expect(element.wallMode).to.equal('solid');
    expect(outer.visible).to.equal(true);
    expect(outerGroup.visible).to.equal(true);
    expect(inner.visible).to.equal(true);

    element.wallMode = 'hidden';
    apply();
    expect(outer.visible).to.equal(false);
    expect(outerGroup.visible).to.equal(false);
    expect(inner.visible).to.equal(true);
    expect(floor.visible).to.equal(true);

    element.walls = false;
    apply();
    expect(outer.visible).to.equal(false);
    expect(inner.visible).to.equal(false);

    element.wallMode = 'solid';
    apply();
    expect(outer.visible).to.equal(false);
    expect(inner.visible).to.equal(false);

    element.walls = true;
    apply();
    expect(outer.visible).to.equal(true);
    expect(outerGroup.visible).to.equal(true);
    expect(inner.visible).to.equal(true);

    element.wallMode = 'hidden';
    apply();
    element.srcIsRoom = false;
    apply();
    expect(outer.visible).to.equal(true);
    expect(inner.visible).to.equal(true);
  });

  test('hides opening reveals, skirting, and panelling when wall is back-facing', () => {
    const element = new ModelViewerElement();
    const scene = new Group();
    const camera = new PerspectiveCamera(45, 1, 0.1, 100);
    const room = new Group();
    room.userData.isBaseModel = true;
    scene.add(room);
    scene.add(camera);
    const sceneWithCamera = scene as Group & {
      queueRender(): void;
      getCamera(): PerspectiveCamera;
    };
    sceneWithCamera.queueRender = () => {};
    sceneWithCamera.getCamera = () => camera;
    (element as unknown as {[$scene]: Object3D})[$scene] = scene;
    (element as unknown as {findTargetObject(): Object3D}).findTargetObject =
        () => room;

    const wallsGroup = new Group();
    wallsGroup.name = 'walls';
    room.add(wallsGroup);

    // Wall plane baked at z = 8 with inward normal (0, 0, -1), matching Builder.
    const wall = wallPlaneMesh(wallsGroup, 'wall_0', 8, -1);
    const reveal = named(wall, 'wall_0_reveal');
    const skirting = named(wall, 'skirting_0');
    const panelling = named(wall, 'panelling_0');

    element.srcIsRoom = true;
    element.walls = true;
    element.wallMode = 'solid';

    const updateVisibility = () =>
        (element as unknown as {_updateRoomAttachedVisibility(): void})
            ._updateRoomAttachedVisibility();
    const resetVisibility = () =>
        (element as unknown as {_resetRoomAttachedVisibility(): void})
            ._resetRoomAttachedVisibility();

    // Camera inside the room (z = 4 < 8): wall is front-facing.
    camera.position.set(2, 1.5, 4);
    scene.updateMatrixWorld(true);
    updateVisibility();

    const wallEntries = (element as unknown as {
      _roomWallEntries: Map<string, unknown>;
    })._roomWallEntries;
    expect(wallEntries.has('wall_0')).to.equal(true);
    expect(wallEntries.has('wall_0_reveal')).to.equal(false);
    expect(reveal.visible).to.equal(true);
    expect(skirting.visible).to.equal(true);
    expect(panelling.visible).to.equal(true);

    // Camera outside behind the wall (z = 12 > 8): wall is back-facing.
    camera.position.set(2, 1.5, 12);
    scene.updateMatrixWorld(true);
    updateVisibility();

    expect(reveal.visible).to.equal(false);
    expect(skirting.visible).to.equal(false);
    expect(panelling.visible).to.equal(false);

    // Leaving room mode restores accessory visibility.
    element.srcIsRoom = false;
    resetVisibility();
    expect(reveal.visible).to.equal(true);
    expect(skirting.visible).to.equal(true);
    expect(panelling.visible).to.equal(true);
  });
});

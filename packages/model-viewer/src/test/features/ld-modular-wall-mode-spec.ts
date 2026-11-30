/* @license
 * Copyright 2026 London Dynamics. All Rights Reserved.
 */

import {expect} from 'chai';
import {Group, Mesh, Object3D} from 'three';

import {$scene} from '../../model-viewer-base.js';
import {ModelViewerElement} from '../../model-viewer.js';

function named(parent: Object3D, name: string): Mesh {
  const mesh = new Mesh();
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
});

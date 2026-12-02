/* @license
 * Copyright 2026 London Dynamics. All Rights Reserved.
 */

import {expect} from 'chai';

import {isRoomPerimeterWallShellNode} from '../../utilities/surface-snapping.js';
import {normalizeWallMode} from '../../utilities/wall-mode.js';

suite('wall mode', () => {
  test('normalizes to solid unless hidden', () => {
    expect(normalizeWallMode('hidden')).to.equal('hidden');
    expect(normalizeWallMode('solid')).to.equal('solid');
    expect(normalizeWallMode('cutaway')).to.equal('solid');
    expect(normalizeWallMode('')).to.equal('solid');
    expect(normalizeWallMode(null)).to.equal('solid');
    expect(normalizeWallMode(undefined)).to.equal('solid');
  });

  test('matches outer wall shell nodes only', () => {
    expect(isRoomPerimeterWallShellNode('wall_0')).to.be.true;
    expect(isRoomPerimeterWallShellNode('WALL_1')).to.be.true;
    expect(isRoomPerimeterWallShellNode('walls')).to.be.true;
    expect(isRoomPerimeterWallShellNode('innerWall_0')).to.be.false;
    expect(isRoomPerimeterWallShellNode('innerWall_0_left')).to.be.false;
    expect(isRoomPerimeterWallShellNode('innerWalls')).to.be.false;
    expect(isRoomPerimeterWallShellNode('innerWallCutaway_0_top')).to.be.false;
    expect(isRoomPerimeterWallShellNode('floor')).to.be.false;
    expect(isRoomPerimeterWallShellNode(undefined)).to.be.false;
  });
});

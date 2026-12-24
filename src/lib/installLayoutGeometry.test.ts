import { describe, expect, it } from 'vitest';
import {
  cabinetSideScreenEdge,
  frontSideForRotation,
  setWallAngle,
  setWallLength,
  snapMovedWall,
  interiorHintFromLayoutRects,
  snapRectToWalls,
  WALL_CORNER_SNAP_THRESHOLD_MM,
  snapWallEndToSquare,
  installPlanLayer,
  layoutRectFromUnit,
  nextInstallRoomName,
  normalizeInstallRooms,
  planFootprintMm,
  unitsShareInstallLayer,
  SNAP_THRESHOLD_MM,
  snapLayoutPosition,
  snapPlanPoint,
  snapPosition,
  wallBounds,
  type LayoutRect,
} from './installLayoutGeometry';
import type { Unit } from '../types';

function rect(
  unitId: string,
  x: number,
  y: number,
  w: number,
  h: number,
  rotationDeg: LayoutRect['rotationDeg'] = 0,
): LayoutRect {
  return {
    unitId,
    x,
    y,
    w,
    h,
    rotationDeg,
    carcassX: x,
    carcassY: y,
    carcassW: w,
    carcassH: h,
    fillers: [],
  };
}

describe('planFootprintMm', () => {
  it('multiplies width by qty at 0°', () => {
    expect(planFootprintMm(600, 560, 3, 0)).toEqual({ w: 1800, h: 560 });
  });

  it('swaps at 90°', () => {
    expect(planFootprintMm(600, 560, 1, 90)).toEqual({ w: 560, h: 600 });
  });
});

describe('frontSideForRotation', () => {
  it('keeps the door face into the room at 0° and turns clockwise', () => {
    expect(frontSideForRotation(0)).toBe('bottom');
    expect(frontSideForRotation(90)).toBe('left');
    expect(frontSideForRotation(180)).toBe('top');
    expect(frontSideForRotation(270)).toBe('right');
  });
});

describe('cabinetSideScreenEdge', () => {
  it('turns the cupboard left side with the unit', () => {
    expect(cabinetSideScreenEdge(0, 'left')).toBe('left');
    expect(cabinetSideScreenEdge(90, 'left')).toBe('bottom');
    expect(cabinetSideScreenEdge(180, 'left')).toBe('right');
    expect(cabinetSideScreenEdge(270, 'left')).toBe('top');
  });
});

describe('snapPosition', () => {
  const base = [rect('a', 0, 0, 600, 560)];

  it('snaps left edge to right edge of neighbour', () => {
    const snapped = snapPosition(rect('b', 640, 8, 600, 560), base);
    expect(snapped.x).toBe(600);
  });

  it('snaps the front or back face, not only the side panels', () => {
    const snapped = snapPosition(rect('b', 10, 600, 600, 560), base);
    expect(snapped.y).toBe(560);
  });

  it('snaps a 90° unit corner-to-corner onto the run', () => {
    const moving = rect('b', 640, -20, 560, 600, 90);
    const snapped = snapPosition(moving, base);
    expect(snapped.x).toBe(600);
    expect(snapped.y).toBe(0);
  });

  it('snaps parallel unit corners together for an L-join', () => {
    const moving = rect('b', 620, 540, 600, 560);
    const snapped = snapPosition(moving, base);
    expect(snapped.x).toBe(600);
    expect(snapped.y).toBe(560);
  });

  it('snaps a filler corner onto a neighbour unit corner', () => {
    const moving: LayoutRect = {
      ...rect('b', 630, 20, 650, 560),
      carcassX: 680,
      carcassY: 20,
      carcassW: 600,
      carcassH: 560,
      fillers: [{ x: 630, y: 20, w: 50, h: 560, side: 'left', widthMm: 50 }],
    };
    const snapped = snapPosition(moving, base);
    expect(snapped.x).toBe(600);
    expect(snapped.y).toBe(0);
  });

  it('moves a unit so a newly added filler sits on the neighbour corner', () => {
    const neighbour = rect('a', 0, 0, 600, 560);
    const withFiller = layoutRectFromUnit({
      id: 'b',
      width: 600,
      depth: 560,
      unitQty: 1,
      installLayout: { xMm: 600, yMm: 0, rotationDeg: 0, installOrder: 2, leftFillerMm: 100 },
    } as Unit);
    expect(withFiller.x).toBe(500);
    const snapped = snapPosition(withFiller, [neighbour]);
    expect(snapped.x).toBe(600);
    expect(snapped.y).toBe(0);
  });

  it('snaps an overlapping new filler even when the other side is already flush', () => {
    const left = rect('a', 0, 0, 600, 560);
    const right = rect('c', 1380, 0, 550, 560);
    const withFiller = layoutRectFromUnit({
      id: 'b',
      width: 750,
      depth: 560,
      unitQty: 1,
      installLayout: {
        xMm: 630,
        yMm: 0,
        rotationDeg: 0,
        installOrder: 2,
        leftFillerMm: 30,
        rightFillerMm: 100,
      },
    } as Unit);
    expect(withFiller.x).toBe(600);
    const snapped = snapPosition(withFiller, [left, right]);
    expect(snapped.x).toBe(500);
    expect(snapped.y).toBe(0);
  });

  it('prefers a filler/outer inner L over a closer carcass-to-carcass', () => {
    const kas = layoutRectFromUnit({
      id: 'kas',
      width: 750,
      depth: 550,
      unitQty: 1,
      installLayout: {
        xMm: 30,
        yMm: 0,
        rotationDeg: 0,
        installOrder: 1,
        leftFillerMm: 30,
        rightFillerMm: 30,
      },
    } as Unit);
    expect(kas.x).toBe(0);
    expect(kas.w).toBe(810);
    const moving = rect('b', 785, 535, 550, 750, 90);
    const snapped = snapPosition(moving, [kas]);
    expect(snapped.x).toBe(810);
    expect(snapped.y).toBe(550);
  });

  it('still snaps a face-to-face run when the gap is a bit over the old 60 mm grab', () => {
    const snapped = snapPosition(rect('b', 600 + 85, 8, 600, 560), base);
    expect(snapped.x).toBe(600);
    expect(SNAP_THRESHOLD_MM).toBeGreaterThanOrEqual(85);
  });

  it('snaps an inner L across a slightly larger corner gap', () => {
    const kas = layoutRectFromUnit({
      id: 'kas',
      width: 750,
      depth: 550,
      unitQty: 1,
      installLayout: {
        xMm: 30,
        yMm: 0,
        rotationDeg: 0,
        installOrder: 1,
        leftFillerMm: 30,
        rightFillerMm: 30,
      },
    } as Unit);
    const snapped = snapPosition(rect('b', 810 + 140, 550 + 30, 550, 750, 90), [kas]);
    expect(snapped.x).toBe(810);
    expect(snapped.y).toBe(550);
  });
});

describe('install walls', () => {
  it('keeps a free wall angle, and squares it when the drag is nearly straight', () => {
    expect(snapWallEndToSquare(0, 0, 800, 200)).toEqual({ x2Mm: 800, y2Mm: 200 });
    expect(snapWallEndToSquare(0, 0, 800, 40)).toEqual({ x2Mm: 801, y2Mm: 0 });
  });

  it('sets length and angle around the wall centre', () => {
    const wall = { id: 'w1', x1Mm: 0, y1Mm: 0, x2Mm: 1000, y2Mm: 0, thicknessMm: 110 };
    const longer = setWallLength(wall, 2000);
    expect(longer.x1Mm).toBe(-500);
    expect(longer.x2Mm).toBe(1500);
    const turned = setWallAngle(wall, 90);
    expect(turned.x1Mm).toBe(500);
    expect(turned.y1Mm).toBe(-500);
    expect(turned.x2Mm).toBe(500);
    expect(turned.y2Mm).toBe(500);
  });

  it('draws thickness around the wall centre line', () => {
    const box = wallBounds({
      id: 'w1',
      x1Mm: 0,
      y1Mm: 100,
      x2Mm: 2000,
      y2Mm: 100,
      thicknessMm: 110,
    });
    expect(box).toEqual({ x: 0, y: 45, w: 2000, h: 110 });
  });

  it('snaps a wall end onto a unit corner', () => {
    const snapped = snapPlanPoint(590, 12, [], [rect('a', 0, 0, 600, 560)]);
    expect(snapped).toEqual({ x: 600, y: 0 });
  });

  it('snaps a dragged wall end onto another wall end', () => {
    const moving = { id: 'w2', x1Mm: 1020, y1Mm: 20, x2Mm: 1020, y2Mm: 800, thicknessMm: 110 };
    const other = { id: 'w1', x1Mm: 0, y1Mm: 0, x2Mm: 1000, y2Mm: 0, thicknessMm: 110 };
    const snapped = snapMovedWall(moving, [other]);
    expect(snapped.x1Mm).toBe(1000);
    expect(snapped.y1Mm).toBe(0);
    expect(snapped.x2Mm).toBe(1000);
    expect(snapped.y2Mm).toBe(780);
  });

  it('snaps thick-wall corners together for an L-join', () => {
    const horizontal = { id: 'w1', x1Mm: 0, y1Mm: 0, x2Mm: 1000, y2Mm: 0, thicknessMm: 110 };
    const vertical = { id: 'w2', x1Mm: 1075, y1Mm: 130, x2Mm: 1075, y2Mm: 800, thicknessMm: 110 };
    const snapped = snapMovedWall(vertical, [horizontal]);
    expect(snapped.x1Mm).toBe(1055);
    expect(snapped.y1Mm).toBe(55);
  });

  it('snaps a dragged wall end onto the middle of another wall', () => {
    const moving = { id: 'w2', x1Mm: 510, y1Mm: 30, x2Mm: 510, y2Mm: 700, thicknessMm: 110 };
    const other = { id: 'w1', x1Mm: 0, y1Mm: 0, x2Mm: 1000, y2Mm: 0, thicknessMm: 110 };
    const snapped = snapMovedWall(moving, [other]);
    expect(snapped.x1Mm).toBe(510);
    expect(snapped.y1Mm).toBe(0);
  });

  it('lets a cupboard snap against a wall face', () => {
    const snapped = snapRectToWalls(rect('b', 20, 70, 600, 560), [{
      id: 'w1',
      x1Mm: 0,
      y1Mm: 0,
      x2Mm: 3000,
      y2Mm: 0,
      thicknessMm: 110,
    }]);
    expect(snapped.y).toBe(55);
  });

  it('snaps a filler outer corner flush to both walls of an inner L', () => {
    const walls = [
      { id: 'h', x1Mm: 0, y1Mm: 0, x2Mm: 3000, y2Mm: 0, thicknessMm: 110 },
      { id: 'v', x1Mm: 0, y1Mm: 0, x2Mm: 0, y2Mm: 3000, thicknessMm: 110 },
    ];
    const kas = layoutRectFromUnit({
      id: 'kas',
      width: 750,
      depth: 550,
      unitQty: 1,
      installLayout: {
        xMm: 140,
        yMm: 120,
        rotationDeg: 0,
        installOrder: 1,
        leftFillerMm: 30,
        rightFillerMm: 30,
      },
    } as Unit);
    expect(kas.x).toBe(110);
    const snapped = snapRectToWalls(kas, walls);
    expect(snapped.x).toBe(55);
    expect(snapped.y).toBe(55);
  });

  it('still snaps a cupboard to a wall face across a slightly larger gap', () => {
    const snapped = snapRectToWalls(rect('b', 20, 55 + 90, 600, 560), [{
      id: 'w1',
      x1Mm: 0,
      y1Mm: 0,
      x2Mm: 3000,
      y2Mm: 0,
      thicknessMm: 110,
    }]);
    expect(snapped.y).toBe(55);
  });

  it('snaps a filler outer corner onto a thick-wall outline corner', () => {
    const wall = { id: 'w1', x1Mm: 0, y1Mm: 0, x2Mm: 3000, y2Mm: 0, thicknessMm: 110 };
    const kas = layoutRectFromUnit({
      id: 'kas',
      width: 750,
      depth: 550,
      unitQty: 1,
      installLayout: {
        xMm: 3150,
        yMm: 95,
        rotationDeg: 0,
        installOrder: 1,
        leftFillerMm: 30,
        rightFillerMm: 30,
      },
    } as Unit);
    expect(kas.x).toBe(3120);
    const snapped = snapRectToWalls(kas, [wall]);
    expect(snapped.x).toBe(3000);
    expect(snapped.y).toBe(55);
  });

  it('seats a block on the kitchen side of a wall when an exterior face is closer', () => {
    const walls = [{ id: 'v', x1Mm: 0, y1Mm: 0, x2Mm: 0, y2Mm: 2000, thicknessMm: 110 }];
    const wing = rect('wing', 55, 55, 2000, 600);
    const interior = interiorHintFromLayoutRects([wing]);
    expect(interior).not.toBeNull();
    const legOutside = rect('leg', -520, 650, 600, 600);
    const snapped = snapRectToWalls(
      legOutside,
      walls,
      WALL_CORNER_SNAP_THRESHOLD_MM,
      WALL_CORNER_SNAP_THRESHOLD_MM,
      interior,
    );
    expect(snapped.x).toBe(55);
  });
});

describe('snapLayoutPosition', () => {
  it('closes a filler-to-neighbour inner L then seats the filler on the wall', () => {
    const walls = [
      { id: 'h', x1Mm: 0, y1Mm: 0, x2Mm: 4000, y2Mm: 0, thicknessMm: 110 },
    ];
    const kas = layoutRectFromUnit({
      id: 'kas',
      width: 750,
      depth: 550,
      unitQty: 1,
      installLayout: {
        xMm: 85,
        yMm: 55,
        rotationDeg: 0,
        installOrder: 1,
        leftFillerMm: 30,
        rightFillerMm: 30,
      },
    } as Unit);
    const moving = rect('b', 810 + 40, 550 + 35, 550, 750, 90);
    const snapped = snapLayoutPosition(moving, [kas], walls);
    expect(snapped.x).toBe(kas.x + kas.w);
    expect(snapped.y).toBe(kas.y + kas.h);
  });
});

describe('installPlanLayer', () => {
  it('keeps floor, floor corner, tall floor, and spice on the floor layer', () => {
    expect(installPlanLayer({ type: 'kitchen_base', carcass: { mountType: 'floor' } })).toBe('floor');
    expect(installPlanLayer({ type: 'kitchen_base', carcass: { mountType: 'floor_corner' } })).toBe('floor');
    expect(installPlanLayer({ type: 'kitchen_base', carcass: { mountType: 'tall_floor' } })).toBe('floor');
    expect(installPlanLayer({ type: 'kitchen_base', carcass: { mountType: 'spice' } })).toBe('floor');
  });

  it('puts wall and wall corner units on the wall layer', () => {
    expect(installPlanLayer({ type: 'wall', carcass: { mountType: 'wall' } })).toBe('wall');
    expect(installPlanLayer({ type: 'wall', carcass: { mountType: 'wall_corner' } })).toBe('wall');
    expect(installPlanLayer({ type: 'kitchen_base', carcass: { mountType: 'wall' } })).toBe('wall');
  });

  it('lets floor units connect together, and wall units connect together', () => {
    const floor = { type: 'kitchen_base' as const, carcass: { mountType: 'floor' as const } };
    const spice = { type: 'kitchen_base' as const, carcass: { mountType: 'spice' as const } };
    const wall = { type: 'wall' as const, carcass: { mountType: 'wall' as const } };
    expect(unitsShareInstallLayer(floor, spice)).toBe(true);
    expect(unitsShareInstallLayer(wall, wall)).toBe(true);
    expect(unitsShareInstallLayer(floor, wall)).toBe(false);
  });
});

describe('install rooms', () => {
  it('moves leftover job walls into Room 1', () => {
    const rooms = normalizeInstallRooms({
      installWalls: [{ id: 'w1', x1Mm: 0, y1Mm: 0, x2Mm: 1000, y2Mm: 0, thicknessMm: 110 }],
    });
    expect(rooms).toHaveLength(1);
    expect(rooms[0].name).toBe('Room 1');
    expect(rooms[0].walls).toHaveLength(1);
    expect(rooms[0].walls[0].x2Mm).toBe(1000);
  });

  it('keeps named rooms and names the next room uniquely', () => {
    const rooms = normalizeInstallRooms({
      installRooms: [{ id: 'r1', name: 'Kitchen', walls: [] }],
    });
    expect(rooms[0].name).toBe('Kitchen');
    expect(nextInstallRoomName(rooms)).toBe('Room 2');
  });
});

describe('layoutRectFromUnit fillers', () => {
  it('adds a left filler on the cupboard left at 0°', () => {
    const unit = {
      id: 'u1',
      width: 600,
      depth: 560,
      unitQty: 1,
      installLayout: { xMm: 100, yMm: 40, rotationDeg: 0, installOrder: 1, leftFillerMm: 50 },
    } as Unit;
    const box = layoutRectFromUnit(unit);
    expect(box.x).toBe(50);
    expect(box.w).toBe(650);
    expect(box.carcassX).toBe(100);
    expect(box.fillers[0]).toMatchObject({ side: 'left', widthMm: 50, x: 50, w: 50 });
  });
});
import { describe, expect, it } from 'vitest';
import type { InstallCountertop, Unit } from '../types';
import { layoutRectFromUnit, snapPosition } from './installLayoutGeometry';
import {
  clampSideOverhangMm,
  createTopsFromUnits,
  findUMiddleFillCandidates,
  groupContiguousFloorRuns,
  layoutRectFromCountertop,
  migrateInstallCountertops,
  normalizeInstallCountertops,
  pieceSizeFromNeighbourGap,
  pieceSizeFromUnits,
  poseCountertopFromUFill,
  poseCountertopOnUnits,
  resolveOverhangWithWall,
  SIDE_OVERHANG_MAX_MM,
  SIDE_OVERHANG_MIN_MM,
  rotateCountertop90,
  snapCountertopLayoutPosition,
  topSnapThresholdMm,
  snapCountertopPosition,
  snapTopLToNeighbourFront,
  splitLengthToStock,
  STEEL_JOIN_STRIP_MM,
  unitCanTakeCountertop,
  wallCapOverhangs,
} from './countertopLayout';

function floorUnit(
  id: string,
  width: number,
  depth: number,
  xMm: number,
  yMm: number,
  rotationDeg: 0 | 90 | 180 | 270 = 0,
  fillers?: { left?: number; right?: number },
): Unit {
  return {
    id,
    name: id,
    type: 'kitchen_base',
    width,
    height: 720,
    depth,
    unitQty: 1,
    carcass: { mountType: 'floor' },
    doors: [],
    drawers: [],
    installLayout: {
      xMm,
      yMm,
      rotationDeg,
      installOrder: 1,
      ...(fillers?.left ? { leftFillerMm: fillers.left } : {}),
      ...(fillers?.right ? { rightFillerMm: fillers.right } : {}),
    },
  } as Unit;
}

function wallUnit(id: string): Unit {
  return {
    id,
    name: id,
    type: 'wall',
    width: 600,
    height: 720,
    depth: 300,
    unitQty: 1,
    carcass: { mountType: 'wall' },
    doors: [],
    drawers: [],
    installLayout: { xMm: 0, yMm: 0, rotationDeg: 0, installOrder: 1 },
  } as Unit;
}

describe('piece size from units + overhangs', () => {
  it('adds carcass widths plus left and right overhang on a 0° run', () => {
    const a = floorUnit('a', 600, 560, 0, 0);
    const b = floorUnit('b', 800, 560, 600, 0);
    const size = pieceSizeFromUnits([a, b], 20, 30, 0, 560);
    expect(size.lengthMm).toBe(1450);
    expect(size.depthMm).toBe(560);
    expect(size.xMm).toBe(-20);
    expect(size.yMm).toBe(0);
    expect(size.rotationDeg).toBe(0);
  });

  it('keeps stock width as depth: 500 deep + 40 front + 600 stock → back 60', () => {
    const a = floorUnit('a', 600, 500, 0, 0);
    const size = pieceSizeFromUnits([a], 0, 0, 40, 600);
    expect(size.lengthMm).toBe(600);
    expect(size.depthMm).toBe(600);
    expect(size.frontOverhangMm).toBe(40);
    expect(size.backOverhangMm).toBe(60);
    expect(size.cupboardDepthMm).toBe(500);
    expect(size.xMm).toBe(0);
    expect(size.yMm).toBe(-60);
    const top = poseCountertopOnUnits(
      {
        id: 't500',
        productId: 'p',
        unitIds: ['a'],
        leftOverhangMm: 0,
        rightOverhangMm: 0,
        frontOverhangMm: 40,
      },
      [a],
      600,
    );
    expect(top.depthMm).toBe(600);
    expect(top.backOverhangMm).toBe(60);
    const rect = layoutRectFromCountertop(top);
    expect(rect.w).toBe(600);
    expect(rect.h).toBe(600);
    expect(rect.x).toBe(0);
    expect(rect.y).toBe(-60);
    expect(rect.y + rect.h).toBe(540);
  });

  it('keeps stock width as depth: 560 deep + 0 front + 600 stock → back 40', () => {
    const a = floorUnit('a', 600, 560, 0, 0);
    const size = pieceSizeFromUnits([a], 0, 0, 0, 600);
    expect(size.depthMm).toBe(600);
    expect(size.frontOverhangMm).toBe(0);
    expect(size.backOverhangMm).toBe(40);
    expect(size.yMm).toBe(-40);
    expect(size.yMm + size.depthMm).toBe(560);
  });

  it('clamps front overhang so back is never negative', () => {
    const a = floorUnit('a', 600, 500, 0, 0);
    const size = pieceSizeFromUnits([a], 0, 0, 200, 600);
    expect(size.frontOverhangMm).toBe(100);
    expect(size.backOverhangMm).toBe(0);
    expect(size.depthMm).toBe(600);
    expect(size.yMm).toBe(0);
  });

  it('adds front overhang toward the door / bottom on a 0° run (stock-width deep)', () => {
    const a = floorUnit('a', 600, 560, 0, 0);
    const size = pieceSizeFromUnits([a], 0, 0, 40);
    expect(size.lengthMm).toBe(600);
    expect(size.depthMm).toBe(600);
    expect(size.backOverhangMm).toBe(0);
    expect(size.xMm).toBe(0);
    expect(size.yMm).toBe(0);
    const top = poseCountertopOnUnits(
      {
        id: 't0',
        productId: 'p',
        unitIds: ['a'],
        leftOverhangMm: 0,
        rightOverhangMm: 0,
        frontOverhangMm: 40,
      },
      [a],
    );
    const rect = layoutRectFromCountertop(top);
    expect(rect.w).toBe(600);
    expect(rect.h).toBe(600);
    expect(rect.x).toBe(0);
    expect(rect.y).toBe(0);
    expect(rect.y + rect.h).toBe(600);
  });

  it('puts left overhang toward cabinet left on a 90° run', () => {
    const a = floorUnit('a', 600, 560, 0, 0, 90);
    const b = floorUnit('b', 800, 560, 0, 600, 90);
    const size = pieceSizeFromUnits([a, b], 20, 30, 0, 560);
    expect(size.lengthMm).toBe(1450);
    expect(size.depthMm).toBe(560);
    expect(size.rotationDeg).toBe(90);
    expect(size.xMm).toBe(0);
    expect(size.yMm).toBe(-30);
  });

  it('grows front toward doors and back toward the wall at 0/90/180/270', () => {
    const cases: { rot: 0 | 90 | 180 | 270; x: number; y: number }[] = [
      { rot: 0, x: 0, y: -60 },
      { rot: 90, x: -40, y: 0 },
      { rot: 180, x: 0, y: -40 },
      { rot: 270, x: -60, y: 0 },
    ];
    for (const c of cases) {
      const a = floorUnit('a', 600, 500, 0, 0, c.rot);
      const size = pieceSizeFromUnits([a], 0, 0, 40, 600);
      expect(size.depthMm).toBe(600);
      expect(size.backOverhangMm).toBe(60);
      expect(size.frontOverhangMm).toBe(40);
      expect(size.xMm).toBe(c.x);
      expect(size.yMm).toBe(c.y);
      const rect = layoutRectFromCountertop(
        poseCountertopOnUnits(
          {
            id: `t${c.rot}`,
            productId: 'p',
            unitIds: ['a'],
            leftOverhangMm: 0,
            rightOverhangMm: 0,
            frontOverhangMm: 40,
          },
          [a],
          600,
        ),
      );
      expect(rect.w).toBe(600);
      expect(rect.h).toBe(600);
      if (c.rot === 0) {
        expect(rect.y + rect.h).toBe(540);
        expect(rect.y).toBe(-60);
      } else if (c.rot === 90) {
        expect(rect.x).toBe(-40);
        expect(rect.x + rect.w).toBe(560);
      } else if (c.rot === 180) {
        expect(rect.y).toBe(-40);
        expect(rect.y + rect.h).toBe(560);
      } else {
        expect(rect.x).toBe(-60);
        expect(rect.x + rect.w).toBe(540);
      }
    }
  });

  it('grows front overhang toward screen left on a 90° unit', () => {
    const a = floorUnit('a', 600, 560, 0, 0, 90);
    const size = pieceSizeFromUnits([a], 0, 0, 40);
    expect(size.depthMm).toBe(600);
    expect(size.lengthMm).toBe(600);
    expect(size.xMm).toBe(-40);
    expect(size.yMm).toBe(0);
    const rect = layoutRectFromCountertop(
      poseCountertopOnUnits(
        {
          id: 't90',
          productId: 'p',
          unitIds: ['a'],
          leftOverhangMm: 0,
          rightOverhangMm: 0,
          frontOverhangMm: 40,
        },
        [a],
      ),
    );
    expect(rect.x).toBe(-40);
    expect(rect.w).toBe(600);
    expect(rect.h).toBe(600);
    expect(rect.y).toBe(0);
  });

  it('grows front overhang toward screen top on a 180° unit', () => {
    const a = floorUnit('a', 600, 560, 0, 0, 180);
    const size = pieceSizeFromUnits([a], 0, 0, 40);
    expect(size.depthMm).toBe(600);
    expect(size.xMm).toBe(0);
    expect(size.yMm).toBe(-40);
    const rect = layoutRectFromCountertop(
      poseCountertopOnUnits(
        {
          id: 't180',
          productId: 'p',
          unitIds: ['a'],
          leftOverhangMm: 0,
          rightOverhangMm: 0,
          frontOverhangMm: 40,
        },
        [a],
      ),
    );
    expect(rect.y).toBe(-40);
    expect(rect.h).toBe(600);
    expect(rect.w).toBe(600);
  });

  it('grows front overhang toward screen right on a 270° unit', () => {
    const a = floorUnit('a', 600, 560, 0, 0, 270);
    const size = pieceSizeFromUnits([a], 0, 0, 40);
    expect(size.depthMm).toBe(600);
    expect(size.xMm).toBe(0);
    expect(size.yMm).toBe(0);
    const rect = layoutRectFromCountertop(
      poseCountertopOnUnits(
        {
          id: 't270',
          productId: 'p',
          unitIds: ['a'],
          leftOverhangMm: 0,
          rightOverhangMm: 0,
          frontOverhangMm: 40,
        },
        [a],
      ),
    );
    expect(rect.x).toBe(0);
    expect(rect.w).toBe(600);
    expect(rect.h).toBe(600);
    expect(rect.x + rect.w).toBe(600);
  });

  it('skips wall units', () => {
    expect(unitCanTakeCountertop(wallUnit('w'))).toBe(false);
    const size = pieceSizeFromUnits([wallUnit('w'), floorUnit('a', 600, 560, 0, 0)], 0, 0);
    expect(size.lengthMm).toBe(600);
  });
});

describe('split when longer than stock', () => {
  it('keeps a run that fits on one stock length', () => {
    expect(splitLengthToStock(1450, 3600)).toEqual([1450]);
  });

  it('splits a long run into stock-length pieces then a remainder', () => {
    expect(splitLengthToStock(5000, 3600)).toEqual([3600, 1400]);
  });

  it('splits into more than two pieces when needed', () => {
    expect(splitLengthToStock(8000, 3600)).toEqual([3600, 3600, 800]);
  });
});

describe('topSnapThresholdMm', () => {
  it('keeps at least the cupboard corner grab, and grows when zoomed out', () => {
    expect(topSnapThresholdMm(0.26)).toBeGreaterThanOrEqual(240);
    expect(topSnapThresholdMm(0.09)).toBe(320);
    expect(topSnapThresholdMm(0.09, true)).toBe(320);
  });
});

describe('rotateCountertop90', () => {
  it('rotates 90° around the centre and swaps footprint width/height', () => {
    const top: InstallCountertop = {
      id: 't1',
      productId: 'p',
      unitIds: [],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 100,
      yMm: 200,
      rotationDeg: 0,
      lengthMm: 2000,
      depthMm: 600,
    };
    const rotated = rotateCountertop90(top);
    expect(rotated.rotationDeg).toBe(90);
    expect(rotated.lengthMm).toBe(2000);
    expect(rotated.depthMm).toBe(600);
    expect(rotated.xMm).toBe(800);
    expect(rotated.yMm).toBe(-500);
  });
});

describe('snap of two tops', () => {
  it('snaps a neighbouring top flush on the run', () => {
    const a: InstallCountertop = {
      id: 't1',
      productId: 'p',
      unitIds: ['a'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 0,
      yMm: 0,
      rotationDeg: 0,
      lengthMm: 1000,
      depthMm: 560,
    };
    const b: InstallCountertop = {
      id: 't2',
      productId: 'p',
      unitIds: ['b'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 1040,
      yMm: 8,
      rotationDeg: 0,
      lengthMm: 800,
      depthMm: 560,
    };
    const snapped = snapPosition(layoutRectFromCountertop(b), [layoutRectFromCountertop(a)]);
    expect(snapped.x).toBe(1000);
    expect(snapped.y).toBe(0);
  });
});

describe('persist shape', () => {
  it('normalizes numbers, rotation, and drops unknown unit ids', () => {
    const units = [floorUnit('keep', 600, 560, 0, 0)];
    const tops = normalizeInstallCountertops(
      [
        {
          id: 'top-1',
          productId: 'granite-1',
          unitIds: ['keep', 'gone', 12],
          leftOverhangMm: 20.4,
          rightOverhangMm: -5,
          frontOverhangMm: 40.6,
          xMm: 10.6,
          yMm: 2,
          rotationDeg: 95,
          lengthMm: 620.2,
          depthMm: 560.4,
          roomId: 'room-1',
        },
      ],
      units,
    );
    expect(tops).toEqual([
      {
        id: 'top-1',
        productId: 'granite-1',
        unitIds: ['keep'],
          leftOverhangMm: 20,
          rightOverhangMm: -5,
        frontOverhangMm: 41,
        backOverhangMm: 0,
        xMm: 11,
        yMm: 2,
        rotationDeg: 90,
        lengthMm: 620,
        depthMm: 560,
        roomId: 'room-1',
      },
    ]);
  });

  it('groups snapped floor units into one top and splits a gap', () => {
    const a = floorUnit('a', 600, 560, 0, 0);
    const b = floorUnit('b', 600, 560, 600, 0);
    const c = floorUnit('c', 600, 560, 2000, 0);
    expect(groupContiguousFloorRuns([a, b, c])).toHaveLength(2);
    const tops = createTopsFromUnits([a, b, c], 'p1', 0, 0);
    expect(tops).toHaveLength(2);
    const run = tops.find((t) => t.unitIds.includes('a'));
    expect(run?.lengthMm).toBe(1200);
    expect(run?.depthMm).toBe(600);
    expect(run?.backOverhangMm).toBe(40);
    expect(run?.unitIds).toEqual(['a', 'b']);
  });

  it('migrates old tops missing backOverhangMm onto stock-width pose', () => {
    const a = floorUnit('a', 600, 500, 0, 0);
    const tops = migrateInstallCountertops(
      [
        {
          id: 'old',
          productId: 'g1',
          unitIds: ['a'],
          leftOverhangMm: 0,
          rightOverhangMm: 0,
          frontOverhangMm: 40,
          xMm: 0,
          yMm: 0,
          rotationDeg: 0,
          lengthMm: 600,
          depthMm: 540,
        },
      ],
      [a],
      {
        wooden: [],
        granite: [{ id: 'g1', lengthMm: 3600, widthMm: 600, price: 0, typeLabel: 'Granite' }],
      },
    );
    expect(tops[0].depthMm).toBe(600);
    expect(tops[0].backOverhangMm).toBe(60);
    expect(tops[0].frontOverhangMm).toBe(40);
    expect(tops[0].yMm).toBe(-60);
  });
});

describe('side fillers and negative overhang', () => {
  it('length is carcass + L/R overhang; end fillers are not added on top of overhang', () => {
    const kas = floorUnit('kas', 750, 550, 30, 0, 0, { left: 30, right: 30 });
    const flush = pieceSizeFromUnits([kas], 0, 0, 0, 600);
    expect(flush.lengthMm).toBe(750);
    expect(flush.cupboardDepthMm).toBe(550);
    expect(flush.depthMm).toBe(600);
    expect(flush.backOverhangMm).toBe(50);
    const withOh = pieceSizeFromUnits([kas], 30, 30, 0, 600);
    expect(withOh.lengthMm).toBe(810);
  });

  it('450 + 500 + 1000 with 580 left and 30 right is 2560 (filler not extra; 580 is not capped at 500)', () => {
    const asblik = floorUnit('450', 450, 500, 0, 0, 270, { left: 30 });
    const laai = floorUnit('500', 500, 500, 0, 450, 270);
    const long = floorUnit('1000', 1000, 500, 0, 950, 270);
    const size = pieceSizeFromUnits([asblik, laai, long], 580, 30, 0, 600);
    expect(size.lengthMm).toBe(2560);
    expect(size.rotationDeg).toBe(270);
    expect(clampSideOverhangMm(580)).toBe(580);
  });

  it('measures left overhang to a capping wall from the carcass (filler sits in that gap)', () => {
    const asblik = floorUnit('450', 450, 500, 0, 0, 270, { left: 30 });
    const laai = floorUnit('500', 500, 500, 0, 450, 270);
    const long = floorUnit('1000', 1000, 500, 0, 950, 270);
    const wall = {
      id: 'back',
      x1Mm: -100,
      y1Mm: -635,
      x2Mm: 800,
      y2Mm: -635,
      thicknessMm: 110,
    };
    const caps = wallCapOverhangs([asblik, laai, long], [wall]);
    expect(caps.leftOverhangMm).toBe(580);
    expect(caps.rightOverhangMm).toBeNull();
    const left = resolveOverhangWithWall(0, caps.leftOverhangMm);
    const size = pieceSizeFromUnits([asblik, laai, long], left, 30, 0, 600);
    expect(size.lengthMm).toBe(2560);
  });

  it('ignores a wall that runs along the cupboards, not across the end', () => {
    const a = floorUnit('a', 600, 500, 0, 0, 270);
    const sideWall = {
      id: 'side',
      x1Mm: -200,
      y1Mm: 0,
      x2Mm: -200,
      y2Mm: 600,
      thicknessMm: 110,
    };
    expect(wallCapOverhangs([a], [sideWall]).leftOverhangMm).toBeNull();
    expect(wallCapOverhangs([a], [sideWall]).rightOverhangMm).toBeNull();
  });

  it('shortens length when left/right overhangs are negative', () => {
    const a = floorUnit('a', 750, 550, 0, 0);
    const size = pieceSizeFromUnits([a], -3, -3, 0, 600);
    expect(size.lengthMm).toBe(744);
    expect(size.xMm).toBe(3);
    expect(size.depthMm).toBe(600);
    expect(size.backOverhangMm).toBe(50);
  });

  it('clamps side overhang to -20..4000 and persists negative values', () => {
    expect(clampSideOverhangMm(-3)).toBe(-3);
    expect(clampSideOverhangMm(-25)).toBe(SIDE_OVERHANG_MIN_MM);
    expect(clampSideOverhangMm(580)).toBe(580);
    expect(clampSideOverhangMm(9000)).toBe(SIDE_OVERHANG_MAX_MM);
    const tops = normalizeInstallCountertops(
      [{ id: 't', productId: 'p', unitIds: ['a'], leftOverhangMm: -3, rightOverhangMm: -3, lengthMm: 744, depthMm: 600 }],
      [floorUnit('a', 750, 550, 0, 0)],
    );
    expect(tops[0].leftOverhangMm).toBe(-3);
    expect(tops[0].rightOverhangMm).toBe(-3);
  });
});

describe('U middle fill between wing tops', () => {
  function uKitchen() {
    const left = floorUnit('left', 600, 560, 0, 0, 270);
    const middle = floorUnit('kas', 750, 550, 590, 0, 0, { left: 30, right: 30 });
    const right = floorUnit('right', 600, 560, 1370, 0, 90);
    const units = [left, middle, right];
    const leftTop = poseCountertopOnUnits(
      { id: 'top-L', productId: 'p', unitIds: ['left'], leftOverhangMm: 0, rightOverhangMm: 0, frontOverhangMm: 0 },
      units,
      600,
    );
    const rightTop = poseCountertopOnUnits(
      { id: 'top-R', productId: 'p', unitIds: ['right'], leftOverhangMm: 0, rightOverhangMm: 0, frontOverhangMm: 0 },
      units,
      600,
    );
    return { units, left, middle, right, leftTop, rightTop };
  }

  it('measures middle length from neighbour inner faces, not carcass', () => {
    const { units, leftTop, rightTop } = uKitchen();
    const fills = findUMiddleFillCandidates(units, [leftTop, rightTop]);
    expect(fills).toHaveLength(1);
    expect(fills[0].middleUnits.map((u) => u.id)).toEqual(['kas']);
    expect(fills[0].innerGapMm).toBe(810);
    const flush = pieceSizeFromNeighbourGap(
      fills[0].middleUnits,
      fills[0].minInnerAlongMm,
      fills[0].maxInnerAlongMm,
      0,
      0,
      0,
      600,
    );
    expect(flush.lengthMm).toBe(810);
    expect(flush.depthMm).toBe(600);
    expect(flush.backOverhangMm).toBe(50);
    expect(flush.cupboardDepthMm).toBe(550);
  });

  it('with −3/−3 finished length is inner gap minus 6', () => {
    const { units, leftTop, rightTop } = uKitchen();
    const fills = findUMiddleFillCandidates(units, [leftTop, rightTop]);
    const top = poseCountertopFromUFill(
      {
        id: 'top-M',
        productId: 'p',
        leftOverhangMm: -STEEL_JOIN_STRIP_MM,
        rightOverhangMm: -STEEL_JOIN_STRIP_MM,
        frontOverhangMm: 0,
      },
      fills[0],
      600,
    );
    expect(top.lengthMm).toBe(804);
    expect(top.leftOverhangMm).toBe(-3);
    expect(top.rightOverhangMm).toBe(-3);
    expect(top.unitIds).toEqual(['kas']);
    expect(top.depthMm).toBe(600);
    expect(top.backOverhangMm).toBe(50);
    const rect = layoutRectFromCountertop(top);
    expect(rect.x).toBe(fills[0].minInnerAlongMm + 3);
    expect(rect.x + rect.w).toBe(fills[0].maxInnerAlongMm - 3);
  });

  it('does not overlap the wing tops when overhang is −3', () => {
    const { units, leftTop, rightTop } = uKitchen();
    const fills = findUMiddleFillCandidates(units, [leftTop, rightTop]);
    const middle = poseCountertopFromUFill(
      {
        id: 'top-M',
        productId: 'p',
        leftOverhangMm: -3,
        rightOverhangMm: -3,
        frontOverhangMm: 0,
      },
      fills[0],
      600,
    );
    const leftRect = layoutRectFromCountertop(leftTop);
    const rightRect = layoutRectFromCountertop(rightTop);
    const midRect = layoutRectFromCountertop(middle);
    expect(midRect.x).toBeGreaterThanOrEqual(leftRect.x + leftRect.w);
    expect(midRect.x + midRect.w).toBeLessThanOrEqual(rightRect.x);
    expect(midRect.x - (leftRect.x + leftRect.w)).toBe(3);
    expect(rightRect.x - (midRect.x + midRect.w)).toBe(3);
  });

  it('Add top on the middle uses neighbour inner edges', () => {
    const { units, middle, leftTop, rightTop } = uKitchen();
    const created = createTopsFromUnits([middle], 'p', -3, -3, 0, 600, {
      allUnits: units,
      existingTops: [leftTop, rightTop],
    });
    expect(created).toHaveLength(1);
    expect(created[0].lengthMm).toBe(804);
    expect(created[0].unitIds).toEqual(['kas']);
  });

  it('editing middle overhang keeps neighbour-gap length (does not jump to carcass+fillers)', () => {
    const { units, leftTop, rightTop } = uKitchen();
    const overlappingLeft = { ...leftTop, xMm: leftTop.xMm + 50 };
    const overlappingRight = { ...rightTop, xMm: rightTop.xMm - 50 };
    const fills = findUMiddleFillCandidates(units, [overlappingLeft, overlappingRight]);
    expect(fills[0].innerGapMm).toBe(710);
    const middle = poseCountertopFromUFill(
      {
        id: 'top-M',
        productId: 'p',
        leftOverhangMm: -3,
        rightOverhangMm: -3,
        frontOverhangMm: 0,
      },
      fills[0],
      600,
    );
    expect(middle.lengthMm).toBe(704);
    const edited = poseCountertopOnUnits(
      { ...middle, leftOverhangMm: -5 },
      units,
      600,
      [overlappingLeft, overlappingRight, middle],
    );
    expect(edited.lengthMm).toBe(702);
    expect(edited.leftOverhangMm).toBe(-5);
    expect(edited.rightOverhangMm).toBe(-3);
    expect(edited.depthMm).toBe(600);
    expect(edited.backOverhangMm).toBe(50);
  });
});

describe('snapCountertopLayoutPosition', () => {
  it('seats a return top on the kitchen side of a vertical wall', () => {
    const wing: InstallCountertop = {
      id: 't-wing',
      productId: 'p',
      unitIds: ['a'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 55,
      rotationDeg: 0,
      lengthMm: 2000,
      depthMm: 600,
    };
    const leg: InstallCountertop = {
      id: 't-leg',
      productId: 'p',
      unitIds: ['b'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: -520,
      yMm: 650,
      rotationDeg: 90,
      lengthMm: 600,
      depthMm: 600,
    };
    const walls = [{ id: 'v', x1Mm: 0, y1Mm: 0, x2Mm: 0, y2Mm: 2000, thicknessMm: 110 }];
    const roomUnit = floorUnit('a', 2000, 560, 55, 55);
    const snapped = snapCountertopLayoutPosition(leg, [wing], walls, [layoutRectFromUnit(roomUnit)]);
    expect(snapped.xMm).toBeGreaterThanOrEqual(55);
  });
});

describe('snapTopLToNeighbourFront', () => {
  it('snaps return top to the wing front face at the inside corner', () => {
    const wing: InstallCountertop = {
      id: 't-wing',
      productId: 'p',
      unitIds: ['a'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 55,
      rotationDeg: 0,
      lengthMm: 2000,
      depthMm: 600,
    };
    const leg: InstallCountertop = {
      id: 't-leg',
      productId: 'p',
      unitIds: ['b'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 720,
      rotationDeg: 90,
      lengthMm: 600,
      depthMm: 600,
    };
    const snapped = snapTopLToNeighbourFront(leg, [wing]);
    expect(snapped).not.toBeNull();
    expect(snapped!.yMm).toBe(655);
    expect(snapped!.xMm).toBe(55);
  });

  it('does not stack a return on top of the wing when the grab is wide', () => {
    const wing: InstallCountertop = {
      id: 't-wing',
      productId: 'p',
      unitIds: ['a'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 55,
      rotationDeg: 0,
      lengthMm: 2000,
      depthMm: 600,
    };
    const stacked: InstallCountertop = {
      id: 't-leg',
      productId: 'p',
      unitIds: ['b'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 80,
      rotationDeg: 90,
      lengthMm: 600,
      depthMm: 600,
    };
    const snapped = snapCountertopLayoutPosition(stacked, [wing], [], [], 280);
    expect(snapped.yMm).not.toBe(55);
  });

  it('still catches a return that is about 220 mm off the wing front', () => {
    const wing: InstallCountertop = {
      id: 't-wing',
      productId: 'p',
      unitIds: ['a'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 55,
      rotationDeg: 0,
      lengthMm: 2000,
      depthMm: 600,
    };
    const leg: InstallCountertop = {
      id: 't-leg',
      productId: 'p',
      unitIds: ['b'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 875,
      rotationDeg: 90,
      lengthMm: 600,
      depthMm: 600,
    };
    expect(snapTopLToNeighbourFront(leg, [wing], 160)).toBeNull();
    const snapped = snapTopLToNeighbourFront(leg, [wing], 240);
    expect(snapped).not.toBeNull();
    expect(snapped!.yMm).toBe(655);
  });
});

describe('snap of L-shaped return top', () => {
  it('snaps under the left end of a wing instead of jumping to the far end', () => {
    const wing: InstallCountertop = {
      id: 't-wing',
      productId: 'p',
      unitIds: ['a'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 55,
      rotationDeg: 0,
      lengthMm: 2000,
      depthMm: 600,
    };
    const leg: InstallCountertop = {
      id: 't-leg',
      productId: 'p',
      unitIds: ['b'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 55,
      yMm: 720,
      rotationDeg: 90,
      lengthMm: 600,
      depthMm: 600,
    };
    const snapped = snapCountertopPosition(leg, [wing]);
    expect(snapped.xMm).toBe(55);
    expect(snapped.yMm).toBe(655);
  });
});

describe('snap of two tops with joint gap', () => {
  it('snaps with a 3 mm gap when left overhang is −3', () => {
    const a: InstallCountertop = {
      id: 't1',
      productId: 'p',
      unitIds: ['a'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 0,
      yMm: 0,
      rotationDeg: 0,
      lengthMm: 1000,
      depthMm: 560,
    };
    const b: InstallCountertop = {
      id: 't2',
      productId: 'p',
      unitIds: ['b'],
      leftOverhangMm: -3,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      xMm: 1040,
      yMm: 0,
      rotationDeg: 0,
      lengthMm: 800,
      depthMm: 560,
    };
    const snapped = snapCountertopPosition(b, [a]);
    expect(snapped.xMm).toBe(1003);
    expect(snapped.yMm).toBe(0);
  });
});

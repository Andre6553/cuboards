import { describe, expect, it } from 'vitest';
import type { Job, Unit } from '../types';
import { calcJobCountertops, countSlabsNeeded, nestCountertopSlabs } from './countertopRules';

describe('countSlabsNeeded', () => {
  it('uses one slab per cupboard when the top fits on the slab', () => {
    expect(countSlabsNeeded(600, 560, 3600, 600, 2)).toBe(2);
    expect(countSlabsNeeded(600, 560, 600, 3600, 1)).toBe(1);
  });

  it('uses area fallback when the top does not fit one slab', () => {
    const slabs = countSlabsNeeded(3000, 600, 3600, 600, 1);
    expect(slabs).toBeGreaterThanOrEqual(1);
  });
});

describe('nestCountertopSlabs', () => {
  it('reuses offcuts so 2560 + 1930 + 714 + 600 fit on two 3600 slabs', () => {
    expect(
      nestCountertopSlabs(
        [
          { lengthMm: 2560, depthMm: 600 },
          { lengthMm: 1930, depthMm: 600 },
          { lengthMm: 714, depthMm: 600 },
          { lengthMm: 600, depthMm: 550 },
        ],
        3600,
        600,
      ),
    ).toBe(2);
  });

  it('still needs two slabs when two pieces cannot share one 3600 board', () => {
    expect(
      nestCountertopSlabs(
        [
          { lengthMm: 2560, depthMm: 600 },
          { lengthMm: 1930, depthMm: 600 },
        ],
        3600,
        600,
      ),
    ).toBe(2);
  });
});

describe('calcJobCountertops layout pieces', () => {
  it('splits a layout run longer than stock and skips the covered unit quote line', () => {
    const unit = {
      id: 'u1',
      name: 'Base 1',
      type: 'kitchen_base',
      width: 600,
      height: 720,
      depth: 560,
      unitQty: 1,
      carcass: { mountType: 'floor', countertopType: 'granite' },
      doors: [],
      drawers: [],
      countertopProductId: 'g1',
    } as Unit;
    const job = {
      units: [unit],
      countertopCatalog: {
        wooden: [],
        granite: [{ id: 'g1', lengthMm: 3600, widthMm: 600, price: 1000, typeLabel: 'Granite' }],
      },
      installCountertops: [
        {
          id: 't1',
          productId: 'g1',
          unitIds: ['u1'],
          leftOverhangMm: 20,
          rightOverhangMm: 20,
          frontOverhangMm: 0,
          xMm: 0,
          yMm: 0,
          rotationDeg: 0,
          lengthMm: 5000,
          depthMm: 560,
        },
      ],
    } as Job;

    const { cutPieces, lines, purchases } = calcJobCountertops(job);
    expect(cutPieces.map((p) => p.lengthMm)).toEqual([3600, 1400]);
    expect(cutPieces[0].depthMm).toBe(600);
    expect(cutPieces[0].joinNote).toBe('Join 1 of 2');
    expect(cutPieces[1].leftoverMm).toBe(2200);
    expect(lines).toHaveLength(2);
    expect(purchases[0]?.slabsToBuy).toBe(2);
  });

  it('buys fewer slabs when leftover from one top can cover another cupboard', () => {
    const kitchen = {
      id: 'k1',
      name: 'Kitchen run',
      type: 'kitchen_base',
      width: 2560,
      height: 780,
      depth: 550,
      unitQty: 1,
      carcass: { mountType: 'floor', countertopType: 'wooden' },
      doors: [],
      drawers: [],
      countertopProductId: 'w1',
    } as Unit;
    const middle = {
      ...kitchen,
      id: 'k2',
      name: 'Middle',
      width: 1930,
    } as Unit;
    const short = {
      ...kitchen,
      id: 'k3',
      name: 'Short',
      width: 714,
    } as Unit;
    const opwas = {
      ...kitchen,
      id: 'o1',
      name: '600 Kas',
      width: 600,
      depth: 550,
    } as Unit;
    const job = {
      units: [kitchen, middle, short, opwas],
      countertopCatalog: {
        wooden: [{ id: 'w1', lengthMm: 3600, widthMm: 600, price: 1800, typeLabel: 'crystal Laminated top' }],
        granite: [],
      },
      installCountertops: [
        {
          id: 't1',
          productId: 'w1',
          unitIds: ['k1'],
          leftOverhangMm: 0,
          rightOverhangMm: 0,
          frontOverhangMm: 0,
          backOverhangMm: 50,
          xMm: 0,
          yMm: 0,
          rotationDeg: 0,
          lengthMm: 2560,
          depthMm: 600,
        },
        {
          id: 't2',
          productId: 'w1',
          unitIds: ['k2'],
          leftOverhangMm: 0,
          rightOverhangMm: 0,
          frontOverhangMm: 0,
          backOverhangMm: 50,
          xMm: 0,
          yMm: 0,
          rotationDeg: 0,
          lengthMm: 1930,
          depthMm: 600,
        },
        {
          id: 't3',
          productId: 'w1',
          unitIds: ['k3'],
          leftOverhangMm: 0,
          rightOverhangMm: 0,
          frontOverhangMm: 0,
          backOverhangMm: 50,
          xMm: 0,
          yMm: 0,
          rotationDeg: 0,
          lengthMm: 714,
          depthMm: 600,
        },
      ],
    } as Job;

    const { purchases } = calcJobCountertops(job);
    expect(purchases[0]?.slabsToBuy).toBe(2);
    expect(purchases[0]?.subtotal).toBe(3600);
  });

  it('uses catalog stock width as cut-list depth (not cupboard + front)', () => {
    const unit = {
      id: 'u1',
      name: 'Base 1',
      type: 'kitchen_base',
      width: 600,
      height: 720,
      depth: 560,
      unitQty: 1,
      carcass: { mountType: 'floor', countertopType: 'granite' },
      doors: [],
      drawers: [],
      countertopProductId: 'g1',
      installLayout: { xMm: 0, yMm: 0, rotationDeg: 0, installOrder: 1 },
    } as Unit;
    const job = {
      units: [unit],
      countertopCatalog: {
        wooden: [],
        granite: [{ id: 'g1', lengthMm: 3600, widthMm: 600, price: 1000, typeLabel: 'Granite' }],
      },
      installCountertops: [
        {
          id: 't1',
          productId: 'g1',
          unitIds: ['u1'],
          leftOverhangMm: 0,
          rightOverhangMm: 0,
          frontOverhangMm: 40,
          xMm: 0,
          yMm: 0,
          rotationDeg: 0,
          lengthMm: 600,
          depthMm: 600,
        },
      ],
    } as Job;

    const { cutPieces, lines } = calcJobCountertops(job);
    expect(cutPieces).toHaveLength(1);
    expect(cutPieces[0].lengthMm).toBe(600);
    expect(cutPieces[0].depthMm).toBe(600);
    expect(lines[0].topWidthMm).toBe(600);
  });

  it('cut list D is stock 600 when stored depth was cupboard+front (540)', () => {
    const unit = {
      id: 'u1',
      name: 'Base 1',
      type: 'kitchen_base',
      width: 600,
      height: 720,
      depth: 500,
      unitQty: 1,
      carcass: { mountType: 'floor', countertopType: 'granite' },
      doors: [],
      drawers: [],
    } as Unit;
    const job = {
      units: [unit],
      countertopCatalog: {
        wooden: [],
        granite: [{ id: 'g1', lengthMm: 3600, widthMm: 600, price: 1000, typeLabel: 'Granite' }],
      },
      installCountertops: [
        {
          id: 't1',
          productId: 'g1',
          unitIds: ['u1'],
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
    } as Job;

    const { cutPieces } = calcJobCountertops(job);
    expect(cutPieces[0].depthMm).toBe(600);
    expect(cutPieces[0].lengthMm).toBe(600);
  });

  it('notes a joint gap when left/right overhang is negative, without changing depth', () => {
    const unit = {
      id: 'u1',
      name: '750 kas',
      type: 'kitchen_base',
      width: 750,
      height: 720,
      depth: 550,
      unitQty: 1,
      carcass: { mountType: 'floor', countertopType: 'granite' },
      doors: [],
      drawers: [],
    } as Unit;
    const job = {
      units: [unit],
      countertopCatalog: {
        wooden: [],
        granite: [{ id: 'g1', lengthMm: 3600, widthMm: 600, price: 1000, typeLabel: 'Granite' }],
      },
      installCountertops: [
        {
          id: 't1',
          productId: 'g1',
          unitIds: ['u1'],
          leftOverhangMm: -3,
          rightOverhangMm: -3,
          frontOverhangMm: 0,
          backOverhangMm: 50,
          xMm: 3,
          yMm: -50,
          rotationDeg: 0,
          lengthMm: 744,
          depthMm: 600,
        },
      ],
    } as Job;

    const { cutPieces } = calcJobCountertops(job);
    expect(cutPieces).toHaveLength(1);
    expect(cutPieces[0].lengthMm).toBe(744);
    expect(cutPieces[0].depthMm).toBe(600);
    expect(cutPieces[0].joinNote).toBe('Joint 3 mm');
  });
});
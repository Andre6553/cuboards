import { describe, expect, it } from 'vitest';
import {
  countertopStockWidthMm,
  normalizeCountertopCatalog,
  resolveDefaultCountertopProductId,
  setCountertopCatalogDefault,
} from './countertopCatalog';

describe('countertop catalog default', () => {
  it('keeps at most one default when normalizing', () => {
    const catalog = normalizeCountertopCatalog({
      wooden: [
        { id: 'a', lengthMm: 3600, widthMm: 600, price: 1, typeLabel: 'A', isDefault: true },
        { id: 'b', lengthMm: 3600, widthMm: 600, price: 2, typeLabel: 'B', isDefault: true },
      ],
      granite: [],
    });
    expect(catalog.wooden.filter((p) => p.isDefault)).toHaveLength(1);
    expect(catalog.wooden[0].isDefault).toBe(true);
  });

  it('setCountertopCatalogDefault clears other rows', () => {
    const list = [
      { id: 'a', lengthMm: 3600, widthMm: 600, price: 0, typeLabel: 'A', isDefault: true },
      { id: 'b', lengthMm: 3600, widthMm: 600, price: 0, typeLabel: 'B' },
    ];
    const next = setCountertopCatalogDefault(list, 'b');
    expect(next.find((p) => p.id === 'b')?.isDefault).toBe(true);
    expect(next.find((p) => p.id === 'a')?.isDefault).toBe(false);
  });

  it('resolveDefaultCountertopProductId returns marked row', () => {
    const catalog = normalizeCountertopCatalog({
      wooden: [],
      granite: [{ id: 'g1', lengthMm: 3000, widthMm: 600, price: 5000, typeLabel: 'Granite', isDefault: true }],
    });
    expect(resolveDefaultCountertopProductId(catalog, 'granite')).toBe('g1');
    expect(resolveDefaultCountertopProductId(catalog, 'wooden')).toBeUndefined();
  });

  it('defaults missing product width to 600 mm stock', () => {
    expect(countertopStockWidthMm(undefined)).toBe(600);
    expect(countertopStockWidthMm({ widthMm: 0 })).toBe(600);
    expect(countertopStockWidthMm({ widthMm: 700 })).toBe(700);
    const catalog = normalizeCountertopCatalog({
      wooden: [{ id: 'w1', lengthMm: 3600, widthMm: 0, price: 0, typeLabel: 'Lam' }],
      granite: [],
    });
    expect(catalog.wooden[0].widthMm).toBe(600);
  });
});
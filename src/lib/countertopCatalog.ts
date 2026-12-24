import type { CountertopCatalog, CountertopProduct } from '../types';

export const DEFAULT_COUNTERTOP_CATALOG: CountertopCatalog = {
  wooden: [],
  granite: [],
};

/** Standard board width as the top comes (laminate/granite, typically 600 mm). */
export const DEFAULT_COUNTERTOP_STOCK_WIDTH_MM = 600;

/** Catalog product `widthMm` — the 600 mm stock dimension across the cupboard. */
export function countertopStockWidthMm(product?: Pick<CountertopProduct, 'widthMm'> | null): number {
  const n = Math.round(Number(product?.widthMm));
  return n > 0 ? n : DEFAULT_COUNTERTOP_STOCK_WIDTH_MM;
}

function normalizeProduct(p: CountertopProduct): CountertopProduct {
  return {
    id: p.id || crypto.randomUUID(),
    lengthMm: Math.max(1, Math.round(Number(p.lengthMm) || 3600)),
    widthMm: countertopStockWidthMm(p),
    price: Math.max(0, Number(p.price) || 0),
    typeLabel: String(p.typeLabel ?? '').trim() || 'Unnamed',
    isDefault: p.isDefault === true,
  };
}

function normalizeList(list: unknown): CountertopProduct[] {
  if (!Array.isArray(list)) return [];
  const normalized = list
    .filter((x): x is CountertopProduct => Boolean(x) && typeof x === 'object')
    .map((p) => normalizeProduct(p));
  let defaultSeen = false;
  return normalized.map((p) => {
    if (!p.isDefault) return { ...p, isDefault: false };
    if (defaultSeen) return { ...p, isDefault: false };
    defaultSeen = true;
    return p;
  });
}

export function resolveDefaultCountertopProductId(
  catalog: CountertopCatalog,
  kind: keyof CountertopCatalog,
): string | undefined {
  const list = kind === 'wooden' ? catalog.wooden : catalog.granite;
  return list.find((p) => p.isDefault)?.id;
}

export function findCountertopProductInCatalog(
  catalog: CountertopCatalog,
  productId: string | undefined,
): { product: CountertopProduct; kind: keyof CountertopCatalog } | undefined {
  if (!productId) return undefined;
  const wooden = catalog.wooden.find((p) => p.id === productId);
  if (wooden) return { product: wooden, kind: 'wooden' };
  const granite = catalog.granite.find((p) => p.id === productId);
  if (granite) return { product: granite, kind: 'granite' };
  return undefined;
}

/** Granite default, else wooden default, else first listed product. */
export function resolveLayoutCountertopProductId(catalog: CountertopCatalog): string | undefined {
  return (
    resolveDefaultCountertopProductId(catalog, 'granite') ??
    resolveDefaultCountertopProductId(catalog, 'wooden') ??
    catalog.granite[0]?.id ??
    catalog.wooden[0]?.id
  );
}

/** Set one row as the project default for this list; clears default on other rows. */
export function setCountertopCatalogDefault(
  products: CountertopProduct[],
  productId: string | null,
): CountertopProduct[] {
  return products.map((p) => ({ ...p, isDefault: productId !== null && p.id === productId }));
}

export function normalizeCountertopCatalog(raw?: CountertopCatalog | null): CountertopCatalog {
  return {
    wooden: normalizeList(raw?.wooden),
    granite: normalizeList(raw?.granite),
  };
}

export function newCountertopProduct(
  kind: keyof CountertopCatalog,
  defaults?: Partial<Pick<CountertopProduct, 'lengthMm' | 'widthMm' | 'typeLabel'>>,
): CountertopProduct {
  return normalizeProduct({
    id: crypto.randomUUID(),
    lengthMm: defaults?.lengthMm ?? (kind === 'granite' ? 3000 : 3600),
    widthMm: defaults?.widthMm ?? DEFAULT_COUNTERTOP_STOCK_WIDTH_MM,
    price: 0,
    typeLabel: defaults?.typeLabel ?? (kind === 'granite' ? 'Granite' : 'Laminated top'),
  });
}
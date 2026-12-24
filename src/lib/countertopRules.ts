import type {
  CountertopCutPiece,
  CountertopLine,
  CountertopProduct,
  CountertopPurchase,
  CountertopType,
  Job,
  Unit,
} from '../types';
import { isFloorCorner, isFloorUnit, isKitchenBase, isSpiceCupboard, isTallFloor, isWallCorner } from './constants';
import {
  countertopStockWidthMm,
  findCountertopProductInCatalog,
  normalizeCountertopCatalog,
} from './countertopCatalog';
import {
  countertopJointGapNote,
  coveredUnitIds,
  leftoverVsStock,
  normalizeInstallCountertops,
  splitLengthToStock,
} from './countertopLayout';

/** Floor / kitchen-base-on-wall units that use a purchased slab (not tall-floor top panel). */
export function unitUsesPurchasedCountertop(unit: Unit): boolean {
  if (isSpiceCupboard(unit) || isFloorCorner(unit) || isWallCorner(unit)) return false;
  const isFloor = isFloorUnit(unit);
  const wallTopFillers = !isFloor && isKitchenBase(unit.type);
  const showTopFillers = isFloor || wallTopFillers;
  return showTopFillers && !isTallFloor(unit);
}

export function countertopKindForUnit(unit: Unit): CountertopType {
  return unit.carcass.countertopType ?? 'granite';
}

export function findCountertopProduct(
  job: Job,
  productId: string | undefined,
  kind: CountertopType,
): CountertopProduct | undefined {
  if (!productId) return undefined;
  const catalog = normalizeCountertopCatalog(job.countertopCatalog);
  const list = kind === 'wooden' ? catalog.wooden : catalog.granite;
  return list.find((p) => p.id === productId);
}

export function findCountertopProductAny(
  job: Job,
  productId: string | undefined,
): { product: CountertopProduct; kind: CountertopType } | undefined {
  return findCountertopProductInCatalog(normalizeCountertopCatalog(job.countertopCatalog), productId);
}

/** Slabs to buy for one top size × cupboard qty on a fixed slab size. */
export function countSlabsNeeded(
  topLengthMm: number,
  topWidthMm: number,
  slabLengthMm: number,
  slabWidthMm: number,
  cupboardQty: number,
): number {
  const qty = Math.max(0, cupboardQty);
  if (qty === 0) return 0;
  const tl = Math.max(0, topLengthMm);
  const tw = Math.max(0, topWidthMm);
  const sl = Math.max(1, slabLengthMm);
  const sw = Math.max(1, slabWidthMm);
  if (tl === 0 || tw === 0) return 0;

  const fits = (a: number, b: number, slabA: number, slabB: number) => a <= slabA && b <= slabB;
  if (fits(tl, tw, sl, sw) || fits(tl, tw, sw, sl)) return qty;

  const topArea = tl * tw;
  const slabArea = sl * sw;
  return qty * Math.ceil(topArea / slabArea);
}

function purchaseKey(kind: CountertopType, product: CountertopProduct): string {
  return `${kind}:${product.id}`;
}

/**
 * Length used along the 3600 mm stock when this piece is cut from a slab.
 * Wooden tops keep length along the grain, so they are not turned.
 * Returns null when the piece cannot be cut from one slab.
 */
export function countertopPieceAlongStockMm(
  lengthMm: number,
  depthMm: number,
  slabLengthMm: number,
  slabWidthMm: number,
  allowRotate: boolean,
): number | null {
  const length = Math.max(0, Math.round(lengthMm));
  const depth = Math.max(0, Math.round(depthMm));
  const stockL = Math.max(1, Math.round(slabLengthMm));
  const stockW = Math.max(1, Math.round(slabWidthMm));
  if (length <= 0 || depth <= 0) return null;
  if (length <= stockL && depth <= stockW) return length;
  if (allowRotate && depth <= stockL && length <= stockW) return depth;
  return null;
}

/**
 * Slabs to buy when offcuts from one top can be used for another cupboard.
 * Pieces that fit the stock are packed along the slab length. No kerf.
 */
export function nestCountertopSlabs(
  pieces: { lengthMm: number; depthMm: number; qty?: number }[],
  slabLengthMm: number,
  slabWidthMm: number,
  allowRotate = false,
): number {
  const stockL = Math.max(1, Math.round(slabLengthMm));
  const stockW = Math.max(1, Math.round(slabWidthMm));
  const along: number[] = [];
  let oversized = 0;

  for (const piece of pieces) {
    const qty = Math.max(0, Math.round(piece.qty ?? 1));
    for (let i = 0; i < qty; i++) {
      const used = countertopPieceAlongStockMm(
        piece.lengthMm,
        piece.depthMm,
        stockL,
        stockW,
        allowRotate,
      );
      if (used == null) {
        oversized += countSlabsNeeded(piece.lengthMm, piece.depthMm, stockL, stockW, 1);
      } else {
        along.push(used);
      }
    }
  }

  along.sort((a, b) => b - a);
  const remaining: number[] = [];
  for (const length of along) {
    const bin = remaining.findIndex((left) => left >= length);
    if (bin >= 0) remaining[bin] -= length;
    else remaining.push(stockL - length);
  }
  return remaining.length + oversized;
}

function coveredUnitNames(job: Job, unitIds: string[]): string {
  const names = unitIds
    .map((id) => job.units.find((u) => u.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  return names.join(', ');
}

export function calcJobCountertops(job: Job): {
  lines: CountertopLine[];
  purchases: CountertopPurchase[];
  cutPieces: CountertopCutPiece[];
} {
  const lines: CountertopLine[] = [];
  const cutPieces: CountertopCutPiece[] = [];
  const layoutTops = normalizeInstallCountertops(job.installCountertops, job.units);
  const covered = coveredUnitIds(layoutTops);

  for (const top of layoutTops) {
    const found = findCountertopProductAny(job, top.productId);
    if (!found) continue;
    const { product, kind } = found;
    const lengths = splitLengthToStock(top.lengthMm, product.lengthMm);
    if (lengths.length === 0) continue;
    const coveredUnits = coveredUnitNames(job, top.unitIds);
    const grainNote = kind === 'wooden' ? 'Length along grain' : '';
    const jointNote = countertopJointGapNote(top);

    lengths.forEach((lengthMm, index) => {
      const leftoverMm = leftoverVsStock(lengthMm, product.lengthMm);
      const joinNote = [
        lengths.length > 1 ? `Join ${index + 1} of ${lengths.length}` : '',
        index === 0 ? jointNote : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const stockWidthMm = countertopStockWidthMm(product);
      const slabsNeeded = countSlabsNeeded(
        lengthMm,
        stockWidthMm,
        product.lengthMm,
        product.widthMm,
        1,
      );
      if (slabsNeeded <= 0) return;
      cutPieces.push({
        topId: top.id,
        pieceIndex: index,
        piecesInRun: lengths.length,
        productId: product.id,
        typeLabel: product.typeLabel,
        kind,
        lengthMm,
        depthMm: stockWidthMm,
        qty: 1,
        unitIds: top.unitIds,
        coveredUnits,
        stockLengthMm: product.lengthMm,
        leftoverMm,
        joinNote,
        grainNote,
      });
      lines.push({
        unitId: top.unitIds[0] ?? top.id,
        unitName: coveredUnits || product.typeLabel,
        kind,
        productId: product.id,
        typeLabel: product.typeLabel,
        topLengthMm: lengthMm,
        topWidthMm: stockWidthMm,
        slabLengthMm: product.lengthMm,
        slabWidthMm: product.widthMm,
        cupboardQty: 1,
        slabsNeeded,
        pricePerSlab: product.price,
        subtotal: slabsNeeded * product.price,
        leftoverMm,
        joinNote,
        grainNote,
        coveredUnits,
      });
    });
  }

  for (const unit of job.units) {
    const mult = Math.max(0, unit.unitQty ?? 0);
    if (mult <= 0 || !unitUsesPurchasedCountertop(unit)) continue;
    if (covered.has(unit.id)) continue;

    const kind = countertopKindForUnit(unit);
    const product = findCountertopProduct(job, unit.countertopProductId, kind);
    if (!product) continue;

    const topLengthMm = Math.round(unit.width);
    const topWidthMm = Math.round(unit.depth);
    const slabsNeeded = countSlabsNeeded(
      topLengthMm,
      topWidthMm,
      product.lengthMm,
      product.widthMm,
      mult,
    );
    if (slabsNeeded <= 0) continue;

    lines.push({
      unitId: unit.id,
      unitName: unit.name,
      kind,
      productId: product.id,
      typeLabel: product.typeLabel,
      topLengthMm,
      topWidthMm,
      slabLengthMm: product.lengthMm,
      slabWidthMm: product.widthMm,
      cupboardQty: mult,
      slabsNeeded,
      pricePerSlab: product.price,
      subtotal: slabsNeeded * product.price,
    });
  }

  type PurchaseAcc = Omit<CountertopPurchase, 'detail' | 'slabsToBuy' | 'subtotal'> & {
    pieces: { lengthMm: number; depthMm: number; qty: number }[];
  };
  const groups = new Map<string, PurchaseAcc>();
  for (const line of lines) {
    const key = purchaseKey(line.kind, {
      id: line.productId,
      lengthMm: line.slabLengthMm,
      widthMm: line.slabWidthMm,
      price: line.pricePerSlab,
      typeLabel: line.typeLabel,
    });
    const topArea = line.topLengthMm * line.topWidthMm * line.cupboardQty;
    const existing = groups.get(key);
    const piece = {
      lengthMm: line.topLengthMm,
      depthMm: line.topWidthMm,
      qty: line.cupboardQty,
    };
    if (existing) {
      existing.topAreaMm2 += topArea;
      existing.pieces.push(piece);
    } else {
      groups.set(key, {
        kind: line.kind,
        productId: line.productId,
        typeLabel: line.typeLabel,
        slabLengthMm: line.slabLengthMm,
        slabWidthMm: line.slabWidthMm,
        topAreaMm2: topArea,
        pricePerSlab: line.pricePerSlab,
        pieces: [piece],
      });
    }
  }

  const purchases = Array.from(groups.values()).map((p) => {
    const slabsToBuy = nestCountertopSlabs(
      p.pieces,
      p.slabLengthMm,
      p.slabWidthMm,
      p.kind !== 'wooden',
    );
    return {
      kind: p.kind,
      productId: p.productId,
      typeLabel: p.typeLabel,
      slabLengthMm: p.slabLengthMm,
      slabWidthMm: p.slabWidthMm,
      topAreaMm2: p.topAreaMm2,
      slabsToBuy,
      pricePerSlab: p.pricePerSlab,
      subtotal: slabsToBuy * p.pricePerSlab,
      detail: `${p.typeLabel} · slab ${p.slabLengthMm}×${p.slabWidthMm} mm · ${slabsToBuy} slab(s) · offcuts reused`,
    };
  });

  return { lines, purchases, cutPieces };
}
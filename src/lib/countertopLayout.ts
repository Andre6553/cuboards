import type { CountertopCatalog, InstallCountertop, InstallWall, Job, Unit } from '../types';
import {
  cabinetSideScreenEdge,
  CORNER_SNAP_THRESHOLD_MM,
  frontSideForRotation,
  installPlanLayer,
  layoutRectFromUnit,
  normalizeRotationDeg,
  planFootprintMm,
  SNAP_THRESHOLD_MM,
  snapPosition,
  interiorHintFromLayoutRects,
  snapRectToWalls,
  wallOutlineCorners,
  type LayoutRect,
  type RotationDeg,
} from './installLayoutGeometry';
import {
  countertopStockWidthMm,
  DEFAULT_COUNTERTOP_STOCK_WIDTH_MM,
  findCountertopProductInCatalog,
  normalizeCountertopCatalog,
} from './countertopCatalog';

const RUN_GAP_MM = SNAP_THRESHOLD_MM;
/** On-screen grab so tops still snap when the plan is zoomed out. */
export const TOP_SNAP_GRAB_PX = 56;
export const TOP_SNAP_GRAB_PX_TOUCH = 68;
export const TOP_SNAP_MIN_MM = 240;
export const TOP_SNAP_MAX_MM = 320;
export const TOP_SNAP_RELEASE_EXTRA_MM = 110;

export function topSnapThresholdMm(mmPerPx: number, touch = false): number {
  const px = touch ? TOP_SNAP_GRAB_PX_TOUCH : TOP_SNAP_GRAB_PX;
  const fromPx = px / Math.max(0.04, mmPerPx);
  return Math.round(Math.min(TOP_SNAP_MAX_MM, Math.max(TOP_SNAP_MIN_MM, fromPx)));
}
/** Typical steel joining strip between two butted tops. */
export const STEEL_JOIN_STRIP_MM = 3;
/** Left/right overhang may be negative so a joining strip can sit in the gap. */
export const SIDE_OVERHANG_MIN_MM = -20;
/** High enough for a long return; not a 500 mm cap (580 mm left overhang is valid). */
export const SIDE_OVERHANG_MAX_MM = 4000;
const U_END_SLACK_MM = CORNER_SNAP_THRESHOLD_MM;

export function clampSideOverhangMm(value: number): number {
  const n = Math.round(Number.isFinite(value) ? value : 0);
  return Math.min(SIDE_OVERHANG_MAX_MM, Math.max(SIDE_OVERHANG_MIN_MM, n));
}

/** When both sides are still 0, suggest −3 mm for a steel joining strip. */
export function suggestedJoinOverhangMm(
  leftOverhangMm: number,
  rightOverhangMm: number,
): { leftOverhangMm: number; rightOverhangMm: number } {
  if (leftOverhangMm === 0 && rightOverhangMm === 0) {
    return { leftOverhangMm: -STEEL_JOIN_STRIP_MM, rightOverhangMm: -STEEL_JOIN_STRIP_MM };
  }
  return {
    leftOverhangMm: clampSideOverhangMm(leftOverhangMm),
    rightOverhangMm: clampSideOverhangMm(rightOverhangMm),
  };
}

export function countertopJointGapNote(
  top: Pick<InstallCountertop, 'leftOverhangMm' | 'rightOverhangMm'>,
): string {
  const left = top.leftOverhangMm;
  const right = top.rightOverhangMm;
  if (left >= 0 && right >= 0) return '';
  if (left < 0 && right < 0 && left === right) return `Joint ${Math.abs(left)} mm`;
  const parts: string[] = [];
  if (left < 0) parts.push(`${Math.abs(left)} mm L`);
  if (right < 0) parts.push(`${Math.abs(right)} mm R`);
  return parts.length ? `Joint ${parts.join(' / ')}` : '';
}

export function unitCanTakeCountertop(unit: Pick<Unit, 'type' | 'carcass' | 'unitQty'>): boolean {
  if ((unit.unitQty ?? 0) <= 0) return false;
  return installPlanLayer(unit) === 'floor';
}

/** Rotate a plan top 90° clockwise around its centre (length/depth unchanged on the cut). */
export function rotateCountertop90(top: InstallCountertop): InstallCountertop {
  const newRot = normalizeRotationDeg(top.rotationDeg + 90);
  const oldRect = layoutRectFromCountertop(top);
  const newF = planFootprintMm(Math.max(1, top.lengthMm), Math.max(1, top.depthMm), 1, newRot);
  const cx = oldRect.x + oldRect.w / 2;
  const cy = oldRect.y + oldRect.h / 2;
  return {
    ...top,
    rotationDeg: newRot,
    xMm: Math.round(cx - newF.w / 2),
    yMm: Math.round(cy - newF.h / 2),
  };
}

export function layoutRectFromCountertop(top: InstallCountertop): LayoutRect {
  const rot = normalizeRotationDeg(top.rotationDeg);
  const { w, h } = planFootprintMm(Math.max(1, top.lengthMm), Math.max(1, top.depthMm), 1, rot);
  return {
    unitId: top.id,
    x: top.xMm,
    y: top.yMm,
    w,
    h,
    rotationDeg: rot,
    carcassX: top.xMm,
    carcassY: top.yMm,
    carcassW: w,
    carcassH: h,
    fillers: [],
  };
}

function rangesNear(a0: number, a1: number, b0: number, b1: number, slack: number): boolean {
  return a0 <= b1 + slack && b0 <= a1 + slack;
}

function alongSpan(rect: LayoutRect, rot: RotationDeg): { min: number; max: number; crossMin: number; crossMax: number } {
  if (rot === 90 || rot === 270) {
    return {
      min: rect.y,
      max: rect.y + rect.h,
      crossMin: rect.x,
      crossMax: rect.x + rect.w,
    };
  }
  return {
    min: rect.x,
    max: rect.x + rect.w,
    crossMin: rect.y,
    crossMax: rect.y + rect.h,
  };
}

export function unitsFormStraightRun(a: Unit, b: Unit, gapMm = RUN_GAP_MM): boolean {
  if (!unitCanTakeCountertop(a) || !unitCanTakeCountertop(b)) return false;
  const rotA = normalizeRotationDeg(a.installLayout?.rotationDeg ?? 0);
  const rotB = normalizeRotationDeg(b.installLayout?.rotationDeg ?? 0);
  if (rotA !== rotB) return false;
  const ra = layoutRectFromUnit(a);
  const rb = layoutRectFromUnit(b);
  const sa = alongSpan(ra, rotA);
  const sb = alongSpan(rb, rotB);
  const alongGap =
    sa.max < sb.min ? sb.min - sa.max : sb.max < sa.min ? sa.min - sb.max : 0;
  return alongGap <= gapMm && rangesNear(sa.crossMin, sa.crossMax, sb.crossMin, sb.crossMax, gapMm);
}

export function groupContiguousFloorRuns(units: Unit[]): Unit[][] {
  const eligible = units.filter(unitCanTakeCountertop);
  const unused = new Set(eligible.map((u) => u.id));
  const groups: Unit[][] = [];

  for (const start of eligible) {
    if (!unused.has(start.id)) continue;
    const rot = normalizeRotationDeg(start.installLayout?.rotationDeg ?? 0);
    const group: Unit[] = [];
    const queue = [start];
    unused.delete(start.id);
    while (queue.length) {
      const cur = queue.pop()!;
      group.push(cur);
      for (const other of eligible) {
        if (!unused.has(other.id)) continue;
        if (normalizeRotationDeg(other.installLayout?.rotationDeg ?? 0) !== rot) continue;
        if (group.some((member) => unitsFormStraightRun(member, other))) {
          unused.delete(other.id);
          queue.push(other);
        }
      }
    }
    groups.push(sortRunFacingDoors(group));
  }
  return groups;
}

function carcassUnion(units: Unit[]): {
  rot: RotationDeg;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} | null {
  const group = sortRunFacingDoors(units.filter(unitCanTakeCountertop));
  if (group.length === 0) return null;
  const rot = normalizeRotationDeg(group[0].installLayout?.rotationDeg ?? 0);
  const rects = group.map((u) => layoutRectFromUnit(u));
  return {
    rot,
    minX: Math.min(...rects.map((r) => r.carcassX)),
    maxX: Math.max(...rects.map((r) => r.carcassX + r.carcassW)),
    minY: Math.min(...rects.map((r) => r.carcassY)),
    maxY: Math.max(...rects.map((r) => r.carcassY + r.carcassH)),
  };
}

function cabinetEndFace(
  union: NonNullable<ReturnType<typeof carcassUnion>>,
  side: 'left' | 'right',
): { axis: 'x' | 'y'; face: number; outward: 1 | -1; crossMin: number; crossMax: number } {
  const edge = cabinetSideScreenEdge(union.rot, side);
  if (edge === 'left') {
    return { axis: 'x', face: union.minX, outward: -1, crossMin: union.minY, crossMax: union.maxY };
  }
  if (edge === 'right') {
    return { axis: 'x', face: union.maxX, outward: 1, crossMin: union.minY, crossMax: union.maxY };
  }
  if (edge === 'top') {
    return { axis: 'y', face: union.minY, outward: -1, crossMin: union.minX, crossMax: union.maxX };
  }
  return { axis: 'y', face: union.maxY, outward: 1, crossMin: union.minX, crossMax: union.maxX };
}

/**
 * Gap from the cupboard carcass on this cabinet side (as you face the doors) to the
 * inner face of a wall that caps that end. End fillers sit in that gap — they are not extra.
 * Returns null when no capping wall is in range.
 */
export function wallCapOverhangMm(
  units: Unit[],
  walls: InstallWall[],
  side: 'left' | 'right',
): number | null {
  const union = carcassUnion(units);
  if (!union || walls.length === 0) return null;
  const end = cabinetEndFace(union, side);
  let best: number | null = null;
  const alignSlack = 0.35;

  for (const wall of walls) {
    const corners = wallOutlineCorners(wall);
    if (corners.length < 2) continue;
    const alongWallX = Math.abs(wall.x2Mm - wall.x1Mm);
    const alongWallY = Math.abs(wall.y2Mm - wall.y1Mm);
    const wallLen = Math.hypot(alongWallX, alongWallY) || 1;
    const dirAlongRun = end.axis === 'x' ? alongWallX / wallLen : alongWallY / wallLen;
    if (dirAlongRun > alignSlack) continue;

    const axisCoords = corners.map((c) => (end.axis === 'x' ? c.x : c.y));
    const crossCoords = corners.map((c) => (end.axis === 'x' ? c.y : c.x));
    const wallMin = Math.min(...axisCoords);
    const wallMax = Math.max(...axisCoords);
    const wallCrossMin = Math.min(...crossCoords);
    const wallCrossMax = Math.max(...crossCoords);
    if (!rangesNear(end.crossMin, end.crossMax, wallCrossMin, wallCrossMax, SNAP_THRESHOLD_MM)) {
      continue;
    }

    const gap = end.outward < 0 ? end.face - wallMax : wallMin - end.face;
    if (gap < 0 || gap > SIDE_OVERHANG_MAX_MM) continue;
    const rounded = Math.round(gap);
    if (best == null || rounded < best) best = rounded;
  }

  return best;
}

export function wallCapOverhangs(
  units: Unit[],
  walls: InstallWall[],
): { leftOverhangMm: number | null; rightOverhangMm: number | null } {
  return {
    leftOverhangMm: wallCapOverhangMm(units, walls, 'left'),
    rightOverhangMm: wallCapOverhangMm(units, walls, 'right'),
  };
}

/** 0 on a side means “use wall cap” when a wall is present. */
export function resolveOverhangWithWall(
  typedMm: number,
  wallMm: number | null,
): number {
  if (typedMm === 0 && wallMm != null && wallMm > 0) return wallMm;
  return typedMm;
}

/** Sort along cabinet left → right as you face the doors. */
export function sortRunFacingDoors(units: Unit[]): Unit[] {
  if (units.length <= 1) return [...units];
  const rot = normalizeRotationDeg(units[0].installLayout?.rotationDeg ?? 0);
  const leftEdge = cabinetSideScreenEdge(rot, 'left');
  return [...units].sort((a, b) => {
    const ra = layoutRectFromUnit(a);
    const rb = layoutRectFromUnit(b);
    if (leftEdge === 'left') return ra.carcassX - rb.carcassX;
    if (leftEdge === 'right') return rb.carcassX - ra.carcassX;
    if (leftEdge === 'top') return ra.carcassY - rb.carcassY;
    return rb.carcassY - ra.carcassY;
  });
}

export function clampFrontOverhangMm(
  frontOverhangMm: number,
  stockWidthMm: number,
  cupboardDepthMm: number,
): number {
  const stock = countertopStockWidthMm({ widthMm: stockWidthMm });
  const depth = Math.max(0, Math.round(cupboardDepthMm));
  const requested = Math.max(0, Math.round(frontOverhangMm));
  const maxFront = Math.max(0, stock - depth);
  return Math.min(requested, maxFront);
}

/** backOverhangMm = stockWidthMm − cupboardDepthMm − frontOverhangMm (never negative). */
export function backOverhangFromStock(
  stockWidthMm: number,
  cupboardDepthMm: number,
  frontOverhangMm: number,
): number {
  const stock = countertopStockWidthMm({ widthMm: stockWidthMm });
  const depth = Math.max(0, Math.round(cupboardDepthMm));
  const front = clampFrontOverhangMm(frontOverhangMm, stock, depth);
  return Math.max(0, stock - depth - front);
}

export function pieceSizeFromUnits(
  units: Unit[],
  leftOverhangMm: number,
  rightOverhangMm: number,
  frontOverhangMm = 0,
  stockWidthMm = DEFAULT_COUNTERTOP_STOCK_WIDTH_MM,
): {
  lengthMm: number;
  depthMm: number;
  xMm: number;
  yMm: number;
  rotationDeg: RotationDeg;
  frontOverhangMm: number;
  backOverhangMm: number;
  cupboardDepthMm: number;
} {
  const group = sortRunFacingDoors(units.filter(unitCanTakeCountertop));
  const leftOh = clampSideOverhangMm(leftOverhangMm);
  const rightOh = clampSideOverhangMm(rightOverhangMm);
  const stock = countertopStockWidthMm({ widthMm: stockWidthMm });
  if (group.length === 0) {
    return {
      lengthMm: 0,
      depthMm: stock,
      xMm: 0,
      yMm: 0,
      rotationDeg: 0,
      frontOverhangMm: 0,
      backOverhangMm: 0,
      cupboardDepthMm: 0,
    };
  }
  const rot = normalizeRotationDeg(group[0].installLayout?.rotationDeg ?? 0);
  const rects = group.map((u) => layoutRectFromUnit(u));
  const minX = Math.min(...rects.map((r) => r.carcassX));
  const maxX = Math.max(...rects.map((r) => r.carcassX + r.carcassW));
  const minY = Math.min(...rects.map((r) => r.carcassY));
  const maxY = Math.max(...rects.map((r) => r.carcassY + r.carcassH));
  const cupboardDepthMm = Math.max(
    0,
    Math.round(rot === 90 || rot === 270 ? maxX - minX : maxY - minY),
  );
  const frontOh = clampFrontOverhangMm(frontOverhangMm, stock, cupboardDepthMm);
  const backOh = backOverhangFromStock(stock, cupboardDepthMm, frontOh);

  let x = minX;
  let y = minY;
  let w = maxX - minX;
  let h = maxY - minY;
  if (rot === 0) {
    x = minX - leftOh;
    w = w + leftOh + rightOh;
  } else if (rot === 90) {
    y = minY - rightOh;
    h = h + leftOh + rightOh;
  } else if (rot === 180) {
    x = minX - rightOh;
    w = w + leftOh + rightOh;
  } else {
    y = minY - leftOh;
    h = h + leftOh + rightOh;
  }

  const front = frontSideForRotation(rot);
  if (front === 'bottom') {
    const carcassFront = y + h;
    h = stock;
    y = carcassFront + frontOh - stock;
  } else if (front === 'left') {
    const carcassFront = x;
    w = stock;
    x = carcassFront - frontOh;
  } else if (front === 'top') {
    const carcassFront = y;
    h = stock;
    y = carcassFront - frontOh;
  } else {
    const carcassFront = x + w;
    w = stock;
    x = carcassFront + frontOh - stock;
  }

  const lengthMm = Math.max(0, rot === 90 || rot === 270 ? Math.round(h) : Math.round(w));
  return {
    lengthMm,
    depthMm: stock,
    xMm: Math.round(x),
    yMm: Math.round(y),
    rotationDeg: rot,
    frontOverhangMm: frontOh,
    backOverhangMm: backOh,
    cupboardDepthMm,
  };
}

/** Finished lengths that each fit on one stock board. Butt-join — no kerf taken from the run. */
export function splitLengthToStock(lengthMm: number, stockLengthMm: number): number[] {
  const length = Math.max(0, Math.round(lengthMm));
  const stock = Math.max(1, Math.round(stockLengthMm));
  if (length === 0) return [];
  if (length <= stock) return [length];
  const pieces: number[] = [];
  let remaining = length;
  while (remaining > stock) {
    pieces.push(stock);
    remaining -= stock;
  }
  if (remaining > 0) pieces.push(remaining);
  return pieces;
}

export function leftoverVsStock(pieceLengthMm: number, stockLengthMm: number): number {
  const stock = Math.max(1, Math.round(stockLengthMm));
  const piece = Math.max(0, Math.round(pieceLengthMm));
  return Math.max(0, stock - piece);
}

function runAlongAxis(rot: RotationDeg): 'x' | 'y' {
  return rot === 90 || rot === 270 ? 'y' : 'x';
}

function rectAlongMinMax(
  rect: { x: number; y: number; w: number; h: number },
  axis: 'x' | 'y',
): { min: number; max: number; crossMin: number; crossMax: number } {
  if (axis === 'y') {
    return { min: rect.y, max: rect.y + rect.h, crossMin: rect.x, crossMax: rect.x + rect.w };
  }
  return { min: rect.x, max: rect.x + rect.w, crossMin: rect.y, crossMax: rect.y + rect.h };
}

function unionOuterRect(units: Unit[]): { x: number; y: number; w: number; h: number } | null {
  const rects = units.map((u) => layoutRectFromUnit(u));
  if (rects.length === 0) return null;
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export interface UMiddleFill {
  middleUnits: Unit[];
  leftTop: InstallCountertop;
  rightTop: InstallCountertop;
  minInnerAlongMm: number;
  maxInnerAlongMm: number;
  innerGapMm: number;
}

function unitRoomId(unit: Unit): string {
  return unit.installLayout?.roomId ?? '';
}

function topRoomId(top: InstallCountertop, units: Unit[]): string {
  if (top.roomId) return top.roomId;
  const first = units.find((u) => top.unitIds.includes(u.id));
  return first ? unitRoomId(first) : '';
}

function neighbourTopsForRun(
  run: Unit[],
  tops: InstallCountertop[],
): Omit<UMiddleFill, 'middleUnits'> | null {
  if (run.length === 0) return null;
  const rot = normalizeRotationDeg(run[0].installLayout?.rotationDeg ?? 0);
  const axis = runAlongAxis(rot);
  const outer = unionOuterRect(run);
  if (!outer) return null;
  const runSpan = rectAlongMinMax(outer, axis);
  const runIds = new Set(run.map((u) => u.id));

  let minHit: { top: InstallCountertop; inner: number; dist: number } | null = null;
  let maxHit: { top: InstallCountertop; inner: number; dist: number } | null = null;

  for (const top of tops) {
    if (top.unitIds.some((id) => runIds.has(id))) continue;
    const tr = layoutRectFromCountertop(top);
    const ts = rectAlongMinMax(tr, axis);
    if (!rangesNear(runSpan.crossMin, runSpan.crossMax, ts.crossMin, ts.crossMax, U_END_SLACK_MM)) {
      continue;
    }
    const distMin = Math.abs(ts.max - runSpan.min);
    const distMax = Math.abs(ts.min - runSpan.max);
    const onMinSide = ts.max <= runSpan.min + U_END_SLACK_MM && ts.min < runSpan.min + U_END_SLACK_MM;
    const onMaxSide = ts.min >= runSpan.max - U_END_SLACK_MM && ts.max > runSpan.max - U_END_SLACK_MM;
    if (onMinSide && distMin <= U_END_SLACK_MM && (!minHit || distMin < minHit.dist)) {
      minHit = { top, inner: ts.max, dist: distMin };
    }
    if (onMaxSide && distMax <= U_END_SLACK_MM && (!maxHit || distMax < maxHit.dist)) {
      maxHit = { top, inner: ts.min, dist: distMax };
    }
  }

  if (!minHit || !maxHit || minHit.top.id === maxHit.top.id) return null;
  const innerGapMm = Math.round(maxHit.inner - minHit.inner);
  if (innerGapMm < 1) return null;
  const minIsCabinetLeft = rot === 0 || rot === 270;
  return {
    leftTop: minIsCabinetLeft ? minHit.top : maxHit.top,
    rightTop: minIsCabinetLeft ? maxHit.top : minHit.top,
    minInnerAlongMm: minHit.inner,
    maxInnerAlongMm: maxHit.inner,
    innerGapMm,
  };
}

export function findUMiddleFillCandidates(
  units: Unit[],
  tops: InstallCountertop[],
  options?: { treatTopIdsAsAbsent?: string[] },
): UMiddleFill[] {
  const ignore = new Set(options?.treatTopIdsAsAbsent ?? []);
  const effectiveTops = tops.filter((top) => !ignore.has(top.id));
  const covered = coveredUnitIds(effectiveTops);
  const uncovered = units.filter((u) => unitCanTakeCountertop(u) && !covered.has(u.id));
  const byRoom = new Map<string, Unit[]>();
  for (const unit of uncovered) {
    const rid = unitRoomId(unit);
    const list = byRoom.get(rid) ?? [];
    list.push(unit);
    byRoom.set(rid, list);
  }

  const fills: UMiddleFill[] = [];
  for (const [roomId, roomUnits] of byRoom) {
    const roomTops = effectiveTops.filter((top) => topRoomId(top, units) === roomId);
    for (const run of groupContiguousFloorRuns(roomUnits)) {
      const neighbours = neighbourTopsForRun(run, roomTops);
      if (!neighbours) continue;
      fills.push({ middleUnits: run, ...neighbours });
    }
  }
  return fills;
}

export function pieceSizeFromNeighbourGap(
  units: Unit[],
  minInnerAlongMm: number,
  maxInnerAlongMm: number,
  leftOverhangMm: number,
  rightOverhangMm: number,
  frontOverhangMm = 0,
  stockWidthMm = DEFAULT_COUNTERTOP_STOCK_WIDTH_MM,
): ReturnType<typeof pieceSizeFromUnits> {
  const base = pieceSizeFromUnits(units, 0, 0, frontOverhangMm, stockWidthMm);
  const leftOh = clampSideOverhangMm(leftOverhangMm);
  const rightOh = clampSideOverhangMm(rightOverhangMm);
  const gap = Math.max(0, maxInnerAlongMm - minInnerAlongMm);
  const lengthMm = Math.max(0, Math.round(gap + leftOh + rightOh));
  const rot = base.rotationDeg;
  let xMm = base.xMm;
  let yMm = base.yMm;
  if (rot === 0) xMm = Math.round(minInnerAlongMm - leftOh);
  else if (rot === 180) xMm = Math.round(minInnerAlongMm - rightOh);
  else if (rot === 90) yMm = Math.round(minInnerAlongMm - rightOh);
  else yMm = Math.round(minInnerAlongMm - leftOh);
  return { ...base, lengthMm, xMm, yMm };
}

export function poseCountertopFromUFill(
  top: Pick<
    InstallCountertop,
    'id' | 'productId' | 'leftOverhangMm' | 'rightOverhangMm' | 'frontOverhangMm' | 'roomId'
  >,
  fill: UMiddleFill,
  stockWidthMm = DEFAULT_COUNTERTOP_STOCK_WIDTH_MM,
): InstallCountertop {
  const pose = pieceSizeFromNeighbourGap(
    fill.middleUnits,
    fill.minInnerAlongMm,
    fill.maxInnerAlongMm,
    top.leftOverhangMm,
    top.rightOverhangMm,
    top.frontOverhangMm,
    stockWidthMm,
  );
  const roomId = top.roomId ?? fill.middleUnits[0]?.installLayout?.roomId;
  return {
    id: top.id,
    productId: top.productId,
    unitIds: fill.middleUnits.map((u) => u.id),
    leftOverhangMm: clampSideOverhangMm(top.leftOverhangMm),
    rightOverhangMm: clampSideOverhangMm(top.rightOverhangMm),
    frontOverhangMm: pose.frontOverhangMm,
    backOverhangMm: pose.backOverhangMm,
    xMm: pose.xMm,
    yMm: pose.yMm,
    rotationDeg: pose.rotationDeg,
    lengthMm: pose.lengthMm,
    depthMm: pose.depthMm,
    ...(roomId ? { roomId } : {}),
  };
}

/** L-join: snap a corner or top edge onto a neighbour's FRONT face (door side). */
export function snapTopLToNeighbourFront(
  moving: InstallCountertop,
  others: InstallCountertop[],
  threshold = CORNER_SNAP_THRESHOLD_MM,
): { xMm: number; yMm: number; dist: number } | null {
  if (others.length === 0) return null;
  const m = layoutRectFromCountertop(moving);
  const movingCorners = [
    { x: m.x, y: m.y },
    { x: m.x + m.w, y: m.y },
    { x: m.x, y: m.y + m.h },
    { x: m.x + m.w, y: m.y + m.h },
  ];
  let bestCorner: { xMm: number; yMm: number; dist: number } | null = null;
  let bestEdge: { xMm: number; yMm: number; dist: number } | null = null;

  const considerCorner = (xMm: number, yMm: number, dist: number) => {
    if (dist < 1 || dist > threshold) return;
    const next = { xMm: Math.round(xMm), yMm: Math.round(yMm), dist };
    if (!bestCorner || dist < bestCorner.dist) bestCorner = next;
  };
  const considerEdge = (xMm: number, yMm: number, dist: number) => {
    if (dist < 1 || dist > threshold) return;
    const next = { xMm: Math.round(xMm), yMm: Math.round(yMm), dist };
    if (!bestEdge || dist < bestEdge.dist) bestEdge = next;
  };

  for (const other of others) {
    const o = layoutRectFromCountertop(other);
    const oFront = frontSideForRotation(o.rotationDeg);
    const frontCorners: { x: number; y: number }[] = [];
    if (oFront === 'bottom') {
      frontCorners.push({ x: o.x, y: o.y + o.h }, { x: o.x + o.w, y: o.y + o.h });
    } else if (oFront === 'top') {
      frontCorners.push({ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y });
    } else if (oFront === 'left') {
      frontCorners.push({ x: o.x, y: o.y }, { x: o.x, y: o.y + o.h });
    } else {
      frontCorners.push({ x: o.x + o.w, y: o.y }, { x: o.x + o.w, y: o.y + o.h });
    }

    for (const fc of frontCorners) {
      for (const mc of movingCorners) {
        const dx = fc.x - mc.x;
        const dy = fc.y - mc.y;
        if (Math.abs(dx) > threshold || Math.abs(dy) > threshold) continue;
        considerCorner(moving.xMm + dx, moving.yMm + dy, Math.hypot(dx, dy));
      }
    }

    const xOverlap = rangesNear(m.x, m.x + m.w, o.x, o.x + o.w, threshold);
    const yOverlap = rangesNear(m.y, m.y + m.h, o.y, o.y + o.h, threshold);

    if (oFront === 'bottom' && xOverlap) {
      considerEdge(moving.xMm, o.y + o.h, Math.abs(o.y + o.h - m.y));
    }
    if (oFront === 'top' && xOverlap) {
      const targetY = o.y - m.h;
      considerEdge(moving.xMm, targetY, Math.abs(targetY - m.y));
    }
    if (oFront === 'left' && yOverlap) {
      const targetX = o.x - m.w;
      considerEdge(targetX, moving.yMm, Math.abs(targetX - m.x));
    }
    if (oFront === 'right' && yOverlap) {
      const targetX = o.x + o.w;
      considerEdge(targetX, moving.yMm, Math.abs(targetX - m.x));
    }
  }

  return bestCorner ?? bestEdge;
}

/** Snap a top to neighbours; negative L/R overhang leaves that many mm of joint gap. */
export function snapCountertopPosition(
  moving: InstallCountertop,
  others: InstallCountertop[],
  threshold = SNAP_THRESHOLD_MM,
  cornerSlack = Math.max(CORNER_SNAP_THRESHOLD_MM, threshold),
): { xMm: number; yMm: number } {
  const movingRect = layoutRectFromCountertop(moving);
  const otherRects = others.map((top) => layoutRectFromCountertop(top));
  const lFront = snapTopLToNeighbourFront(moving, others, cornerSlack);
  const flush = snapPosition(movingRect, otherRects, SNAP_THRESHOLD_MM, cornerSlack);
  const rot = normalizeRotationDeg(moving.rotationDeg);
  const leftOh = clampSideOverhangMm(moving.leftOverhangMm);
  const rightOh = clampSideOverhangMm(moving.rightOverhangMm);
  const alongHit: { axis: 'x' | 'y'; value: number; dist: number }[] = [];

  const consider = (axis: 'x' | 'y', target: number) => {
    const current = axis === 'x' ? movingRect.x : movingRect.y;
    const dist = Math.abs(target - current);
    const prev = alongHit[0];
    if (dist <= threshold && (!prev || dist < prev.dist)) {
      alongHit[0] = { axis, value: target, dist };
    }
  };

  for (const other of otherRects) {
    const yNear = rangesNear(
      movingRect.y,
      movingRect.y + movingRect.h,
      other.y,
      other.y + other.h,
      threshold,
    );
    const xNear = rangesNear(
      movingRect.x,
      movingRect.x + movingRect.w,
      other.x,
      other.x + other.w,
      threshold,
    );
    const buttGapX = Math.min(
      Math.abs(movingRect.x - (other.x + other.w)),
      Math.abs(other.x - (movingRect.x + movingRect.w)),
    );
    const buttGapY = Math.min(
      Math.abs(movingRect.y - (other.y + other.h)),
      Math.abs(other.y - (movingRect.y + movingRect.h)),
    );
    if ((rot === 0 || rot === 180) && yNear && buttGapX <= threshold) {
      const oLeft = other.x;
      const oRight = other.x + other.w;
      if (rot === 0) {
        consider('x', oRight - leftOh);
        consider('x', oLeft - movingRect.w + rightOh);
      } else {
        consider('x', oRight - rightOh);
        consider('x', oLeft - movingRect.w + leftOh);
      }
    }
    if ((rot === 90 || rot === 270) && xNear && buttGapY <= threshold) {
      const oTop = other.y;
      const oBottom = other.y + other.h;
      if (rot === 90) {
        consider('y', oBottom - rightOh);
        consider('y', oTop - movingRect.h + leftOh);
      } else {
        consider('y', oBottom - leftOh);
        consider('y', oTop - movingRect.h + rightOh);
      }
    }
  }

  const along = alongHit[0];
  const xMm = Math.round(along && along.axis === 'x' ? along.value : flush.x);
  const yMm = Math.round(along && along.axis === 'y' ? along.value : flush.y);
  if (along && along.dist <= threshold) {
    return { xMm, yMm };
  }
  if (lFront && lFront.dist <= cornerSlack) {
    return { xMm: lFront.xMm, yMm: lFront.yMm };
  }
  return { xMm, yMm };
}

function countertopsOverlapMm(a: InstallCountertop, b: InstallCountertop, slack = 12): boolean {
  const ra = layoutRectFromCountertop(a);
  const rb = layoutRectFromCountertop(b);
  const ow = Math.min(ra.x + ra.w, rb.x + rb.w) - Math.max(ra.x, rb.x);
  const oh = Math.min(ra.y + ra.h, rb.y + rb.h) - Math.max(ra.y, rb.y);
  return ow > slack && oh > slack;
}

function poseOverlapsOthers(pose: InstallCountertop, others: InstallCountertop[]): boolean {
  return others.some((other) => countertopsOverlapMm(pose, other));
}

/** Snap a dragged top to other tops, then room walls — not cupboard carcasses. */
export function snapCountertopLayoutPosition(
  moving: InstallCountertop,
  others: InstallCountertop[],
  walls: InstallWall[],
  roomRects: LayoutRect[] = [],
  threshold = CORNER_SNAP_THRESHOLD_MM,
): { xMm: number; yMm: number } {
  const grab = Math.max(CORNER_SNAP_THRESHOLD_MM, threshold);
  const toTops = snapCountertopPosition(moving, others, grab, grab);
  let pose = { ...moving, xMm: toTops.xMm, yMm: toTops.yMm };
  const hintRects = [
    ...roomRects,
    ...others.map((top) => layoutRectFromCountertop(top)),
  ];
  const interiorHint = interiorHintFromLayoutRects(hintRects);
  const toWalls = snapRectToWalls(layoutRectFromCountertop(pose), walls, grab, grab, interiorHint);
  pose = { ...pose, xMm: Math.round(toWalls.x), yMm: Math.round(toWalls.y) };
  const lFront = snapTopLToNeighbourFront(pose, others, grab);
  if (lFront && lFront.dist <= grab) {
    pose = { ...pose, xMm: lFront.xMm, yMm: lFront.yMm };
  }
  if (poseOverlapsOthers(pose, others)) {
    const lOnly = snapTopLToNeighbourFront(moving, others, grab);
    if (lOnly) {
      const rescued = { ...moving, xMm: lOnly.xMm, yMm: lOnly.yMm };
      if (!poseOverlapsOthers(rescued, others)) {
        return { xMm: rescued.xMm, yMm: rescued.yMm };
      }
    }
    return { xMm: Math.round(moving.xMm), yMm: Math.round(moving.yMm) };
  }
  return { xMm: pose.xMm, yMm: pose.yMm };
}

export function normalizeInstallCountertops(
  raw: unknown,
  units?: Unit[],
): InstallCountertop[] {
  if (!Array.isArray(raw)) return [];
  const knownIds = units ? new Set(units.map((u) => u.id)) : null;
  const seen = new Set<string>();
  const tops: InstallCountertop[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<InstallCountertop>;
    const id = typeof rec.id === 'string' && rec.id ? rec.id : crypto.randomUUID();
    if (seen.has(id)) continue;
    seen.add(id);
    const unitIds = Array.isArray(rec.unitIds)
      ? rec.unitIds.filter((uid): uid is string => typeof uid === 'string' && uid.length > 0)
      : [];
    const pruned = knownIds ? unitIds.filter((uid) => knownIds.has(uid)) : unitIds;
    if (pruned.length === 0 && unitIds.length > 0 && knownIds) continue;
    tops.push({
      id,
      productId: typeof rec.productId === 'string' ? rec.productId : '',
      unitIds: pruned,
      leftOverhangMm: clampSideOverhangMm(Number(rec.leftOverhangMm) || 0),
      rightOverhangMm: clampSideOverhangMm(Number(rec.rightOverhangMm) || 0),
      frontOverhangMm: Math.max(0, Math.round(Number(rec.frontOverhangMm) || 0)),
      backOverhangMm: Math.max(0, Math.round(Number(rec.backOverhangMm) || 0)),
      xMm: Math.round(Number(rec.xMm) || 0),
      yMm: Math.round(Number(rec.yMm) || 0),
      rotationDeg: normalizeRotationDeg(Number(rec.rotationDeg) || 0),
      lengthMm: Math.max(0, Math.round(Number(rec.lengthMm) || 0)),
      depthMm: Math.max(0, Math.round(Number(rec.depthMm) || 0)),
      ...(typeof rec.roomId === 'string' && rec.roomId ? { roomId: rec.roomId } : {}),
    });
  }
  return tops;
}

export function poseCountertopOnUnits(
  top: Pick<
    InstallCountertop,
    'id' | 'productId' | 'unitIds' | 'leftOverhangMm' | 'rightOverhangMm' | 'frontOverhangMm' | 'roomId'
  >,
  units: Unit[],
  stockWidthMm = DEFAULT_COUNTERTOP_STOCK_WIDTH_MM,
  existingTops: InstallCountertop[] = [],
): InstallCountertop {
  const members = units.filter((u) => top.unitIds.includes(u.id));
  const otherTops = existingTops.filter((item) => item.id !== top.id);
  const neighbours = members.length > 0 ? neighbourTopsForRun(members, otherTops) : null;
  if (neighbours) {
    return poseCountertopFromUFill(top, { middleUnits: members, ...neighbours }, stockWidthMm);
  }
  const pose = pieceSizeFromUnits(
    members,
    top.leftOverhangMm,
    top.rightOverhangMm,
    top.frontOverhangMm,
    stockWidthMm,
  );
  const roomId = top.roomId ?? members[0]?.installLayout?.roomId;
  return {
    id: top.id,
    productId: top.productId,
    unitIds: members.map((u) => u.id),
    leftOverhangMm: clampSideOverhangMm(top.leftOverhangMm),
    rightOverhangMm: clampSideOverhangMm(top.rightOverhangMm),
    frontOverhangMm: pose.frontOverhangMm,
    backOverhangMm: pose.backOverhangMm,
    xMm: pose.xMm,
    yMm: pose.yMm,
    rotationDeg: pose.rotationDeg,
    lengthMm: pose.lengthMm,
    depthMm: pose.depthMm,
    ...(roomId ? { roomId } : {}),
  };
}

export function createTopsFromUnits(
  selected: Unit[],
  productId: string,
  leftOverhangMm: number,
  rightOverhangMm: number,
  frontOverhangMm = 0,
  stockWidthMm = DEFAULT_COUNTERTOP_STOCK_WIDTH_MM,
  context?: { allUnits?: Unit[]; existingTops?: InstallCountertop[] },
): InstallCountertop[] {
  const allUnits = context?.allUnits ?? selected;
  const existingTops = context?.existingTops ?? [];
  return groupContiguousFloorRuns(selected).map((run) =>
    poseCountertopOnUnits(
      {
        id: crypto.randomUUID(),
        productId,
        unitIds: run.map((u) => u.id),
        leftOverhangMm,
        rightOverhangMm,
        frontOverhangMm,
        roomId: run[0]?.installLayout?.roomId,
      },
      allUnits,
      stockWidthMm,
      existingTops,
    ),
  );
}

/** One-time pose for saved tops that predate `backOverhangMm` (stock-width depth). */
export function migrateInstallCountertops(
  raw: unknown,
  units: Unit[],
  catalog?: CountertopCatalog | null,
): InstallCountertop[] {
  const tops = normalizeInstallCountertops(raw, units);
  if (!Array.isArray(raw)) return tops;
  const missingBackIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<InstallCountertop>;
    if (typeof rec.id === 'string' && rec.id && rec.backOverhangMm == null) {
      missingBackIds.add(rec.id);
    }
  }
  if (missingBackIds.size === 0) return tops;
  const cat = normalizeCountertopCatalog(catalog);
  return tops.map((top) => {
    if (!missingBackIds.has(top.id) || top.unitIds.length === 0) return top;
    const stock = countertopStockWidthMm(
      findCountertopProductInCatalog(cat, top.productId)?.product,
    );
    return poseCountertopOnUnits(top, units, stock);
  });
}

export function topsInRoom(tops: InstallCountertop[], roomId: string, units: Unit[]): InstallCountertop[] {
  return tops.filter((top) => {
    if (top.roomId) return top.roomId === roomId;
    const first = units.find((u) => top.unitIds.includes(u.id));
    return (first?.installLayout?.roomId ?? '') === roomId;
  });
}

export function coveredUnitIds(tops: InstallCountertop[]): Set<string> {
  const ids = new Set<string>();
  for (const top of tops) {
    for (const id of top.unitIds) ids.add(id);
  }
  return ids;
}

export function remapInstallCountertops(
  tops: InstallCountertop[],
  unitIdMap: Map<string, string>,
): InstallCountertop[] {
  return tops
    .map((top) => ({
      ...top,
      id: crypto.randomUUID(),
      unitIds: top.unitIds.map((id) => unitIdMap.get(id)).filter((id): id is string => Boolean(id)),
    }))
    .filter((top) => top.unitIds.length > 0);
}

export function countertopsForJob(job: Pick<Job, 'installCountertops' | 'units'>): InstallCountertop[] {
  return normalizeInstallCountertops(job.installCountertops, job.units);
}

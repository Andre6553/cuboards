import type { InstallRoom, InstallWall, Job, Unit, UnitInstallLayout } from '../types';

export const DEFAULT_WALL_THICKNESS_MM = 110;
export const MIN_WALL_LENGTH_MM = 100;

export type RotationDeg = 0 | 90 | 180 | 270;

/** Screen edge of the cupboard front (doors) after rotation. 0° = front into the room (bottom). */
export type FrontSide = 'bottom' | 'left' | 'top' | 'right';
export type ScreenEdge = FrontSide;

/** Face-to-face grab on a zoomed plan; still local — will not yank across the room. */
export const SNAP_THRESHOLD_MM = 100;
export const CORNER_SNAP_THRESHOLD_MM = 160;
/** Visible thick-wall corners sit half a thickness off the centre line. */
export const WALL_CORNER_SNAP_THRESHOLD_MM = 160;

export type InstallPlanLayer = 'floor' | 'wall';

/** Floor-level cupboards share one install layer; wall-hung cupboards share the other. */
export function installPlanLayer(unit: Pick<Unit, 'type' | 'carcass'>): InstallPlanLayer {
  const mount = unit.carcass?.mountType;
  if (unit.type === 'wall' || mount === 'wall' || mount === 'wall_corner') return 'wall';
  return 'floor';
}

export function unitsShareInstallLayer(
  a: Pick<Unit, 'type' | 'carcass'>,
  b: Pick<Unit, 'type' | 'carcass'>,
): boolean {
  return installPlanLayer(a) === installPlanLayer(b);
}

/** Clockwise 90° steps: 0° front bottom, 90° left, 180° top, 270° right. */
export function frontSideForRotation(rotationDeg: RotationDeg): FrontSide {
  if (rotationDeg === 90) return 'left';
  if (rotationDeg === 180) return 'top';
  if (rotationDeg === 270) return 'right';
  return 'bottom';
}

/**
 * Cabinet left/right as you face the doors.
 * 0° front bottom → left is screen left. Each 90° clockwise turn moves that side.
 */
export function cabinetSideScreenEdge(rotationDeg: RotationDeg, side: 'left' | 'right'): ScreenEdge {
  const map: Record<RotationDeg, { left: ScreenEdge; right: ScreenEdge }> = {
    0: { left: 'left', right: 'right' },
    90: { left: 'bottom', right: 'top' },
    180: { left: 'right', right: 'left' },
    270: { left: 'top', right: 'bottom' },
  };
  return map[rotationDeg][side];
}

export function normalizeRotationDeg(deg: number): RotationDeg {
  const r = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (r === 90 || r === 180 || r === 270) return r;
  return 0;
}

export function rotationsArePerpendicular(a: RotationDeg, b: RotationDeg): boolean {
  return Math.abs(a - b) % 180 === 90;
}

/** Top-view footprint on the floor (mm), with identical cupboards in a row along cabinet width at 0°. */
export function planFootprintMm(
  widthMm: number,
  depthMm: number,
  cupboardQty: number,
  rotationDeg: RotationDeg,
): { w: number; h: number } {
  const along = Math.max(1, cupboardQty);
  const rowW = Math.max(1, widthMm) * along;
  const rowH = Math.max(1, depthMm);
  if (rotationDeg === 90 || rotationDeg === 270) return { w: rowH, h: rowW };
  return { w: rowW, h: rowH };
}

export interface FillerRect {
  x: number;
  y: number;
  w: number;
  h: number;
  side: 'left' | 'right';
  widthMm: number;
}

export interface LayoutRect {
  unitId: string;
  /** Outer box including side fillers — used for snap and canvas bounds. */
  x: number;
  y: number;
  w: number;
  h: number;
  rotationDeg: RotationDeg;
  carcassX: number;
  carcassY: number;
  carcassW: number;
  carcassH: number;
  fillers: FillerRect[];
}

function fillerMm(value: number | undefined): number {
  return Math.max(0, Math.round(value ?? 0));
}

export function layoutRectFromUnit(unit: Unit): LayoutRect {
  const pose = unit.installLayout ?? defaultInstallLayout(0);
  const rot = normalizeRotationDeg(pose.rotationDeg);
  const qty = Math.max(0, unit.unitQty ?? 0);
  const footprintQty = qty > 0 ? qty : 1;
  const { w: carcassW, h: carcassH } = planFootprintMm(unit.width, unit.depth, footprintQty, rot);
  const carcassX = pose.xMm;
  const carcassY = pose.yMm;
  const leftMm = fillerMm(pose.leftFillerMm);
  const rightMm = fillerMm(pose.rightFillerMm);

  let x = carcassX;
  let y = carcassY;
  let w = carcassW;
  let h = carcassH;
  const fillers: FillerRect[] = [];

  const placeFiller = (side: 'left' | 'right', mm: number) => {
    if (mm <= 0) return;
    const edge = cabinetSideScreenEdge(rot, side);
    if (edge === 'left') {
      fillers.push({ x: carcassX - mm, y: carcassY, w: mm, h: carcassH, side, widthMm: mm });
      x -= mm;
      w += mm;
    } else if (edge === 'right') {
      fillers.push({ x: carcassX + carcassW, y: carcassY, w: mm, h: carcassH, side, widthMm: mm });
      w += mm;
    } else if (edge === 'top') {
      fillers.push({ x: carcassX, y: carcassY - mm, w: carcassW, h: mm, side, widthMm: mm });
      y -= mm;
      h += mm;
    } else {
      fillers.push({ x: carcassX, y: carcassY + carcassH, w: carcassW, h: mm, side, widthMm: mm });
      h += mm;
    }
  };

  placeFiller('left', leftMm);
  placeFiller('right', rightMm);

  return {
    unitId: unit.id,
    x,
    y,
    w,
    h,
    rotationDeg: rot,
    carcassX,
    carcassY,
    carcassW,
    carcassH,
    fillers,
  };
}

export function defaultInstallLayout(installOrder: number, roomId?: string): UnitInstallLayout {
  return { xMm: 0, yMm: 0, rotationDeg: 0, installOrder, ...(roomId ? { roomId } : {}) };
}

/** Place units in a horizontal row when they have no saved layout. */
export function seedMissingInstallLayouts(units: Unit[], roomId?: string): Unit[] {
  const gap = 50;
  let cursorX = 0;
  return units.map((unit, index) => {
    if (unit.installLayout) {
      if (roomId && !unit.installLayout.roomId) {
        return { ...unit, installLayout: { ...unit.installLayout, roomId } };
      }
      return unit;
    }
    const qty = Math.max(0, unit.unitQty ?? 0);
    const footprintQty = qty > 0 ? qty : 1;
    const { w } = planFootprintMm(unit.width, unit.depth, footprintQty, 0);
    const installLayout: UnitInstallLayout = {
      xMm: cursorX,
      yMm: 0,
      rotationDeg: 0,
      installOrder: index + 1,
      ...(roomId ? { roomId } : {}),
    };
    cursorX += w + gap;
    return { ...unit, installLayout };
  });
}

function rangesNear(a0: number, a1: number, b0: number, b1: number, slack: number): boolean {
  return a0 <= b1 + slack && b0 <= a1 + slack;
}

function boxesOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  slack = 1,
): boolean {
  return ax + aw > bx + slack && bx + bw > ax + slack && ay + ah > by + slack && by + bh > ay + slack;
}

function considerCloser(
  best: { value: number; dist: number } | null,
  value: number,
  dist: number,
): { value: number; dist: number } {
  if (!best || dist < best.dist) return { value, dist };
  return best;
}

function boxCorners(x: number, y: number, w: number, h: number): { x: number; y: number }[] {
  return [
    { x, y },
    { x: x + w, y },
    { x, y: y + h },
    { x: x + w, y: y + h },
  ];
}

function pointsNearlyEqual(
  a: { x: number; y: number },
  b: { x: number; y: number },
  slack = 1,
): boolean {
  return Math.abs(a.x - b.x) <= slack && Math.abs(a.y - b.y) <= slack;
}

/** Outer box, carcass, and filler corners — same L-join snap as walls. */
export function layoutSnapCorners(rect: LayoutRect): { x: number; y: number }[] {
  const points = [
    ...boxCorners(rect.x, rect.y, rect.w, rect.h),
    ...boxCorners(rect.carcassX, rect.carcassY, rect.carcassW, rect.carcassH),
  ];
  for (const filler of rect.fillers) {
    points.push(...boxCorners(filler.x, filler.y, filler.w, filler.h));
  }
  return points;
}

/** Filler corners that are not the carcass join — the free edge that should meet a neighbour. */
export function fillerExposedCorners(rect: LayoutRect): { x: number; y: number }[] {
  const carcass = boxCorners(rect.carcassX, rect.carcassY, rect.carcassW, rect.carcassH);
  const points: { x: number; y: number }[] = [];
  for (const filler of rect.fillers) {
    for (const corner of boxCorners(filler.x, filler.y, filler.w, filler.h)) {
      if (carcass.some((c) => pointsNearlyEqual(c, corner))) continue;
      points.push(corner);
    }
  }
  return points;
}

function pushUniquePoint(
  points: { x: number; y: number }[],
  point: { x: number; y: number },
): void {
  if (points.some((item) => pointsNearlyEqual(item, point))) return;
  points.push(point);
}

/** Visible outline corners (outer box + filler free edges) — the join that should close. */
export function joinSnapCorners(rect: LayoutRect): { x: number; y: number }[] {
  const points = boxCorners(rect.x, rect.y, rect.w, rect.h);
  for (const corner of fillerExposedCorners(rect)) pushUniquePoint(points, corner);
  return points;
}

export function translateLayoutRect(rect: LayoutRect, x: number, y: number): LayoutRect {
  const dx = x - rect.x;
  const dy = y - rect.y;
  if (dx === 0 && dy === 0) return rect;
  return {
    ...rect,
    x,
    y,
    carcassX: rect.carcassX + dx,
    carcassY: rect.carcassY + dy,
    fillers: rect.fillers.map((filler) => ({ ...filler, x: filler.x + dx, y: filler.y + dy })),
  };
}

/** Snap the outer box when dragging. Faces snap; visible filler/outer corners beat carcass-carcass. */
export function snapPosition(
  moving: LayoutRect,
  others: LayoutRect[],
  threshold = SNAP_THRESHOLD_MM,
  cornerThreshold = WALL_CORNER_SNAP_THRESHOLD_MM,
): { x: number; y: number } {
  let bestX: { value: number; dist: number } | null = null;
  let bestY: { value: number; dist: number } | null = null;
  let bestCorner: { x: number; y: number; dist: number } | null = null;
  let bestFillerCorner: { x: number; y: number; dist: number } | null = null;
  let bestOverlapFiller: { x: number; y: number; dist: number } | null = null;

  const mLeft = moving.x;
  const mRight = moving.x + moving.w;
  const mTop = moving.y;
  const mBottom = moving.y + moving.h;
  const movingCorners = layoutSnapCorners(moving);
  const movingJoinCorners = joinSnapCorners(moving);

  const considerCorner = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    slot: 'corner' | 'filler',
  ) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.abs(dx) > cornerThreshold || Math.abs(dy) > cornerThreshold) return;
    const dist = Math.hypot(dx, dy);
    const next = { x: moving.x + dx, y: moving.y + dy, dist };
    if (slot === 'filler') {
      if (!bestFillerCorner || dist < bestFillerCorner.dist) bestFillerCorner = next;
      return;
    }
    if (!bestCorner || dist < bestCorner.dist) bestCorner = next;
  };

  for (const other of others) {
    if (other.unitId === moving.unitId) continue;
    const oLeft = other.x;
    const oRight = other.x + other.w;
    const oTop = other.y;
    const oBottom = other.y + other.h;
    const yNear = rangesNear(mTop, mBottom, oTop, oBottom, threshold);
    const xNear = rangesNear(mLeft, mRight, oLeft, oRight, threshold);

    const tryX = (targetLeft: number) => {
      const dist = Math.abs(targetLeft - moving.x);
      if (dist <= threshold) bestX = considerCloser(bestX, targetLeft, dist);
    };
    const tryY = (targetTop: number) => {
      const dist = Math.abs(targetTop - moving.y);
      if (dist <= threshold) bestY = considerCloser(bestY, targetTop, dist);
    };

    if (yNear) {
      tryX(oRight);
      tryX(oLeft - moving.w);
      tryX(oLeft);
      tryX(oRight - moving.w);
    }
    if (xNear) {
      tryY(oBottom);
      tryY(oTop - moving.h);
      tryY(oTop);
      tryY(oBottom - moving.h);
    }

    const otherCorners = layoutSnapCorners(other);
    const otherJoinCorners = joinSnapCorners(other);
    for (const filler of moving.fillers) {
      const overlaps =
        boxesOverlap(filler.x, filler.y, filler.w, filler.h, other.carcassX, other.carcassY, other.carcassW, other.carcassH) ||
        boxesOverlap(filler.x, filler.y, filler.w, filler.h, other.x, other.y, other.w, other.h);
      if (!overlaps) continue;
      const carcass = boxCorners(moving.carcassX, moving.carcassY, moving.carcassW, moving.carcassH);
      for (const mc of boxCorners(filler.x, filler.y, filler.w, filler.h)) {
        if (carcass.some((c) => pointsNearlyEqual(c, mc))) continue;
        for (const oc of otherCorners) {
          const dx = oc.x - mc.x;
          const dy = oc.y - mc.y;
          if (Math.abs(dx) > cornerThreshold || Math.abs(dy) > cornerThreshold) continue;
          const dist = Math.hypot(dx, dy);
          if (!bestOverlapFiller || dist > bestOverlapFiller.dist) {
            bestOverlapFiller = { x: moving.x + dx, y: moving.y + dy, dist };
          }
        }
      }
    }
    for (const mc of movingJoinCorners) {
      for (const oc of otherJoinCorners) considerCorner(mc, oc, 'filler');
    }
    for (const mc of movingCorners) {
      for (const oc of otherCorners) considerCorner(mc, oc, 'corner');
    }
  }

  const edgeX = bestX as { value: number; dist: number } | null;
  const edgeY = bestY as { value: number; dist: number } | null;
  const overlapFiller = bestOverlapFiller as { x: number; y: number; dist: number } | null;
  const fillerCorner = bestFillerCorner as { x: number; y: number; dist: number } | null;
  const corner = bestCorner as { x: number; y: number; dist: number } | null;

  if (overlapFiller) {
    return { x: overlapFiller.x, y: overlapFiller.y };
  }

  if (fillerCorner) {
    return { x: fillerCorner.x, y: fillerCorner.y };
  }

  if (corner) {
    const edgeDist = Math.hypot(
      edgeX?.dist ?? Number.POSITIVE_INFINITY,
      edgeY?.dist ?? Number.POSITIVE_INFINITY,
    );
    if (corner.dist <= edgeDist) {
      return { x: corner.x, y: corner.y };
    }
  }

  return {
    x: edgeX?.value ?? moving.x,
    y: edgeY?.value ?? moving.y,
  };
}

export function nextInstallRoomName(rooms: Pick<InstallRoom, 'name'>[]): string {
  const names = new Set(rooms.map((room) => room.name.trim().toLowerCase()));
  let n = rooms.length + 1;
  while (names.has(`room ${n}`)) n += 1;
  return `Room ${n}`;
}

export function createInstallRoom(name: string, walls: InstallWall[] = []): InstallRoom {
  return {
    id: crypto.randomUUID(),
    name: name.trim() || 'Room',
    walls: normalizeInstallWalls(walls),
  };
}

/** Rooms are the source of truth. Leftover `job.installWalls` land in the first room. */
export function normalizeInstallRooms(job: Pick<Job, 'installRooms' | 'installWalls'>): InstallRoom[] {
  const leftover = normalizeInstallWalls(job.installWalls);
  const rooms = Array.isArray(job.installRooms)
    ? job.installRooms
        .filter((item): item is InstallRoom => Boolean(item) && typeof item === 'object')
        .map((room, index) => ({
          id: typeof room.id === 'string' && room.id ? room.id : crypto.randomUUID(),
          name:
            typeof room.name === 'string' && room.name.trim()
              ? room.name.trim()
              : `Room ${index + 1}`,
          walls: normalizeInstallWalls(room.walls),
        }))
    : [];
  if (rooms.length === 0) {
    return [createInstallRoom('Room 1', leftover)];
  }
  if (leftover.length > 0 && rooms[0].walls.length === 0) {
    return rooms.map((room, index) => (index === 0 ? { ...room, walls: leftover } : room));
  }
  return rooms;
}

export function normalizeInstallWalls(raw: unknown): InstallWall[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is InstallWall => Boolean(item) && typeof item === 'object')
    .map((wall) => ({
      id: typeof wall.id === 'string' && wall.id ? wall.id : crypto.randomUUID(),
      x1Mm: Math.round(Number(wall.x1Mm) || 0),
      y1Mm: Math.round(Number(wall.y1Mm) || 0),
      x2Mm: Math.round(Number(wall.x2Mm) || 0),
      y2Mm: Math.round(Number(wall.y2Mm) || 0),
      thicknessMm: Math.max(40, Math.round(Number(wall.thicknessMm) || DEFAULT_WALL_THICKNESS_MM)),
    }))
    .filter((wall) => wallLengthMm(wall) >= MIN_WALL_LENGTH_MM);
}

export function wallLengthMm(wall: Pick<InstallWall, 'x1Mm' | 'y1Mm' | 'x2Mm' | 'y2Mm'>): number {
  return Math.round(Math.hypot(wall.x2Mm - wall.x1Mm, wall.y2Mm - wall.y1Mm));
}

export function wallAngleDeg(wall: Pick<InstallWall, 'x1Mm' | 'y1Mm' | 'x2Mm' | 'y2Mm'>): number {
  const deg = (Math.atan2(wall.y2Mm - wall.y1Mm, wall.x2Mm - wall.x1Mm) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function wallCenter(wall: Pick<InstallWall, 'x1Mm' | 'y1Mm' | 'x2Mm' | 'y2Mm'>): { x: number; y: number } {
  return { x: (wall.x1Mm + wall.x2Mm) / 2, y: (wall.y1Mm + wall.y2Mm) / 2 };
}

export function translateWall(wall: InstallWall, dxMm: number, dyMm: number): InstallWall {
  return {
    ...wall,
    x1Mm: Math.round(wall.x1Mm + dxMm),
    y1Mm: Math.round(wall.y1Mm + dyMm),
    x2Mm: Math.round(wall.x2Mm + dxMm),
    y2Mm: Math.round(wall.y2Mm + dyMm),
  };
}

function closestPointOnWall(
  x: number,
  y: number,
  wall: Pick<InstallWall, 'x1Mm' | 'y1Mm' | 'x2Mm' | 'y2Mm'>,
): { x: number; y: number } {
  const dx = wall.x2Mm - wall.x1Mm;
  const dy = wall.y2Mm - wall.y1Mm;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1) return { x: wall.x1Mm, y: wall.y1Mm };
  const t = Math.max(0, Math.min(1, ((x - wall.x1Mm) * dx + (y - wall.y1Mm) * dy) / len2));
  return { x: wall.x1Mm + t * dx, y: wall.y1Mm + t * dy };
}

function wallsAreNearlyParallel(a: InstallWall, b: InstallWall, slackDeg = 12): boolean {
  const da = wallAngleDeg(a) % 180;
  const db = wallAngleDeg(b) % 180;
  const diff = Math.abs(da - db);
  return Math.min(diff, 180 - diff) <= slackDeg;
}

/** Four corners of the thick wall bar, used to snap an L-join flush. */
export function wallOutlineCorners(wall: InstallWall): { x: number; y: number }[] {
  const length = wallLengthMm(wall) || 1;
  const ux = (wall.x2Mm - wall.x1Mm) / length;
  const uy = (wall.y2Mm - wall.y1Mm) / length;
  const nx = -uy;
  const ny = ux;
  const half = wall.thicknessMm / 2;
  return [
    { x: wall.x1Mm + nx * half, y: wall.y1Mm + ny * half },
    { x: wall.x1Mm - nx * half, y: wall.y1Mm - ny * half },
    { x: wall.x2Mm + nx * half, y: wall.y2Mm + ny * half },
    { x: wall.x2Mm - nx * half, y: wall.y2Mm - ny * half },
  ];
}

/** Move a dragged wall so a nearby end or thick-wall corner joins another wall. */
export function snapMovedWall(
  wall: InstallWall,
  others: InstallWall[],
  rects: LayoutRect[] = [],
  threshold = SNAP_THRESHOLD_MM,
  cornerThreshold = WALL_CORNER_SNAP_THRESHOLD_MM,
): InstallWall {
  const ends = [
    { x: wall.x1Mm, y: wall.y1Mm },
    { x: wall.x2Mm, y: wall.y2Mm },
  ];
  const movingCorners = wallOutlineCorners(wall);
  let best: { dx: number; dy: number; dist: number } | null = null;
  const consider = (fromX: number, fromY: number, toX: number, toY: number, maxDist: number) => {
    const dist = Math.hypot(toX - fromX, toY - fromY);
    if (dist <= maxDist && (!best || dist < best.dist)) {
      best = { dx: toX - fromX, dy: toY - fromY, dist };
    }
  };

  for (const other of others) {
    if (other.id === wall.id) continue;
    const otherCorners = wallOutlineCorners(other);
    for (const end of ends) {
      consider(end.x, end.y, other.x1Mm, other.y1Mm, cornerThreshold);
      consider(end.x, end.y, other.x2Mm, other.y2Mm, cornerThreshold);
      if (!wallsAreNearlyParallel(wall, other)) {
        const onLine = closestPointOnWall(end.x, end.y, other);
        consider(end.x, end.y, onLine.x, onLine.y, threshold);
      }
    }
    for (const from of movingCorners) {
      for (const to of otherCorners) {
        consider(from.x, from.y, to.x, to.y, cornerThreshold);
      }
    }
  }

  for (const end of ends) {
    for (const rect of rects) {
      consider(end.x, end.y, rect.x, rect.y, threshold);
      consider(end.x, end.y, rect.x + rect.w, rect.y, threshold);
      consider(end.x, end.y, rect.x, rect.y + rect.h, threshold);
      consider(end.x, end.y, rect.x + rect.w, rect.y + rect.h, threshold);
    }
  }

  const snap = best as { dx: number; dy: number; dist: number } | null;
  return snap ? translateWall(wall, snap.dx, snap.dy) : wall;
}

/** Snap a free wall end onto 0/90/180/270 when it is already close to square. */
export function snapWallEndToSquare(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  slackDeg = 6,
): { x2Mm: number; y2Mm: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return { x2Mm: Math.round(x2), y2Mm: Math.round(y2) };
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const nearest = Math.round(angle / 90) * 90;
  if (Math.abs(angle - nearest) <= slackDeg) {
    const rad = (nearest * Math.PI) / 180;
    return {
      x2Mm: Math.round(x1 + Math.cos(rad) * len),
      y2Mm: Math.round(y1 + Math.sin(rad) * len),
    };
  }
  return { x2Mm: Math.round(x2), y2Mm: Math.round(y2) };
}

export function setWallLength(wall: InstallWall, lengthMm: number): InstallWall {
  const length = Math.max(MIN_WALL_LENGTH_MM, Math.round(lengthMm));
  const current = wallLengthMm(wall) || 1;
  const center = wallCenter(wall);
  const ux = (wall.x2Mm - wall.x1Mm) / current;
  const uy = (wall.y2Mm - wall.y1Mm) / current;
  const half = length / 2;
  return {
    ...wall,
    x1Mm: Math.round(center.x - ux * half),
    y1Mm: Math.round(center.y - uy * half),
    x2Mm: Math.round(center.x + ux * half),
    y2Mm: Math.round(center.y + uy * half),
  };
}

export function setWallAngle(wall: InstallWall, angleDeg: number): InstallWall {
  const length = wallLengthMm(wall);
  const center = wallCenter(wall);
  const rad = (angleDeg * Math.PI) / 180;
  const hx = (Math.cos(rad) * length) / 2;
  const hy = (Math.sin(rad) * length) / 2;
  return {
    ...wall,
    x1Mm: Math.round(center.x - hx),
    y1Mm: Math.round(center.y - hy),
    x2Mm: Math.round(center.x + hx),
    y2Mm: Math.round(center.y + hy),
  };
}

export function wallBounds(wall: InstallWall): { x: number; y: number; w: number; h: number } {
  const length = wallLengthMm(wall) || 1;
  const dx = (wall.x2Mm - wall.x1Mm) / length;
  const dy = (wall.y2Mm - wall.y1Mm) / length;
  const nx = (-dy * wall.thicknessMm) / 2;
  const ny = (dx * wall.thicknessMm) / 2;
  const xs = [wall.x1Mm + nx, wall.x1Mm - nx, wall.x2Mm + nx, wall.x2Mm - nx];
  const ys = [wall.y1Mm + ny, wall.y1Mm - ny, wall.y2Mm + ny, wall.y2Mm - ny];
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
}

function wallFaceShiftCandidates(n0: number, n1: number, half: number): { shift: number; dist: number }[] {
  const out: { shift: number; dist: number }[] = [];
  const toPosFace = half - n0;
  const toNegFace = -half - n1;
  if (Math.abs(toPosFace) >= 1) {
    out.push({ shift: toPosFace, dist: Math.abs(toPosFace) });
  }
  if (Math.abs(toNegFace) >= 1) {
    out.push({ shift: toNegFace, dist: Math.abs(toNegFace) });
  }
  return out;
}

function wallFaceSnap(
  rect: LayoutRect,
  walls: InstallWall[],
  threshold: number,
  alongSlack = SNAP_THRESHOLD_MM,
  interiorHint: { x: number; y: number } | null = null,
): { x: number; y: number; dist: number } | null {
  /** When the kitchen hint is set, allow snapping across the wall slab to the room-side face. */
  const snapCap = interiorHint ? Math.max(threshold, 640) : threshold;
  let best: { x: number; y: number; dist: number; hintDist: number } | null = null;

  for (const wall of walls) {
    const len = wallLengthMm(wall);
    if (len < 1) continue;
    const ux = (wall.x2Mm - wall.x1Mm) / len;
    const uy = (wall.y2Mm - wall.y1Mm) / len;
    const nx = -uy;
    const ny = ux;
    const half = wall.thicknessMm / 2;
    const corners = joinSnapCorners(rect);
    const along = corners.map((c) => (c.x - wall.x1Mm) * ux + (c.y - wall.y1Mm) * uy);
    const normal = corners.map((c) => (c.x - wall.x1Mm) * nx + (c.y - wall.y1Mm) * ny);
    const a0 = Math.min(...along);
    const a1 = Math.max(...along);
    if (a1 < -alongSlack || a0 > len + alongSlack) continue;
    const n0 = Math.min(...normal);
    const n1 = Math.max(...normal);

    for (const cand of wallFaceShiftCandidates(n0, n1, half)) {
      if (cand.dist < 1 || cand.dist > snapCap) continue;
      const snapX = rect.x + nx * cand.shift;
      const snapY = rect.y + ny * cand.shift;
      const cx = snapX + rect.w / 2;
      const cy = snapY + rect.h / 2;
      const hintDist = interiorHint
        ? Math.hypot(cx - interiorHint.x, cy - interiorHint.y)
        : cand.dist;
      const snap = { x: snapX, y: snapY, dist: cand.dist, hintDist };
      if (!best) {
        best = snap;
        continue;
      }
      if (interiorHint) {
        if (snap.hintDist < best.hintDist - 0.5) {
          best = snap;
        } else if (Math.abs(snap.hintDist - best.hintDist) <= 0.5 && snap.dist < best.dist) {
          best = snap;
        }
      } else if (snap.dist < best.dist) {
        best = snap;
      }
    }
  }

  return best ? { x: best.x, y: best.y, dist: best.dist } : null;
}

function wallJoinCornerSnap(
  rect: LayoutRect,
  walls: InstallWall[],
  cornerThreshold: number,
): { x: number; y: number; dist: number } | null {
  let best: { x: number; y: number; dist: number } | null = null;
  const fromCorners = joinSnapCorners(rect);
  for (const wall of walls) {
    for (const to of wallOutlineCorners(wall)) {
      for (const from of fromCorners) {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        if (Math.abs(dx) > cornerThreshold || Math.abs(dy) > cornerThreshold) continue;
        const dist = Math.hypot(dx, dy);
        if (dist < 1) continue;
        if (!best || dist < best.dist) {
          best = { x: rect.x + dx, y: rect.y + dy, dist };
        }
      }
    }
  }
  return best;
}

/**
 * Snap a cupboard flush to nearby wall faces (including both walls of an L) and
 * filler/outer corners onto thick-wall outline corners.
 */
/** Centre of other plan blocks — used to pick the wall face on the room side. */
export function interiorHintFromLayoutRects(rects: LayoutRect[]): { x: number; y: number } | null {
  if (rects.length === 0) return null;
  let sx = 0;
  let sy = 0;
  for (const r of rects) {
    sx += r.x + r.w / 2;
    sy += r.y + r.h / 2;
  }
  return { x: sx / rects.length, y: sy / rects.length };
}

export function snapRectToWalls(
  rect: LayoutRect,
  walls: InstallWall[],
  threshold = WALL_CORNER_SNAP_THRESHOLD_MM,
  cornerThreshold = WALL_CORNER_SNAP_THRESHOLD_MM,
  interiorHint: { x: number; y: number } | null = null,
): { x: number; y: number } {
  let current = rect;
  let seatedOnWall = false;
  for (let pass = 0; pass < 2; pass++) {
    const face = wallFaceSnap(current, walls, threshold, SNAP_THRESHOLD_MM, interiorHint);
    if (!face) break;
    seatedOnWall = true;
    current = translateLayoutRect(current, face.x, face.y);
  }
  if (!seatedOnWall) {
    const join = wallJoinCornerSnap(current, walls, cornerThreshold);
    if (join) current = translateLayoutRect(current, join.x, join.y);
  }
  return { x: current.x, y: current.y };
}

/** Neighbour units first (filler/outer join), then walls — used while dragging. */
export function snapLayoutPosition(
  rect: LayoutRect,
  others: LayoutRect[],
  walls: InstallWall[] = [],
): { x: number; y: number } {
  const toUnits = snapPosition(rect, others);
  const moved = translateLayoutRect(rect, toUnits.x, toUnits.y);
  return snapRectToWalls(moved, walls);
}

export function wallToLayoutRect(wall: InstallWall): LayoutRect {
  const box = wallBounds(wall);
  return {
    unitId: `wall:${wall.id}`,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    rotationDeg: 0,
    carcassX: box.x,
    carcassY: box.y,
    carcassW: box.w,
    carcassH: box.h,
    fillers: [],
  };
}

/** Snap a plan point to nearby wall ends and unit corners. */
export function snapPlanPoint(
  x: number,
  y: number,
  walls: InstallWall[],
  rects: LayoutRect[],
  threshold = SNAP_THRESHOLD_MM,
): { x: number; y: number } {
  const best = { point: null as { x: number; y: number; dist: number } | null };
  const consider = (px: number, py: number) => {
    const dist = Math.hypot(px - x, py - y);
    if (dist <= threshold && (!best.point || dist < best.point.dist)) best.point = { x: px, y: py, dist };
  };
  for (const wall of walls) {
    consider(wall.x1Mm, wall.y1Mm);
    consider(wall.x2Mm, wall.y2Mm);
    for (const corner of wallOutlineCorners(wall)) consider(corner.x, corner.y);
    const onLine = closestPointOnWall(x, y, wall);
    consider(onLine.x, onLine.y);
  }
  for (const rect of rects) {
    consider(rect.x, rect.y);
    consider(rect.x + rect.w, rect.y);
    consider(rect.x, rect.y + rect.h);
    consider(rect.x + rect.w, rect.y + rect.h);
  }
  return best.point ? { x: best.point.x, y: best.point.y } : { x: Math.round(x), y: Math.round(y) };
}

export function boundsOfLayout(
  rects: LayoutRect[],
  walls: InstallWall[],
  padMm: number,
): { minX: number; minY: number; width: number; height: number } {
  const wallRects = walls.map((wall) => wallToLayoutRect(wall));
  return boundsOfRects([...rects, ...wallRects], padMm);
}

export function boundsOfRects(rects: LayoutRect[], padMm: number): {
  minX: number;
  minY: number;
  width: number;
  height: number;
} {
  if (rects.length === 0) {
    return { minX: 0, minY: 0, width: 2000, height: 1200 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return {
    minX: minX - padMm,
    minY: minY - padMm,
    width: maxX - minX + padMm * 2,
    height: maxY - minY + padMm * 2,
  };
}

export function installSideFillerCuts(unit: Unit): { side: 'left' | 'right'; widthMm: number; lengthMm: number }[] {
  const pose = unit.installLayout;
  if (!pose) return [];
  const cuts: { side: 'left' | 'right'; widthMm: number; lengthMm: number }[] = [];
  const left = fillerMm(pose.leftFillerMm);
  const right = fillerMm(pose.rightFillerMm);
  if (left > 0) cuts.push({ side: 'left', widthMm: left, lengthMm: Math.max(1, unit.height) });
  if (right > 0) cuts.push({ side: 'right', widthMm: right, lengthMm: Math.max(1, unit.height) });
  return cuts;
}
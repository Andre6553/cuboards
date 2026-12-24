import type { InstallCountertop, InstallWall, Unit } from '../types';
import {
  isWallUnit,
  plinthHasKickplate,
  showsKickplate,
} from './constants';
import { doorPanelHeight, doorPanelWidth, resolveDoorGaps, usesCustomDoorSizes } from './doorRules';
import {
  activeDrawers,
  resolveDrawerGaps,
  resolveFrontQty,
} from './drawerRules';
import { resolveFrontLayout } from './frontLayout';
import {
  frontSideForRotation,
  installPlanLayer,
  layoutRectFromUnit,
  normalizeRotationDeg,
  wallBounds,
  type FrontSide,
} from './installLayoutGeometry';
import { layoutRectFromCountertop } from './countertopLayout';

/** Wall units have no saved hang height; drawings use this floor-to-bottom gap. */
export const WALL_UNIT_BOTTOM_MM = 1440;
/** Drawn slab thickness when the catalog has no thickness. */
export const COUNTERTOP_DRAW_THICKNESS_MM = 32;
const PAD_MM = 40;
const DOOR_PROTRUDE_MM = 18;

export type ElevationView = 'front' | 'left' | 'right' | 'back' | 'iso';

export const ELEVATION_VIEWS: { id: ElevationView; label: string }[] = [
  { id: 'front', label: 'Front' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'back', label: 'Back' },
  { id: 'iso', label: '3D' },
];

export interface ElevRect {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'carcass' | 'door' | 'drawer' | 'kick' | 'top' | 'wall' | 'handle';
}

export interface ElevLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed?: boolean;
}

export interface ElevPoly {
  points: { x: number; y: number }[];
  kind: ElevRect['kind'];
}

export interface ElevLabel {
  x: number;
  y: number;
  text: string;
}

export interface ElevationDrawing {
  view: ElevationView;
  width: number;
  height: number;
  rects: ElevRect[];
  lines: ElevLine[];
  polys: ElevPoly[];
  labels: ElevLabel[];
}

interface Box3 {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  kind: ElevRect['kind'];
  unit?: Unit;
  face?: FrontSide | 'side';
}

function kickplateMm(unit: Unit): number {
  if (!showsKickplate(unit) || !unit.plinth || !plinthHasKickplate(unit.plinth)) return 0;
  return Math.max(0, Math.round(unit.plinth.kickplateHeight || 0));
}

function unitZRange(unit: Unit): { z0: number; z1: number; kick: number } {
  const kick = kickplateMm(unit);
  if (isWallUnit(unit) || installPlanLayer(unit) === 'wall') {
    return { z0: WALL_UNIT_BOTTOM_MM, z1: WALL_UNIT_BOTTOM_MM + Math.max(1, unit.height), kick: 0 };
  }
  return { z0: kick, z1: kick + Math.max(1, unit.height), kick };
}

function carcassBox(unit: Unit): Box3 {
  const rect = layoutRectFromUnit(unit);
  const z = unitZRange(unit);
  return {
    x0: rect.x,
    x1: rect.x + rect.w,
    y0: rect.y,
    y1: rect.y + rect.h,
    z0: z.z0,
    z1: z.z1,
    kind: 'carcass',
    unit,
  };
}

function topBox(top: InstallCountertop, units: Unit[]): Box3 {
  const rect = layoutRectFromCountertop(top);
  const covered = units.filter((u) => top.unitIds.includes(u.id));
  const topsZ = covered.map((u) => unitZRange(u).z1);
  const z0 = topsZ.length ? Math.max(...topsZ) : 720;
  return {
    x0: rect.x,
    x1: rect.x + rect.w,
    y0: rect.y,
    y1: rect.y + rect.h,
    z0,
    z1: z0 + COUNTERTOP_DRAW_THICKNESS_MM,
    kind: 'top',
  };
}

function wallBox(wall: InstallWall, z1: number): Box3 {
  const b = wallBounds(wall);
  return {
    x0: b.x,
    x1: b.x + b.w,
    y0: b.y,
    y1: b.y + b.h,
    z0: 0,
    z1: Math.max(z1, 1),
    kind: 'wall',
  };
}

function projectOrtho(
  x: number,
  y: number,
  z: number,
  view: Exclude<ElevationView, 'iso'>,
): { x: number; y: number; depth: number } {
  if (view === 'front') return { x, y: -z, depth: y };
  if (view === 'back') return { x: -x, y: -z, depth: -y };
  if (view === 'left') return { x: y, y: -z, depth: x };
  return { x: -y, y: -z, depth: -x };
}

function projectIso(x: number, y: number, z: number): { x: number; y: number; depth: number } {
  const c = Math.cos(Math.PI / 6);
  const s = Math.sin(Math.PI / 6);
  return {
    x: (x - y) * c,
    y: (x + y) * s - z,
    depth: x + y + z,
  };
}

function faceTowardCamera(front: FrontSide, view: Exclude<ElevationView, 'iso'>): boolean {
  if (view === 'front') return front === 'bottom';
  if (view === 'back') return front === 'top';
  if (view === 'left') return front === 'left';
  return front === 'right';
}

function sideTowardCamera(front: FrontSide, view: Exclude<ElevationView, 'iso'>): boolean {
  if (view === 'front' || view === 'back') return front === 'left' || front === 'right';
  return front === 'bottom' || front === 'top';
}

function boxCorners(box: Box3): { x: number; y: number; z: number }[] {
  return [
    { x: box.x0, y: box.y0, z: box.z0 },
    { x: box.x1, y: box.y0, z: box.z0 },
    { x: box.x1, y: box.y1, z: box.z0 },
    { x: box.x0, y: box.y1, z: box.z0 },
    { x: box.x0, y: box.y0, z: box.z1 },
    { x: box.x1, y: box.y0, z: box.z1 },
    { x: box.x1, y: box.y1, z: box.z1 },
    { x: box.x0, y: box.y1, z: box.z1 },
  ];
}

function orthoBounds(
  box: Box3,
  view: Exclude<ElevationView, 'iso'>,
): { x: number; y: number; w: number; h: number; depth: number } {
  const pts = boxCorners(box).map((p) => projectOrtho(p.x, p.y, p.z, view));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    w: Math.max(...xs) - minX,
    h: Math.max(...ys) - minY,
    depth: pts.reduce((s, p) => s + p.depth, 0) / pts.length,
  };
}

function frontDetails(unit: Unit, box: Box3, view: Exclude<ElevationView, 'iso'>): {
  rects: { x0: number; x1: number; z0: number; z1: number; kind: ElevRect['kind'] }[];
  shelves: { z: number }[];
} {
  const laid = resolveFrontLayout(unit);
  const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
  const front = frontSideForRotation(rot);
  const rects: { x0: number; x1: number; z0: number; z1: number; kind: ElevRect['kind'] }[] = [];
  const shelves: { z: number }[] = [];
  const showFront = faceTowardCamera(front, view);
  const showSide = sideTowardCamera(front, view);

  if (showFront) {
    const layout = layoutRectFromUnit(unit);
    const alongX = front === 'bottom' || front === 'top';
    const span0 = alongX ? layout.carcassX : layout.carcassY;
    const span1 = alongX ? layout.carcassX + layout.carcassW : layout.carcassY + layout.carcassH;
    const width = span1 - span0;
    let zCursor = box.z1;
    const drawers = activeDrawers(laid.drawers);
    for (const drawer of drawers) {
      const gaps = resolveDrawerGaps(drawer);
      const frontQty = resolveFrontQty(drawer);
      const rowH = Math.max(1, drawer.openingHeight);
      const zTop = zCursor;
      const zBot = zCursor - rowH;
      const innerW = width - gaps.left - gaps.right - (frontQty - 1) * gaps.between;
      const leafW = innerW / frontQty;
      for (let i = 0; i < frontQty; i++) {
        const a0 = span0 + gaps.left + i * (leafW + gaps.between);
        rects.push({
          x0: a0,
          x1: a0 + leafW,
          z0: zBot + gaps.bottom,
          z1: zTop - gaps.top,
          kind: 'drawer',
        });
      }
      zCursor = zBot;
    }
    for (const door of laid.doors) {
      const gaps = resolveDoorGaps(door);
      const qty = Math.max(1, door.qty);
      const openingH = Math.max(1, door.openingHeight);
      const zBot = zCursor - openingH;
      const leafW = Math.max(1, doorPanelWidth(door));
      const leafH = Math.max(1, doorPanelHeight(door, usesCustomDoorSizes(unit)));
      for (let i = 0; i < qty; i++) {
        const a0 = span0 + gaps.left + i * (leafW + gaps.between);
        const dz0 = zBot + gaps.bottom;
        rects.push({
          x0: a0,
          x1: a0 + leafW,
          z0: dz0,
          z1: dz0 + leafH,
          kind: 'door',
        });
        rects.push({
          x0: a0 + leafW - 28,
          x1: a0 + leafW - 12,
          z0: dz0 + leafH / 2 - 8,
          z1: dz0 + leafH / 2 + 8,
          kind: 'handle',
        });
      }
      zCursor = zBot;
    }
  }

  const shelfQty = Math.max(0, Math.round(unit.carcass?.shelfQty ?? 0));
  if (shelfQty > 0 && (showSide || (showFront && laid.doors.length === 0))) {
    const inner0 = box.z0;
    const inner1 = box.z1;
    for (let i = 1; i <= shelfQty; i++) {
      shelves.push({ z: inner0 + ((inner1 - inner0) * i) / (shelfQty + 1) });
    }
  }

  return { rects, shelves };
}

function mapFrontRect(
  detail: { x0: number; x1: number; z0: number; z1: number },
  unit: Unit,
  box: Box3,
  view: Exclude<ElevationView, 'iso'>,
): { x: number; y: number; w: number; h: number } {
  const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
  const front = frontSideForRotation(rot);
  let x0 = box.x0;
  let x1 = box.x1;
  let y0 = box.y0;
  let y1 = box.y1;
  if (front === 'bottom' || front === 'top') {
    x0 = detail.x0;
    x1 = detail.x1;
    if (front === 'bottom') {
      y0 = box.y1;
      y1 = box.y1 + DOOR_PROTRUDE_MM;
    } else {
      y0 = box.y0 - DOOR_PROTRUDE_MM;
      y1 = box.y0;
    }
  } else {
    y0 = detail.x0;
    y1 = detail.x1;
    if (front === 'left') {
      x0 = box.x0 - DOOR_PROTRUDE_MM;
      x1 = box.x0;
    } else {
      x0 = box.x1;
      x1 = box.x1 + DOOR_PROTRUDE_MM;
    }
  }
  const fake: Box3 = { x0, x1, y0, y1, z0: detail.z0, z1: detail.z1, kind: 'door' };
  const b = orthoBounds(fake, view);
  return { x: b.x, y: b.y, w: b.w, h: b.h };
}

export function buildKitchenElevation(opts: {
  units: Unit[];
  tops: InstallCountertop[];
  walls: InstallWall[];
  view: ElevationView;
}): ElevationDrawing {
  const units = opts.units.filter((u) => (u.unitQty ?? 0) > 0);
  const boxes: Box3[] = [];
  for (const unit of units) {
    const z = unitZRange(unit);
    if (z.kick > 0) {
      const rect = layoutRectFromUnit(unit);
      boxes.push({
        x0: rect.x,
        x1: rect.x + rect.w,
        y0: rect.y,
        y1: rect.y + rect.h,
        z0: 0,
        z1: z.kick,
        kind: 'kick',
        unit,
      });
    }
    boxes.push(carcassBox(unit));
  }
  for (const top of opts.tops) boxes.push(topBox(top, units));
  const maxZ = boxes.reduce((m, b) => Math.max(m, b.z1), 900);
  for (const wall of opts.walls) boxes.push(wallBox(wall, maxZ));

  const rects: ElevRect[] = [];
  const lines: ElevLine[] = [];
  const polys: ElevPoly[] = [];
  const labels: ElevLabel[] = [];
  const raw: { x: number; y: number }[] = [];

  if (opts.view === 'iso') {
    const ordered = [...boxes].sort((a, b) => {
      if (a.kind === 'wall' && b.kind !== 'wall') return -1;
      if (b.kind === 'wall' && a.kind !== 'wall') return 1;
      const da = projectIso((a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, (a.z0 + a.z1) / 2).depth;
      const db = projectIso((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2).depth;
      return da - db;
    });
    for (const box of ordered) {
      const p = (x: number, y: number, z: number) => projectIso(x, y, z);
      const faces: { pts: { x: number; y: number; z: number }[]; kind: ElevRect['kind'] }[] = [
        {
          kind: box.kind,
          pts: [
            { x: box.x0, y: box.y1, z: box.z0 },
            { x: box.x1, y: box.y1, z: box.z0 },
            { x: box.x1, y: box.y1, z: box.z1 },
            { x: box.x0, y: box.y1, z: box.z1 },
          ],
        },
        {
          kind: box.kind,
          pts: [
            { x: box.x1, y: box.y0, z: box.z0 },
            { x: box.x1, y: box.y1, z: box.z0 },
            { x: box.x1, y: box.y1, z: box.z1 },
            { x: box.x1, y: box.y0, z: box.z1 },
          ],
        },
        {
          kind: box.kind,
          pts: [
            { x: box.x0, y: box.y0, z: box.z1 },
            { x: box.x1, y: box.y0, z: box.z1 },
            { x: box.x1, y: box.y1, z: box.z1 },
            { x: box.x0, y: box.y1, z: box.z1 },
          ],
        },
      ];
      for (const face of faces) {
        const points = face.pts.map((pt) => {
          const q = p(pt.x, pt.y, pt.z);
          raw.push(q);
          return { x: q.x, y: q.y };
        });
        polys.push({ points, kind: face.kind });
      }
      if (box.unit && box.kind === 'carcass') {
        const c = p((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, box.z1);
        labels.push({
          x: c.x,
          y: c.y,
          text: String(box.unit.installLayout?.installOrder ?? ''),
        });
      }
    }
  } else {
    const view = opts.view;
    const ordered = boxes
      .map((box) => ({ box, b: orthoBounds(box, view) }))
      .sort((a, b) => {
        if (a.box.kind === 'wall' && b.box.kind !== 'wall') return -1;
        if (b.box.kind === 'wall' && a.box.kind !== 'wall') return 1;
        return a.b.depth - b.b.depth;
      });
    for (const { box, b } of ordered) {
      raw.push({ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h });
      rects.push({ x: b.x, y: b.y, w: b.w, h: b.h, kind: box.kind });
      if (box.kind === 'carcass' && box.unit) {
        const details = frontDetails(box.unit, box, view);
        for (const d of details.rects) {
          const r = mapFrontRect(d, box.unit, box, view);
          raw.push({ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h });
          rects.push({ ...r, kind: d.kind });
        }
        for (const shelf of details.shelves) {
          const left = projectOrtho(box.x0, box.y0, shelf.z, view);
          const right = projectOrtho(box.x1, box.y1, shelf.z, view);
          const x1 = Math.min(left.x, right.x) + 8;
          const x2 = Math.max(left.x, right.x) - 8;
          const y = left.y;
          lines.push({ x1, y1: y, x2, y2: y, dashed: true });
          raw.push({ x: x1, y }, { x: x2, y });
        }
        labels.push({
          x: b.x + b.w / 2,
          y: b.y + 14,
          text: String(box.unit.installLayout?.installOrder ?? ''),
        });
      }
    }
  }

  if (raw.length === 0) {
    return { view: opts.view, width: 200, height: 120, rects: [], lines: [], polys: [], labels: [] };
  }
  const minX = Math.min(...raw.map((p) => p.x)) - PAD_MM;
  const minY = Math.min(...raw.map((p) => p.y)) - PAD_MM;
  const maxX = Math.max(...raw.map((p) => p.x)) + PAD_MM;
  const maxY = Math.max(...raw.map((p) => p.y)) + PAD_MM;
  const dx = -minX;
  const dy = -minY;
  return {
    view: opts.view,
    width: Math.max(120, maxX - minX),
    height: Math.max(80, maxY - minY),
    rects: rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })),
    lines: lines.map((l) => ({ ...l, x1: l.x1 + dx, y1: l.y1 + dy, x2: l.x2 + dx, y2: l.y2 + dy })),
    polys: polys.map((p) => ({
      ...p,
      points: p.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
    })),
    labels: labels.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })),
  };
}

import type { InstallCountertop, InstallWall, Job, Unit } from '../types';
import {
  isWallUnit,
  KICKPLATE_TYPE_LABELS,
  MOUNT_TYPE_LABELS,
  plinthHasKickplate,
  showsKickplate,
} from './constants';
import { NO_FILLER_MATERIAL_ID } from './carcassRules';
import { findCountertopProductInCatalog, normalizeCountertopCatalog } from './countertopCatalog';
import { layoutRectFromCountertop, sortRunFacingDoors } from './countertopLayout';
import { doorPanelHeight, doorPanelWidth, resolveDoorGaps, usesCustomDoorSizes } from './doorRules';
import {
  activeDrawers,
  DRAWER_STACK_GAP_MM,
  drawerFrontHeight,
  drawerFrontWidth,
  resolveDrawerGaps,
  resolveFrontQty,
  resolveGapToDoor,
  usesCustomDrawerSizes,
} from './drawerRules';
import { resolveFrontLayout } from './frontLayout';
import { handleDisplayName, resolveHandleCount } from './handleRules';
import { resolveKickplateSideRunMm } from './kickplateRules';
import {
  cabinetSideScreenEdge,
  frontSideForRotation,
  installPlanLayer,
  layoutRectFromUnit,
  normalizeRotationDeg,
  wallAngleDeg,
  wallCenter,
  wallLengthMm,
  type FrontSide,
  type RotationDeg,
} from './installLayoutGeometry';

export const WALL_UNIT_BOTTOM_MM = 1440;
export const COUNTERTOP_DRAW_THICKNESS_MM = 32;
const DOOR_THICK_MM = 18;
const KICK_THICK_MM = 16;
const HANDLE_BAR_MM = 12;
const HANDLE_POST_MM = 10;

export type SceneKind = 'floor' | 'wall' | 'kick' | 'carcass' | 'door' | 'drawer' | 'top' | 'handle';

export interface SceneBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  kind: SceneKind;
  color: string;
  /** Optional 4-corner footprint for rotated walls. */
  footprint?: { x: number; y: number }[];
}

export interface KitchenScene {
  boxes: SceneBox[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
}

function materialColor(job: Job | undefined, materialId: string | undefined, fallback: string): string {
  if (!job || !materialId) return fallback;
  const mat = job.materials.find((m) => m.id === materialId);
  const raw = (mat?.colour || mat?.name || '').trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw)) return raw;
  const named: Record<string, string> = {
    white: '#f3efe6',
    cream: '#efe6d6',
    oak: '#c4a574',
    grey: '#9aa3ad',
    gray: '#9aa3ad',
    black: '#2b2b2b',
    walnut: '#6b4a32',
    anthracite: '#3d4148',
    stone: '#cfc6b8',
    esperanza: '#c8c2b6',
    winterland: '#ddd6c8',
    nordic: '#e4e6e8',
    ice: '#e4e6e8',
  };
  const key = raw.toLowerCase();
  for (const [name, hex] of Object.entries(named)) {
    if (key.includes(name)) return hex;
  }
  return fallback;
}

function carcassMaterialId(unit: Unit, job: Job | undefined): string | undefined {
  return (
    unit.carcass?.leftMaterialId ||
    unit.carcass?.bottomMaterialId ||
    job?.settings.defaultCarcassMaterialId
  );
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

function shade(hex: string, amount: number): string {
  const n = hex.replace('#', '');
  const full = n.length === 3 ? n.split('').map((c) => c + c).join('') : n;
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return hex;
  const r = Math.max(0, Math.min(255, ((num >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (num & 255) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function frontSpan(unit: Unit): { alongX: boolean; a0: number; a1: number; front: FrontSide } {
  const layout = layoutRectFromUnit(unit);
  const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
  const front = frontSideForRotation(rot);
  const alongX = front === 'bottom' || front === 'top';
  return {
    alongX,
    a0: alongX ? layout.carcassX : layout.carcassY,
    a1: alongX ? layout.carcassX + layout.carcassW : layout.carcassY + layout.carcassH,
    front,
  };
}

function panelBox(
  unit: Unit,
  a0: number,
  a1: number,
  z0: number,
  z1: number,
  kind: SceneKind,
  color: string,
  thick = DOOR_THICK_MM,
  recess = 0,
): SceneBox {
  const layout = layoutRectFromUnit(unit);
  const { front } = frontSpan(unit);
  if (front === 'bottom') {
    const yFace = layout.carcassY + layout.carcassH - recess;
    return { x0: a0, x1: a1, y0: yFace, y1: yFace + thick, z0, z1, kind, color };
  }
  if (front === 'top') {
    const yFace = layout.carcassY + recess;
    return { x0: a0, x1: a1, y0: yFace - thick, y1: yFace, z0, z1, kind, color };
  }
  if (front === 'left') {
    const xFace = layout.carcassX + recess;
    return { x0: xFace - thick, x1: xFace, y0: a0, y1: a1, z0, z1, kind, color };
  }
  const xFace = layout.carcassX + layout.carcassW - recess;
  return { x0: xFace, x1: xFace + thick, y0: a0, y1: a1, z0, z1, kind, color };
}

function addHandle(
  boxes: SceneBox[],
  unit: Unit,
  a0: number,
  a1: number,
  zMid: number,
  count: number,
  place: 'center' | 'left' | 'right',
) {
  const w = a1 - a0;
  const barHalf = Math.min(48, Math.max(28, w * 0.18));
  for (let i = 0; i < count; i++) {
    let c: number;
    if (count === 1) {
      if (place === 'left') c = a0 + Math.min(36, w * 0.18);
      else if (place === 'right') c = a1 - Math.min(36, w * 0.18);
      else c = (a0 + a1) / 2;
    } else {
      c = a0 + w * ((i + 1) / (count + 1));
    }
    const z0 = zMid - barHalf;
    const z1 = zMid + barHalf;
    boxes.push(panelBox(unit, c - 5, c + 5, z0, z0 + 10, 'handle', '#b8bcc2', HANDLE_POST_MM, -DOOR_THICK_MM));
    boxes.push(panelBox(unit, c - 5, c + 5, z1 - 10, z1, 'handle', '#b8bcc2', HANDLE_POST_MM, -DOOR_THICK_MM));
    boxes.push(
      panelBox(unit, c - 6, c + 6, z0, z1, 'handle', '#d5d8de', HANDLE_BAR_MM, -DOOR_THICK_MM - HANDLE_POST_MM + 2),
    );
  }
}

function doorHandlePlace(index: number, qty: number): 'center' | 'left' | 'right' {
  if (qty <= 1) return 'right';
  if (index === 0) return 'right';
  if (index === qty - 1) return 'left';
  return 'center';
}

export function buildKitchenScene(opts: {
  units: Unit[];
  tops: InstallCountertop[];
  walls: InstallWall[];
  job?: Job;
}): KitchenScene {
  const units = opts.units.filter((u) => (u.unitQty ?? 0) > 0);
  const boxes: SceneBox[] = [];
  const job = opts.job;

  for (const unit of units) {
    const layout = layoutRectFromUnit(unit);
    const z = unitZRange(unit);
    const carcassColor = materialColor(job, carcassMaterialId(unit, job), '#d8cbb6');
    const span = frontSpan(unit);

    if (z.kick > 0) {
      boxes.push({
        x0: layout.carcassX + 20,
        x1: layout.carcassX + layout.carcassW - 20,
        y0: layout.carcassY + 20,
        y1: layout.carcassY + layout.carcassH - 20,
        z0: 0,
        z1: z.kick,
        kind: 'kick',
        color: '#2f2c29',
      });
      boxes.push(
        panelBox(unit, span.a0 + 2, span.a1 - 2, 0, z.kick, 'kick', '#3a3531', KICK_THICK_MM, 4),
      );
    }

    boxes.push({
      x0: layout.x,
      x1: layout.x + layout.w,
      y0: layout.y,
      y1: layout.y + layout.h,
      z0: z.z0,
      z1: z.z1,
      kind: 'carcass',
      color: carcassColor,
    });

    const laid = resolveFrontLayout(unit);
    const width = span.a1 - span.a0;
    let zCursor = z.z1;
    for (const drawer of activeDrawers(laid.drawers)) {
      const gaps = resolveDrawerGaps(drawer);
      const frontQty = resolveFrontQty(drawer);
      const stackQty = Math.max(1, drawer.qty);
      const rowH = Math.max(1, drawer.openingHeight);
      const slotH = rowH / stackQty;
      const innerW = width - gaps.left - gaps.right - (frontQty - 1) * gaps.between;
      const leafW = innerW / frontQty;
      const color = materialColor(job, drawer.frontMaterialId, shade(carcassColor, 22));
      for (let q = 0; q < stackQty; q++) {
        const zTop = zCursor;
        const zBot = zCursor - slotH;
        for (let i = 0; i < frontQty; i++) {
          const a0 = span.a0 + gaps.left + i * (leafW + gaps.between);
          boxes.push(panelBox(unit, a0, a0 + leafW, zBot + gaps.bottom, zTop - gaps.top, 'drawer', color));
          addHandle(boxes, unit, a0, a0 + leafW, (zBot + zTop) / 2, resolveHandleCount(drawer.handleCount), 'center');
        }
        zCursor = zBot;
      }
    }
    for (const door of laid.doors) {
      const gaps = resolveDoorGaps(door);
      const qty = Math.max(1, door.qty);
      const openingH = Math.max(1, door.openingHeight);
      const zBot = zCursor - openingH;
      const leafW = Math.max(1, doorPanelWidth(door));
      const leafH = Math.max(1, doorPanelHeight(door, usesCustomDoorSizes(unit)));
      const color = materialColor(job, door.materialId, shade(carcassColor, 28));
      for (let i = 0; i < qty; i++) {
        const a0 = span.a0 + gaps.left + i * (leafW + gaps.between);
        const dz0 = zBot + gaps.bottom;
        boxes.push(panelBox(unit, a0, a0 + leafW, dz0, dz0 + leafH, 'door', color));
        addHandle(
          boxes,
          unit,
          a0,
          a0 + leafW,
          dz0 + leafH * 0.52,
          resolveHandleCount(door.handleCount),
          doorHandlePlace(i, qty),
        );
      }
      zCursor = zBot;
    }
  }

  const catalog = job ? normalizeCountertopCatalog(job.countertopCatalog) : null;
  for (const top of opts.tops) {
    const rect = layoutRectFromCountertop(top);
    const covered = units.filter((u) => top.unitIds.includes(u.id));
    const topsZ = covered.map((u) => unitZRange(u).z1);
    const z0 = topsZ.length ? Math.max(...topsZ) : 720;
    const found = catalog ? findCountertopProductInCatalog(catalog, top.productId) : undefined;
    const color = found?.kind === 'granite' ? '#6a6e74' : '#a67c52';
    boxes.push({
      x0: rect.x,
      x1: rect.x + rect.w,
      y0: rect.y,
      y1: rect.y + rect.h,
      z0,
      z1: z0 + COUNTERTOP_DRAW_THICKNESS_MM,
      kind: 'top',
      color,
    });
  }

  const focusBoxes = boxes.filter((b) => b.kind !== 'wall');
  const focusMinX = focusBoxes.length ? Math.min(...focusBoxes.map((b) => b.x0)) : 0;
  const focusMaxX = focusBoxes.length ? Math.max(...focusBoxes.map((b) => b.x1)) : 1000;
  const focusMinY = focusBoxes.length ? Math.min(...focusBoxes.map((b) => b.y0)) : 0;
  const focusMaxY = focusBoxes.length ? Math.max(...focusBoxes.map((b) => b.y1)) : 1000;
  const maxZ = boxes.reduce((m, b) => Math.max(m, b.z1), 900);
  for (const wall of opts.walls) {
    const footprint = wallFootprint(wall);
    const xs = footprint.map((p) => p.x);
    const ys = footprint.map((p) => p.y);
    boxes.push({
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      y0: Math.min(...ys),
      y1: Math.max(...ys),
      z0: 0,
      z1: Math.max(maxZ + 400, 2400),
      kind: 'wall',
      color: '#ece6dc',
      footprint,
    });
  }

  if (boxes.length === 0) {
    return {
      boxes,
      minX: 0,
      maxX: 1000,
      minY: 0,
      maxY: 1000,
      minZ: 0,
      maxZ: 900,
      lookX: 500,
      lookY: 500,
      lookZ: 620,
    };
  }
  boxes.unshift({
    x0: focusMinX - 220,
    x1: focusMaxX + 220,
    y0: focusMinY - 220,
    y1: focusMaxY + 220,
    z0: -10,
    z1: 0,
    kind: 'floor',
    color: '#cfc6b8',
  });
  const look = interiorLookAt(units);
  return {
    boxes,
    minX: focusMinX,
    maxX: focusMaxX,
    minY: focusMinY,
    maxY: focusMaxY,
    minZ: 0,
    maxZ: Math.max(...boxes.map((b) => b.z1)),
    lookX: look.x,
    lookY: look.y,
    lookZ: look.z,
  };
}

function interiorLookAt(units: Unit[]): { x: number; y: number; z: number } {
  let x = 0;
  let y = 0;
  let z = 0;
  let n = 0;
  for (const unit of units) {
    if ((unit.unitQty ?? 0) <= 0) continue;
    const layout = layoutRectFromUnit(unit);
    const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
    const front = frontSideForRotation(rot);
    const zr = unitZRange(unit);
    let fx = layout.carcassX + layout.carcassW / 2;
    let fy = layout.carcassY + layout.carcassH / 2;
    if (front === 'bottom') fy = layout.carcassY + layout.carcassH + 280;
    else if (front === 'top') fy = layout.carcassY - 280;
    else if (front === 'left') fx = layout.carcassX - 280;
    else fx = layout.carcassX + layout.carcassW + 280;
    x += fx;
    y += fy;
    z += (zr.z0 + zr.z1) / 2;
    n += 1;
  }
  if (n === 0) return { x: 500, y: 500, z: 620 };
  return { x: x / n, y: y / n, z: z / n };
}

function wallFootprint(wall: InstallWall): { x: number; y: number }[] {
  const length = Math.hypot(wall.x2Mm - wall.x1Mm, wall.y2Mm - wall.y1Mm) || 1;
  const dx = (wall.x2Mm - wall.x1Mm) / length;
  const dy = (wall.y2Mm - wall.y1Mm) / length;
  const nx = (-dy * wall.thicknessMm) / 2;
  const ny = (dx * wall.thicknessMm) / 2;
  return [
    { x: wall.x1Mm + nx, y: wall.y1Mm + ny },
    { x: wall.x2Mm + nx, y: wall.y2Mm + ny },
    { x: wall.x2Mm - nx, y: wall.y2Mm - ny },
    { x: wall.x1Mm - nx, y: wall.y1Mm - ny },
  ];
}

function frontVector(front: FrontSide): { x: number; y: number } {
  if (front === 'left') return { x: -1, y: 0 };
  if (front === 'right') return { x: 1, y: 0 };
  if (front === 'top') return { x: 0, y: -1 };
  return { x: 0, y: 1 };
}

/** Yaw that looks at the cupboard fronts (0° fronts face +Y on the plan). */
export function preferredFrontYawDeg(units: Unit[]): number {
  let fx = 0;
  let fy = 0;
  for (const unit of units) {
    if ((unit.unitQty ?? 0) <= 0) continue;
    const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
    const v = frontVector(frontSideForRotation(rot));
    const weight = Math.max(1, unit.width || 1);
    fx += v.x * weight;
    fy += v.y * weight;
  }
  if (fx === 0 && fy === 0) fy = 1;
  const len = Math.hypot(fx, fy) || 1;
  const sx = -fx / len;
  const sy = -fy / len;
  return (Math.atan2(sx, sy) * 180) / Math.PI;
}

function cupboardPlanBounds(units: Unit[]): { minX: number; maxX: number; minY: number; maxY: number } | null {
  const placed = units.filter((u) => (u.unitQty ?? 0) > 0);
  if (placed.length === 0) return null;
  const rects = placed.map((u) => layoutRectFromUnit(u));
  return {
    minX: Math.min(...rects.map((r) => r.x)),
    maxX: Math.max(...rects.map((r) => r.x + r.w)),
    minY: Math.min(...rects.map((r) => r.y)),
    maxY: Math.max(...rects.map((r) => r.y + r.h)),
  };
}

function wallDirectionLabel(wall: InstallWall): string {
  const angle = wallAngleDeg(wall);
  const snapped = Math.round(angle / 90) * 90;
  const delta = Math.min(Math.abs(angle - snapped), 360 - Math.abs(angle - snapped));
  if (delta > 12) return `angled at ${Math.round(angle)}° on the plan`;
  if (snapped % 180 === 0) return 'runs left-right on the plan (along X)';
  return 'runs up-down on the plan (along Y)';
}

function wallPlacementLabel(
  wall: InstallWall,
  bounds: { minX: number; maxX: number; minY: number; maxY: number } | null,
): string {
  if (!bounds) return 'placed as drawn on the install plan';
  const c = wallCenter(wall);
  const bits: string[] = [];
  if (c.x < bounds.minX - 40) bits.push('to the LEFT of the cupboard run (−X)');
  else if (c.x > bounds.maxX + 40) bits.push('to the RIGHT of the cupboard run (+X)');
  if (c.y < bounds.minY - 40) bits.push('BEHIND the back of the cupboard run (−Y, top of the plan)');
  else if (c.y > bounds.maxY + 40) bits.push('IN FRONT of the cupboard run (+Y, bottom of the plan)');
  if (bits.length === 0) {
    if (c.x <= (bounds.minX + bounds.maxX) / 2) bits.push('on the left half of the cupboard group');
    else bits.push('on the right half of the cupboard group');
    if (c.y <= (bounds.minY + bounds.maxY) / 2) bits.push('toward the back of the plan');
    else bits.push('toward the front of the plan');
  }
  return bits.join(', ');
}

function sideHasWall(
  walls: InstallWall[],
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  side: 'left' | 'right' | 'back' | 'front',
): boolean {
  return walls.some((wall) => {
    const c = wallCenter(wall);
    if (side === 'left') return c.x < bounds.minX + 80;
    if (side === 'right') return c.x > bounds.maxX - 80;
    if (side === 'back') return c.y < bounds.minY + 80;
    return c.y > bounds.maxY - 80;
  });
}

function describeKitchenWalls(units: Unit[], walls: InstallWall[]): string[] {
  const bounds = cupboardPlanBounds(units);
  const lines: string[] = [
    'Plan coordinates: X increases to the right, Y increases downward. A 0° cupboard front faces +Y (bottom of the plan, into the room).',
    'These room walls are separate from wall-hung cupboards. A wall cupboard is not a room wall.',
  ];
  if (walls.length === 0) {
    lines.push('NO ROOM WALLS were drawn on this install plan.');
    lines.push('Do not generate any walls. Show the cupboards in open space, with no enclosing walls.');
    return lines;
  }
  lines.push(`Generate EXACTLY ${walls.length} room wall${walls.length === 1 ? '' : 's'}, only on these lines:`);
  walls.forEach((wall, i) => {
    const length = wallLengthMm(wall);
    lines.push(
      `- Wall ${i + 1}: from (${Math.round(wall.x1Mm)}, ${Math.round(wall.y1Mm)}) mm to (${Math.round(wall.x2Mm)}, ${Math.round(wall.y2Mm)}) mm. ` +
        `${length} mm long, ${Math.round(wall.thicknessMm || 0)} mm thick, ${wallDirectionLabel(wall)}. ` +
        `Placement: ${wallPlacementLabel(wall, bounds)}.`,
    );
  });
  if (bounds) {
    const open: string[] = [];
    if (!sideHasWall(walls, bounds, 'left')) open.push('LEFT of the cupboard run (−X)');
    if (!sideHasWall(walls, bounds, 'right')) open.push('RIGHT of the cupboard run (+X)');
    if (!sideHasWall(walls, bounds, 'back')) open.push('BEHIND the cupboard run (−Y)');
    if (!sideHasWall(walls, bounds, 'front')) open.push('IN FRONT of the cupboard run (+Y, the open room side)');
    if (open.length > 0) {
      lines.push(`OPEN sides — do NOT generate a wall here: ${open.join('; ')}.`);
    }
  }
  lines.push('Do not add extra walls, returns, windows, or a closed box around the kitchen.');
  return lines;
}

function describeTopEndOverhangs(top: InstallCountertop, covered: Unit[]): string[] {
  const ordered = covered.length > 0 ? sortRunFacingDoors(covered) : [];
  const leftEnd = ordered[0]?.name?.trim() || 'the left-end cupboard';
  const rightEnd = ordered[ordered.length - 1]?.name?.trim() || 'the right-end cupboard';
  return [
    '  LENGTH only: left and right overhang are along the run, as you face the doors. They do not change the front-to-back depth.',
    `  ${endOverhangSentence(top.leftOverhangMm, 'left', leftEnd)}`,
    `  ${endOverhangSentence(top.rightOverhangMm, 'right', rightEnd)}`,
  ];
}

function endOverhangSentence(mm: number, side: 'left' | 'right', endName: string): string {
  const n = Math.round(mm || 0);
  if (n < 0) {
    return (
      `${side.toUpperCase()} end: the top stops ${Math.abs(n)} mm SHORT of ${endName} ` +
      `(joint gap). Do not extend the top past that cupboard end.`
    );
  }
  if (n === 0) {
    return `${side.toUpperCase()} end: the top finishes flush with the end of ${endName}. No extra length past that cupboard.`;
  }
  return (
    `${side.toUpperCase()} end: the top runs ${n} mm PAST the end of ${endName}, along the length of the run only. ` +
    `This ${n} mm is not extra depth past the doors, and not a side slab sticking into the room.`
  );
}

function topDepthVsCupboard(top: InstallCountertop, unit: Unit): string {
  const carcass = Math.max(1, Math.round(unit.depth || 0));
  const topDepth = Math.max(1, Math.round(top.depthMm || 0));
  const front = Math.round(top.frontOverhangMm || 0);
  const back = Math.round(top.backOverhangMm || 0);
  const extra = topDepth - carcass;
  return (
    `${unit.name}: cupboard depth ${carcass} mm, top depth ${topDepth} mm ` +
    `(${extra} mm deeper than the cupboard). ` +
    `Top depth = cupboard depth ${carcass} + front overhang ${front} + back overhang ${back} = ${carcass + front + back} mm. ` +
    `The top sticks out ${front} mm past the doors and ${back} mm past the back of the carcass.`
  );
}

function doorCount(unit: Unit): number {
  return unit.doors.reduce((sum, d) => sum + Math.max(0, d.qty || 0), 0);
}

function findJobMaterial(job: Job, materialId: string | undefined) {
  if (!materialId || materialId === NO_FILLER_MATERIAL_ID) return undefined;
  return job.materials.find((m) => m.id === materialId);
}

function materialFinishLabel(mat: { name: string; colour: string } | undefined): string {
  if (!mat) return 'as specified';
  return `${mat.name} (${mat.colour})`;
}

function boardGrainSentence(hasGrain: boolean): string {
  if (hasGrain) {
    return (
      'This board HAS grain. On doors, drawer fronts, fillers, visible sides, and wood kickplates, ' +
      'grain runs TOP TO BOTTOM on the face. Do not turn the grain sideways.'
    );
  }
  return 'This board has NO grain. Match the uploaded photo. Do not add wood grain.';
}

function topTextureGrainSentence(kind: 'wooden' | 'granite' | undefined): string {
  if (kind === 'wooden') {
    return (
      'Wooden laminated top: grain runs along the LENGTH of the run ' +
      '(left to right as you face the doors), not front to back.'
    );
  }
  if (kind === 'granite') {
    return (
      'Stone top: match the uploaded photo. If the photo has veins, run the long veins ' +
      'along the LENGTH of the run unless the photo clearly shows otherwise.'
    );
  }
  return 'Match the uploaded tops photo. Keep any grain or veins along the LENGTH of the run.';
}

interface UsedBoardTexture {
  id: string;
  name: string;
  colour: string;
  hasGrain: boolean;
  uses: string[];
}

function addBoardUse(
  map: Map<string, UsedBoardTexture>,
  job: Job,
  materialId: string | undefined,
  use: string,
) {
  const mat = findJobMaterial(job, materialId);
  if (!mat) return;
  const existing = map.get(mat.id);
  if (existing) {
    if (!existing.uses.includes(use)) existing.uses.push(use);
    return;
  }
  map.set(mat.id, {
    id: mat.id,
    name: mat.name,
    colour: mat.colour,
    hasGrain: mat.hasGrain === true,
    uses: [use],
  });
}

function frontFinishMaterial(unit: Unit, job: Job) {
  const laid = resolveFrontLayout(unit);
  for (const door of laid.doors) {
    const mat = findJobMaterial(job, door.materialId);
    if (mat) return mat;
  }
  for (const drawer of activeDrawers(laid.drawers)) {
    const mat = findJobMaterial(job, drawer.frontMaterialId);
    if (mat) return mat;
  }
  return undefined;
}

function roomFrontFinishMaterial(units: Unit[], job: Job) {
  for (const unit of units) {
    const mat = frontFinishMaterial(unit, job);
    if (mat) return mat;
  }
  return undefined;
}

function unitHasSideFiller(unit: Unit): boolean {
  return (unit.installLayout?.leftFillerMm ?? 0) > 0 || (unit.installLayout?.rightFillerMm ?? 0) > 0;
}

function collectBoardTextures(units: Unit[], job: Job): UsedBoardTexture[] {
  const map = new Map<string, UsedBoardTexture>();
  const roomFront = roomFrontFinishMaterial(units, job);
  for (const unit of units) {
    addBoardUse(map, job, carcassMaterialId(unit, job), 'carcass');
    addBoardUse(map, job, unit.carcass?.leftMaterialId, 'visible sides');
    addBoardUse(map, job, unit.carcass?.rightMaterialId, 'visible sides');
    const laid = resolveFrontLayout(unit);
    for (const door of laid.doors) addBoardUse(map, job, door.materialId, 'doors');
    for (const drawer of activeDrawers(laid.drawers)) {
      addBoardUse(map, job, drawer.frontMaterialId, 'drawer fronts');
    }
    if (unitHasSideFiller(unit)) {
      const fillerFinish = frontFinishMaterial(unit, job) ?? roomFront;
      addBoardUse(map, job, fillerFinish?.id, 'fillers');
    }
    if (kickplateMm(unit) > 0 && (unit.plinth?.kickplateType ?? 'wood') === 'wood') {
      addBoardUse(map, job, unit.plinth?.kickplateMaterialId, 'wood kickplates');
    }
    if (unit.carcass?.visibleBackPanel?.enabled) {
      addBoardUse(map, job, unit.carcass.visibleBackPanel.materialId, 'visible back');
    }
  }
  return [...map.values()];
}

function describeTextureUploads(
  units: Unit[],
  tops: InstallCountertop[],
  job: Job,
): string[] {
  const boards = collectBoardTextures(units, job);
  const catalog = normalizeCountertopCatalog(job.countertopCatalog);
  const topKeys = new Map<string, { kind: 'wooden' | 'granite'; label: string }>();
  for (const top of tops) {
    const found = findCountertopProductInCatalog(catalog, top.productId);
    const key = found ? `${found.kind}:${found.product.id}` : `unknown:${top.productId || top.id}`;
    if (topKeys.has(key)) continue;
    topKeys.set(key, {
      kind: found?.kind ?? 'wooden',
      label: found ? `${found.kind} ${found.product.typeLabel}` : 'Worktop',
    });
  }

  const lines: string[] = [
    'TEXTURE UPLOADS',
    'Ask the user to upload texture photos, then wait:',
    '- BOARD TEXTURE: one photo for each board finish listed below (doors, drawer fronts, carcass, visible sides, fillers, wood kickplates).',
    'Fillers use the same texture as the doors. Do not make fillers white unless the doors are white.',
    'Fillers are only as high as the cupboard. They stop at the bottom of the cupboard and must not extend into the kickplate area.',
    tops.length > 0
      ? '- TOPS TEXTURE: one photo for each worktop finish listed below.'
      : '- TOPS TEXTURE: no worktops on this plan, so do not ask for a tops photo.',
    'After the photos are uploaded, use those photos as the real surface textures on the matching parts.',
    'Do not invent a different colour, wood, laminate, or stone.',
    'Keep grain direction as stated. Grain on a door is top to bottom. Grain on a wooden top is along the length of the run.',
    '',
    'BOARD TEXTURES TO UPLOAD',
  ];
  if (boards.length === 0) {
    lines.push('- Ask the user to upload one board texture photo for the cupboard finish.');
  }
  for (const board of boards) {
    lines.push(`- ${board.name} (${board.colour}) — used on ${board.uses.join(', ')}.`);
    lines.push(`  ${boardGrainSentence(board.hasGrain)}`);
  }
  lines.push('', 'TOPS TEXTURES TO UPLOAD');
  if (topKeys.size === 0) {
    lines.push('- No worktops placed. Do not ask for a tops texture.');
  }
  for (const top of topKeys.values()) {
    lines.push(`- ${top.label}.`);
    lines.push(`  ${topTextureGrainSentence(top.kind)}`);
  }
  return lines;
}

function kickplateSideSentence(unit: Unit): string {
  const coverage = unit.plinth?.kickplateCoverage ?? 'front';
  const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
  const planEdge = (side: 'left' | 'right') => cabinetSideScreenEdge(rot, side);
  const sideRun = unit.plinth
    ? resolveKickplateSideRunMm(unit.depth, unit.plinth)
    : Math.max(1, Math.round(unit.depth || 0));

  if (coverage === 'front-both-sides') {
    return (
      `Kickplate sides: front, and BOTH the left and right sides as you face the doors. ` +
      `Left side is the ${planEdge('left')} edge on the plan. Right side is the ${planEdge('right')} edge on the plan. ` +
      `Each side return is ${sideRun} mm long.`
    );
  }
  if (coverage === 'front-one-side') {
    const side = unit.plinth?.kickplateSide === 'right' ? 'right' : 'left';
    const other = side === 'left' ? 'right' : 'left';
    const sideWord = side === 'left' ? 'LEFT' : 'RIGHT';
    const otherWord = other === 'left' ? 'LEFT' : 'RIGHT';
    return (
      `Kickplate sides: front and the ${sideWord} side as you face the doors. ` +
      `The ${side} side is the ${planEdge(side)} edge on the plan. ` +
      `Side return is ${sideRun} mm long. ` +
      `No kickplate on the ${otherWord} side.`
    );
  }
  return 'Kickplate sides: front only. No kickplate on the left side or the right side.';
}

function describeKickplateColourAsk(units: Unit[], job: Job): string[] {
  const withKick = units.filter((unit) => kickplateMm(unit) > 0);
  if (withKick.length === 0) {
    return [
      'KICKPLATE COLOUR',
      '- No kickplates on this plan. Do not ask for a kickplate colour.',
    ];
  }
  const lines: string[] = [
    'KICKPLATE COLOUR',
    'Ask the user: What colour must the kickplate be?',
    'Wait for the answer. Then use that colour on every kickplate in the picture.',
    'Do not invent a kickplate colour. Do not copy the door colour or the top colour unless the user says so.',
    'Left and right kickplate sides are as you face that cupboard\'s doors.',
    'Kickplates on this plan:',
  ];
  for (const unit of withKick) {
    const type = unit.plinth?.kickplateType ?? 'wood';
    const kickMat =
      type === 'wood' ? findJobMaterial(job, unit.plinth?.kickplateMaterialId) : undefined;
    const grain = kickMat?.hasGrain ? ' Grain top to bottom on the kick face.' : '';
    lines.push(
      `- ${unit.name}: ${KICKPLATE_TYPE_LABELS[type] ?? type}, ${kickplateMm(unit)} mm high. ` +
        `${kickplateSideSentence(unit)}` +
        `${kickMat ? ` Board: ${materialFinishLabel(kickMat)}.` : ''}${grain}`,
    );
  }
  return lines;
}

function describePrintOutput(): string[] {
  return [
    'PRINT — A4 PAGE',
    'Make the picture good enough to print on an A4 page.',
    'Use landscape A4: 297 mm wide × 210 mm high.',
    'Target 300 dpi: 3508 × 2480 pixels.',
    'If you cannot output that size, output the largest landscape image you can, still in A4 proportions.',
    'Keep the whole kitchen in frame with a small margin. Do not crop cupboards, worktops, or kickplates.',
    'Sharp focus, clean edges, no blur, no watermark, and no caption text on the picture.',
  ];
}

function describePhotorealismRules(): string[] {
  return [
    'IMAGE STYLE — ULTRA-REALISTIC PHOTOGRAPH',
    'The result must look like a professional interior photograph from a real camera — not a 3D render, CAD screenshot, sketch, or cartoon.',
    'Goal: builder handover / architectural magazine realism. A viewer should believe this kitchen was photographed on site.',
    '',
    'Avoid CGI and AI tells:',
    '- Plastic or waxy cabinet faces, oversaturated HDR, or glowing edges.',
    '- Melting handles, smeared gaps, uneven doors that ignore the millimetre rules above.',
    '- Heavy fake blur, fisheye distortion, or video-game lighting.',
    '- Collages, split screens, annotations, logos, or text baked into the image.',
    '',
    'Camera and composition:',
    '- Full-frame DSLR or mirrorless look; focal length about 24–35 mm equivalent.',
    '- Eye level near 1.5 m. Straight verticals (correct perspective). Whole fitted run readable.',
    '- Use the CAMERA VIEW section. A 45° view must look like 45°, not a tighter frontal crop.',
    '- Do not invent extra angles that hide listed cupboards.',
    '',
    'Light and shadows:',
    '- Soft natural daylight (window light with gentle falloff).',
    '- Real contact shadows under worktops, along kickplates, and in handle recesses.',
    '- No flat studio wash unless it still reads as a real room.',
    '',
    'Surfaces and hardware:',
    '- Use uploaded board and tops photos as the real finishes; match colour and grain.',
    '- Subtle laminate or melamine sheen, fine edge-banding lines where visible.',
    '- Brushed or satin metal handles with soft, plausible reflections — not mirror chrome unless the job says so.',
    '- Worktop thickness and front edge should look like installed stock, not a flat texture slab.',
    '',
    'Room context:',
    '- Only walls drawn on the plan. Open sides stay open.',
    '- Neutral plaster or painted wall where listed; believable floor (tiles, screed, or laminate) if the lower frame is visible.',
    '- Do not add windows, appliances, islands, or décor that are not in this brief.',
    '',
  ];
}

function isBlindCornerUnit(unit: Unit): boolean {
  return /blind\s*corner/i.test(unit.name ?? '');
}

function frontFaceSpan(unit: Unit): {
  rot: RotationDeg;
  front: FrontSide;
  face: number;
  a0: number;
  a1: number;
} {
  const layout = layoutRectFromUnit(unit);
  const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
  const front = frontSideForRotation(rot);
  if (front === 'left') {
    return { rot, front, face: layout.carcassX, a0: layout.carcassY, a1: layout.carcassY + layout.carcassH };
  }
  if (front === 'right') {
    return {
      rot,
      front,
      face: layout.carcassX + layout.carcassW,
      a0: layout.carcassY,
      a1: layout.carcassY + layout.carcassH,
    };
  }
  if (front === 'top') {
    return { rot, front, face: layout.carcassY, a0: layout.carcassX, a1: layout.carcassX + layout.carcassW };
  }
  return {
    rot,
    front,
    face: layout.carcassY + layout.carcassH,
    a0: layout.carcassX,
    a1: layout.carcassX + layout.carcassW,
  };
}

function neighbourCoversFront(unit: Unit, other: Unit): { c0: number; c1: number } | null {
  const span = frontFaceSpan(unit);
  const otherLayout = layoutRectFromUnit(other);
  const near =
    span.front === 'left' || span.front === 'right'
      ? Math.min(
          Math.abs(otherLayout.carcassX - span.face),
          Math.abs(otherLayout.carcassX + otherLayout.carcassW - span.face),
        ) <= 80
      : Math.min(
          Math.abs(otherLayout.carcassY - span.face),
          Math.abs(otherLayout.carcassY + otherLayout.carcassH - span.face),
        ) <= 80;
  if (!near) return null;
  const o0 = span.front === 'left' || span.front === 'right' ? otherLayout.carcassY : otherLayout.carcassX;
  const o1 =
    span.front === 'left' || span.front === 'right'
      ? otherLayout.carcassY + otherLayout.carcassH
      : otherLayout.carcassX + otherLayout.carcassW;
  const c0 = Math.max(span.a0, o0);
  const c1 = Math.min(span.a1, o1);
  if (c1 - c0 < 40) return null;
  return { c0, c1 };
}

function blindCornerFrontSplit(
  unit: Unit,
  units: Unit[],
): { doorMm: number; blankMm: number } | null {
  const span = frontFaceSpan(unit);
  const width = Math.max(1, Math.round(span.a1 - span.a0));
  let cover0 = span.a1;
  let cover1 = span.a0;
  let covered = false;
  for (const other of units) {
    if (other.id === unit.id || (other.unitQty ?? 0) <= 0) continue;
    const hit = neighbourCoversFront(unit, other);
    if (!hit) continue;
    cover0 = Math.min(cover0, hit.c0);
    cover1 = Math.max(cover1, hit.c1);
    covered = true;
  }
  if (!covered) return null;
  const coveredMm = Math.max(0, Math.round(cover1 - cover0));
  const openMm = Math.max(0, width - coveredMm);
  if (coveredMm < 40 || openMm < 40) return null;
  const rightEdge = cabinetSideScreenEdge(span.rot, 'right');
  const rightIsLowEnd = rightEdge === 'top' || rightEdge === 'left';
  const coveredOnRight = rightIsLowEnd
    ? cover0 <= span.a0 + 40
    : cover1 >= span.a1 - 40;
  return coveredOnRight
    ? { doorMm: coveredMm, blankMm: openMm }
    : { doorMm: openMm, blankMm: coveredMm };
}

function describeBlindCornerDoor(unit: Unit, units: Unit[], job: Job): string[] {
  if (!isBlindCornerUnit(unit)) return [];
  if (doorCount(resolveFrontLayout(unit)) !== 1) return [];
  const split = blindCornerFrontSplit(unit, units);
  const mat = frontFinishMaterial(unit, job);
  const finish = mat ? materialFinishLabel(mat) : 'the same texture as the door';
  const grain = mat?.hasGrain ? ' Grain top to bottom.' : '';
  const lines = [
    '  Blind corner front: ONE door only, on the RIGHT side of the cupboard as you face the front.',
    '  The LEFT side of the front is a closed blank panel. No door, no handle, and no drawer on that left panel.',
    `  Do not put one door across the full ${Math.round(unit.width)} mm width.`,
  ];
  if (split) {
    lines.push(
      `  Door on the right: about ${split.doorMm} mm wide. Blank panel on the left: about ${split.blankMm} mm wide.`,
    );
  }
  lines.push(`  Blank panel finish: ${finish}.${grain}`);
  return lines;
}

function describeUnitFillers(
  unit: Unit,
  job: Job,
  roomFront: ReturnType<typeof findJobMaterial>,
): string[] {
  const left = Math.max(0, Math.round(unit.installLayout?.leftFillerMm ?? 0));
  const right = Math.max(0, Math.round(unit.installLayout?.rightFillerMm ?? 0));
  if (left <= 0 && right <= 0) return ['  Fillers: none.'];
  const mat = frontFinishMaterial(unit, job) ?? roomFront;
  const finish = mat ? materialFinishLabel(mat) : 'the same texture as the doors';
  const grain = mat?.hasGrain ? ' Grain top to bottom, same as the doors.' : '';
  const height = Math.max(1, Math.round(unit.height || 0));
  const kick = kickplateMm(unit);
  const lines: string[] = [];
  const sentence = (side: 'Left' | 'Right', mm: number) =>
    `  ${side} filler ${mm} mm wide × ${height} mm high: finished strip beside the doors, same texture as the doors (${finish}). ` +
    `Not a white gap and not a white carcass strip. ` +
    `The filler is only the height of the cupboard (${height} mm). It stops at the bottom of the cupboard. ` +
    `Do not extend the filler down into the kickplate area.` +
    `${kick > 0 ? ` The ${kick} mm kickplate runs underneath the filler.` : ''}${grain}`;
  if (left > 0) lines.push(sentence('Left', left));
  if (right > 0) lines.push(sentence('Right', right));
  return lines;
}

/** Visible drawer-front height for the picture, from the laid-out opening. */
function visibleDrawerFrontHeightMm(unit: Unit, drawer: (typeof unit.drawers)[number]): number {
  if (usesCustomDrawerSizes(unit)) {
    return Math.max(1, drawerFrontHeight(drawer, unit.height, unit.drawers, true));
  }
  const gaps = resolveDrawerGaps(drawer);
  const qty = Math.max(1, drawer.qty);
  const gapToDoor = unit.doors.length > 0 ? resolveGapToDoor(drawer) : 0;
  const usable =
    drawer.openingHeight -
    gaps.top -
    gaps.bottom -
    gapToDoor -
    Math.max(0, qty - 1) * DRAWER_STACK_GAP_MM;
  return Math.max(1, Math.round(usable / qty));
}

/** Stacked drawer fronts top to bottom for prompt sizing. */
function drawerFrontStack(unit: Unit): { width: number; height: number }[] {
  const rows = activeDrawers(unit.drawers);
  const stack: { width: number; height: number }[] = [];
  for (const drawer of rows) {
    const height = visibleDrawerFrontHeightMm(unit, drawer);
    const width = Math.max(1, Math.round(drawerFrontWidth(drawer)));
    for (let q = 0; q < Math.max(1, drawer.qty); q++) {
      stack.push({ width, height });
    }
  }
  return stack;
}

function describeFrontPanelRules(units: Unit[]): string[] {
  const drawerBullets: string[] = [];
  const doorBullets: string[] = [];

  for (const unit of units) {
    const stack = drawerFrontStack(unit);
    if (stack.length > 0) {
      const heights = stack.map((s) => s.height);
      const allSame = heights.every((h) => h === heights[0]);
      const label = unit.name.trim();
      if (allSame && stack.length > 1) {
        drawerBullets.push(
          `- "${label}": draw exactly ${stack.length} drawer fronts. EACH face is ${stack[0].height} mm high — all equal. ` +
            `Not graduated (no deep bottom drawer, no shallow top-only layout).`,
        );
      } else if (stack.length === 1) {
        drawerBullets.push(`- "${label}": draw exactly 1 drawer front (${stack[0].height} mm high).`);
      } else if (!allSame) {
        drawerBullets.push(
          `- "${label}": draw exactly ${stack.length} drawers using the different heights listed under that cupboard.`,
        );
      }
    }

    const laid = resolveFrontLayout(unit);
    const leaves = doorCount(laid);
    if (leaves > 0 && !(isBlindCornerUnit(unit) && leaves === 1)) {
      const custom = usesCustomDoorSizes(unit);
      const sizes: { w: number; h: number }[] = [];
      for (const door of laid.doors) {
        const w = Math.max(1, Math.round(doorPanelWidth(door)));
        const h = Math.max(1, Math.round(doorPanelHeight(door, custom)));
        for (let i = 0; i < Math.max(1, door.qty); i++) sizes.push({ w, h });
      }
      const same =
        sizes.length > 1 &&
        sizes.every((s) => s.w === sizes[0].w && s.h === sizes[0].h);
      if (same) {
        doorBullets.push(
          `- "${unit.name.trim()}": draw exactly ${sizes.length} door leaves, SAME size (${sizes[0].w} × ${sizes[0].h} mm each), symmetric left and right.`,
        );
      }
    }
  }

  if (drawerBullets.length === 0 && doorBullets.length === 0) return [];

  const lines: string[] = [
    'DRAWERS AND DOORS — CRITICAL (read before CUPBOARDS)',
    'Use the exact counts and millimetre sizes under each cupboard. Do not draw a generic kitchen.',
    '',
    'Common image-AI mistake — do NOT do this unless the cupboard says sizes differ:',
    '- Graduated drawers (small top drawer, tall middle, deepest bottom).',
    '- Wrong drawer count (e.g. 4 drawers on one stack and 3 on another when the job lists different numbers).',
    '- Unequal door widths on a symmetrical two-door cupboard.',
    'When this section or a cupboard says SAME height or SAME size, every front in that stack must look identical.',
    '',
  ];
  if (drawerBullets.length > 0) {
    lines.push('Drawer checklist for this kitchen:');
    lines.push(...drawerBullets);
    lines.push('');
  }
  if (doorBullets.length > 0) {
    lines.push('Symmetric door checklist for this kitchen:');
    lines.push(...doorBullets);
    lines.push('');
  }
  return lines;
}

function describeUnitDrawers(unit: Unit, job: Job): string[] {
  const rows = activeDrawers(unit.drawers);
  if (rows.length === 0) return ['  Drawers: none.'];
  const unitLabel = unit.name.trim();

  const bits = rows.map((d) => {
    const handle = handleDisplayName(d.handle, job);
    const n = resolveHandleCount(d.handleCount);
    const mat = job.materials.find((m) => m.id === d.frontMaterialId);
    return (
      `${Math.max(1, d.qty)} row(s) × ${resolveFrontQty(d)} front(s)` +
      `${mat ? ` in ${mat.name} (${mat.colour})` : ''}` +
      `${mat?.hasGrain ? ', grain top to bottom' : ''}` +
      `, ${n} handle(s) per front (${handle})`
    );
  });

  const stacked = drawerFrontStack(unit);
  const total = stacked.length;
  const lines = [
    `  Drawers on "${unitLabel}": ${total} drawer front(s) in total. ${bits.join('; ')}.`,
  ];
  stacked.forEach((row, index) => {
    const n = index + 1;
    lines.push(
      `  Drawer ${n} from the top on "${unitLabel}": ${row.width} mm wide × ${row.height} mm high.`,
    );
  });

  const heights = stacked.map((row) => row.height);
  const allSame = heights.every((h) => h === heights[0]);
  if (stacked.length > 1 && allSame) {
    lines.push(
      `  DRAWER RULE for "${unitLabel}": All ${total} drawer fronts are the SAME height (${heights[0]} mm each).`,
    );
    lines.push(
      `  Draw exactly ${total} drawers on this cupboard only — not ${total - 1}, not ${total + 1}.`,
    );
    lines.push(
      `  Each drawer face must be the same thickness: equal horizontal bands with only a narrow gap between them.`,
    );
    lines.push(
      `  WRONG for "${unitLabel}": graduated drawers, deep bottom drawer, shallow top drawer, or any face taller/shorter than ${heights[0]} mm.`,
    );
    lines.push(
      `  RIGHT for "${unitLabel}": ${total} equal-height drawer fronts matching the sizes listed above.`,
    );
  } else if (stacked.length === 1) {
    lines.push(
      `  Draw exactly 1 drawer on "${unitLabel}". Do not add extra drawer fronts on this cupboard.`,
    );
  } else {
    lines.push(
      `  Drawer heights on "${unitLabel}" are NOT all the same. Use each height listed above. Draw exactly ${total} drawers.`,
    );
  }
  return lines;
}

function describeUnitDoors(unit: Unit, job: Job): string[] {
  const laid = resolveFrontLayout(unit);
  const customSizes = usesCustomDoorSizes(unit);
  const rows = laid.doors;
  const totalLeaves = doorCount(laid);
  if (totalLeaves === 0) return ['  Doors: none.'];

  const blindCornerSingle =
    isBlindCornerUnit(unit) && totalLeaves === 1;

  const bits = rows.map((d) => {
    const handle = handleDisplayName(d.handle, job);
    const n = resolveHandleCount(d.handleCount);
    const mat = job.materials.find((m) => m.id === d.materialId);
    return (
      `${d.qty} door ${d.qty === 1 ? 'leaf' : 'leaves'}` +
      `${mat ? ` in ${mat.name} (${mat.colour})` : ''}` +
      `${mat?.hasGrain ? ', grain top to bottom' : ''}` +
      `, ${n} handle(s) per leaf (${handle})`
    );
  });

  const leaves: { width: number; height: number; label: string }[] = [];
  for (const door of rows) {
    const width = Math.max(1, Math.round(doorPanelWidth(door)));
    const height = Math.max(1, Math.round(doorPanelHeight(door, customSizes)));
    const qty = Math.max(1, door.qty);
    for (let i = 0; i < qty; i++) {
      let label: string;
      if (qty === 1) label = 'leaf';
      else if (qty === 2) label = i === 0 ? 'left leaf' : 'right leaf';
      else label = `leaf ${i + 1} from the left`;
      leaves.push({ width, height, label });
    }
  }

  const lines = [`  Doors: ${totalLeaves} door ${totalLeaves === 1 ? 'leaf' : 'leaves'} in total. ${bits.join('; ')}.`];

  if (blindCornerSingle) {
    if (leaves.length === 1) {
      const leaf = leaves[0];
      lines.push(
        `  Door ${leaf.label}: ${leaf.width} mm wide × ${leaf.height} mm high. ` +
          `This blind corner is not two equal doors — follow the blind corner front notes for the door vs blank panel.`,
      );
    }
    return lines;
  }

  for (const leaf of leaves) {
    lines.push(`  Door ${leaf.label}: ${leaf.width} mm wide × ${leaf.height} mm high.`);
  }

  const widths = leaves.map((leaf) => leaf.width);
  const heights = leaves.map((leaf) => leaf.height);
  const allSameSize =
    leaves.length > 1 &&
    widths.every((w) => w === widths[0]) &&
    heights.every((h) => h === heights[0]);

  const unitLabel = unit.name.trim();
  if (allSameSize) {
    lines.push(
      `  DOOR RULE for "${unitLabel}": All ${totalLeaves} door leaves are the SAME size (${widths[0]} mm wide × ${heights[0]} mm high).`,
    );
    lines.push(
      `  The front of "${unitLabel}" must be SYMMETRIC: equal-width doors side by side as you face the front.`,
    );
    lines.push(
      `  Draw exactly ${totalLeaves} door leaves on "${unitLabel}". ` +
        `WRONG: one wide and one narrow door. RIGHT: two matching leaves.`,
    );
  } else if (leaves.length === 1) {
    lines.push(`  Draw exactly 1 door leaf at the size above. Do not add extra doors or split into uneven panels.`);
  } else {
    lines.push(
      `  Door leaves are NOT all the same size. Use each width and height listed above. ` +
        `Draw exactly ${totalLeaves} door leaves. Do not invent different sizes.`,
    );
  }
  return lines;
}

export type KitchenAiPromptView = 'front' | 'right45' | 'left45';

export const KITCHEN_AI_PROMPT_VIEWS: {
  id: KitchenAiPromptView;
  buttonLabel: string;
  fileSuffix: string;
  angleLabel: string;
}[] = [
  {
    id: 'front',
    buttonLabel: 'Front view',
    fileSuffix: 'front',
    angleLabel:
      'FRONTAL VIEW. Stand in the open part of the room, square-on to the cupboard fronts. ' +
      'The camera looks straight at the doors. Do not yaw left or right.',
  },
  {
    id: 'right45',
    buttonLabel: '45° from the right',
    fileSuffix: '45-right',
    angleLabel:
      '45° VIEW FROM THE RIGHT. Left and right are as you face the cupboard fronts. ' +
      'Stand in the open part of the room, 45 degrees to the RIGHT of a square-on frontal view, still looking at the kitchen. ' +
      'The right-hand side of the run is closer to the camera; the left-hand side recedes. ' +
      'Do not use a square-on frontal view. Do not use a 90° side elevation.',
  },
  {
    id: 'left45',
    buttonLabel: '45° from the left',
    fileSuffix: '45-left',
    angleLabel:
      '45° VIEW FROM THE LEFT. Left and right are as you face the cupboard fronts. ' +
      'Stand in the open part of the room, 45 degrees to the LEFT of a square-on frontal view, still looking at the kitchen. ' +
      'The left-hand side of the run is closer to the camera; the right-hand side recedes. ' +
      'Do not use a square-on frontal view. Do not use a 90° side elevation.',
  },
];

export function kitchenAiPromptView(id: KitchenAiPromptView) {
  return KITCHEN_AI_PROMPT_VIEWS.find((view) => view.id === id) ?? KITCHEN_AI_PROMPT_VIEWS[0];
}

function describeKitchenAiCameraView(angleLabel: string): string[] {
  const label = angleLabel.replace(/\.$/, '');
  const lines = [
    'CAMERA VIEW',
    `Camera: ${label}.`,
    'Use this camera view only. Do not switch to a different angle.',
    'Left and right are as you face the cupboard fronts.',
  ];

  if (/45° VIEW FROM THE RIGHT/i.test(label) || /45° VIEW FROM THE LEFT/i.test(label)) {
    const fromRight = /45° VIEW FROM THE RIGHT/i.test(label);
    const near = fromRight ? 'RIGHT' : 'LEFT';
    const far = fromRight ? 'LEFT' : 'RIGHT';
    lines.push(
      '',
      `This is a true 45 degree photograph from the ${near}, not a frontal picture.`,
      'Image AIs often cheat and make a closer frontal crop. That is WRONG.',
      '',
      'Camera position:',
      '- Eye height about 1.5 m. Keep vertical door edges vertical. Do not tilt or roll the camera.',
      `- Start square-on to the fronts, then move the camera 45 degrees to the ${near}.`,
      '- Aim at the middle of the fitted run.',
      '- Stand FAR ENOUGH BACK that every listed cupboard, worktop, filler, and kickplate stays in frame with a small margin.',
      '- Do NOT move closer to fill the frame. A tight close-up is WRONG.',
      '- Do NOT use a 10–20 degree nudge. The yaw must be a clear 45 degrees.',
      '- Do NOT use a 90 degree side elevation.',
      '',
      'What the 45° picture must show:',
      `- The ${near}-hand end of the run is closer to the camera. The ${far}-hand end recedes.`,
      '- Door and drawer faces are foreshortened. They must not look like flat rectangles parallel to the picture edges.',
      '- The worktop front edge runs diagonally across the picture, not straight left-to-right.',
      `- You can see the ${near}-hand end of the run: the side of the end cupboard, the worktop thickness, and any kickplate return on that end.`,
      `- The ${far}-hand end is smaller and further away.`,
      '- Perspective must be obvious at a glance. If the picture could pass as the front view, it is WRONG.',
      '',
      'WRONG for this 45° view:',
      '- Square-on frontal elevation.',
      '- Frontal photo cropped tighter or shifted only a few degrees.',
      '- Close camera that fills the frame and hides the run ends.',
      '- Door faces still parallel to the top and bottom of the picture.',
      '- Only fronts visible, with no cabinet sides or worktop depth.',
      '',
      'RIGHT for this 45° view:',
      `- Whole kitchen readable, camera clearly 45 degrees from the ${near}, perspective and run-end sides visible.`,
    );
    return lines;
  }

  lines.push(
    '',
    'This is a square-on frontal photograph.',
    '- Stand in the open part of the room, facing the cupboard fronts straight on.',
    '- Door faces are parallel to the picture. The worktop front edge runs left-to-right.',
    '- Do not yaw left or right. Do not use a 45° or side view.',
    '- Keep the whole fitted run in frame.',
  );
  return lines;
}

export function buildKitchenAiPrompt(opts: {
  units: Unit[];
  tops: InstallCountertop[];
  walls: InstallWall[];
  job: Job;
  roomName: string;
  angleLabel: string;
}): string {
  const units = opts.units.filter((u) => (u.unitQty ?? 0) > 0);
  const catalog = normalizeCountertopCatalog(opts.job.countertopCatalog);
  const hasKickplates = units.some((unit) => kickplateMm(unit) > 0);
  const roomFrontFinish = roomFrontFinishMaterial(units, opts.job);
  const lines: string[] = [
    'ASK FIRST, THEN GENERATE',
    'Do not generate the kitchen picture yet.',
    '',
    ...describeTextureUploads(units, opts.tops, opts.job),
    '',
    ...describeKickplateColourAsk(units, opts.job),
    '',
    'Create one ultra-realistic interior photograph of this fitted kitchen (see IMAGE STYLE — ULTRA-REALISTIC PHOTOGRAPH).',
    'Accurate joinery and true millimetre proportions are mandatory; realism of light, materials, and camera must match.',
    `Room: ${opts.roomName}.`,
    ...describeKitchenAiCameraView(opts.angleLabel),
    'Do not invent extra cabinets, islands, appliances, windows, or walls that are not listed.',
    'Show every listed door, drawer front, handle, kickplate, filler, and worktop.',
    'Use the uploaded board and tops photos as the finishes. Keep grain direction as listed under TEXTURE UPLOADS.',
    'Use the kickplate colour the user answered. Do not invent a kickplate colour.',
    'WALL RULE: generate a room wall ONLY on a line listed under WALLS. If a side is OPEN, leave that side open. Do not close the room with extra walls.',
    '',
    ...describePhotorealismRules(),
    ...describeFrontPanelRules(units),
    'CUPBOARDS',
  ];

  for (const unit of units) {
    const laid = resolveFrontLayout(unit);
    const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
    const front = frontSideForRotation(rot);
    const kick = kickplateMm(unit);
    const wall = isWallUnit(unit) || installPlanLayer(unit) === 'wall';
    const carcass = opts.job.materials.find((m) => m.id === carcassMaterialId(unit, opts.job));
    const kickType = unit.plinth?.kickplateType ?? 'none';
    const mount = unit.carcass?.mountType ? MOUNT_TYPE_LABELS[unit.carcass.mountType] : unit.type;
    const coveredTop = opts.tops.find((t) => t.unitIds.includes(unit.id));
    lines.push(
      `- ${unit.installLayout?.installOrder ?? '?'}. ${unit.name} (${mount}): ` +
        `${unit.width} mm wide × ${unit.height} mm high × ${unit.depth} mm deep` +
        `${(unit.unitQty ?? 1) > 1 ? ` × qty ${unit.unitQty}` : ''}.`,
    );
    lines.push(
      `  Position on plan: x ${Math.round(unit.installLayout?.xMm ?? 0)} mm, y ${Math.round(unit.installLayout?.yMm ?? 0)} mm, ` +
        `rotation ${rot}°, front faces ${front}.`,
    );
    lines.push(...describeUnitFillers(unit, opts.job, roomFrontFinish));
    if (wall) {
      lines.push(`  Wall unit: bottom sits ${WALL_UNIT_BOTTOM_MM} mm above the floor.`);
    }
    lines.push(
      `  Carcass finish: ${carcass ? `${carcass.name} (${carcass.colour})` : 'as specified'}.` +
        `${carcass?.hasGrain ? ' Grain on visible sides: top to bottom.' : ''}` +
        ` Shelves inside: ${unit.carcass?.shelfQty ?? 0}.`,
    );
    lines.push(...describeUnitDoors(unit, opts.job));
    lines.push(...describeBlindCornerDoor(unit, units, opts.job));
    lines.push(...describeUnitDrawers(laid, opts.job));
    if (coveredTop) {
      lines.push(`  Worktop on this cupboard: yes. ${topDepthVsCupboard(coveredTop, unit)}`);
    } else {
      lines.push('  Worktop on this cupboard: no.');
    }
    if (kick > 0) {
      const kickMat =
        kickType === 'wood' ? findJobMaterial(opts.job, unit.plinth?.kickplateMaterialId) : undefined;
      const kickGrain = kickMat?.hasGrain ? ' Grain top to bottom on the kick face.' : '';
      lines.push(
        `  Kickplate: ${KICKPLATE_TYPE_LABELS[kickType] ?? kickType}, ${kick} mm high. ` +
          `${kickplateSideSentence(unit)}` +
          `${kickMat ? ` Board: ${materialFinishLabel(kickMat)}.` : ''}` +
          ` Colour: as answered by the user. Do not invent a colour.${kickGrain}`,
      );
    } else {
      lines.push('  Kickplate: none.');
    }
  }

  lines.push('', 'WORKTOPS');
  if (opts.tops.length === 0) {
    lines.push('- No worktops placed on the install plan.');
  }
  for (const top of opts.tops) {
    const found = findCountertopProductInCatalog(catalog, top.productId);
    const covered = top.unitIds
      .map((id) => units.find((u) => u.id === id))
      .filter((u): u is Unit => Boolean(u));
    const names = covered.map((u) => u.name).join(', ');
    lines.push(
      `- ${found ? `${found.kind} ${found.product.typeLabel}` : 'Worktop'}: ` +
        `${top.lengthMm} mm long along the run × ${top.depthMm} mm deep from front to back. Covers: ${names || '—'}.`,
    );
    lines.push(`  Texture: use the uploaded tops photo for this finish. ${topTextureGrainSentence(found?.kind)}`);
    lines.push(
      `  DEPTH only: top depth ${top.depthMm} mm is the stock width, measured front to back. ` +
        `Front overhang ${top.frontOverhangMm} mm past the door face. ` +
        `Back overhang ${top.backOverhangMm} mm past the carcass back. ` +
        `Do not use the left or right overhang as extra depth.`,
    );
    lines.push(...describeTopEndOverhangs(top, covered));
    for (const unit of covered) {
      lines.push(`  ${topDepthVsCupboard(top, unit)}`);
    }
  }

  lines.push('', 'WALLS');
  lines.push(...describeKitchenWalls(units, opts.walls));

  lines.push('', ...describePrintOutput());

  lines.push(
    '',
    'OUTPUT',
    'First ask the user to upload the board texture and tops texture photos listed above, then wait.',
    hasKickplates
      ? 'Also ask what colour the kickplate must be, then wait.'
      : 'No kickplates on this plan, so do not ask for a kickplate colour.',
    'After those answers and photos are in, make a single ultra-realistic interior photograph of this kitchen from the stated camera angle.',
    'Obey CAMERA VIEW exactly: frontal, 45° from the right, or 45° from the left, as written above.',
    'If CAMERA VIEW is 45°, the picture must show clear 45° perspective. A closer frontal-looking crop is WRONG.',
    'If CAMERA VIEW is 45°, stand far enough back to keep the whole run in frame. Do not zoom in.',
    'Follow IMAGE STYLE — ULTRA-REALISTIC PHOTOGRAPH: real-camera look, natural light, faithful textures, no CGI tells.',
    'One image only — no collage, diagram overlay, or caption text.',
    'Use the uploaded photos as the board and worktop finishes. Keep grain direction as listed.',
    'Use the kickplate colour the user answered.',
    'Put each kickplate only on the sides listed for that cupboard. Left and right are as you face that cupboard\'s doors.',
    'Show door and drawer gaps, handles, kickplates, fillers, and worktops.',
    'DRAWERS: Obey the DRAWERS AND DOORS — CRITICAL section and every DRAWER RULE under each cupboard name.',
    'If a cupboard lists equal drawer heights, every drawer front on THAT cupboard is the same thickness. Never use graduated drawer styling unless that cupboard says heights differ.',
    'Do not swap drawer counts between cupboards (e.g. do not put 4 drawers on a 3-drawer unit).',
    'DOORS: Obey every DOOR RULE. Equal-sized leaves must look symmetric. Do not draw mismatched door widths unless sizes are listed as different.',
    'Fillers must use the same texture as the doors. Do not draw fillers as white lines.',
    'Fillers are only as high as the cupboard. They must not extend into the kickplate area.',
    'A blind corner with one door has that door on the right side only. The left side is a closed blank panel.',
    'Keep proportions true to the millimetre sizes above.',
    'Worktop depth is front to back versus cupboard depth. Left and right overhangs are only extra length past the end cupboards.',
    'Draw room walls only on the listed wall lines. Leave every OPEN side open.',
    'Make the picture good enough to print on a landscape A4 page at 300 dpi (3508 × 2480 pixels) if you can.',
  );
  return lines.join('\n');
}

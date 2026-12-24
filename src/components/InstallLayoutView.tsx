import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { InstallCountertop, InstallRoom, InstallWall, Job, Unit } from '../types';
import { UNIT_TYPE_LABELS } from '../lib/constants';
import {
  DEFAULT_WALL_THICKNESS_MM,
  MIN_WALL_LENGTH_MM,
  boundsOfLayout,
  cabinetSideScreenEdge,
  createInstallRoom,
  defaultInstallLayout,
  installPlanLayer,
  type InstallPlanLayer,
  setWallAngle,
  setWallLength,
  frontSideForRotation,
  layoutRectFromUnit,
  nextInstallRoomName,
  normalizeInstallRooms,
  normalizeRotationDeg,
  planFootprintMm,
  seedMissingInstallLayouts,
  snapLayoutPosition,
  snapMovedWall,
  snapPlanPoint,
  snapWallEndToSquare,
  translateWall,
  wallAngleDeg,
  wallCenter,
  wallLengthMm,
} from '../lib/installLayoutGeometry';
import { unitAccentColor } from '../lib/unitAccentColor';
import {
  countertopStockWidthMm,
  findCountertopProductInCatalog,
  normalizeCountertopCatalog,
  resolveLayoutCountertopProductId,
} from '../lib/countertopCatalog';
import {
  coveredUnitIds,
  createTopsFromUnits,
  findUMiddleFillCandidates,
  layoutRectFromCountertop,
  leftoverVsStock,
  normalizeInstallCountertops,
  pieceSizeFromUnits,
  wallCapOverhangs,
  poseCountertopFromUFill,
  poseCountertopOnUnits,
  resolveOverhangWithWall,
  SIDE_OVERHANG_MAX_MM,
  SIDE_OVERHANG_MIN_MM,
  rotateCountertop90,
  snapCountertopLayoutPosition,
  topSnapThresholdMm,
  TOP_SNAP_RELEASE_EXTRA_MM,
  splitLengthToStock,
  suggestedJoinOverhangMm,
  topsInRoom,
  unitCanTakeCountertop,
} from '../lib/countertopLayout';
import { NumberInput } from './NumberInput';
import { UnitCutListSheet } from './UnitCutListSheet';
import { KitchenElevationView } from './KitchenElevationView';

type PlanView = InstallPlanLayer | 'tops';

const UNIT_CUTLIST_LONG_PRESS_MS = 500;
const UNIT_CUTLIST_MOVE_CANCEL_PX = 12;

const BASE_PX_PER_MM = 0.26;
const MIN_PLAN_ZOOM = 0.35;
const MAX_PLAN_ZOOM = 2.75;
const COMPACT_PLAN_MQ = '(max-width: 900px)';

function clampPlanZoom(value: number): number {
  return Math.min(MAX_PLAN_ZOOM, Math.max(MIN_PLAN_ZOOM, value));
}

function pointerDistance(points: Map<number, { x: number; y: number }>): number {
  const pts = [...points.values()];
  if (pts.length < 2) return 0;
  return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

function pointerMidpoint(points: Map<number, { x: number; y: number }>): { x: number; y: number } {
  const pts = [...points.values()];
  if (pts.length < 2) return pts[0] ?? { x: 0, y: 0 };
  return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
}

interface Props {
  job: Job;
  onChange: (job: Job) => void;
  readOnly?: boolean;
}

function sortByInstallOrder(units: Unit[]): Unit[] {
  return [...units].sort((a, b) => {
    const ao = a.installLayout?.installOrder ?? 999;
    const bo = b.installLayout?.installOrder ?? 999;
    if (ao !== bo) return ao - bo;
    return a.name.localeCompare(b.name);
  });
}

export function InstallLayoutView({ job, onChange, readOnly = false }: Props) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [selectedTopId, setSelectedTopId] = useState<string | null>(null);
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [planLayer, setPlanLayer] = useState<PlanView>('floor');
  const [draftLeftOh, setDraftLeftOh] = useState(0);
  const [draftRightOh, setDraftRightOh] = useState(0);
  const [draftFrontOh, setDraftFrontOh] = useState(0);
  const [draftProductId, setDraftProductId] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [wallMode, setWallMode] = useState(false);
  const [wallDraft, setWallDraft] = useState<{ x1Mm: number; y1Mm: number; x2Mm: number; y2Mm: number } | null>(null);
  const wallDraftRef = useRef<{ x1Mm: number; y1Mm: number; x2Mm: number; y2Mm: number } | null>(null);
  const wallRotateRef = useRef<{ wallId: string; cx: number; cy: number } | null>(null);
  const wallDragRef = useRef<{
    wallId: string;
    startClientX: number;
    startClientY: number;
    startWall: InstallWall;
  } | null>(null);
  const [drag, setDrag] = useState<{
    unitId: string;
    startClientX: number;
    startClientY: number;
    startXmm: number;
    startYmm: number;
  } | null>(null);
  const [topDrag, setTopDrag] = useState<{
    topId: string;
    startClientX: number;
    startClientY: number;
    startXmm: number;
    startYmm: number;
    touch: boolean;
  } | null>(null);
  const topSnapLockRef = useRef<{ xMm: number; yMm: number } | null>(null);
  const [cutListUnitId, setCutListUnitId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [compactUi, setCompactUi] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(COMPACT_PLAN_MQ).matches,
  );
  const zoomRef = useRef(1);
  const userZoomedRef = useRef(false);
  const compactRef = useRef(compactUi);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);
  const movedRef = useRef(false);
  const longPressRef = useRef<{
    pointerId: number;
    unitId: string;
    startClientX: number;
    startClientY: number;
    startXmm: number;
    startYmm: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const suppressUnitDragRef = useRef(false);
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);
  compactRef.current = compactUi;
  zoomRef.current = zoom;

  const rooms = useMemo(() => normalizeInstallRooms(job), [job]);
  const activeRoomId = rooms.some((room) => room.id === selectedRoomId)
    ? selectedRoomId!
    : rooms[0]?.id ?? '';
  const currentRoom = rooms.find((room) => room.id === activeRoomId) ?? rooms[0];
  const units = useMemo(
    () => seedMissingInstallLayouts(job.units, rooms[0]?.id),
    [job.units, rooms],
  );
  const walls = currentRoom?.walls ?? [];
  const topsMode = planLayer === 'tops';
  const unitLayer: InstallPlanLayer = topsMode ? 'floor' : planLayer;
  const visibleUnits = useMemo(
    () =>
      units.filter((unit) => {
        if (installPlanLayer(unit) !== unitLayer) return false;
        const unitRoom = unit.installLayout?.roomId ?? rooms[0]?.id;
        return unitRoom === activeRoomId;
      }),
    [units, unitLayer, rooms, activeRoomId],
  );
  const countertopCatalog = useMemo(
    () => normalizeCountertopCatalog(job.countertopCatalog),
    [job.countertopCatalog],
  );
  const catalogProducts = useMemo(
    () => [
      ...countertopCatalog.granite.map((p) => ({ ...p, kind: 'granite' as const })),
      ...countertopCatalog.wooden.map((p) => ({ ...p, kind: 'wooden' as const })),
    ],
    [countertopCatalog],
  );
  const installTops = useMemo(
    () => normalizeInstallCountertops(job.installCountertops, units),
    [job.installCountertops, units],
  );
  const roomTops = useMemo(
    () => topsInRoom(installTops, activeRoomId, units),
    [installTops, activeRoomId, units],
  );
  const uMiddleFills = useMemo(
    () => (topsMode ? findUMiddleFillCandidates(visibleUnits, roomTops) : []),
    [topsMode, visibleUnits, roomTops],
  );
  const selectedFloorForTops = useMemo(
    () => visibleUnits.filter((u) => selectedUnitIds.includes(u.id) && unitCanTakeCountertop(u)),
    [visibleUnits, selectedUnitIds],
  );
  const draftWallCaps = useMemo(
    () => wallCapOverhangs(selectedFloorForTops, walls),
    [selectedFloorForTops, walls],
  );
  const unitIdsCoveredByTops = useMemo(() => coveredUnitIds(roomTops), [roomTops]);

  const rects = useMemo(() => visibleUnits.map((u) => layoutRectFromUnit(u)), [visibleUnits]);
  const topRects = useMemo(() => roomTops.map((top) => layoutRectFromCountertop(top)), [roomTops]);
  const bounds = useMemo(
    () => boundsOfLayout(topsMode ? [...rects, ...topRects] : rects, walls, 160),
    [rects, topRects, walls, topsMode],
  );
  const pxPerMm = BASE_PX_PER_MM * zoom;

  useEffect(() => {
    const mq = window.matchMedia(COMPACT_PLAN_MQ);
    const sync = () => setCompactUi(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const fitPlanZoom = useCallback(() => {
    const wrap = canvasRef.current;
    if (!wrap) return 1;
    const pad = compactRef.current ? 16 : 32;
    const availW = Math.max(80, wrap.clientWidth - pad);
    const availH = Math.max(80, wrap.clientHeight - pad);
    const baseW = Math.max(1, bounds.width * BASE_PX_PER_MM);
    const baseH = Math.max(1, bounds.height * BASE_PX_PER_MM);
    const fit = Math.min(availW / baseW, availH / baseH);
    return clampPlanZoom(Math.min(fit, compactRef.current ? 1.2 : 1));
  }, [bounds.width, bounds.height]);

  const applyZoomAroundPoint = (nextZoom: number, clientX: number, clientY: number) => {
    const wrap = canvasRef.current;
    const clamped = clampPlanZoom(nextZoom);
    if (!wrap) {
      zoomRef.current = clamped;
      setZoom(clamped);
      return;
    }
    const box = wrap.getBoundingClientRect();
    const scale = clamped / zoomRef.current;
    const contentX = wrap.scrollLeft + (clientX - box.left);
    const contentY = wrap.scrollTop + (clientY - box.top);
    pendingScrollRef.current = {
      left: contentX * scale - (clientX - box.left),
      top: contentY * scale - (clientY - box.top),
    };
    zoomRef.current = clamped;
    setZoom(clamped);
  };

  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending || !canvasRef.current) return;
    pendingScrollRef.current = null;
    canvasRef.current.scrollLeft = pending.left;
    canvasRef.current.scrollTop = pending.top;
  }, [zoom]);

  useLayoutEffect(() => {
    userZoomedRef.current = false;
    const next = fitPlanZoom();
    zoomRef.current = next;
    setZoom(next);
  }, [activeRoomId, planLayer]);

  useLayoutEffect(() => {
    if (userZoomedRef.current) return;
    const next = fitPlanZoom();
    if (Math.abs(next - zoomRef.current) < 0.01) return;
    zoomRef.current = next;
    setZoom(next);
  }, [fitPlanZoom, visibleUnits.length, walls.length, roomTops.length, compactUi]);

  useEffect(() => {
    const wrap = canvasRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (userZoomedRef.current) return;
      const next = fitPlanZoom();
      if (Math.abs(next - zoomRef.current) < 0.01) return;
      zoomRef.current = next;
      setZoom(next);
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [fitPlanZoom]);

  useEffect(() => {
    if (!selectedId || !canvasRef.current) return;
    const el = canvasRef.current.querySelector('.install-layout-unit.selected');
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [selectedId]);

  useEffect(() => {
    if (draftProductId && catalogProducts.some((p) => p.id === draftProductId)) return;
    const next = resolveLayoutCountertopProductId(countertopCatalog);
    if (next) setDraftProductId(next);
  }, [catalogProducts, countertopCatalog, draftProductId]);

  const updateLayout = useCallback(
    (unitId: string, layoutPatch: Partial<NonNullable<Unit['installLayout']>>) => {
      onChange({
        ...job,
        units: job.units.map((u) => {
          if (u.id !== unitId) return u;
          const base = u.installLayout ?? defaultInstallLayout(1);
          return { ...u, installLayout: { ...base, ...layoutPatch } };
        }),
      });
    },
    [job, onChange],
  );

  const rotateUnit = useCallback(
    (unitId: string) => {
      if (readOnly) return;
      const unit = units.find((u) => u.id === unitId);
      if (!unit) return;
      const pose = unit.installLayout ?? defaultInstallLayout(1);
      const oldRot = normalizeRotationDeg(pose.rotationDeg);
      const newRot = normalizeRotationDeg(pose.rotationDeg + 90);
      const qty = Math.max(0, unit.unitQty ?? 0);
      const footprintQty = qty > 0 ? qty : 1;
      const oldF = planFootprintMm(unit.width, unit.depth, footprintQty, oldRot);
      const newF = planFootprintMm(unit.width, unit.depth, footprintQty, newRot);
      const cx = pose.xMm + oldF.w / 2;
      const cy = pose.yMm + oldF.h / 2;
      const nextPose = {
        ...pose,
        rotationDeg: newRot,
        xMm: cx - newF.w / 2,
        yMm: cy - newF.h / 2,
      };
      const nextRect = layoutRectFromUnit({ ...unit, installLayout: nextPose });
      const snapped = snapLayoutPosition(
        nextRect,
        rects.filter((r) => r.unitId !== unit.id),
        walls,
      );
      updateLayout(unit.id, {
        rotationDeg: newRot,
        xMm: nextPose.xMm + (snapped.x - nextRect.x),
        yMm: nextPose.yMm + (snapped.y - nextRect.y),
      });
    },
    [readOnly, units, rects, walls, updateLayout],
  );

  const clientToMm = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current?.querySelector('.install-layout-canvas');
    if (!canvas) return { xMm: 0, yMm: 0 };
    const box = canvas.getBoundingClientRect();
    return {
      xMm: bounds.minX + (clientX - box.left) / (BASE_PX_PER_MM * zoomRef.current),
      yMm: bounds.minY + (clientY - box.top) / (BASE_PX_PER_MM * zoomRef.current),
    };
  };

  const setRooms = (next: InstallRoom[]) => {
    onChange({ ...job, installRooms: next, installWalls: [] });
  };

  const setTops = (next: InstallCountertop[]) => {
    onChange({ ...job, installCountertops: next });
  };

  const stockWidthOf = (productId: string) =>
    countertopStockWidthMm(findCountertopProductInCatalog(countertopCatalog, productId)?.product);

  const patchTop = (topId: string, patch: Partial<InstallCountertop>, recomputePose = false) => {
    if (readOnly) return;
    setTops(
      installTops.map((top) => {
        if (top.id !== topId) return top;
        const merged = { ...top, ...patch };
        return recomputePose
          ? poseCountertopOnUnits(merged, units, stockWidthOf(merged.productId), installTops)
          : merged;
      }),
    );
  };

  const rotateTop = useCallback(
    (topId: string) => {
      if (readOnly) return;
      const top = roomTops.find((item) => item.id === topId);
      if (!top) return;
      const rotated = rotateCountertop90(top);
      const mmPerPx = BASE_PX_PER_MM * zoomRef.current;
      const snapped = snapCountertopLayoutPosition(
        rotated,
        roomTops.filter((item) => item.id !== topId),
        walls,
        rects,
        topSnapThresholdMm(mmPerPx, compactRef.current),
      );
      patchTop(topId, {
        rotationDeg: rotated.rotationDeg,
        xMm: snapped.xMm,
        yMm: snapped.yMm,
      });
    },
    [readOnly, roomTops, walls, installTops, units],
  );

  const addTopsFromSelection = (replaceTopId?: string | null) => {
    if (readOnly) return;
    const selected = visibleUnits.filter((u) => selectedUnitIds.includes(u.id) && unitCanTakeCountertop(u));
    if (selected.length === 0) return;
    const productId = draftProductId || resolveLayoutCountertopProductId(countertopCatalog) || '';
    const wallCaps = wallCapOverhangs(selected, walls);
    const created = createTopsFromUnits(
      selected,
      productId,
      resolveOverhangWithWall(draftLeftOh, wallCaps.leftOverhangMm),
      resolveOverhangWithWall(draftRightOh, wallCaps.rightOverhangMm),
      draftFrontOh,
      stockWidthOf(productId),
      { allUnits: visibleUnits, existingTops: replaceTopId ? installTops.filter((t) => t.id !== replaceTopId) : installTops },
    );
    if (created.length === 0) return;
    if (replaceTopId) {
      const first = created[0];
      setTops([
        ...installTops.filter((top) => top.id !== replaceTopId),
        { ...first, id: replaceTopId, productId: productId || first.productId },
        ...created.slice(1),
      ]);
      setSelectedTopId(replaceTopId);
    } else {
      setTops([...installTops, ...created]);
      setSelectedTopId(created[0].id);
    }
    setSelectedUnitIds([]);
  };

  const fillMiddleTops = () => {
    if (readOnly || uMiddleFills.length === 0) return;
    const productId = draftProductId || resolveLayoutCountertopProductId(countertopCatalog) || '';
    if (!productId && catalogProducts.length === 0) return;
    const join = suggestedJoinOverhangMm(draftLeftOh, draftRightOh);
    const created = uMiddleFills.map((fill) =>
      poseCountertopFromUFill(
        {
          id: crypto.randomUUID(),
          productId,
          leftOverhangMm: join.leftOverhangMm,
          rightOverhangMm: join.rightOverhangMm,
          frontOverhangMm: draftFrontOh,
          roomId: fill.middleUnits[0]?.installLayout?.roomId,
        },
        fill,
        stockWidthOf(productId),
      ),
    );
    if (created.length === 0) return;
    setDraftLeftOh(join.leftOverhangMm);
    setDraftRightOh(join.rightOverhangMm);
    setTops([...installTops, ...created]);
    setSelectedTopId(created[0].id);
    setSelectedUnitIds(created[0].unitIds);
  };

  const setWalls = (next: InstallWall[]) => {
    setRooms(rooms.map((room) => (room.id === activeRoomId ? { ...room, walls: next } : room)));
  };

  const addRoom = () => {
    if (readOnly) return;
    const room = createInstallRoom(nextInstallRoomName(rooms));
    setRooms([...rooms, room]);
    setSelectedRoomId(room.id);
    setSelectedId(null);
    setSelectedWallId(null);
  };

  const renameRoom = (name: string) => {
    if (readOnly || !currentRoom) return;
    const trimmed = name.trim() || currentRoom.name;
    setRooms(rooms.map((room) => (room.id === currentRoom.id ? { ...room, name: trimmed } : room)));
  };

  const removeRoom = () => {
    if (readOnly || rooms.length < 2 || !currentRoom) return;
    if (!confirm(`Remove ${currentRoom.name}? Cupboards in this room move to another room. Walls in this room are deleted.`)) return;
    const remaining = rooms.filter((room) => room.id !== currentRoom.id);
    const fallbackId = remaining[0]?.id;
    onChange({
      ...job,
      installRooms: remaining,
      installWalls: [],
      units: job.units.map((unit) => {
        if (unit.installLayout?.roomId !== currentRoom.id) return unit;
        const base = unit.installLayout ?? defaultInstallLayout(1, fallbackId);
        return { ...unit, installLayout: { ...base, roomId: fallbackId } };
      }),
      installCountertops: installTops.map((top) =>
        top.roomId === currentRoom.id ? { ...top, roomId: fallbackId } : top,
      ),
    });
    setSelectedRoomId(fallbackId ?? null);
    setSelectedId(null);
    setSelectedWallId(null);
    setSelectedTopId(null);
  };

  const assignUnitToRoom = (unitId: string, nextRoomId: string) => {
    if (readOnly) return;
    updateLayout(unitId, { roomId: nextRoomId });
    if (nextRoomId !== activeRoomId) setSelectedId(null);
  };

  const patchWall = (wallId: string, next: InstallWall) => {
    setWalls(walls.map((wall) => (wall.id === wallId ? next : wall)));
  };

  const cancelUnitLongPress = () => {
    if (!longPressRef.current) return;
    clearTimeout(longPressRef.current.timer);
    longPressRef.current = null;
  };

  useEffect(() => () => {
    if (longPressRef.current) {
      clearTimeout(longPressRef.current.timer);
      longPressRef.current = null;
    }
  }, []);

  const openUnitCutList = (unitId: string) => {
    cancelUnitLongPress();
    suppressUnitDragRef.current = true;
    setDrag(null);
    setSelectedId(unitId);
    setSelectedWallId(null);
    setCutListUnitId(unitId);
  };

  const clearTransientPointers = () => {
    cancelUnitLongPress();
    setDrag(null);
    setTopDrag(null);
    topSnapLockRef.current = null;
    panRef.current = null;
    wallDragRef.current = null;
    wallRotateRef.current = null;
    if (wallDraftRef.current) {
      wallDraftRef.current = null;
      setWallDraft(null);
    }
  };

  const onPointerDownCapture = (e: React.PointerEvent) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size !== 2) return;
    const dist = pointerDistance(pointersRef.current) || 1;
    pinchRef.current = { startDist: dist, startZoom: zoomRef.current };
    clearTransientPointers();
    userZoomedRef.current = true;
    movedRef.current = true;
    e.preventDefault();
  };

  const onPointerDownCanvas = (e: React.PointerEvent) => {
    if (pinchRef.current) return;
    const target = e.target as HTMLElement;
    if (target.closest('.install-layout-unit, .install-layout-top, .install-layout-wall, .install-layout-wall-handle, .install-layout-toolbar')) {
      return;
    }
    movedRef.current = false;
    if (!readOnly && wallMode) {
      const raw = clientToMm(e.clientX, e.clientY);
      const start = snapPlanPoint(raw.xMm, raw.yMm, walls, rects);
      setSelectedId(null);
      setSelectedWallId(null);
      const draft = { x1Mm: start.x, y1Mm: start.y, x2Mm: start.x, y2Mm: start.y };
      wallDraftRef.current = draft;
      setWallDraft(draft);
      try {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      } catch {
        /* Synthetic or already-released pointers cannot capture. */
      }
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    panRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: canvasRef.current?.scrollLeft ?? 0,
      startScrollTop: canvasRef.current?.scrollTop ?? 0,
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* Synthetic or already-released pointers cannot capture. */
    }
  };

  const onPointerDownUnit = (e: React.PointerEvent, unit: Unit) => {
    if (pinchRef.current) return;
    const isMouse = e.pointerType === 'mouse';
    if (isMouse && e.button !== 0 && e.button !== 2) return;

    const pose = unit.installLayout ?? defaultInstallLayout(1);
    const start = {
      unitId: unit.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXmm: pose.xMm,
      startYmm: pose.yMm,
    };

    if (isMouse && e.button === 2) {
      e.stopPropagation();
      setSelectedId(unit.id);
      setSelectedWallId(null);
      return;
    }

    if (topsMode) {
      e.stopPropagation();
      setSelectedWallId(null);
      setSelectedTopId(null);
      const toggle = !isMouse || e.shiftKey;
      setSelectedUnitIds((current) => {
        if (toggle) {
          return current.includes(unit.id)
            ? current.filter((id) => id !== unit.id)
            : [...current, unit.id];
        }
        return [unit.id];
      });
      setSelectedId(unit.id);
      return;
    }

    setSelectedId(unit.id);
    setSelectedWallId(null);

    if (wallMode && isMouse) return;

    e.stopPropagation();
    const canDrag = !readOnly && !wallMode;
    if (!isMouse) {
      cancelUnitLongPress();
      longPressRef.current = {
        ...start,
        pointerId: e.pointerId,
        timer: window.setTimeout(() => {
          longPressRef.current = null;
          setDrag(null);
          openUnitCutList(unit.id);
        }, UNIT_CUTLIST_LONG_PRESS_MS),
      };
    } else if (canDrag) {
      setDrag(start);
    }

    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* Synthetic or already-released pointers cannot capture. */
    }
  };

  const onPointerDownTop = (e: React.PointerEvent, top: InstallCountertop) => {
    if (pinchRef.current) return;
    const isMouse = e.pointerType === 'mouse';
    if (isMouse && e.button !== 0) return;
    e.stopPropagation();
    setSelectedTopId(top.id);
    setSelectedWallId(null);
    setSelectedId(null);
    setSelectedUnitIds(top.unitIds);
    if (readOnly || wallMode) return;
    topSnapLockRef.current = null;
    setTopDrag({
      topId: top.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXmm: top.xMm,
      startYmm: top.yMm,
      touch: e.pointerType !== 'mouse',
    });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* Synthetic or already-released pointers cannot capture. */
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (suppressUnitDragRef.current) return;
    if (pinchRef.current && pointersRef.current.size >= 2) {
      const dist = pointerDistance(pointersRef.current);
      const mid = pointerMidpoint(pointersRef.current);
      const nextZoom = pinchRef.current.startZoom * (dist / pinchRef.current.startDist);
      applyZoomAroundPoint(nextZoom, mid.x, mid.y);
      e.preventDefault();
      return;
    }
    const pendingPress = longPressRef.current;
    if (pendingPress && pendingPress.pointerId === e.pointerId) {
      const dist = Math.hypot(e.clientX - pendingPress.startClientX, e.clientY - pendingPress.startClientY);
      if (dist <= UNIT_CUTLIST_MOVE_CANCEL_PX) return;
      cancelUnitLongPress();
      if (!readOnly && !wallMode) {
        setDrag({
          unitId: pendingPress.unitId,
          startClientX: pendingPress.startClientX,
          startClientY: pendingPress.startClientY,
          startXmm: pendingPress.startXmm,
          startYmm: pendingPress.startYmm,
        });
      }
    }
    const mmPerPx = BASE_PX_PER_MM * zoomRef.current;
    const wallDrag = wallDragRef.current;
    if (wallDrag && !readOnly) {
      const dxMm = (e.clientX - wallDrag.startClientX) / mmPerPx;
      const dyMm = (e.clientY - wallDrag.startClientY) / mmPerPx;
      const moved = translateWall(wallDrag.startWall, dxMm, dyMm);
      const snapped = snapMovedWall(
        moved,
        walls.filter((wall) => wall.id !== wallDrag.wallId),
        rects,
      );
      patchWall(wallDrag.wallId, snapped);
      return;
    }
    const rotating = wallRotateRef.current;
    if (rotating && !readOnly) {
      const raw = clientToMm(e.clientX, e.clientY);
      const angle = (Math.atan2(raw.yMm - rotating.cy, raw.xMm - rotating.cx) * 180) / Math.PI;
      const wall = walls.find((item) => item.id === rotating.wallId);
      if (wall) {
        const turned = setWallAngle(wall, angle);
        patchWall(
          wall.id,
          snapMovedWall(
            turned,
            walls.filter((item) => item.id !== wall.id),
            rects,
          ),
        );
      }
      return;
    }
    const liveDraft = wallDraftRef.current;
    if (liveDraft && !readOnly) {
      const raw = clientToMm(e.clientX, e.clientY);
      const end = snapPlanPoint(raw.xMm, raw.yMm, walls, rects);
      const straight = snapWallEndToSquare(liveDraft.x1Mm, liveDraft.y1Mm, end.x, end.y);
      const next = { ...liveDraft, ...straight };
      wallDraftRef.current = next;
      setWallDraft(next);
      return;
    }
    const pan = panRef.current;
    if (pan && pan.pointerId === e.pointerId && canvasRef.current) {
      const dx = e.clientX - pan.startX;
      const dy = e.clientY - pan.startY;
      if (Math.hypot(dx, dy) > 8) movedRef.current = true;
      canvasRef.current.scrollLeft = pan.startScrollLeft - dx;
      canvasRef.current.scrollTop = pan.startScrollTop - dy;
      return;
    }
    if (topDrag && !readOnly) {
      const dxMm = (e.clientX - topDrag.startClientX) / mmPerPx;
      const dyMm = (e.clientY - topDrag.startClientY) / mmPerPx;
      const top = installTops.find((item) => item.id === topDrag.topId);
      if (!top) return;
      const moved: InstallCountertop = {
        ...top,
        xMm: topDrag.startXmm + dxMm,
        yMm: topDrag.startYmm + dyMm,
      };
      const otherTops = roomTops.filter((item) => item.id !== top.id);
      const grab = topSnapThresholdMm(mmPerPx, topDrag.touch || compactRef.current);
      const lock = topSnapLockRef.current;
      if (lock) {
        const hold = Math.hypot(moved.xMm - lock.xMm, moved.yMm - lock.yMm);
        if (hold <= grab + TOP_SNAP_RELEASE_EXTRA_MM) {
          patchTop(top.id, { xMm: lock.xMm, yMm: lock.yMm });
          return;
        }
        topSnapLockRef.current = null;
      }
      const snapped = snapCountertopLayoutPosition(moved, otherTops, walls, rects, grab);
      if (Math.hypot(snapped.xMm - moved.xMm, snapped.yMm - moved.yMm) >= 1) {
        topSnapLockRef.current = { xMm: snapped.xMm, yMm: snapped.yMm };
      }
      patchTop(top.id, {
        xMm: snapped.xMm,
        yMm: snapped.yMm,
      });
      return;
    }
    if (!drag || readOnly || topsMode) return;
    const dxMm = (e.clientX - drag.startClientX) / mmPerPx;
    const dyMm = (e.clientY - drag.startClientY) / mmPerPx;
    const unit = units.find((u) => u.id === drag.unitId);
    if (!unit) return;
    const rect = layoutRectFromUnit({
      ...unit,
      installLayout: {
        ...(unit.installLayout ?? defaultInstallLayout(1)),
        xMm: drag.startXmm + dxMm,
        yMm: drag.startYmm + dyMm,
      },
    });
    const others = rects.filter((r) => r.unitId !== drag.unitId);
    const snapped = snapLayoutPosition(rect, others, walls);
    updateLayout(drag.unitId, {
      xMm: drag.startXmm + dxMm + (snapped.x - rect.x),
      yMm: drag.startYmm + dyMm + (snapped.y - rect.y),
    });
  };

  const onPointerUp = (e?: React.PointerEvent) => {
    if (e) pointersRef.current.delete(e.pointerId);
    suppressUnitDragRef.current = false;
    if (!e || !longPressRef.current || longPressRef.current.pointerId === e.pointerId) {
      cancelUnitLongPress();
    }
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (panRef.current && (!e || panRef.current.pointerId === e.pointerId)) {
      panRef.current = null;
    }
    const finished = wallDraftRef.current;
    if (finished && pointersRef.current.size < 2) {
      const length = wallLengthMm(finished);
      if (length >= MIN_WALL_LENGTH_MM) {
        const drafted: InstallWall = {
          id: crypto.randomUUID(),
          x1Mm: finished.x1Mm,
          y1Mm: finished.y1Mm,
          x2Mm: finished.x2Mm,
          y2Mm: finished.y2Mm,
          thicknessMm: DEFAULT_WALL_THICKNESS_MM,
        };
        setWalls([...walls, snapMovedWall(drafted, walls, rects)]);
      }
      wallDraftRef.current = null;
      setWallDraft(null);
    }
    wallRotateRef.current = null;
    wallDragRef.current = null;
    setDrag(null);
    setTopDrag(null);
    topSnapLockRef.current = null;
  };

  const defaultFillerMm = Math.max(1, job.settings.defaultFillerWidth || 100);

  const setSideFiller = (unitId: string, side: 'left' | 'right', mm: number) => {
    if (readOnly) return;
    const value = Math.max(0, Math.round(mm));
    const unit = units.find((item) => item.id === unitId);
    if (!unit) return;
    const base = unit.installLayout ?? defaultInstallLayout(1);
    const nextPose = {
      ...base,
      ...(side === 'left' ? { leftFillerMm: value } : { rightFillerMm: value }),
    };
    const nextRect = layoutRectFromUnit({ ...unit, installLayout: nextPose });
    const snapped = snapLayoutPosition(
      nextRect,
      rects.filter((r) => r.unitId !== unitId),
      walls,
    );
    updateLayout(unitId, {
      leftFillerMm: nextPose.leftFillerMm,
      rightFillerMm: nextPose.rightFillerMm,
      xMm: nextPose.xMm + (snapped.x - nextRect.x),
      yMm: nextPose.yMm + (snapped.y - nextRect.y),
    });
  };

  const moveInstallOrder = (unitId: string, delta: number) => {
    if (readOnly) return;
    const sorted = sortByInstallOrder(visibleUnits);
    const idx = sorted.findIndex((u) => u.id === unitId);
    if (idx < 0) return;
    const swapIdx = idx + delta;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;
    const a = sorted[idx];
    const b = sorted[swapIdx];
    const aOrder = a.installLayout?.installOrder ?? idx + 1;
    const bOrder = b.installLayout?.installOrder ?? swapIdx + 1;
    onChange({
      ...job,
      units: job.units.map((u) => {
        if (u.id === a.id) {
          const base = u.installLayout ?? defaultInstallLayout(aOrder);
          return { ...u, installLayout: { ...base, installOrder: bOrder } };
        }
        if (u.id === b.id) {
          const base = u.installLayout ?? defaultInstallLayout(bOrder);
          return { ...u, installLayout: { ...base, installOrder: aOrder } };
        }
        return u;
      }),
    });
  };

  const canvasW = bounds.width * pxPerMm;
  const canvasH = bounds.height * pxPerMm;

  if (job.units.length === 0) {
    return (
      <section className="card">
        <p className="hint">Add units first, then arrange them here in top view.</p>
      </section>
    );
  }

  const sortedSidebar = sortByInstallOrder(visibleUnits);
  const bumpZoom = (factor: number) => {
    userZoomedRef.current = true;
    const wrap = canvasRef.current;
    const box = wrap?.getBoundingClientRect();
    applyZoomAroundPoint(
      zoomRef.current * factor,
      box ? box.left + box.width / 2 : 0,
      box ? box.top + box.height / 2 : 0,
    );
  };
  const fitZoom = () => {
    userZoomedRef.current = false;
    const wrap = canvasRef.current;
    const box = wrap?.getBoundingClientRect();
    applyZoomAroundPoint(
      fitPlanZoom(),
      box ? box.left + box.width / 2 : 0,
      box ? box.top + box.height / 2 : 0,
    );
  };

  return (
    <div className={`install-layout-page${compactUi ? ' compact' : ''}`}>
      <section className="card install-layout-intro">
        <h2>Install plan — top view</h2>
        <p className="hint install-layout-intro-short">
          Drag cupboards into the run. Faces and corners snap. The thick <strong>FRONT</strong> bar is the door side.
          Right-click a cupboard (long-press on a phone) to see that unit&apos;s cut list.
          On a phone, pinch to zoom, drag empty space to pan, then drag a cupboard to move it.
        </p>
        <details className="install-layout-intro-more">
          <summary>How the plan works</summary>
          <p className="hint">
            Select a unit, then use the rotate button to turn it 90°.
            Right-click or long-press a cupboard for its boards, edging, and hardware without leaving this plan.
            Use <strong>+ L / + R</strong> on the cupboard left or right (as you face the doors) when you need a side filler.
            Turn on <strong>Draw wall</strong>, then drag on the plan. Walls can run at any angle, and snap square when the drag is nearly straight.
            Tap a wall to select it, then type its length, thickness, and angle.
            Drag the round handle to rotate a selected wall.
            Drag a wall to move it. Wall ends snap to other wall ends, and onto another wall to make a T-join.
            Add rooms for kitchens, bedrooms, and other spaces. Each room has its own walls. Assign a cupboard to a room, then arrange it there.
            Use <strong>Floor</strong>, <strong>Wall</strong>, or <strong>Tops</strong>. Floor units, floor corners, tall floor units, and spice cupboards snap together. Wall units snap to other wall units. After the floor run is arranged, switch to <strong>Tops</strong> to multi-select cupboards, add a countertop, set left/right/front overhang (back overhang is automatic), and read the cut sizes. Left/right overhang may be negative (e.g. −3 mm) for a steel joining strip. On a U, add the wing tops first, then <strong>Fill middle top</strong>. Room walls stay visible in every view.
            Footprint uses width × depth per cupboard
            {units.some((u) => (u.unitQty ?? 0) > 1) ? ' (× qty runs along the width at 0°).' : '.'}
            {' '}Install order is the sequence you set in the list — number on each block.
          </p>
        </details>
      </section>

      <div className="install-layout-workspace">
        <aside className="install-layout-sidebar card">
          <div className="install-layout-room-tools">
            <h3 className="section-title">Rooms</h3>
            <label className="install-layout-sidebar-room-pick">
              Current room
              <select
                value={activeRoomId}
                onChange={(e) => {
                  setSelectedRoomId(e.target.value);
                  setSelectedId(null);
                  setSelectedWallId(null);
                  setSelectedTopId(null);
                  setSelectedUnitIds([]);
                }}
              >
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
            </label>
            {!readOnly && (
              <label>
                Room name
                <input
                  type="text"
                  defaultValue={currentRoom?.name ?? ''}
                  key={currentRoom?.id}
                  onBlur={(e) => renameRoom(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                />
              </label>
            )}
            {!readOnly && (
              <div className="install-layout-layer-switch">
                <button type="button" className="btn btn-sm btn-secondary" onClick={addRoom}>
                  Add room
                </button>
                {rooms.length > 1 && (
                  <button type="button" className="btn btn-ghost btn-sm danger" onClick={removeRoom}>
                    Remove room
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="install-layout-layer-switch install-layout-view-switch" role="group" aria-label="Install plan view">
            <button
              type="button"
              className={`btn btn-sm ${planLayer === 'floor' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setPlanLayer('floor');
                setSelectedId(null);
                setSelectedTopId(null);
                setSelectedUnitIds([]);
              }}
            >
              Floor
            </button>
            <button
              type="button"
              className={`btn btn-sm ${planLayer === 'wall' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setPlanLayer('wall');
                setSelectedId(null);
                setSelectedTopId(null);
                setSelectedUnitIds([]);
              }}
            >
              Wall
            </button>
            <button
              type="button"
              className={`btn btn-sm ${planLayer === 'tops' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setPlanLayer('tops');
                setSelectedId(null);
                setSelectedWallId(null);
                setWallMode(false);
              }}
            >
              Tops
            </button>
          </div>
          {topsMode && (
            <div className="install-layout-top-tools">
              <h3 className="section-title">Countertops</h3>
              <p className="hint">
                {compactUi ? 'Tap' : 'Shift-click or tap'} cupboards to select a run, then add a top. The thick <strong>FRONT</strong> bar on each top is the door side (same as floor cupboards). Drag a return near the wing — it snaps to the wing <strong>FRONT</strong> edge and the room wall, with a wider grab when the plan is zoomed out. Left, right, and front overhangs are as you face the doors. Cut depth is the stock board width; leftover hangs off the back (wall). If a wall caps an end, leave that overhang at 0 (or tap To wall) — the gap from the cupboard to the wall is filled, including any filler on that end. Type the overhang on the open end only. Use −3 mm left/right for a steel joining strip.
              </p>
              {catalogProducts.length === 0 ? (
                <p className="hint">Add a wooden or granite slab under Prices &amp; settings → Countertops first.</p>
              ) : (
                <label>
                  Type
                  <select
                    value={draftProductId}
                    onChange={(e) => setDraftProductId(e.target.value)}
                  >
                    {catalogProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.kind === 'granite' ? 'Granite' : 'Wooden'} · {p.typeLabel} ({p.lengthMm}×{p.widthMm})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="install-layout-overhang-fields">
                <label>
                  Left overhang (mm)
                  <NumberInput integer min={SIDE_OVERHANG_MIN_MM} max={SIDE_OVERHANG_MAX_MM} value={draftLeftOh} onChange={setDraftLeftOh} readOnly={readOnly} />
                  {!readOnly && draftWallCaps.leftOverhangMm != null && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setDraftLeftOh(draftWallCaps.leftOverhangMm ?? 0)}
                    >
                      To wall · {draftWallCaps.leftOverhangMm} mm
                    </button>
                  )}
                </label>
                <label>
                  Right overhang (mm)
                  <NumberInput integer min={SIDE_OVERHANG_MIN_MM} max={SIDE_OVERHANG_MAX_MM} value={draftRightOh} onChange={setDraftRightOh} readOnly={readOnly} />
                  {!readOnly && draftWallCaps.rightOverhangMm != null && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setDraftRightOh(draftWallCaps.rightOverhangMm ?? 0)}
                    >
                      To wall · {draftWallCaps.rightOverhangMm} mm
                    </button>
                  )}
                </label>
                <label>
                  Front overhang (mm)
                  <NumberInput integer min={0} value={draftFrontOh} onChange={setDraftFrontOh} readOnly={readOnly} />
                </label>
                {(() => {
                  const selected = visibleUnits.filter(
                    (u) => selectedUnitIds.includes(u.id) && unitCanTakeCountertop(u),
                  );
                  const stockW = stockWidthOf(draftProductId);
                  const draftPose =
                    selected.length > 0
                      ? pieceSizeFromUnits(selected, draftLeftOh, draftRightOh, draftFrontOh, stockW)
                      : null;
                  return (
                    <label>
                      Back overhang (mm)
                      <NumberInput
                        integer
                        min={0}
                        value={draftPose?.backOverhangMm ?? 0}
                        onChange={() => undefined}
                        readOnly
                      />
                    </label>
                  );
                })()}
              </div>
              <p className="hint">Top width {stockWidthOf(draftProductId)} mm (stock)</p>
              {!readOnly && (
                <div className="install-layout-layer-switch">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={selectedUnitIds.length === 0 || catalogProducts.length === 0}
                    onClick={() => addTopsFromSelection()}
                  >
                    Add top
                  </button>
                  {uMiddleFills.length > 0 && catalogProducts.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={fillMiddleTops}
                    >
                      Fill middle top
                    </button>
                  )}
                  {selectedTopId && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={selectedUnitIds.length === 0}
                      onClick={() => addTopsFromSelection(selectedTopId)}
                    >
                      Apply to selection
                    </button>
                  )}
                </div>
              )}
              <p className="hint">
                {selectedUnitIds.length === 0
                  ? 'No cupboards selected.'
                  : `${selectedUnitIds.length} cupboard${selectedUnitIds.length === 1 ? '' : 's'} selected.`}
                {uMiddleFills.length > 0
                  ? ' Left and right tops are in place — Fill middle top sits between them (default −3 mm each side for a steel joining strip).'
                  : ''}
              </p>
            </div>
          )}
          <h3 className="section-title">{topsMode ? 'Floor cupboards' : 'Install order'}</h3>
          {visibleUnits.length === 0 && (
            <p className="hint">
              {planLayer === 'wall'
                ? 'No wall units in this room. Assign a wall unit here, or add one on the Units tab.'
                : 'No floor units in this room. Assign a floor unit here, or add one on the Units tab.'}
            </p>
          )}
          <ol className="install-layout-order-list">
            {sortedSidebar.map((unit, i) => {
              const inactive = (unit.unitQty ?? 0) <= 0;
              return (
                <li
                  key={unit.id}
                  className={`install-layout-order-item${selectedId === unit.id || selectedUnitIds.includes(unit.id) ? ' selected' : ''}${inactive ? ' inactive' : ''}`}
                >
                  <button
                    type="button"
                    className="install-layout-order-select"
                    onClick={() => {
                      if (topsMode) {
                        setSelectedTopId(null);
                        setSelectedUnitIds((current) =>
                          current.includes(unit.id)
                            ? current.filter((id) => id !== unit.id)
                            : [...current, unit.id],
                        );
                        setSelectedId(unit.id);
                        return;
                      }
                      setSelectedId(unit.id);
                    }}
                  >
                    <span className="install-layout-order-num">{unit.installLayout?.installOrder ?? i + 1}</span>
                    <span className="install-layout-order-name">
                      {unit.name}
                      {(unit.unitQty ?? 0) > 1 ? ` ×${unit.unitQty}` : ''}
                    </span>
                    <span className="install-layout-order-meta">
                      {UNIT_TYPE_LABELS[unit.type] ?? unit.type} · {unit.width}×{unit.depth}
                    </span>
                  </button>
                  {!readOnly && (
                    <span className="install-layout-order-move">
                      <button type="button" className="btn btn-ghost btn-sm" title="Install earlier" onClick={() => moveInstallOrder(unit.id, -1)}>↑</button>
                      <button type="button" className="btn btn-ghost btn-sm" title="Install later" onClick={() => moveInstallOrder(unit.id, 1)}>↓</button>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          {topsMode && selectedTopId && (() => {
            const top = roomTops.find((item) => item.id === selectedTopId);
            if (!top) return null;
            const found = findCountertopProductInCatalog(countertopCatalog, top.productId);
            const stock = found?.product.lengthMm ?? 0;
            const splits = stock > 0 ? splitLengthToStock(top.lengthMm, stock) : [top.lengthMm];
            const leftover = stock > 0 ? leftoverVsStock(splits[splits.length - 1] ?? 0, stock) : 0;
            const covered = top.unitIds
              .map((id) => units.find((u) => u.id === id)?.name)
              .filter(Boolean)
              .join(', ');
            return (
              <div className="install-layout-filler-fields">
                <h3 className="section-title">This top</h3>
                {!readOnly && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost install-layout-top-rotate-side"
                    onClick={() => rotateTop(top.id)}
                  >
                    ↻ Rotate 90°
                  </button>
                )}
                <label>
                  Type
                  <select
                    value={top.productId}
                    disabled={readOnly}
                    onChange={(e) => patchTop(top.id, { productId: e.target.value }, true)}
                  >
                    {catalogProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.kind === 'granite' ? 'Granite' : 'Wooden'} · {p.typeLabel} ({p.lengthMm}×{p.widthMm})
                      </option>
                    ))}
                  </select>
                </label>
                <div className="install-layout-overhang-fields">
                  <label>
                    Left overhang (mm)
                    <NumberInput
                      integer
                      min={SIDE_OVERHANG_MIN_MM}
                      max={SIDE_OVERHANG_MAX_MM}
                      value={top.leftOverhangMm}
                      readOnly={readOnly}
                      onChange={(n) => patchTop(top.id, { leftOverhangMm: n }, true)}
                    />
                    {!readOnly && (() => {
                      const cap = wallCapOverhangs(
                        units.filter((u) => top.unitIds.includes(u.id)),
                        walls,
                      ).leftOverhangMm;
                      if (cap == null) return null;
                      return (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => patchTop(top.id, { leftOverhangMm: cap }, true)}
                        >
                          To wall · {cap} mm
                        </button>
                      );
                    })()}
                  </label>
                  <label>
                    Right overhang (mm)
                    <NumberInput
                      integer
                      min={SIDE_OVERHANG_MIN_MM}
                      max={SIDE_OVERHANG_MAX_MM}
                      value={top.rightOverhangMm}
                      readOnly={readOnly}
                      onChange={(n) => patchTop(top.id, { rightOverhangMm: n }, true)}
                    />
                    {!readOnly && (() => {
                      const cap = wallCapOverhangs(
                        units.filter((u) => top.unitIds.includes(u.id)),
                        walls,
                      ).rightOverhangMm;
                      if (cap == null) return null;
                      return (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => patchTop(top.id, { rightOverhangMm: cap }, true)}
                        >
                          To wall · {cap} mm
                        </button>
                      );
                    })()}
                  </label>
                  <label>
                    Front overhang (mm)
                    <NumberInput
                      integer
                      min={0}
                      max={Math.max(
                        0,
                        stockWidthOf(top.productId) -
                          pieceSizeFromUnits(
                            units.filter((u) => top.unitIds.includes(u.id)),
                            0,
                            0,
                            0,
                            stockWidthOf(top.productId),
                          ).cupboardDepthMm,
                      )}
                      value={top.frontOverhangMm}
                      readOnly={readOnly}
                      onChange={(n) => patchTop(top.id, { frontOverhangMm: n }, true)}
                    />
                  </label>
                  <label>
                    Back overhang (mm)
                    <NumberInput
                      integer
                      min={0}
                      value={top.backOverhangMm}
                      readOnly
                      onChange={() => undefined}
                    />
                  </label>
                </div>
                <p className="hint">
                  Top width {found?.product.widthMm ?? stockWidthOf(top.productId)} mm (stock). Use −3 mm left/right for a steel joining strip.
                </p>
                <p className="hint">
                  Cut {top.lengthMm} × {top.depthMm} mm
                  {stock > 0 ? ` · stock length ${stock} mm` : ''}
                  {splits.length > 1
                    ? ` · split ${splits.join(' + ')} mm (join)`
                    : leftover > 0
                      ? ` · leftover ${leftover} mm`
                      : ''}
                </p>
                <p className="hint">Covers: {covered || '—'}</p>
                {!readOnly && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm danger"
                    onClick={() => {
                      setTops(installTops.filter((item) => item.id !== top.id));
                      setSelectedTopId(null);
                    }}
                  >
                    Remove top
                  </button>
                )}
              </div>
            );
          })()}
          {selectedId && !readOnly && !topsMode && (() => {
            const selected = units.find((u) => u.id === selectedId);
            if (!selected) return null;
            const pose = selected.installLayout ?? defaultInstallLayout(1, activeRoomId);
            return (
              <div className="install-layout-filler-fields">
                <h3 className="section-title">This cupboard</h3>
                <label>
                  Room
                  <select
                    value={pose.roomId ?? activeRoomId}
                    onChange={(e) => assignUnitToRoom(selected.id, e.target.value)}
                  >
                    {rooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.name}
                      </option>
                    ))}
                  </select>
                </label>
                <h3 className="section-title">Side fillers</h3>
                <p className="hint">Left and right are as you face the doors. Fillers are included on the cut list.</p>
                <label>
                  Left filler (mm)
                  <NumberInput
                    min={0}
                    integer
                    value={pose.leftFillerMm ?? 0}
                    onChange={(n) => setSideFiller(selected.id, 'left', n)}
                  />
                </label>
                <label>
                  Right filler (mm)
                  <NumberInput
                    min={0}
                    integer
                    value={pose.rightFillerMm ?? 0}
                    onChange={(n) => setSideFiller(selected.id, 'right', n)}
                  />
                </label>
              </div>
            );
          })()}
          <div className="install-layout-wall-tools">
            <h3 className="section-title">Walls</h3>
            {!readOnly && (
              <button
                type="button"
                className={`btn btn-sm install-layout-draw-toggle ${wallMode ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setWallMode((on) => !on);
                  wallDraftRef.current = null;
                  setWallDraft(null);
                }}
              >
                {wallMode ? 'Drawing walls — click to stop' : 'Draw wall'}
              </button>
            )}
            <p className="hint">
              {walls.length === 0
                ? `No walls in ${currentRoom?.name ?? 'this room'} yet. Draw the walls for this room, then snap the cupboards against them.`
                : `${walls.length} wall${walls.length === 1 ? '' : 's'} in ${currentRoom?.name ?? 'this room'}.`}
            </p>
            {selectedWallId && (() => {
              const wall = walls.find((item) => item.id === selectedWallId);
              if (!wall) return null;
              return (
                <div className="install-layout-filler-fields">
                  <p className="hint">Selected wall. Length and angle keep the wall centre in place.</p>
                  <label>
                    Length (mm)
                    <NumberInput
                      min={100}
                      integer
                      value={wallLengthMm(wall)}
                      readOnly={readOnly}
                      onChange={(n) => patchWall(wall.id, setWallLength(wall, n))}
                    />
                  </label>
                  <label>
                    Thickness (mm)
                    <NumberInput
                      min={40}
                      integer
                      value={wall.thicknessMm}
                      readOnly={readOnly}
                      onChange={(n) => patchWall(wall.id, { ...wall, thicknessMm: Math.max(40, Math.round(n)) })}
                    />
                  </label>
                  <label>
                    Angle (degrees)
                    <NumberInput
                      integer
                      value={Math.round(wallAngleDeg(wall))}
                      readOnly={readOnly}
                      onChange={(n) => patchWall(wall.id, setWallAngle(wall, n))}
                    />
                  </label>
                  {!readOnly && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm danger"
                      onClick={() => {
                        setWalls(walls.filter((item) => item.id !== wall.id));
                        setSelectedWallId(null);
                      }}
                    >
                      Remove selected wall
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        </aside>

        <div
          className="install-layout-canvas-column"
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="install-layout-toolbar">
            <label className="install-layout-toolbar-room">
              <span className="sr-only">Current room</span>
              <select
                value={activeRoomId}
                onChange={(e) => {
                  setSelectedRoomId(e.target.value);
                  setSelectedId(null);
                  setSelectedWallId(null);
                  setSelectedTopId(null);
                  setSelectedUnitIds([]);
                }}
                aria-label="Current room"
              >
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="install-layout-layer-switch install-layout-view-switch" role="group" aria-label="Install plan view">
              <button
                type="button"
                className={`btn btn-sm ${planLayer === 'floor' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setPlanLayer('floor');
                  setSelectedId(null);
                  setSelectedTopId(null);
                  setSelectedUnitIds([]);
                }}
              >
                Floor
              </button>
              <button
                type="button"
                className={`btn btn-sm ${planLayer === 'wall' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setPlanLayer('wall');
                  setSelectedId(null);
                  setSelectedTopId(null);
                  setSelectedUnitIds([]);
                }}
              >
                Wall
              </button>
              <button
                type="button"
                className={`btn btn-sm ${planLayer === 'tops' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setPlanLayer('tops');
                  setSelectedId(null);
                  setSelectedWallId(null);
                  setWallMode(false);
                }}
              >
                Tops
              </button>
            </div>
            {!readOnly && (
              <button
                type="button"
                className={`btn btn-sm ${wallMode ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setWallMode((on) => !on);
                  wallDraftRef.current = null;
                  setWallDraft(null);
                }}
              >
                {wallMode ? 'Stop drawing' : 'Draw wall'}
              </button>
            )}
            <div className="install-layout-zoom" role="group" aria-label="Zoom plan">
              <button type="button" className="btn btn-sm btn-secondary" aria-label="Zoom out" onClick={() => bumpZoom(1 / 1.2)}>
                −
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={fitZoom}>
                Fit
              </button>
              <button type="button" className="btn btn-sm btn-secondary" aria-label="Zoom in" onClick={() => bumpZoom(1.2)}>
                +
              </button>
            </div>
          </div>
        <div
          ref={canvasRef}
          className={`install-layout-canvas-wrap card${wallMode ? ' drawing-walls' : ''}`}
          onPointerDownCapture={onPointerDownCapture}
          onPointerDown={onPointerDownCanvas}
          onClick={(e) => {
            if (movedRef.current) {
              movedRef.current = false;
              return;
            }
            const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
            if (under?.closest('.install-layout-wall, .install-layout-wall-handle, .install-layout-unit, .install-layout-top')) return;
            setSelectedId(null);
            setSelectedWallId(null);
            setSelectedTopId(null);
            if (topsMode) setSelectedUnitIds([]);
          }}
        >
          <div
            className="install-layout-canvas"
            style={{ width: canvasW, height: canvasH }}
          >
            <div
              className="install-layout-grid"
              style={{
                left: 0,
                top: 0,
                width: canvasW,
                height: canvasH,
                backgroundSize: `${100 * pxPerMm}px ${100 * pxPerMm}px`,
              }}
            />
            {walls.map((wall) => {
              const length = wallLengthMm(wall);
              const angle = wallAngleDeg(wall);
              const center = wallCenter(wall);
              const widthPx = Math.max(8, length * pxPerMm);
              const heightPx = Math.max(8, wall.thicknessMm * pxPerMm);
              return (
                <div key={wall.id}>
                  <button
                    type="button"
                    className={`install-layout-wall${selectedWallId === wall.id ? ' selected' : ''}`}
                    style={{
                      left: (center.x - bounds.minX) * pxPerMm - widthPx / 2,
                      top: (center.y - bounds.minY) * pxPerMm - heightPx / 2,
                      width: widthPx,
                      height: heightPx,
                      transform: `rotate(${angle}deg)`,
                    }}
                    title={`Wall ${length} mm · ${Math.round(angle)}°`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedWallId(wall.id);
                      setSelectedId(null);
                      if (readOnly || e.button !== 0) return;
                      wallDragRef.current = {
                        wallId: wall.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        startWall: wall,
                      };
                      try {
                        canvasRef.current?.setPointerCapture?.(e.pointerId);
                      } catch {
                        /* Synthetic or already-released pointers cannot capture. */
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedWallId(wall.id);
                      setSelectedId(null);
                    }}
                  >
                    <span style={{ transform: `rotate(${-angle}deg)` }}>{length}</span>
                  </button>
                  {selectedWallId === wall.id && !readOnly && (
                    <button
                      type="button"
                      className="install-layout-wall-handle"
                      title="Drag to rotate wall"
                      aria-label="Rotate wall"
                      style={{
                        left: (wall.x2Mm - bounds.minX) * pxPerMm,
                        top: (wall.y2Mm - bounds.minY) * pxPerMm,
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        const centerNow = wallCenter(wall);
                        wallRotateRef.current = { wallId: wall.id, cx: centerNow.x, cy: centerNow.y };
                        try {
                          canvasRef.current?.setPointerCapture?.(e.pointerId);
                        } catch {
                          /* Synthetic or already-released pointers cannot capture. */
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                  )}
                </div>
              );
            })}
            {wallDraft && (() => {
              const draftWall = { id: 'draft', ...wallDraft, thicknessMm: DEFAULT_WALL_THICKNESS_MM };
              const length = wallLengthMm(draftWall);
              const angle = wallAngleDeg(draftWall);
              const center = wallCenter(draftWall);
              const widthPx = Math.max(8, length * pxPerMm);
              const heightPx = Math.max(8, DEFAULT_WALL_THICKNESS_MM * pxPerMm);
              return (
                <div
                  className="install-layout-wall draft"
                  style={{
                    left: (center.x - bounds.minX) * pxPerMm - widthPx / 2,
                    top: (center.y - bounds.minY) * pxPerMm - heightPx / 2,
                    width: widthPx,
                    height: heightPx,
                    transform: `rotate(${angle}deg)`,
                  }}
                >
                  <span>{length} mm</span>
                </div>
              );
            })()}
            {visibleUnits.map((unit) => {
              const rect = layoutRectFromUnit(unit);
              const inactive = (unit.unitQty ?? 0) <= 0;
              const accent = unitAccentColor(unit.id);
              const order = unit.installLayout?.installOrder ?? 0;
              const rot = normalizeRotationDeg(unit.installLayout?.rotationDeg ?? 0);
              const front = frontSideForRotation(rot);
              const pxW = rect.w * pxPerMm;
              const pxH = rect.h * pxPerMm;
              const compact = pxW < 110 || pxH < 90;
              const leftEdge = cabinetSideScreenEdge(rot, 'left');
              const rightEdge = cabinetSideScreenEdge(rot, 'right');
              const leftFiller = unit.installLayout?.leftFillerMm ?? 0;
              const rightFiller = unit.installLayout?.rightFillerMm ?? 0;
              const hideUnitCopy = topsMode && unitIdsCoveredByTops.has(unit.id);
              return (
                <div
                  key={unit.id}
                  role="button"
                  tabIndex={0}
                  className={`install-layout-unit front-${front}${compact ? ' compact' : ''}${selectedId === unit.id || selectedUnitIds.includes(unit.id) ? ' selected' : ''}${inactive ? ' inactive' : ''}${topsMode ? ' tops-layer' : ''}${hideUnitCopy ? ' covered-by-top' : ''}${selectedUnitIds.includes(unit.id) ? ' top-pick' : ''}`}
                  style={{
                    left: (rect.x - bounds.minX) * pxPerMm,
                    top: (rect.y - bounds.minY) * pxPerMm,
                    width: pxW,
                    height: pxH,
                    borderColor: accent,
                    background: `${accent}22`,
                  }}
                  onPointerDown={(e) => onPointerDownUnit(e, unit)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openUnitCutList(unit.id);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  title="Right-click or long-press for this cupboard's cut list"
                >
                  <div
                    className="install-layout-carcass"
                    style={{
                      left: (rect.carcassX - rect.x) * pxPerMm,
                      top: (rect.carcassY - rect.y) * pxPerMm,
                      width: rect.carcassW * pxPerMm,
                      height: rect.carcassH * pxPerMm,
                      background: `${accent}33`,
                    }}
                  />
                  {rect.fillers.map((filler) => (
                    <div
                      key={filler.side}
                      className={`install-layout-filler filler-${filler.side}`}
                      style={{
                        left: (filler.x - rect.x) * pxPerMm,
                        top: (filler.y - rect.y) * pxPerMm,
                        width: filler.w * pxPerMm,
                        height: filler.h * pxPerMm,
                      }}
                      title={`${filler.side === 'left' ? 'Left' : 'Right'} filler ${filler.widthMm} mm`}
                    >
                      <span>{filler.widthMm}</span>
                      {!readOnly && (
                        <button
                          type="button"
                          className="install-layout-filler-remove"
                          aria-label={`Remove ${filler.side} filler`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSideFiller(unit.id, filler.side, 0);
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  {!readOnly && !topsMode && leftFiller <= 0 && (!compactUi || selectedId === unit.id) && (
                    <button
                      type="button"
                      className={`install-layout-filler-add edge-${leftEdge}`}
                      title="Add left filler"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(unit.id);
                        setSideFiller(unit.id, 'left', defaultFillerMm);
                      }}
                    >
                      + L
                    </button>
                  )}
                  {!readOnly && !topsMode && rightFiller <= 0 && (!compactUi || selectedId === unit.id) && (
                    <button
                      type="button"
                      className={`install-layout-filler-add edge-${rightEdge}`}
                      title="Add right filler"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(unit.id);
                        setSideFiller(unit.id, 'right', defaultFillerMm);
                      }}
                    >
                      + R
                    </button>
                  )}
                  <span className={`install-layout-front-bar front-${front}`} aria-hidden="true">
                    FRONT
                  </span>
                  {!readOnly && !topsMode && selectedId === unit.id && (
                    <button
                      type="button"
                      className={`install-layout-rotate-btn front-${front}`}
                      title="Rotate 90°"
                      aria-label={`Rotate ${unit.name} 90 degrees`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(unit.id);
                        rotateUnit(unit.id);
                      }}
                    >
                      ↻
                    </button>
                  )}
                  {!hideUnitCopy && (
                    <span
                      className="install-layout-unit-copy"
                      style={{
                        left: (rect.carcassX - rect.x) * pxPerMm,
                        top: (rect.carcassY - rect.y) * pxPerMm,
                        width: rect.carcassW * pxPerMm,
                        height: rect.carcassH * pxPerMm,
                      }}
                    >
                      <span className="install-layout-unit-order">{order}</span>
                      <span className="install-layout-unit-label">{unit.name}</span>
                      <span className="install-layout-unit-size">
                        {Math.round(rect.carcassW)} × {Math.round(rect.carcassH)} mm
                        {(unit.unitQty ?? 0) > 1 ? ` (${unit.unitQty}×)` : ''}
                      </span>
                    </span>
                  )}
                </div>
              );
            })}
            {topsMode &&
              roomTops.map((top) => {
                const rect = layoutRectFromCountertop(top);
                const found = findCountertopProductInCatalog(countertopCatalog, top.productId);
                const stock = found?.product.lengthMm ?? 0;
                const splits = stock > 0 ? splitLengthToStock(top.lengthMm, stock) : [top.lengthMm];
                const label = found
                  ? `${found.kind === 'granite' ? 'Granite' : 'Wooden'} · ${found.product.typeLabel}`
                  : 'Countertop';
                const pxW = rect.w * pxPerMm;
                const pxH = rect.h * pxPerMm;
                const topCompact = pxW < 150 || pxH < 88;
                const topFront = frontSideForRotation(normalizeRotationDeg(top.rotationDeg));
                return (
                  <div
                    key={top.id}
                    role="button"
                    tabIndex={0}
                    className={`install-layout-top front-${topFront}${topCompact ? ' compact' : ''}${selectedTopId === top.id ? ' selected' : ''}${splits.length > 1 ? ' needs-join' : ''}`}
                    style={{
                      left: (rect.x - bounds.minX) * pxPerMm,
                      top: (rect.y - bounds.minY) * pxPerMm,
                      width: pxW,
                      height: pxH,
                    }}
                    title={`${label} · ${top.lengthMm} × ${top.depthMm} mm`}
                    onPointerDown={(e) => onPointerDownTop(e, top)}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className={`install-layout-front-bar install-layout-top-front front-${topFront}`} aria-hidden="true">
                      FRONT
                    </span>
                    {!readOnly && selectedTopId === top.id && (
                      <button
                        type="button"
                        className={`install-layout-rotate-btn install-layout-top-rotate front-${topFront}`}
                        title="Rotate top 90°"
                        aria-label="Rotate countertop 90 degrees"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          rotateTop(top.id);
                        }}
                      >
                        ↻
                      </button>
                    )}
                    {splits.length > 1 &&
                      splits.slice(0, -1).map((_, index) => {
                        const along = splits.slice(0, index + 1).reduce((sum, n) => sum + n, 0);
                        const t = along / Math.max(1, top.lengthMm);
                        const vertical = top.rotationDeg === 0 || top.rotationDeg === 180;
                        return (
                          <span
                            key={index}
                            className="install-layout-top-join"
                            style={
                              vertical
                                ? { left: `${t * 100}%`, top: 0, bottom: 0, width: 2 }
                                : { top: `${t * 100}%`, left: 0, right: 0, height: 2 }
                            }
                          />
                        );
                      })}
                    <span className="install-layout-top-copy">
                      <span className="install-layout-top-label">{label}</span>
                      <span className="install-layout-top-size">
                        {top.lengthMm} × {top.depthMm} mm
                        {splits.length > 1 ? ` · ${splits.length} cuts` : ''}
                      </span>
                    </span>
                  </div>
                );
              })}
          </div>
          <p className="hint install-layout-scale-hint">
            Pinch or use + / − to zoom · drag empty space to pan · FRONT = door side
            {compactUi
              ? ' · long-press a cupboard for its cut list'
              : ' · right-click a cupboard for its cut list'}
          </p>
        </div>
        </div>
      </div>
      {cutListUnitId && (
        <UnitCutListSheet job={job} unitId={cutListUnitId} onClose={() => setCutListUnitId(null)} />
      )}
      <KitchenElevationView
        job={job}
        units={visibleUnits}
        tops={roomTops}
        walls={walls}
        roomName={currentRoom?.name ?? 'Kitchen'}
      />
    </div>
  );
}

/** Persist auto-seeded layouts when opening the tab. */
export function jobWithSeededInstallLayouts(job: Job): Job {
  const rooms = normalizeInstallRooms(job);
  const seeded = seedMissingInstallLayouts(job.units, rooms[0]?.id);
  const roomsChanged = JSON.stringify(job.installRooms ?? []) !== JSON.stringify(rooms);
  const unitsChanged = job.units.some((u, i) => {
    const next = seeded[i];
    return u.installLayout !== next?.installLayout;
  });
  if (!roomsChanged && !unitsChanged) return job;
  return { ...job, installRooms: rooms, installWalls: [], units: seeded };
}
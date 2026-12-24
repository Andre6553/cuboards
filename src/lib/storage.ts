import {
  DEFAULT_EDGING,
  DEFAULT_MASONITE,
  DEFAULT_PLASTIC_KICKPLATE,
  DEFAULT_RUNNER_PRICES,
  DEFAULT_HINGE_PRICES,
  DEFAULT_HANDLE_PRICES,
  DEFAULT_SCREW_PRICES,
  DEFAULT_CONNECTING_FITTING_PRICES,
  DEFAULT_INSTALL_RATES,
  DEFAULT_SETTINGS,
  DEFAULT_CUT_HOUSE_CHARGES,
  defaultPlinth,
  isFloorCorner,
  isKitchenBase,
  isWallCorner,
  normalizeMountType,
} from './constants';
import { defaultSpiceCupboardConfig, resolveSpiceFrontHeightMm } from './spiceCupboardRules';
import { syncFloorCornerDoors } from './floorCornerRules';
import { syncWallCornerDoors } from './wallCornerRules';
import { kickplateEdgingFromLegacyPattern } from './kickplateEdging';
import { normalizePlasticKickplate } from './kickplateRules';
import { normalizeInstallRooms } from './installLayoutGeometry';
import { migrateInstallCountertops, remapInstallCountertops } from './countertopLayout';
import { EMPTY_INSTALLER, normalizeInstallerDetails } from './installerDetails';
import { getDefaultRunnerPrices, getRunnerClearances } from './runnerCatalog';
import { DEFAULT_HINGE_PRESET_ID, getDefaultHingePrices } from './hingeCatalog';
import { getDefaultHandlePrices } from './handleCatalog';
import { getDefaultConnectingFittingPrices } from './connectingFittingCatalog';
import { getDefaultScrewPrices } from './screwCatalog';
import { normalizeMaterialSuppliers } from './materialSupplierPrices';
import type {
  BedroomWallExtra,
  Client,
  CutHouseChargeSettings,
  DoorConfig,
  DoorGaps,
  DrawerConfig,
  EdgingMaterial,
  Job,
  Material,
  Unit,
} from '../types';
import { defaultBedroomWallExtra, extraLayoutUnit } from './extrasRules';
import { DEFAULT_DOOR_GAPS, upgradeLegacyDoorGaps } from './doorRules';
import { DEFAULT_DRAWER_GAPS, DEFAULT_GAP_TO_DOOR_MM, syncDrawerOpeningFromFront } from './drawerRules';
import { syncFrontLayoutToUnit } from './frontLayout';
import { recordJobsBackup } from './backupReminder';
import { DEFAULT_QUOTE_TERMS } from './constants';
import {
  ensureMaterialCatalog,
  hydrateJobFromCatalog,
  loadMaterialCatalog,
  mergeIntoMaterialCatalog,
} from './materialCatalog';
import { applyGelmarSnapshotToJobPricing } from './gelmarPriceSnapshot';
import { loadPriceList } from './priceList';
import { DEFAULT_COUNTERTOP_CATALOG, normalizeCountertopCatalog } from './countertopCatalog';
import { DEFAULT_HARDWARE_PRICING, resolveHardwarePricing } from './hardwarePricing';
import { requireUserDataScope, userStorageKeys } from './userDataScope';

function migrateDoor(d: DoorConfig & { gap?: number }, materials: Material[], edgingMaterials: EdgingMaterial[]): DoorConfig {
  const boardMat = materials.find((m) => m.id === d.materialId);
  const legacyGap = d.gap;
  const gaps: DoorGaps = upgradeLegacyDoorGaps(
    d.gaps ?? {
      left: DEFAULT_DOOR_GAPS.left,
      right: DEFAULT_DOOR_GAPS.right,
      top: DEFAULT_DOOR_GAPS.top,
      bottom: DEFAULT_DOOR_GAPS.bottom,
      between: legacyGap ?? DEFAULT_DOOR_GAPS.between,
    },
  );
  return {
    ...d,
    gaps,
    edgingMaterialId: d.edgingMaterialId ?? boardMat?.edgingMaterialId ?? edgingMaterials[0]?.id ?? '',
    hinge: d.hinge ?? { type: 'preset', presetId: DEFAULT_HINGE_PRESET_ID },
  };
}

function migrateDrawer(
  d: DrawerConfig,
  unit: Unit,
  materials: Material[],
  edgingMaterials: EdgingMaterial[],
): DrawerConfig {
  const legacyMaterial = d.boxMaterialId ?? d.frontMaterialId ?? d.materialId ?? materials[0]?.id ?? '';
  const boxMaterialId = d.boxMaterialId ?? d.materialId ?? legacyMaterial;
  const frontMaterialId = d.frontMaterialId ?? d.materialId ?? legacyMaterial;
  const boxBoardMat = materials.find((m) => m.id === boxMaterialId);
  const frontBoardMat = materials.find((m) => m.id === frontMaterialId);
  const fromRunner = getRunnerClearances(d.runner);
  const sideClearance =
    d.sideClearance ??
    (d.runner.type === 'custom'
      ? (d.runner.customSideClearance ?? fromRunner.sideClearance)
      : fromRunner.sideClearance);
  return syncDrawerOpeningFromFront(
    {
      ...d,
      boxMaterialId,
      frontMaterialId,
      sideClearance,
      frontQty: d.frontQty ?? 1,
      gapToDoorMm: d.gapToDoorMm ?? DEFAULT_GAP_TO_DOOR_MM,
      openingWidth: d.openingWidth ?? unit.width,
      openingHeight: d.openingHeight ?? unit.height,
      gaps: d.gaps ?? { ...DEFAULT_DRAWER_GAPS, between: DEFAULT_DRAWER_GAPS.between },
      frontEdgingPattern: d.frontEdgingPattern ?? '2_long_2_short',
      frontEdgingMaterialId: d.frontEdgingMaterialId ?? frontBoardMat?.edgingMaterialId ?? edgingMaterials[0]?.id ?? '',
      boxFrontBackEdgingPattern: d.boxFrontBackEdgingPattern ?? '1_long_2_short',
      boxSideEdgingPattern: d.boxSideEdgingPattern ?? d.boxEdgingPattern ?? '1_long',
      boxEdgingMaterialId: d.boxEdgingMaterialId ?? boxBoardMat?.edgingMaterialId ?? edgingMaterials[0]?.id ?? '',
    },
    (unit.doors?.length ?? 0) > 0,
    unit.height,
    unit.drawers,
  );
}

function migrateExtra(
  extra: BedroomWallExtra,
  unit: Unit,
  materials: Material[],
  edgingMaterials: EdgingMaterial[],
  boardThickness = 16,
): BedroomWallExtra {
  const fallback = edgingMaterials[0]?.id ?? '';
  const base = defaultBedroomWallExtra(unit, fallback);
  const T = Math.max(0, boardThickness);
  const innerTopLength = Math.max(1, Math.round(extra.width || unit.width) - 2 * T);
  const topDepthDefault = Math.max(1, Math.round(extra.depth || unit.depth));
  const merged: BedroomWallExtra = {
    ...base,
    ...extra,
    id: extra.id || base.id,
    drawers: extra.drawers ?? [],
    drawerCarcassQty: Math.max(0, Math.floor(extra.drawerCarcassQty ?? base.drawerCarcassQty)),
    topQty: Math.max(1, Math.floor(extra.topQty ?? base.topQty)),
    topLength: Math.max(1, Math.round(extra.topLength || innerTopLength)),
    topDepth: Math.max(1, Math.round(extra.topDepth || topDepthDefault)),
    topMaterialId: extra.topMaterialId || base.topMaterialId,
    topEdgingPattern: extra.topEdgingPattern ?? base.topEdgingPattern,
    topEdgingMaterialId: extra.topEdgingMaterialId || base.topEdgingMaterialId,
  };
  const extraUnit = extraLayoutUnit({ ...unit, doors: [] }, merged);
  return {
    ...merged,
    drawers: merged.drawers.map((d) => migrateDrawer(d, extraUnit, materials, edgingMaterials)),
  };
}

const emptyClient = (): Client => ({
  name: '',
  phone: '',
  address: '',
  ref: '',
  notes: '',
});

export function createNewJob(): Job {
  const now = new Date().toISOString();
  const catalog = ensureMaterialCatalog(loadJobs());
  const job: Job = {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    client: emptyClient(),
    installer: { ...EMPTY_INSTALLER },
    settings: { ...DEFAULT_SETTINGS },
    materials: catalog.materials.map((m) => ({ ...m })),
    edgingMaterials: catalog.edgingMaterials.map((e) => ({ ...e })),
    masonite: { ...DEFAULT_MASONITE },
    plasticKickplate: { ...DEFAULT_PLASTIC_KICKPLATE },
    countertopCatalog: structuredClone(DEFAULT_COUNTERTOP_CATALOG),
    runnerPrices: { ...DEFAULT_RUNNER_PRICES },
    hingePrices: { ...DEFAULT_HINGE_PRICES },
    handlePrices: { ...DEFAULT_HANDLE_PRICES },
    screwPrices: { ...DEFAULT_SCREW_PRICES },
    connectingFittingPrices: { ...DEFAULT_CONNECTING_FITTING_PRICES },
    installRates: { ...DEFAULT_INSTALL_RATES },
    hardwarePricing: structuredClone(DEFAULT_HARDWARE_PRICING),
    units: [],
  };
  const list = loadPriceList();
  const withDefaults = !list
    ? job
    : (() => {
        const { savedAt: _savedAt, ...defaults } = structuredClone(list);
        return migrateJob({ ...job, ...defaults });
      })();
  return applyGelmarSnapshotToJobPricing(withDefaults);
}

export function duplicateJob(source: Job): Job {
  const now = new Date().toISOString();
  const copy = structuredClone(source);
  const unitIdMap = new Map<string, string>();
  const units = copy.units.map((u) => {
    const id = crypto.randomUUID();
    unitIdMap.set(u.id, id);
    return { ...u, id };
  });
  return {
    ...copy,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    orderLocked: false,
    orderLockedAt: undefined,
    client: { ...copy.client, name: `${copy.client.name || 'Untitled job'} (copy)` },
    units,
    installCountertops: remapInstallCountertops(
      migrateInstallCountertops(copy.installCountertops, copy.units ?? [], copy.countertopCatalog),
      unitIdMap,
    ),
  };
}

export function isJobOrderLocked(job: Job): boolean {
  return job.orderLocked === true;
}

export function setJobOrderLocked(jobs: Job[], jobId: string, locked: boolean): Job[] {
  const now = new Date().toISOString();
  return jobs.map((j) => {
    if (j.id !== jobId) return j;
    if (locked) {
      return { ...j, orderLocked: true, orderLockedAt: now, updatedAt: now };
    }
    return { ...j, orderLocked: false, orderLockedAt: undefined, updatedAt: now };
  });
}

export function migrateCutHouseCharges(ch?: CutHouseChargeSettings): Required<CutHouseChargeSettings> {
  const merged = { ...DEFAULT_CUT_HOUSE_CHARGES, ...ch };
  if (merged.masoniteOneFullSheetFromCutHouse && !ch?.masoniteHb001Explicit) {
    merged.masoniteOneFullSheetFromCutHouse = false;
  }
  return merged;
}

function migrateMaterial(m: Material, defaultEdgingId: string): Material {
  return normalizeMaterialSuppliers({
    ...m,
    edgingMaterialId: m.edgingMaterialId ?? defaultEdgingId,
  });
}

/** Normalize every job after merge / cloud pull so door gaps and layout stay current. */
export function migrateJobs(jobs: Job[]): Job[] {
  return jobs.map((j) => migrateJob(j));
}

export function migrateJob(job: Job): Job {
  const edgingMaterials = job.edgingMaterials?.length
    ? job.edgingMaterials
    : DEFAULT_EDGING.map((e) => ({ ...e }));
  const defaultEdgingId = edgingMaterials[0]?.id ?? 'edge-white-1';
  const installRooms = normalizeInstallRooms(job);
  const defaultRoomId = installRooms[0]?.id;

  return {
    ...job,
    installer: normalizeInstallerDetails(job.installer),
    edgingMaterials,
    masonite: { ...DEFAULT_MASONITE, ...job.masonite },
    plasticKickplate: normalizePlasticKickplate(job.plasticKickplate ?? { ...DEFAULT_PLASTIC_KICKPLATE }),
    countertopCatalog: normalizeCountertopCatalog(job.countertopCatalog ?? DEFAULT_COUNTERTOP_CATALOG),
    installRooms,
    installCountertops: migrateInstallCountertops(
      job.installCountertops,
      job.units ?? [],
      job.countertopCatalog,
    ),
    installWalls: [],
    runnerPrices: { ...getDefaultRunnerPrices(), ...job.runnerPrices },
    hingePrices: { ...getDefaultHingePrices(), ...job.hingePrices },
    handlePrices: { ...getDefaultHandlePrices(), ...(job.handlePrices ?? {}) },
    screwPrices: { ...getDefaultScrewPrices(), ...job.screwPrices },
    connectingFittingPrices: { ...getDefaultConnectingFittingPrices(), ...job.connectingFittingPrices },
    installRates: { ...DEFAULT_INSTALL_RATES, ...job.installRates },
    quoteTerms: { ...DEFAULT_QUOTE_TERMS, ...job.quoteTerms },
    hardwarePricing: resolveHardwarePricing(job),
    settings: {
      ...DEFAULT_SETTINGS,
      ...job.settings,
      cutHouseCharges: migrateCutHouseCharges(job.settings?.cutHouseCharges),
    },
    materials: (job.materials ?? []).map((m) => migrateMaterial(m, defaultEdgingId)),
    units: (job.units ?? []).map((u) => {
      const unitQty = u.unitQty ?? 1;
      const defaultMat = job.materials?.[0]?.id ?? 'mat-white';
      const plinth = isKitchenBase(u.type) || u.type === 'bedroom'
        ? {
            ...(u.plinth ?? defaultPlinth({ settings: { ...DEFAULT_SETTINGS, ...job.settings }, materials: job.materials ?? [] }, u.carcass?.leftMaterialId)),
            kickplateType: u.plinth?.kickplateType ?? 'wood',
            kickplateCoverage: u.plinth?.kickplateCoverage ?? 'front',
            kickplateSide: u.plinth?.kickplateSide ?? 'left',
            kickplateEdgingLongCount:
              u.plinth?.kickplateEdgingLongCount ??
              kickplateEdgingFromLegacyPattern(u.plinth?.kickplateEdgingPattern).long,
            kickplateEdgingShortCount:
              u.plinth?.kickplateEdgingShortCount ??
              kickplateEdgingFromLegacyPattern(u.plinth?.kickplateEdgingPattern).short,
            kickplateEdgingMaterialId:
              u.plinth?.kickplateEdgingMaterialId ??
              (job.materials ?? []).find((m) => m.id === (u.plinth?.kickplateMaterialId ?? defaultMat))?.edgingMaterialId ??
              defaultEdgingId,
            feetRequired: u.plinth?.feetRequired ?? true,
            kickplateFrontRunMm: u.plinth?.kickplateFrontRunMm,
            kickplateSideRunMm: u.plinth?.kickplateSideRunMm,
          }
        : undefined;
      const carcass = u.carcass ?? {};
      const mountType = normalizeMountType(u.type, carcass.mountType);
      const leftMat = (job.materials ?? []).find((m) => m.id === carcass.leftMaterialId);
      const rightMat = (job.materials ?? []).find((m) => m.id === carcass.rightMaterialId);
      const bottomMat = (job.materials ?? []).find((m) => m.id === (carcass.bottomMaterialId ?? defaultMat));
      const fillerMat = (job.materials ?? []).find((m) => m.id === (carcass.fillerMaterialId ?? defaultMat));
      const shelfMat = (job.materials ?? []).find((m) => m.id === (carcass.shelfMaterialId ?? defaultMat));
      const fillerEdgingDefault =
        carcass.fillerEdgingMaterialId ??
        leftMat?.edgingMaterialId ??
        fillerMat?.edgingMaterialId ??
        defaultEdgingId;
      const unitHeight = u.height ?? 720;
      const spice =
        mountType === 'spice' && isKitchenBase(u.type)
          ? {
              ...defaultSpiceCupboardConfig(unitHeight),
              ...u.spice,
              frontHeightMm: resolveSpiceFrontHeightMm(u.spice ?? defaultSpiceCupboardConfig(unitHeight), unitHeight),
            }
          : u.spice;
      const migrated = syncFrontLayoutToUnit({
        ...u,
        unitQty,
        plinth,
        spice,
        carcass: {
          ...carcass,
          backingType: carcass.backingType ?? 'none',
          backingMaterialId: carcass.backingMaterialId ?? carcass.bottomMaterialId ?? defaultMat,
          countertopType: carcass.countertopType ?? 'granite',
          mountType,
          shelfQty:
            mountType === 'spice'
              ? 0
              : mountType === 'floor_corner'
                ? 1
                : mountType === 'wall_corner'
                  ? 2
                  : (carcass.shelfQty ?? 0),
          leftEdgingMaterialId: carcass.leftEdgingMaterialId ?? leftMat?.edgingMaterialId ?? defaultEdgingId,
          rightEdgingMaterialId: carcass.rightEdgingMaterialId ?? rightMat?.edgingMaterialId ?? defaultEdgingId,
          bottomEdgingMaterialId: carcass.bottomEdgingMaterialId ?? bottomMat?.edgingMaterialId ?? defaultEdgingId,
          topMaterialId: carcass.topMaterialId ?? carcass.bottomMaterialId ?? defaultMat,
          topEdgingMaterialId:
            carcass.topEdgingMaterialId ??
            (job.materials ?? []).find((m) => m.id === (carcass.topMaterialId ?? carcass.bottomMaterialId ?? defaultMat))
              ?.edgingMaterialId ??
            bottomMat?.edgingMaterialId ??
            defaultEdgingId,
          shelfEdgingMaterialId: carcass.shelfEdgingMaterialId ?? shelfMat?.edgingMaterialId ?? defaultEdgingId,
          fillerEdgingMaterialId: fillerEdgingDefault,
        },
        doors: (u.doors ?? []).map((d) => migrateDoor(d, job.materials ?? [], edgingMaterials)),
        drawers: (u.drawers ?? []).map((d) => migrateDrawer(d, u, job.materials ?? [], edgingMaterials)),
        extrasEnabled: u.extrasEnabled === true,
        customExtras: u.customExtras ?? [],
        extras: (u.extras ?? []).map((e) =>
          migrateExtra(
            e,
            { ...u, carcass: u.carcass, doors: u.doors ?? [], drawers: u.drawers ?? [] } as Unit,
            job.materials ?? [],
            edgingMaterials,
            job.settings?.thickness ?? 16,
          ),
        ),
      });
      const withDoors = isFloorCorner(migrated)
        ? syncFloorCornerDoors(migrated)
        : isWallCorner(migrated)
          ? syncWallCornerDoors(migrated)
          : migrated;
      const layout = withDoors.installLayout;
      if (!layout || !defaultRoomId) return withDoors;
      const roomId =
        layout.roomId && installRooms.some((room) => room.id === layout.roomId)
          ? layout.roomId
          : defaultRoomId;
      return { ...withDoors, installLayout: { ...layout, roomId } };
    }),
  };
}

export function loadJobs(): Job[] {
  try {
    requireUserDataScope();
    const raw = localStorage.getItem(userStorageKeys.jobs());
    if (!raw) {
      ensureMaterialCatalog([]);
      return [];
    }
    const parsed = JSON.parse(raw) as Job[];
    const catalog = ensureMaterialCatalog(parsed);
    return parsed.map((j) => migrateJob(hydrateJobFromCatalog(j, catalog)));
  } catch {
    return [];
  }
}

export function saveJobs(jobs: Job[]): void {
  requireUserDataScope();
  localStorage.setItem(userStorageKeys.jobs(), JSON.stringify(jobs));
}

export function upsertJob(jobs: Job[], job: Job): Job[] {
  const updated = migrateJob({ ...job, updatedAt: new Date().toISOString() });
  const idx = jobs.findIndex((j) => j.id === job.id);
  if (idx >= 0) {
    const next = [...jobs];
    next[idx] = updated;
    return next;
  }
  return [updated, ...jobs];
}

export function deleteJob(jobs: Job[], id: string): Job[] {
  return jobs.filter((j) => j.id !== id);
}

function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportJobJson(job: Job): void {
  downloadJson(job, `cuboards-${job.client.ref || job.client.name || job.id}.json`);
  recordJobsBackup();
}

export function exportAllJobsJson(jobs: Job[]): void {
  downloadJson(jobs, `cuboards-backup-${new Date().toISOString().slice(0, 10)}.json`);
  recordJobsBackup();
}

/** Accepts a single exported job or a full backup (array of jobs). */
export function importJobsJson(file: File): Promise<Job[]> {
  return file.text().then((text) => {
    const parsed = JSON.parse(text) as Job | Job[];
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((raw) => {
      if (raw.materials?.length || raw.edgingMaterials?.length) {
        mergeIntoMaterialCatalog(raw.materials ?? [], raw.edgingMaterials ?? []);
      }
      const catalog = loadMaterialCatalog() ?? ensureMaterialCatalog([]);
      const job = migrateJob(hydrateJobFromCatalog(raw, catalog));
      if (!job.id || !job.settings) throw new Error('Invalid job file');
      return { ...job, id: crypto.randomUUID(), updatedAt: new Date().toISOString() };
    });
  });
}

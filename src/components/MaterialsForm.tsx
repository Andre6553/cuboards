import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  CONNECTING_FITTING_CATALOG,
  CUT_SIZE_MODE_LABELS,
  DEFAULT_CUT_HOUSE_CHARGES,
  DEFAULT_INSTALL_RATES,
  DEFAULT_QUOTE_TERMS,
  DEFAULT_SCREW_USAGE,
  SHEET_SIZE_PRESETS,
  GELMAR_CONNECTING_FITTINGS_SCRAPED_AT,
  GELMAR_HANDLES_SCRAPED_AT,
  GELMAR_HINGES_SCRAPED_AT,
  GELMAR_SCRAPED_AT,
  GELMAR_SCREWS_SCRAPED_AT,
  getConnectingFittingById,
  getHandleById,
  getHandleGroups,
  getHingeById,
  getHingeGroups,
  getRunnerById,
  getRunnerGroups,
  getScrewById,
  SCREW_CATALOG,
} from '../lib/constants';
import {
  applyGelmarPricesToJob,
  emptyGelmarRefreshUi,
  fetchGelmarLivePrices,
  gelmarRefreshNote,
  notifyGelmarRefreshFailure,
  type GelmarRefreshUiState,
} from '../lib/gelmarPriceRefresh';
import { patchGelmarCategoryPrices, type GelmarPriceCategory } from '../lib/gelmarPriceSnapshot';
import {
  formatMoney,
  priceInputLabel,
  QUOTE_CURRENCIES,
  ratePerUnitLabel,
  resolveQuoteCurrency,
} from '../lib/currency';

import type {
  ConnectingFittingPrices,
  CutHouseChargeSettings,
  CutSizeMode,
  CustomHardwareItem,
  EdgingMaterial,
  HandlePrices,
  HardwarePricing,
  HingePrices,
  InstallRates,
  Job,
  MasoniteConfig,
  Material,
  PlasticKickplateConfig,
  PlasticKickplateProduct,
  CountertopCatalog,
  QuoteTerms,
  RunnerPrices,
  ScrewPrices,
} from '../types';

import { schedulePushUserPrefs } from '../lib/cloudPrefsPush';
import { GELMAR_PLINTH_CORNER_PRODUCTS } from '../lib/gelmarKickplateCatalog';
import {
  isPlasticKickplateHeight,
  normalizePlasticKickplate,
  PLASTIC_KICKPLATE_HEIGHTS,
  withGelmarCornerPrice,
  withGelmarKickplatePrice,
  type PlasticKickplateHeight,
} from '../lib/kickplateRules';
import {
  loadCommunityMaterialsPrefs,
  saveCommunityMaterialsPrefs,
} from '../lib/communityMaterials';
import {
  addMaterialSupplierRow,
  extractSupplierNamesFromMaterials,
  isCompleteSupplierName,
  mergeSupplierNameLists,
  removeMaterialSupplier,
  setMaterialOrderFromSupplier,
  setMaterialQuoteFromSupplier,
  setMaterialQuoteManual,
  updateMaterialSupplier,
} from '../lib/materialSupplierPrices';
import { loadMaterialCatalog } from '../lib/materialCatalog';
import { SupplierNamePick } from './SupplierNamePick';
import { CollapsibleSection } from './CollapsibleSection';
import { NumberInput } from './NumberInput';
import { CustomHardwareEditor } from './CustomHardwareEditor';
import { GelmarPriceRefreshPanel } from './GelmarPriceRefreshPanel';
import { JobDefaultHandlePicker } from './JobDefaultHandlePicker';
import { CountertopCatalogSection } from './CountertopCatalogSection';
import {
  DEFAULT_COUNTERTOP_CATALOG,
  normalizeCountertopCatalog,
} from '../lib/countertopCatalog';



interface Props {

  materials: Material[];

  edgingMaterials: EdgingMaterial[];

  masonite: MasoniteConfig;

  plasticKickplate: PlasticKickplateConfig;

  countertopCatalog?: CountertopCatalog;

  runnerPrices: RunnerPrices;

  hingePrices: HingePrices;

  handlePrices: HandlePrices;

  screwPrices: ScrewPrices;

  connectingFittingPrices: ConnectingFittingPrices;

  installRates: InstallRates;

  settings: Job['settings'];

  quoteTerms: QuoteTerms;

  hardwarePricing: HardwarePricing;

  onMaterialsChange: (materials: Material[]) => void;

  onEdgingChange: (edging: EdgingMaterial[]) => void;

  onMasoniteChange: (masonite: MasoniteConfig) => void;

  onPlasticKickplateChange: (plasticKickplate: PlasticKickplateConfig) => void;

  onCountertopCatalogChange: (catalog: CountertopCatalog) => void;

  onRunnerPricesChange: (prices: RunnerPrices) => void;

  onHingePricesChange: (prices: HingePrices) => void;

  onHandlePricesChange: (prices: HandlePrices) => void;

  onScrewPricesChange: (prices: ScrewPrices) => void;

  onConnectingFittingPricesChange: (prices: ConnectingFittingPrices) => void;

  onInstallRatesChange: (rates: InstallRates) => void;

  onSettingsChange: (settings: Job['settings']) => void;

  onQuoteTermsChange: (terms: QuoteTerms) => void;

  onHardwarePricingChange: (pricing: HardwarePricing) => void;

  totalJobCount?: number;

  onSyncBoardMaterialsToAllJobs?: () => { updatedCount: number; totalJobs: number };

  onSyncEdgingToAllJobs?: () => { updatedCount: number; totalJobs: number };

}



export function MaterialsForm({

  materials,

  edgingMaterials,

  masonite,

  plasticKickplate,

  countertopCatalog,

  onCountertopCatalogChange,

  runnerPrices,

  hingePrices,

  handlePrices,

  screwPrices,

  connectingFittingPrices,

  installRates,

  settings,

  onMaterialsChange,

  onEdgingChange,

  onMasoniteChange,

  onPlasticKickplateChange,

  onRunnerPricesChange,

  onHingePricesChange,

  onHandlePricesChange,

  onScrewPricesChange,

  onConnectingFittingPricesChange,

  onInstallRatesChange,

  onSettingsChange,

  quoteTerms,

  onQuoteTermsChange,

  hardwarePricing,

  onHardwarePricingChange,

  totalJobCount,

  onSyncBoardMaterialsToAllJobs,

  onSyncEdgingToAllJobs,

}: Props) {
  const [boardSyncNote, setBoardSyncNote] = useState<string | null>(null);
  const [edgingSyncNote, setEdgingSyncNote] = useState<string | null>(null);

  type CustomCat = keyof HardwarePricing['customCatalog'];

  const setUseGelmar = (category: keyof HardwarePricing['useGelmarCatalog'], useGelmar: boolean) =>
    onHardwarePricingChange({
      ...hardwarePricing,
      useGelmarCatalog: { ...hardwarePricing.useGelmarCatalog, [category]: useGelmar },
    });

  const setCustomCatalog = (category: CustomCat, items: CustomHardwareItem[]) =>
    onHardwarePricingChange({
      ...hardwarePricing,
      customCatalog: { ...hardwarePricing.customCatalog, [category]: items },
    });

  const install = { ...DEFAULT_INSTALL_RATES, ...installRates };
  const terms = { ...DEFAULT_QUOTE_TERMS, ...quoteTerms };
  const patchTerms = (patch: Partial<QuoteTerms>) => onQuoteTermsChange({ ...terms, ...patch });
  const fmt = (n: number) => formatMoney(n, settings);
  const currencySymbol = resolveQuoteCurrency(settings).symbol;
  const tops = normalizeCountertopCatalog(countertopCatalog ?? DEFAULT_COUNTERTOP_CATALOG);
  const setWoodenTops = (wooden: CountertopCatalog['wooden']) =>
    onCountertopCatalogChange(normalizeCountertopCatalog({ ...tops, wooden }));
  const setGraniteTops = (granite: CountertopCatalog['granite']) =>
    onCountertopCatalogChange(normalizeCountertopCatalog({ ...tops, granite }));

  const sheetPresetKey =
    SHEET_SIZE_PRESETS.find(
      (p) => p.width > 0 && p.width === settings.sheetWidth && p.height === settings.sheetHeight,
    )?.label ?? 'Custom';

  const applySheetPreset = (label: string) => {
    const preset = SHEET_SIZE_PRESETS.find((p) => p.label === label);
    if (!preset || preset.width === 0) return;
    onSettingsChange({ ...settings, sheetWidth: preset.width, sheetHeight: preset.height });
  };

  const patchInstall = (patch: Partial<InstallRates>) => onInstallRatesChange({ ...install, ...patch });

  const [refreshingKickplate, setRefreshingKickplate] = useState(false);
  const [kickplateRefresh, setKickplateRefresh] = useState<GelmarRefreshUiState>(emptyGelmarRefreshUi);
  const latestKickplate = useRef<{ config: PlasticKickplateConfig; onChange: Props['onPlasticKickplateChange'] } | null>(null);
  const kickplateDualRefreshTried = useRef(false);
  useEffect(() => {
    latestKickplate.current = { config: plasticKickplate, onChange: onPlasticKickplateChange };
    return () => { latestKickplate.current = null; };
  }, [plasticKickplate, onPlasticKickplateChange]);

  // Seed strip R/m + corner R each maps once so unit pricing has rates.
  useEffect(() => {
    const normalized = normalizePlasticKickplate(plasticKickplate);
    const beforeStrip = JSON.stringify(plasticKickplate.gelmarPricePerMetreByHeight ?? {});
    const afterStrip = JSON.stringify(normalized.gelmarPricePerMetreByHeight ?? {});
    const beforeCorner = JSON.stringify(plasticKickplate.gelmarCornerPriceEachByHeight ?? {});
    const afterCorner = JSON.stringify(normalized.gelmarCornerPriceEachByHeight ?? {});
    if (
      beforeStrip !== afterStrip ||
      beforeCorner !== afterCorner ||
      normalized.pricePerMetre !== plasticKickplate.pricePerMetre
    ) {
      onPlasticKickplateChange(normalized);
    }
  }, [plasticKickplate, onPlasticKickplateChange]);

  const [refreshingCorners, setRefreshingCorners] = useState(false);
  const [cornerRefresh, setCornerRefresh] = useState<GelmarRefreshUiState>(emptyGelmarRefreshUi);

  const [refreshingRunners, setRefreshingRunners] = useState(false);
  const [runnerRefresh, setRunnerRefresh] = useState<GelmarRefreshUiState>(() => emptyGelmarRefreshUi());
  const [refreshingHinges, setRefreshingHinges] = useState(false);
  const [hingeRefresh, setHingeRefresh] = useState<GelmarRefreshUiState>(() => emptyGelmarRefreshUi());
  const [refreshingHandles, setRefreshingHandles] = useState(false);
  const [handleRefresh, setHandleRefresh] = useState<GelmarRefreshUiState>(() => emptyGelmarRefreshUi());
  const [handleFilter, setHandleFilter] = useState('');
  const [refreshingScrews, setRefreshingScrews] = useState(false);
  const [screwRefresh, setScrewRefresh] = useState<GelmarRefreshUiState>(() => emptyGelmarRefreshUi());
  const [refreshingFittings, setRefreshingFittings] = useState(false);
  const [fittingRefresh, setFittingRefresh] = useState<GelmarRefreshUiState>(() => emptyGelmarRefreshUi());
  const [acceptCommunityBoards, setAcceptCommunityBoards] = useState(
    () => loadCommunityMaterialsPrefs().acceptUpdates,
  );
  const [expandedSupplierMaterialIds, setExpandedSupplierMaterialIds] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    const sync = () => setAcceptCommunityBoards(loadCommunityMaterialsPrefs().acceptUpdates);
    window.addEventListener('cuboards-community-prefs', sync);
    return () => window.removeEventListener('cuboards-community-prefs', sync);
  }, []);

  const formatRunnerChangeLabel = (id: string) => {
    const r = getRunnerById(id);
    if (!r) return id;
    const category = (r.categoryLabel ?? r.category).replace(/^Gelmar — /, '');
    const parts = [category, r.sku ? `SKU ${r.sku}` : null, r.lengthMm ? `${r.lengthMm} mm` : null].filter(Boolean);
    return parts.join(' · ');
  };

  const formatHingeChangeLabel = (id: string) => {
    const h = getHingeById(id);
    if (!h) return id;
    const category = h.categoryLabel.replace(/^Gelmar — /, '');
    return [category, h.sku ? `SKU ${h.sku}` : null, h.shortName.replace(/ · SKU \d+ · R [\d.]+$/, '')].filter(Boolean).join(' · ');
  };

  const formatHandleChangeLabel = (id: string) => {
    const h = getHandleById(id);
    if (!h) return id;
    return [h.sku ? `SKU ${h.sku}` : null, h.name].filter(Boolean).join(' · ');
  };

  const formatScrewChangeLabel = (id: string) => {
    const s = getScrewById(id);
    if (!s) return id;
    return `SKU ${s.sku} · ${s.diameterMm}×${s.lengthMm} mm · pack ${s.packSize}`;
  };

  const formatFittingChangeLabel = (id: string) => {
    const f = getConnectingFittingById(id);
    if (!f) return id;
    return `SKU ${f.sku} · pack ${f.packSize}`;
  };

  const runGelmarRefresh = async (options: {
    apiPath: string;
    gelmarCategory?: GelmarPriceCategory;
    setRefreshing: (v: boolean) => void;
    setUi: (ui: GelmarRefreshUiState) => void;
    currentPrices: Record<string, number>;
    getDefault: (id: string) => number | undefined;
    formatLabel: (id: string) => string;
    onPricesChange: (next: Record<string, number>) => void;
  }) => {
    options.setRefreshing(true);
    options.setUi(emptyGelmarRefreshUi());
    try {
      const data = await fetchGelmarLivePrices(options.apiPath);
      const { nextPrices, changes, checked } = applyGelmarPricesToJob(
        options.currentPrices,
        data.prices,
        options.getDefault,
        options.formatLabel,
      );
      options.onPricesChange(nextPrices);
      if (options.gelmarCategory) {
        patchGelmarCategoryPrices(options.gelmarCategory, nextPrices, data.scrapedAt);
      }
      options.setUi({
        note: gelmarRefreshNote(changes, checked.length, data.scrapedAt),
        error: null,
        changes,
        checked,
        liveAt: data.scrapedAt ?? null,
      });
    } catch (err) {
      options.setUi({
        ...emptyGelmarRefreshUi(),
        error: notifyGelmarRefreshFailure(err),
      });
    } finally {
      options.setRefreshing(false);
    }
  };

  const applyGelmarKickplatePrice = (
    height: PlasticKickplateHeight,
    pricePerMetre: number,
    updateJobDefault: boolean,
  ) => {
    const latest = latestKickplate.current;
    if (!latest || latest.config.useGelmarCatalog === false) return;
    let next = withGelmarKickplatePrice(latest.config, height, pricePerMetre);
    if (updateJobDefault) {
      next = { ...next, stripHeight: height, pricePerMetre };
    }
    latest.onChange(next);
    latestKickplate.current = { config: next, onChange: latest.onChange };
  };

  /** Quietly fill the other Gelmar height into the per-height cache (no UI spinner). */
  const refreshOtherGelmarKickplateHeight = (height: PlasticKickplateHeight) => {
    void fetchGelmarLivePrices(`/api/gelmar-kickplate?height=${height}`)
      .then(({ prices }) => {
        const pricePerMetre = prices.pricePerMetre;
        if (typeof pricePerMetre !== 'number' || !Number.isFinite(pricePerMetre)) return;
        applyGelmarKickplatePrice(height, pricePerMetre, false);
      })
      .catch(() => {
        /* Primary refresh already owns the error UI. */
      });
  };

  const refreshGelmarKickplate = (height: number, opts?: { alsoRefreshOther?: boolean }) => {
    const h: PlasticKickplateHeight = height === 150 ? 150 : 100;
    void runGelmarRefresh({
      apiPath: `/api/gelmar-kickplate?height=${h}`,
      setRefreshing: setRefreshingKickplate,
      setUi: setKickplateRefresh,
      currentPrices: {
        pricePerMetre:
          plasticKickplate.gelmarPricePerMetreByHeight?.[h] ?? plasticKickplate.pricePerMetre,
      },
      getDefault: () => undefined,
      formatLabel: () => `White ${h} mm plinth per metre`,
      onPricesChange: ({ pricePerMetre }) => {
        applyGelmarKickplatePrice(h, pricePerMetre, true);
      },
    });
    if (opts?.alsoRefreshOther !== false) {
      refreshOtherGelmarKickplateHeight(h === 100 ? 150 : 100);
    }
  };

  const canRefreshKickplate = isPlasticKickplateHeight(plasticKickplate.stripHeight);

  const changeKickplateHeight = (stripHeight: number) => {
    const h = isPlasticKickplateHeight(stripHeight) ? stripHeight : 100;
    const mapped = plasticKickplate.gelmarPricePerMetreByHeight?.[h];
    const next = normalizePlasticKickplate({
      ...plasticKickplate,
      stripHeight: h,
      pricePerMetre: typeof mapped === 'number' ? mapped : plasticKickplate.pricePerMetre,
    });
    onPlasticKickplateChange(next);
    if (latestKickplate.current) {
      latestKickplate.current = { ...latestKickplate.current, config: next };
    }
    setKickplateRefresh(emptyGelmarRefreshUi());
    if (next.useGelmarCatalog !== false) {
      refreshGelmarKickplate(h);
    }
  };

  const setGelmarHeightPrice = (height: PlasticKickplateHeight, pricePerMetre: number) => {
    const next = withGelmarKickplatePrice(plasticKickplate, height, pricePerMetre);
    onPlasticKickplateChange(next);
    if (latestKickplate.current) {
      latestKickplate.current = { ...latestKickplate.current, config: next };
    }
  };

  const setCornerHeightPrice = (height: PlasticKickplateHeight, priceEach: number) => {
    const next = withGelmarCornerPrice(plasticKickplate, height, priceEach);
    onPlasticKickplateChange(next);
    if (latestKickplate.current) {
      latestKickplate.current = { ...latestKickplate.current, config: next };
    }
  };

  const refreshGelmarPlinthCorners = () => {
    setRefreshingCorners(true);
    setCornerRefresh(emptyGelmarRefreshUi());
    const baseline = { ...plasticKickplate };
    void Promise.all(
      PLASTIC_KICKPLATE_HEIGHTS.map(async (h) => {
        const { scrapedAt, prices } = await fetchGelmarLivePrices(`/api/gelmar-plinth-corner?height=${h}`);
        return { h, priceEach: prices.priceEach, scrapedAt };
      }),
    )
      .then((rows) => {
        let next = latestKickplate.current?.config ?? baseline;
        const changes: { id: string; label: string; oldPrice: number; newPrice: number }[] = [];
        const checked: { id: string; label: string; price: number }[] = [];
        for (const { h, priceEach } of rows) {
          if (typeof priceEach !== 'number' || !Number.isFinite(priceEach)) continue;
          const oldPrice = baseline.gelmarCornerPriceEachByHeight?.[h] ?? (h === 150 ? 11 : 8);
          checked.push({ id: String(h), label: `Plinth corner ${h} mm each`, price: priceEach });
          if (oldPrice !== priceEach) {
            changes.push({
              id: String(h),
              label: `Plinth corner ${h} mm each`,
              oldPrice,
              newPrice: priceEach,
            });
          }
          next = withGelmarCornerPrice(next, h, priceEach);
        }
        onPlasticKickplateChange(next);
        if (latestKickplate.current) {
          latestKickplate.current = { ...latestKickplate.current, config: next };
        }
        setCornerRefresh({
          note: gelmarRefreshNote(changes, checked.length, rows[0]?.scrapedAt),
          error: null,
          changes,
          checked,
          liveAt: rows[0]?.scrapedAt ?? new Date().toISOString().slice(0, 10),
        });
      })
      .catch((err) => {
        setCornerRefresh({
          ...emptyGelmarRefreshUi(),
          error: notifyGelmarRefreshFailure(err),
        });
      })
      .finally(() => setRefreshingCorners(false));
  };

  // When Gelmar is on, fill any missing 100/150 rate once (quote needs both).
  useEffect(() => {
    if (plasticKickplate.useGelmarCatalog === false) {
      kickplateDualRefreshTried.current = false;
      return;
    }
    if (!canRefreshKickplate || refreshingKickplate || kickplateDualRefreshTried.current) return;
    const map = plasticKickplate.gelmarPricePerMetreByHeight;
    const missing = PLASTIC_KICKPLATE_HEIGHTS.some(
      (h) => map?.[h] == null || !Number.isFinite(map[h]),
    );
    if (!missing) return;
    kickplateDualRefreshTried.current = true;
    refreshGelmarKickplate(plasticKickplate.stripHeight);
  }, [
    plasticKickplate.useGelmarCatalog,
    plasticKickplate.stripHeight,
    plasticKickplate.gelmarPricePerMetreByHeight,
    canRefreshKickplate,
    refreshingKickplate,
  ]);

  const kickplateProducts = plasticKickplate.customProducts ?? [];
  const setKickplateProducts = (customProducts: PlasticKickplateProduct[]) =>
    onPlasticKickplateChange({ ...plasticKickplate, customProducts });

  const patchKickplateProduct = (id: string, patch: Partial<PlasticKickplateProduct>) =>
    setKickplateProducts(kickplateProducts.map((product) => product.id === id ? { ...product, ...patch } : product));

  const refreshGelmarRunners = () =>
    void runGelmarRefresh({
      apiPath: '/api/gelmar-runners',
      gelmarCategory: 'runners',
      setRefreshing: setRefreshingRunners,
      setUi: setRunnerRefresh,
      currentPrices: runnerPrices,
      getDefault: (id) => getRunnerById(id)?.defaultPrice,
      formatLabel: formatRunnerChangeLabel,
      onPricesChange: onRunnerPricesChange,
    });

  const refreshGelmarHinges = () =>
    void runGelmarRefresh({
      apiPath: '/api/gelmar-hinges',
      gelmarCategory: 'hinges',
      setRefreshing: setRefreshingHinges,
      setUi: setHingeRefresh,
      currentPrices: hingePrices,
      getDefault: (id) => getHingeById(id)?.defaultPrice,
      formatLabel: formatHingeChangeLabel,
      onPricesChange: onHingePricesChange,
    });

  const refreshGelmarHandles = () =>
    void runGelmarRefresh({
      apiPath: '/api/gelmar-handles',
      gelmarCategory: 'handles',
      setRefreshing: setRefreshingHandles,
      setUi: setHandleRefresh,
      currentPrices: handlePrices,
      getDefault: (id) => getHandleById(id)?.defaultPrice,
      formatLabel: formatHandleChangeLabel,
      onPricesChange: onHandlePricesChange,
    });

  const filteredHandleGroups = useMemo(() => {
    const q = handleFilter.trim().toLowerCase();
    const groups = getHandleGroups();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        handles: g.handles.filter(
          (h) =>
            h.name.toLowerCase().includes(q) ||
            (h.sku ?? '').includes(q) ||
            (h.centresMm != null && String(h.centresMm).includes(q)),
        ),
      }))
      .filter((g) => g.handles.length > 0);
  }, [handleFilter]);

  const refreshGelmarScrews = () =>
    void runGelmarRefresh({
      apiPath: '/api/gelmar-screws',
      gelmarCategory: 'screws',
      setRefreshing: setRefreshingScrews,
      setUi: setScrewRefresh,
      currentPrices: screwPrices,
      getDefault: (id) => getScrewById(id)?.defaultPackPrice,
      formatLabel: formatScrewChangeLabel,
      onPricesChange: onScrewPricesChange,
    });

  const refreshGelmarFittings = () =>
    void runGelmarRefresh({
      apiPath: '/api/gelmar-connecting-fittings',
      gelmarCategory: 'connectingFittings',
      setRefreshing: setRefreshingFittings,
      setUi: setFittingRefresh,
      currentPrices: connectingFittingPrices,
      getDefault: (id) => getConnectingFittingById(id)?.defaultPackPrice,
      formatLabel: formatFittingChangeLabel,
      onPricesChange: onConnectingFittingPricesChange,
    });

  const updateMaterial = (
    id: string,
    field: keyof Material,
    value: string | number | boolean | Material['sheetPurchaseUnit'],
  ) => {

    onMaterialsChange(materials.map((m) => (m.id === id ? { ...m, [field]: value } : m)));

  };

  const replaceMaterial = (id: string, next: Material) => {
    onMaterialsChange(materials.map((m) => (m.id === id ? next : m)));
  };

  const toggleSupplierPanel = (materialId: string) => {
    setExpandedSupplierMaterialIds((prev) => {
      const next = new Set(prev);
      if (next.has(materialId)) next.delete(materialId);
      else next.add(materialId);
      return next;
    });
  };

  const isManualQuote = (m: Material) => !m.quotePriceSource || m.quotePriceSource === 'manual';

  const knownSupplierNames = useMemo(() => {
    const merged = mergeSupplierNameLists(
      loadMaterialCatalog()?.supplierNames,
      extractSupplierNamesFromMaterials(materials),
      materials.map((m) => m.orderFromSupplier),
      settings.defaultOrderSupplier ? [settings.defaultOrderSupplier] : [],
      masonite.orderFromSupplier ? [masonite.orderFromSupplier] : [],
      masonite.largeOrderFromSupplier ? [masonite.largeOrderFromSupplier] : [],
    );
    return merged.filter(isCompleteSupplierName);
  }, [
    materials,
    settings.defaultOrderSupplier,
    masonite.orderFromSupplier,
    masonite.largeOrderFromSupplier,
  ]);



  const addMaterial = () => {

    onMaterialsChange([

      ...materials,

      {

        id: crypto.randomUUID(),

        name: 'New material',

        colour: '',

        pricePerSheet: 0,

        hasGrain: false,

        sheetPurchaseUnit: 'quarter',

        edgingMaterialId: edgingMaterials[0]?.id ?? '',

        orderFromSupplier: settings.defaultOrderSupplier?.trim() || undefined,

      },

    ]);

  };



  const updateEdging = (id: string, field: keyof EdgingMaterial, value: string | number) => {

    onEdgingChange(edgingMaterials.map((e) => (e.id === id ? { ...e, [field]: value } : e)));

  };



  const addEdging = () => {

    onEdgingChange([

      ...edgingMaterials,

      { id: crypto.randomUUID(), name: 'New edging', thickness: 1, pricePerMetre: 10 },

    ]);

  };



  return (

    <>

      <CollapsibleSection title="Job settings">

        <div className="form-grid form-grid-4">

          <label>

            Door/drawer gap (mm)

            <NumberInput  value={settings.defaultGap} onChange={(n) => onSettingsChange({ ...settings, defaultGap: n })} />

          </label>

          <label>

            Default filler width (mm)

            <NumberInput  value={settings.defaultFillerWidth} onChange={(n) => onSettingsChange({ ...settings, defaultFillerWidth: n })} />

          </label>

          <label>

            Default kickplate height (mm)

            <NumberInput  value={settings.defaultKickplateHeight} onChange={(n) => onSettingsChange({ ...settings, defaultKickplateHeight: n })} />

          </label>

          <label>

            Feet per kitchen base

            <NumberInput  min={2} max={8} value={settings.feetPerBaseUnit} onChange={(n) => onSettingsChange({ ...settings, feetPerBaseUnit: n })} />

          </label>

          <label>

            {priceInputLabel(settings, 'Plastic foot price each')}

            <NumberInput  value={settings.pricePerFoot} onChange={(n) => onSettingsChange({ ...settings, pricePerFoot: n })} />

          </label>

          <label>

            Cut list sizes

            <select

              value={settings.cutSizeMode ?? 'final'}

              onChange={(e) => onSettingsChange({ ...settings, cutSizeMode: e.target.value as CutSizeMode })}

            >

              {Object.entries(CUT_SIZE_MODE_LABELS).map(([k, v]) => (

                <option key={k} value={k}>{v}</option>

              ))}

            </select>

          </label>

          <label>
            Saw blade width (mm)
            <NumberInput
              min={1}
              max={25}
              step={0.5}
              value={settings.sawKerfMm ?? 4}
              onChange={(n) =>
                onSettingsChange({
                  ...settings,
                  sawKerfMm: Math.max(1, Math.min(25, n || 4)),
                })
              }
            />
          </label>

          <label>
            Default cut house
            <input
              className="table-input"
              list="cuboards-known-suppliers"
              value={settings.defaultOrderSupplier ?? ''}
              placeholder="Optional — new boards & masonite backs if unset"
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  defaultOrderSupplier: e.target.value.trim() || undefined,
                })
              }
            />
          </label>

          <label>
            Quote currency
            <select
              value={settings.quoteCurrency ?? 'ZAR'}
              onChange={(e) => onSettingsChange({ ...settings, quoteCurrency: e.target.value })}
            >
              {QUOTE_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            VAT rate (%)
            <NumberInput
              
              min={0}
              max={30}
              step={0.5}
              value={settings.vatRatePercent ?? 15}
              onChange={(n) => onSettingsChange({ ...settings, vatRatePercent: n })}
            />
          </label>

          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.pricesEnterAsInclVat === true}
              onChange={(e) => onSettingsChange({ ...settings, pricesEnterAsInclVat: e.target.checked })}
            />
            My prices are entered <strong>including VAT</strong>
          </label>

          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.showVatOnQuote !== false}
              onChange={(e) => onSettingsChange({ ...settings, showVatOnQuote: e.target.checked })}
            />
            Show VAT breakdown on quotes
          </label>

        </div>

        <h3 className="subsection-title">Default handle</h3>
        <p className="hint">
          Used for doors and drawer fronts on this job unless a unit picks a different handle. With Gelmar on,
          browse the photo catalog; with Gelmar off, pick one of your manual handles (or No Handle). Saved with
          the job (and My default prices).
        </p>
        <JobDefaultHandlePicker
          settings={settings}
          onSettingsChange={onSettingsChange}
          hardwarePricing={hardwarePricing}
          handlePrices={handlePrices}
          formatPrice={fmt}
        />

        <h3 className="subsection-title">Default materials for new units</h3>
        <p className="hint">
          Used when you <strong>+ Add unit</strong> or add doors/drawers on this job. Existing units stay as they
          are — change those by hand. Not saved to account defaults.
        </p>
        <div className="form-grid form-grid-4">
          <label>
            Visible side material
            <select
              value={settings.defaultVisibleSideMaterialId ?? ''}
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  defaultVisibleSideMaterialId: e.target.value || undefined,
                })
              }
            >
              <option value="">Auto (2nd board, else 1st)</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.colour ? ` (${m.colour})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Carcass material
            <select
              value={settings.defaultCarcassMaterialId ?? ''}
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  defaultCarcassMaterialId: e.target.value || undefined,
                })
              }
            >
              <option value="">Auto (1st board)</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.colour ? ` (${m.colour})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Carcass edging
            <select
              value={settings.defaultCarcassEdgingMaterialId ?? ''}
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  defaultCarcassEdgingMaterialId: e.target.value || undefined,
                })
              }
            >
              <option value="">Auto (from carcass board)</option>
              {edgingMaterials.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.thickness} mm)
                </option>
              ))}
            </select>
          </label>
          <label>
            Door material
            <select
              value={settings.defaultDoorMaterialId ?? ''}
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  defaultDoorMaterialId: e.target.value || undefined,
                })
              }
            >
              <option value="">Auto (same as visible side)</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.colour ? ` (${m.colour})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Door edging
            <select
              value={settings.defaultDoorEdgingMaterialId ?? ''}
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  defaultDoorEdgingMaterialId: e.target.value || undefined,
                })
              }
            >
              <option value="">Auto (from door board)</option>
              {edgingMaterials.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.thickness} mm)
                </option>
              ))}
            </select>
          </label>
          <label>
            Drawer front material
            <select
              value={settings.defaultDrawerFrontMaterialId ?? ''}
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  defaultDrawerFrontMaterialId: e.target.value || undefined,
                })
              }
            >
              <option value="">Auto (same as door)</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.colour ? ` (${m.colour})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Drawer front edging
            <select
              value={settings.defaultDrawerFrontEdgingMaterialId ?? ''}
              onChange={(e) =>
                onSettingsChange({
                  ...settings,
                  defaultDrawerFrontEdgingMaterialId: e.target.value || undefined,
                })
              }
            >
              <option value="">Auto (from drawer front board)</option>
              {edgingMaterials.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.thickness} mm)
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="hint">
          Drawer boxes use carcass material + carcass edging. Door/drawer fronts use the door and drawer front
          picks above.
        </p>

        <datalist id="cuboards-known-suppliers">
          {knownSupplierNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>

        <p className="hint">
          {settings.pricesEnterAsInclVat ? (
            <>
              Board, edging, hardware, and install rates are treated as <strong>incl VAT</strong>.
              {settings.showVatOnQuote !== false
                ? ' Client quote and PDF show ex VAT + VAT + total incl VAT (VAT is not added twice).'
                : ' Quotes show the incl VAT total from your prices.'}
            </>
          ) : (
            <>
              Board, edging, hardware, and install rates are <strong>ex VAT</strong> (default).
              {settings.showVatOnQuote !== false
                ? ` Client quote and PDF add ${settings.vatRatePercent ?? 15}% VAT on top.`
                : ' Quotes show ex VAT totals only.'}
            </>
          )}
        </p>

        <p className="hint">

          {(settings.cutSizeMode ?? 'final') === 'net'

            ? 'Net cut mode: board dimensions in the cut list have edging tape thickness subtracted on each edged side (uses thickness from edging tape linked to each board).'

            : 'Final size mode: cut list dimensions include edging — use as finished panel sizes after edge banding.'}

        </p>

        <p className="hint">
          <strong>Saw blade width</strong> is the kerf between cuts when nesting panels on a sheet — it affects sheet maps,
          offcuts, and board/masonite sheet counts on the quote. Nesting uses panel-saw strips (full-length rips, then
          crosscuts). Panel sizes on the cut list stay as finished dimensions.
        </p>

      </CollapsibleSection>



      <CollapsibleSection title="Sheet Size setting">

        <div className="sheet-settings-row">

          <label>
            Sheet size preset
            <select
              value={sheetPresetKey}
              onChange={(e) => {
                if (e.target.value === 'Custom') return;
                applySheetPreset(e.target.value);
              }}
            >
              {SHEET_SIZE_PRESETS.map((p) => (
                <option key={p.label} value={p.label}>{p.label}</option>
              ))}
            </select>
          </label>

          <label>

            Board thickness (mm)

            <select

              value={settings.thickness}

              onChange={(e) => onSettingsChange({ ...settings, thickness: Number(e.target.value) as 16 | 18 })}

            >

              <option value={16}>16 mm</option>

              <option value={18}>18 mm</option>

            </select>

          </label>

          <label className="sheet-size-field">

            Melamine sheet size (mm)

            <div className="sheet-size-pair">

              <NumberInput

                

                min={100}

                value={settings.sheetWidth}

                title="Sheet length"

                onChange={(n) => onSettingsChange({ ...settings, sheetWidth: Math.max(100, n || 2750) })}

              />

              <span className="sheet-size-sep">×</span>

              <NumberInput

                

                min={100}

                value={settings.sheetHeight}

                title="Sheet width"

                onChange={(n) => onSettingsChange({ ...settings, sheetHeight: Math.max(100, n || 1830) })}

              />

            </div>

          </label>

        </div>

        <p className="hint">

          Board thickness applies to all carcass parts (many SA kitchens use <strong>18 mm</strong> on bases, <strong>16 mm</strong> on wall units — pick one thickness per job). Sheet size {settings.sheetWidth} × {settings.sheetHeight} mm is used for costing — estimated usage uses each board&apos;s <strong>Buy as</strong> setting. For boards with <strong>Grain</strong> ticked, sheets are counted from a layout: grain runs along the sheet&apos;s long side, and sides, doors and drawer fronts are never rotated (grain top to bottom).

        </p>

        <label>
          Board cutting allowance (%)
          <NumberInput
            
            min={0}
            max={50}
            step={1}
            value={settings.boardWastagePercent ?? 0}
            onChange={(n) => onSettingsChange({ ...settings, boardWastagePercent: Math.max(0, n) })}
          />
        </label>
        <p className="hint">
          Adds extra area before <strong>sheet count on the quote</strong> only (e.g. 10% for mistakes or unlisted waste). It
          does not change panel sizes or the <strong>Board offcuts</strong> list on the cut list — that list comes from nesting
          your actual parts. 0 = area estimate only.
        </p>

        <h4 className="subsection-title">Cut house quote lines (boards · edging · drill)</h4>
        <p className="hint">
          Matches a cut-house PDF like Mossel Bay Board Cut and Edge: <strong>SMEL</strong> (melamine cutting per sheet),{' '}
          <strong>SHB</strong> (masonite cutting per sheet), <strong>BOOR</strong> (hinge cup holes on doors).{' '}
          <strong>Gelmar hardware</strong> (hinges, runners, screws) stays in the Hardware tables — not here.
        </p>
        {(() => {
          const ch = { ...DEFAULT_CUT_HOUSE_CHARGES, ...settings.cutHouseCharges };
          const patchCh = (patch: Partial<CutHouseChargeSettings>) =>
            onSettingsChange({
              ...settings,
              cutHouseCharges: { ...ch, ...patch },
            });
          return (
            <>
              <label>
                Melamine cut per sheet (SMEL) — R
                <NumberInput
                  min={0}
                  step={0.01}
                  value={ch.melamineCutPricePerSheet}
                  onChange={(n) => patchCh({ melamineCutPricePerSheet: Math.max(0, n) })}
                />
              </label>
              <label>
                Masonite / hardboard cut (SHB) — R per sheet
                <NumberInput
                  min={0}
                  step={0.01}
                  value={ch.hardboardCutPricePerSheet}
                  onChange={(n) => patchCh({ hardboardCutPricePerSheet: Math.max(0, n) })}
                />
              </label>
              <label>
                Factory hinge drill (BOOR) — R per hole
                <NumberInput
                  min={0}
                  step={0.01}
                  value={ch.factoryDrillPricePerHole}
                  onChange={(n) => patchCh({ factoryDrillPricePerHole: Math.max(0, n) })}
                />
              </label>
              <label>
                Edging order allowance (%)
                <NumberInput
                  min={0}
                  max={50}
                  step={1}
                  value={ch.edgingOrderWastagePercent}
                  onChange={(n) => patchCh({ edgingOrderWastagePercent: Math.max(0, n) })}
                />
              </label>
              <p className="hint">
                Extra edging length on the <strong>quote</strong> only (cut-house order waste). Cut list edging stays exact.
              </p>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={ch.edgingOrderRoundUpMetre}
                  onChange={(e) => patchCh({ edgingOrderRoundUpMetre: e.target.checked })}
                />
                Round billable edging up to whole metres
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={ch.onlyWhenOrderFromSet !== false}
                  onChange={(e) => patchCh({ onlyWhenOrderFromSet: e.target.checked })}
                />
                Only add SMEL / SHB / BOOR when a cut house is set (job default, any board, or masonite). SMEL then
                charges <strong>every</strong> melamine sheet on the quote.
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={ch.masoniteOneFullSheetFromCutHouse === true}
                  onChange={(e) =>
                    patchCh({
                      masoniteOneFullSheetFromCutHouse: e.target.checked,
                      masoniteHb001Explicit: e.target.checked,
                    })
                  }
                />
                Match cut-house PDF: bill <strong>1 full hardboard sheet</strong> even when layout needs less (off by default — use calculated sheet count)
              </label>
            </>
          );
        })()}

      </CollapsibleSection>



      <CountertopCatalogSection
        title="Wooden laminated tops — sizes & prices"
        kind="wooden"
        settings={settings}
        products={tops.wooden}
        hint="Add each laminate / postform slab you quote: finished length × width, product type, and price. Tick Default on one row to pre-select that slab on new units with wooden / laminate countertop type. Included in My default prices."
        onChange={setWoodenTops}
      />

      <CountertopCatalogSection
        title="Granite tops — sizes & prices"
        kind="granite"
        settings={settings}
        products={tops.granite}
        hint="Add granite (or stone) slab sizes you buy from the cutter or supplier. Tick Default on one row to pre-select on new units (new units default to granite countertop type)."
        onChange={setGraniteTops}
      />

      <CollapsibleSection title="Board materials — price per sheet">

        <p className="hint">
          <strong>Board and edging types are shared across all jobs</strong> on this device — add or edit once, every job
          uses the same catalog. Set melamine prices here too. Add <strong>supplier prices</strong> per board to compare
          Gelmar, Promas, etc., then pick which price drives your <strong>quote</strong>. <strong>Buy as</strong> is the
          smallest board size your           supplier will sell (⅓, ¼, ½, or full). <strong>Order from</strong> is the cut house that gets that board on
          the <strong>Factory</strong> cut list PDF. Link each board to its edging tape below.
        </p>

        <div className="board-catalog-toolbar">
          <label className="checkbox-label community-materials-opt-in">
            <input
              type="checkbox"
              checked={acceptCommunityBoards}
              onChange={(e) => {
                const acceptUpdates = e.target.checked;
                setAcceptCommunityBoards(acceptUpdates);
                saveCommunityMaterialsPrefs({ acceptUpdates });
                schedulePushUserPrefs();
                if (acceptUpdates) {
                  try {
                    window.dispatchEvent(new CustomEvent('cuboards-refresh-community-queue'));
                  } catch {
                    /* ignore */
                  }
                }
              }}
            />
            Prompt me when other Cuboards users add new board types — I can add them with my own price and options
          </label>
          {onSyncBoardMaterialsToAllJobs && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title="Add any board or edging types from this job that other jobs are missing. Existing types on other jobs stay as they are."
              onClick={() => {
                const total = totalJobCount ?? 1;
                const others = Math.max(0, total - 1);
                if (
                  others > 0 &&
                  !confirm(
                    `Add any board or edging types from this job (${materials.length} boards shown) to the other ${others} job(s)? Other jobs keep their existing types — nothing is removed.`,
                  )
                ) {
                  return;
                }
                const { updatedCount, totalJobs } = onSyncBoardMaterialsToAllJobs();
                const note =
                  updatedCount === 0
                    ? totalJobs <= 1
                      ? 'Shared board catalog updated.'
                      : 'Every job already had these board and edging types.'
                    : `Added missing board/edging types on ${updatedCount} job${updatedCount === 1 ? '' : 's'}.`;
                setBoardSyncNote(note);
                window.setTimeout(() => setBoardSyncNote(null), 5000);
              }}
            >
              Add boards to all jobs
            </button>
          )}
        </div>
        {boardSyncNote && <p className="hint board-sync-note">{boardSyncNote}</p>}

        <div className="table-wrap">

          <table className="data-table materials-board-table">

            <thead>

              <tr>

                <th>Material</th>

                <th>Colour</th>

                <th>{priceInputLabel(settings, 'Quote / sheet')}</th>

                <th>Grain</th>

                <th title="Smallest size supplier sells">Buy as</th>

                <th>Edging tape</th>

                <th title="Cut house for factory PDF">Order from</th>

                <th>Suppliers</th>

                <th></th>

              </tr>

            </thead>

            <tbody>

              {materials.map((m) => {
                const supplierRows = m.supplierPrices ?? [];
                const suppliersOpen = expandedSupplierMaterialIds.has(m.id);
                const quoteFromSupplier = supplierRows.find((s) => s.id === m.quotePriceSource);

                return (
                <Fragment key={m.id}>
                <tr>

                  <td data-label="Material"><input className="table-input" value={m.name} onChange={(e) => updateMaterial(m.id, 'name', e.target.value)} /></td>

                  <td data-label="Colour"><input className="table-input" value={m.colour} onChange={(e) => updateMaterial(m.id, 'colour', e.target.value)} /></td>

                  <td data-label="Quote / sheet">
                    <NumberInput
                      className="table-input"
                      value={m.pricePerSheet}
                      onChange={(n) => replaceMaterial(m.id, setMaterialQuoteManual(m, n))}
                    />
                    {!isManualQuote(m) && quoteFromSupplier ? (
                      <span className="material-quote-source-hint">From {quoteFromSupplier.supplierName || 'supplier'}</span>
                    ) : null}
                  </td>

                  <td className="center" data-label="Grain"><input type="checkbox" checked={m.hasGrain} onChange={(e) => updateMaterial(m.id, 'hasGrain', e.target.checked)} /></td>

                  <td data-label="Buy as">
                    <select
                      className="table-input table-select"
                      value={m.sheetPurchaseUnit ?? 'quarter'}
                      onChange={(e) =>
                        updateMaterial(m.id, 'sheetPurchaseUnit', e.target.value as Material['sheetPurchaseUnit'])
                      }
                    >
                      <option value="third">⅓ sheet</option>
                      <option value="quarter">¼ sheet</option>
                      <option value="half">½ sheet</option>
                      <option value="full">Full sheet only</option>
                    </select>
                  </td>

                  <td data-label="Edging tape">

                    <select className="table-input table-select" value={m.edgingMaterialId} onChange={(e) => updateMaterial(m.id, 'edgingMaterialId', e.target.value)}>

                      {edgingMaterials.map((e) => (

                        <option key={e.id} value={e.id}>{e.name} ({e.thickness}mm)</option>

                      ))}

                    </select>

                  </td>

                  <td data-label="Order from">
                    <select
                      className="table-input table-select"
                      value={m.orderFromSupplier ?? ''}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        replaceMaterial(m.id, setMaterialOrderFromSupplier(m, v || undefined));
                      }}
                    >
                      <option value="">— Not set —</option>
                      {knownSupplierNames.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </td>

                  <td data-label="Suppliers">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm material-suppliers-toggle"
                      onClick={() => toggleSupplierPanel(m.id)}
                      aria-expanded={suppliersOpen}
                    >
                      {supplierRows.length ? `${supplierRows.length} supplier${supplierRows.length === 1 ? '' : 's'}` : 'Add prices'}
                    </button>
                  </td>

                  <td data-label="">

                    {materials.length > 1 && (

                      <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => onMaterialsChange(materials.filter((x) => x.id !== m.id))}>Remove</button>

                    )}

                  </td>

                </tr>

                {suppliersOpen ? (
                  <tr key={`${m.id}-suppliers`} className="material-supplier-expand-row">
                    <td colSpan={8}>
                      <div className="material-supplier-panel">
                        <p className="hint material-supplier-panel-hint">
                          Store each supplier&apos;s sheet price for <strong>{m.name || 'this board'}</strong>. Select
                          which price to use on quotes, or keep a custom quote price in the row above.
                        </p>
                        <div className="material-supplier-manual">
                          <label className="material-supplier-quote-pick">
                            <input
                              type="radio"
                              name={`quote-source-${m.id}`}
                              checked={isManualQuote(m)}
                              onChange={() => replaceMaterial(m.id, setMaterialQuoteManual(m, m.pricePerSheet))}
                            />
                            Custom quote price (row above)
                          </label>
                        </div>
                        {supplierRows.length > 0 ? (
                          <div className="material-supplier-list" role="list">
                            <div className="material-supplier-list-head" aria-hidden="true">
                              <span>Use on quote</span>
                              <span>Supplier</span>
                              <span>{priceInputLabel(settings, 'Price / sheet')}</span>
                              <span />
                            </div>
                            {supplierRows.map((s) => (
                              <div key={s.id} className="material-supplier-card" role="listitem">
                                <label className="material-supplier-field material-supplier-field--quote">
                                  <span className="material-supplier-field-label">Use on quote</span>
                                  <input
                                    type="radio"
                                    name={`quote-source-${m.id}`}
                                    checked={m.quotePriceSource === s.id}
                                    onChange={() => replaceMaterial(m.id, setMaterialQuoteFromSupplier(m, s.id))}
                                  />
                                </label>
                                <div className="material-supplier-field">
                                  <span className="material-supplier-field-label">Supplier</span>
                                  <SupplierNamePick
                                    value={s.supplierName}
                                    knownNames={knownSupplierNames}
                                    onChange={(name) =>
                                      replaceMaterial(
                                        m.id,
                                        updateMaterialSupplier(m, s.id, { supplierName: name }),
                                      )
                                    }
                                  />
                                </div>
                                <label className="material-supplier-field">
                                  <span className="material-supplier-field-label">
                                    {priceInputLabel(settings, 'Price / sheet')}
                                  </span>
                                  <NumberInput
                                    className="table-input"
                                    value={s.pricePerSheet}
                                    min={0}
                                    onChange={(n) =>
                                      replaceMaterial(
                                        m.id,
                                        updateMaterialSupplier(m, s.id, { pricePerSheet: n }),
                                      )
                                    }
                                  />
                                </label>
                                <div className="material-supplier-field material-supplier-field--actions">
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm danger"
                                    onClick={() => replaceMaterial(m.id, removeMaterialSupplier(m, s.id))}
                                  >
                                    Remove
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="hint">No supplier prices yet — add Gelmar, Promas, or your cut house below.</p>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => replaceMaterial(m.id, addMaterialSupplierRow(m))}
                        >
                          + Add supplier price
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : null}
                </Fragment>
                );
              })}

            </tbody>

          </table>

        </div>

        <button type="button" className="btn btn-secondary btn-sm" onClick={addMaterial}>+ Add board material</button>

      </CollapsibleSection>



      <CollapsibleSection title="Edging tape — price per metre">

        <div className="board-catalog-toolbar">
          <p className="hint edging-section-hint">Thickness is used on the cut list (e.g. 1mm PVC, 2mm ABS).</p>
          {onSyncEdgingToAllJobs && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title="Add any edging types from this job that other jobs are missing. Existing edging on other jobs stays."
              onClick={() => {
                const total = totalJobCount ?? 1;
                const others = Math.max(0, total - 1);
                if (
                  others > 0 &&
                  !confirm(
                    `Add any edging types from this job (${edgingMaterials.length} listed) to the other ${others} job(s)? Other jobs keep their existing edging — nothing is removed.`,
                  )
                ) {
                  return;
                }
                const { updatedCount, totalJobs } = onSyncEdgingToAllJobs();
                const note =
                  updatedCount === 0
                    ? totalJobs <= 1
                      ? 'Shared edging catalog updated.'
                      : 'Every job already had these edging types.'
                    : `Added missing edging types on ${updatedCount} job${updatedCount === 1 ? '' : 's'}.`;
                setEdgingSyncNote(note);
                window.setTimeout(() => setEdgingSyncNote(null), 5000);
              }}
            >
              Add edging to all jobs
            </button>
          )}
        </div>
        {edgingSyncNote && <p className="hint board-sync-note">{edgingSyncNote}</p>}

        <div className="table-wrap">

          <table className="data-table materials-price-table">

            <thead>

              <tr>

                <th>Edging name</th>

                <th>Thickness (mm)</th>

                <th>{priceInputLabel(settings, 'Price / metre')}</th>

                <th></th>

              </tr>

            </thead>

            <tbody>

              {edgingMaterials.map((e) => (

                <tr key={e.id}>

                  <td data-label="Edging name"><input className="table-input" value={e.name} onChange={(ev) => updateEdging(e.id, 'name', ev.target.value)} /></td>

                  <td data-label="Thickness"><NumberInput className="table-input"  step="0.1" value={e.thickness} onChange={(n) => updateEdging(e.id, 'thickness', n)} /></td>

                  <td data-label="Price / m"><NumberInput className="table-input"  value={e.pricePerMetre} onChange={(n) => updateEdging(e.id, 'pricePerMetre', n)} /></td>

                  <td data-label="">

                    {edgingMaterials.length > 1 && (

                      <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => onEdgingChange(edgingMaterials.filter((x) => x.id !== e.id))}>Remove</button>

                    )}

                  </td>

                </tr>

              ))}

            </tbody>

          </table>

        </div>

        <button type="button" className="btn btn-secondary btn-sm" onClick={addEdging}>+ Add edging tape</button>

      </CollapsibleSection>



      <CollapsibleSection title="Masonite backing">

        <p className="hint">
          Used for drawer bottoms and carcass backs. Quote <strong>auto-picks</strong> small or large sheet: large when
          total masonite area exceeds the small sheet, or a panel/cupboard is taller than the small sheet long side.
          Each size has its own colour, thickness, buy-as, and cut house.
        </p>

        <div className="form-grid form-grid-4">
          <label>Name<input value={masonite.name} onChange={(e) => onMasoniteChange({ ...masonite, name: e.target.value })} /></label>
        </div>

        <h4 className="subsection-title">Small sheet</h4>
        <div className="form-grid form-grid-4">
          <label>Colour<input value={masonite.colour} onChange={(e) => onMasoniteChange({ ...masonite, colour: e.target.value })} placeholder="e.g. Brown, White" /></label>
          <label>Thickness (mm)<NumberInput  value={masonite.thickness} onChange={(n) => onMasoniteChange({ ...masonite, thickness: n })} /></label>
          <label>
            Buy as
            <select
              value={masonite.sheetPurchaseUnit ?? 'quarter'}
              onChange={(e) =>
                onMasoniteChange({
                  ...masonite,
                  sheetPurchaseUnit: e.target.value as MasoniteConfig['sheetPurchaseUnit'],
                })
              }
            >
              <option value="third">⅓ sheet</option>
              <option value="quarter">¼ sheet</option>
              <option value="half">½ sheet</option>
              <option value="full">Full sheet only</option>
            </select>
          </label>
          <label>
            Order from (cut house)
            <select
              className="table-input table-select"
              value={masonite.orderFromSupplier ?? ''}
              onChange={(e) =>
                onMasoniteChange({
                  ...masonite,
                  orderFromSupplier: e.target.value.trim() || undefined,
                })
              }
            >
              <option value="">— Default / most common board cut house —</option>
              {knownSupplierNames.map((n) => (
                <option key={`small-${n}`} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>{priceInputLabel(settings, 'Price / small sheet')}<NumberInput  value={masonite.pricePerSheet} onChange={(n) => onMasoniteChange({ ...masonite, pricePerSheet: n })} /></label>
        </div>
        <label className="sheet-size-field">
          Small sheet size (mm)
          <div className="sheet-size-pair">
            <NumberInput
              min={100}
              value={masonite.sheetWidth ?? 2440}
              title="Small sheet length"
              onChange={(n) => onMasoniteChange({ ...masonite, sheetWidth: Math.max(100, n || 2440) })}
            />
            <span className="sheet-size-sep">×</span>
            <NumberInput
              min={100}
              value={masonite.sheetHeight ?? 1220}
              title="Small sheet width"
              onChange={(n) => onMasoniteChange({ ...masonite, sheetHeight: Math.max(100, n || 1220) })}
            />
          </div>
        </label>
        <p className="hint">Default 2440 × 1220 mm.</p>

        <h4 className="subsection-title">Large sheet</h4>
        <div className="form-grid form-grid-4">
          <label>
            Colour
            <input
              value={masonite.largeColour ?? masonite.colour}
              onChange={(e) => onMasoniteChange({ ...masonite, largeColour: e.target.value })}
              placeholder="e.g. Brown, White"
            />
          </label>
          <label>
            Thickness (mm)
            <NumberInput
              value={masonite.largeThickness ?? masonite.thickness}
              onChange={(n) => onMasoniteChange({ ...masonite, largeThickness: n })}
            />
          </label>
          <label>
            Buy as
            <select
              value={masonite.largeSheetPurchaseUnit ?? masonite.sheetPurchaseUnit ?? 'quarter'}
              onChange={(e) =>
                onMasoniteChange({
                  ...masonite,
                  largeSheetPurchaseUnit: e.target.value as MasoniteConfig['sheetPurchaseUnit'],
                })
              }
            >
              <option value="third">⅓ sheet</option>
              <option value="quarter">¼ sheet</option>
              <option value="half">½ sheet</option>
              <option value="full">Full sheet only</option>
            </select>
          </label>
          <label>
            Order from (cut house)
            <select
              className="table-input table-select"
              value={masonite.largeOrderFromSupplier ?? ''}
              onChange={(e) =>
                onMasoniteChange({
                  ...masonite,
                  largeOrderFromSupplier: e.target.value.trim() || undefined,
                })
              }
            >
              <option value="">— Same as small / default cut house —</option>
              {knownSupplierNames.map((n) => (
                <option key={`large-${n}`} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            {priceInputLabel(settings, 'Price / large sheet')}
            <NumberInput
              value={masonite.largePricePerSheet ?? 475}
              onChange={(n) => onMasoniteChange({ ...masonite, largePricePerSheet: n })}
            />
          </label>
        </div>
        <label className="sheet-size-field">
          Large sheet size (mm)
          <div className="sheet-size-pair">
            <NumberInput
              min={100}
              value={masonite.largeSheetWidth ?? 2750}
              title="Large sheet length"
              onChange={(n) => onMasoniteChange({ ...masonite, largeSheetWidth: Math.max(100, n || 2750) })}
            />
            <span className="sheet-size-sep">×</span>
            <NumberInput
              min={100}
              value={masonite.largeSheetHeight ?? 1830}
              title="Large sheet width"
              onChange={(n) => onMasoniteChange({ ...masonite, largeSheetHeight: Math.max(100, n || 1830) })}
            />
          </div>
        </label>
        <p className="hint">Default 2750 × 1830 mm @ R475. Used automatically when area or height needs it.</p>

      </CollapsibleSection>



      <CollapsibleSection title="Plastic kickplate strip">
        <label className="checkbox-label hardware-source-toggle">
          <input
            type="checkbox"
            checked={plasticKickplate.useGelmarCatalog !== false}
            disabled={refreshingKickplate}
            onChange={(e) => {
              const useGelmarCatalog = e.target.checked;
              const next = { ...plasticKickplate, useGelmarCatalog };
              onPlasticKickplateChange(next);
              if (latestKickplate.current) {
                latestKickplate.current = { ...latestKickplate.current, config: next };
              }
              if (useGelmarCatalog && isPlasticKickplateHeight(next.stripHeight)) {
                refreshGelmarKickplate(next.stripHeight);
              }
            }}
          />
          Use Gelmar catalog &amp; live price refresh for plastic kickplates
        </label>
        {plasticKickplate.useGelmarCatalog !== false && !canRefreshKickplate && (
          <p className="hint">Choose 100 mm or 150 mm to use Gelmar pricing.</p>
        )}
        {plasticKickplate.useGelmarCatalog !== false && canRefreshKickplate && (
          <GelmarPriceRefreshPanel
            {...kickplateRefresh}
            refreshing={refreshingKickplate}
            onRefresh={() => refreshGelmarKickplate(plasticKickplate.stripHeight)}
            hint={`Gelmar’s white ${plasticKickplate.stripHeight} mm × 3 m plinth price is converted to a price per metre. You can override it below.`}
          />
        )}

        {plasticKickplate.useGelmarCatalog === false && (
          <>
            <p className="hint">Add supplier products and pick one on each unit under Kitchen plinth. Products are saved with the job and in My default prices.</p>
            <div className="table-wrap">
              <table className="data-table materials-price-table">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>Height (mm)</th>
                    <th>Width (mm)</th>
                    <th>{priceInputLabel(settings, 'Price / metre')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {kickplateProducts.length === 0 && (
                    <tr><td colSpan={5}><span className="hint">No products yet — add one below.</span></td></tr>
                  )}
                  {kickplateProducts.map((product) => (
                    <tr key={product.id}>
                      <td data-label="Description">
                        <input
                          aria-label="Product description"
                          className="table-input"
                          value={product.name}
                          onChange={(e) => patchKickplateProduct(product.id, { name: e.target.value })}
                        />
                      </td>
                      <td data-label="Height (mm)">
                        <NumberInput aria-label="Product height (mm)" className="table-input" min={1}
                          value={product.stripHeight} onChange={(stripHeight) => patchKickplateProduct(product.id, { stripHeight })} />
                      </td>
                      <td data-label="Width (mm)">
                        <NumberInput aria-label="Product width (mm)" className="table-input" min={1}
                          value={product.stripWidth} onChange={(stripWidth) => patchKickplateProduct(product.id, { stripWidth })} />
                      </td>
                      <td data-label="Price / metre">
                        <NumberInput aria-label="Product price per metre" className="table-input" min={0}
                          value={product.pricePerMetre} onChange={(pricePerMetre) => patchKickplateProduct(product.id, { pricePerMetre })} />
                      </td>
                      <td data-label="">
                        <button type="button" className="btn btn-ghost btn-sm danger"
                          onClick={() => setKickplateProducts(kickplateProducts.filter(({ id }) => id !== product.id))}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setKickplateProducts([
              ...kickplateProducts,
              {
                id: crypto.randomUUID(),
                name: 'New kickplate',
                stripHeight: plasticKickplate.stripHeight,
                stripWidth: plasticKickplate.stripWidth,
                pricePerMetre: 0,
              },
            ])}>
              + Add product
            </button>
          </>
        )}

        <p className="hint">
          {plasticKickplate.useGelmarCatalog !== false
            ? 'Each strip height has its own price per metre. Unit Kickplate height (100 or 150) uses that rate on the cut list and quote total.'
            : 'Job default for units without a selected product. Price is per linear metre.'}
        </p>

        <div className="form-grid form-grid-4">

          <label>Name<input value={plasticKickplate.name} onChange={(e) => onPlasticKickplateChange({ ...plasticKickplate, name: e.target.value })} /></label>

          <label>
            Strip height (mm)
            <select
              value={plasticKickplate.stripHeight}
              disabled={refreshingKickplate}
              onChange={(e) => changeKickplateHeight(Number(e.target.value))}
            >
              {!canRefreshKickplate && (
                <option value={plasticKickplate.stripHeight} disabled>{plasticKickplate.stripHeight} mm (saved)</option>
              )}
              <option value={100}>100 mm</option>
              <option value={150}>150 mm</option>
            </select>
          </label>

          <label>Strip width (mm)<NumberInput  value={plasticKickplate.stripWidth} onChange={(n) => onPlasticKickplateChange({ ...plasticKickplate, stripWidth: n })} /></label>

          {plasticKickplate.useGelmarCatalog === false && (
            <label>
              {priceInputLabel(settings, 'Price / metre')}
              <NumberInput
                disabled={refreshingKickplate}
                value={plasticKickplate.pricePerMetre}
                onChange={(n) => onPlasticKickplateChange({ ...plasticKickplate, pricePerMetre: n })}
              />
            </label>
          )}
        </div>

        {plasticKickplate.useGelmarCatalog !== false && (
          <div className="form-grid form-grid-2" style={{ marginTop: '0.75rem' }}>
            {PLASTIC_KICKPLATE_HEIGHTS.map((height) => (
              <label key={height}>
                {priceInputLabel(settings, `${height} mm · price / metre`)}
                <NumberInput
                  disabled={refreshingKickplate}
                  min={0}
                  value={plasticKickplate.gelmarPricePerMetreByHeight?.[height] ?? (plasticKickplate.stripHeight === height ? plasticKickplate.pricePerMetre : 0)}
                  onChange={(n) => setGelmarHeightPrice(height, n)}
                />
              </label>
            ))}
          </div>
        )}

        <div style={{ marginTop: '1rem' }}>
          <p className="hint" style={{ marginBottom: '0.5rem' }}>
            Flexible aluminium plinth corners — auto-added on the cut list when plastic kickplate coverage is front + one/both sides (1 or 2 each, matching kickplate height).
          </p>
          {plasticKickplate.useGelmarCatalog !== false && (
            <GelmarPriceRefreshPanel
              {...cornerRefresh}
              refreshing={refreshingCorners}
              onRefresh={refreshGelmarPlinthCorners}
              hint="Pulls Gelmar’s R each for 100 mm and 150 mm corners. You can override below."
            />
          )}
          <div className="table-wrap" style={{ marginTop: '0.5rem' }}>
            <table className="data-table materials-price-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Height</th>
                  <th>{priceInputLabel(settings, 'Price each')}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {PLASTIC_KICKPLATE_HEIGHTS.map((height) => {
                  const product = GELMAR_PLINTH_CORNER_PRODUCTS[height];
                  return (
                    <tr key={height}>
                      <td data-label="Product">
                        <strong>{product.name}</strong>
                        <div className="hint">SKU {product.sku}</div>
                      </td>
                      <td data-label="Height">{height} mm</td>
                      <td data-label="Price each">
                        <NumberInput
                          aria-label={`${height} mm corner price each`}
                          className="table-input"
                          min={0}
                          disabled={refreshingCorners}
                          value={plasticKickplate.gelmarCornerPriceEachByHeight?.[height] ?? product.defaultPriceEach}
                          onChange={(n) => setCornerHeightPrice(height, n)}
                        />
                      </td>
                      <td data-label="">
                        <a href={product.url} target="_blank" rel="noreferrer">
                          Gelmar
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

      </CollapsibleSection>



      <CollapsibleSection title="Drawer runner prices — price per pair">

        <CustomHardwareEditor
          category="runners"
          categoryLabel="drawer runners"
          useGelmar={hardwarePricing.useGelmarCatalog.runners}
          onUseGelmarChange={(v) => setUseGelmar('runners', v)}
          items={hardwarePricing.customCatalog.runners}
          onItemsChange={(items) => setCustomCatalog('runners', items)}
          defaultPriceUnit="pair"
          currencySymbol={currencySymbol}
          gelmarPanel={
            <>
              <GelmarPriceRefreshPanel
                snapshotScrapedAt={GELMAR_SCRAPED_AT}
                liveAt={runnerRefresh.liveAt}
                refreshing={refreshingRunners}
                onRefresh={refreshGelmarRunners}
                note={runnerRefresh.note}
                error={runnerRefresh.error}
                changes={runnerRefresh.changes}
                checked={runnerRefresh.checked}
                formatPrice={fmt}
                hint="Gelmar pair prices. Refresh pulls current prices from gelmar.co.za into this job. Override any price for your supplier."
              />

              <p className="hint">
                <strong>Blum / Hettich</strong> rows below use fixed default prices — update manually or use Gelmar refresh above for local trade pricing.
              </p>

              <div className="table-wrap gelmar-prices">
                <table className="data-table data-table-compact">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>SKU</th>
                      <th>Length</th>
                      <th>{ratePerUnitLabel(settings, 'pair')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {getRunnerGroups()
                      .filter((g) => g.category !== 'brand')
                      .flatMap((g) =>
                        g.runners.map((r) => (
                          <tr key={r.id}>
                            <td>{g.label.replace('Gelmar — ', '')}</td>
                            <td>{r.sku ?? '—'}</td>
                            <td>{r.lengthMm ? `${r.lengthMm} mm` : '—'}</td>
                            <td>
                              <NumberInput
                                
                                className="price-input-inline"
                                value={runnerPrices[r.id] ?? r.defaultPrice}
                                onChange={(n) => onRunnerPricesChange({ ...runnerPrices, [r.id]: n })}
                              />
                            </td>
                          </tr>
                        )),
                      )}
                  </tbody>
                </table>
              </div>
            </>
          }
        />

      </CollapsibleSection>



      <CollapsibleSection title="Cabinet hinge prices — price each">

        <CustomHardwareEditor
          category="hinges"
          categoryLabel="cabinet hinges"
          useGelmar={hardwarePricing.useGelmarCatalog.hinges}
          onUseGelmarChange={(v) => setUseGelmar('hinges', v)}
          items={hardwarePricing.customCatalog.hinges}
          onItemsChange={(items) => setCustomCatalog('hinges', items)}
          defaultPriceUnit="each"
          currencySymbol={currencySymbol}
          gelmarPanel={
            <>
              <GelmarPriceRefreshPanel
                snapshotScrapedAt={GELMAR_HINGES_SCRAPED_AT}
                liveAt={hingeRefresh.liveAt}
                refreshing={refreshingHinges}
                onRefresh={refreshGelmarHinges}
                note={hingeRefresh.note}
                error={hingeRefresh.error}
                changes={hingeRefresh.changes}
                checked={hingeRefresh.checked}
                formatPrice={fmt}
                hint={
                  <>
                    Gelmar hinges from{' '}
                    <a href="https://www.gelmar.co.za/hinges/gelmar-slide-on-4-hole.html" target="_blank" rel="noreferrer">
                      slide-on
                    </a>{' '}
                    &amp;{' '}
                    <a href="https://www.gelmar.co.za/hinges.html?cat=34_gelmar-soft-close-clip" target="_blank" rel="noreferrer">
                      soft close
                    </a>
                    . Refresh updates price each from gelmar.co.za. Override for your branch.
                  </>
                }
              />

              <div className="table-wrap gelmar-prices">
                <table className="data-table data-table-compact">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>SKU</th>
                      <th>Spec</th>
                      <th>{ratePerUnitLabel(settings, 'each')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {getHingeGroups().flatMap((g) =>
                      g.hinges.map((h) => (
                        <tr key={h.id}>
                          <td>{g.label.replace('Gelmar — ', '')}</td>
                          <td>{h.sku ?? '—'}</td>
                          <td>{h.shortName.replace(/ · SKU \d+ · R [\d.]+$/, '')}</td>
                          <td>
                            <NumberInput
                              
                              className="price-input-inline"
                              step={0.01}
                              value={hingePrices[h.id] ?? h.defaultPrice}
                              onChange={(n) => onHingePricesChange({ ...hingePrices, [h.id]: n })}
                            />
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            </>
          }
        />

      </CollapsibleSection>



      <CollapsibleSection title="Handle prices — price each">

        <CustomHardwareEditor
          category="handles"
          categoryLabel="handles"
          useGelmar={hardwarePricing.useGelmarCatalog.handles !== false}
          onUseGelmarChange={(v) => setUseGelmar('handles', v)}
          items={hardwarePricing.customCatalog.handles ?? []}
          onItemsChange={(items) => setCustomCatalog('handles', items)}
          defaultPriceUnit="each"
          currencySymbol={currencySymbol}
          gelmarPanel={
            <>
              <GelmarPriceRefreshPanel
                snapshotScrapedAt={GELMAR_HANDLES_SCRAPED_AT}
                liveAt={handleRefresh.liveAt}
                refreshing={refreshingHandles}
                onRefresh={refreshGelmarHandles}
                note={handleRefresh.note}
                error={handleRefresh.error}
                changes={handleRefresh.changes}
                checked={handleRefresh.checked}
                formatPrice={fmt}
                hint={
                  <>
                    Gelmar handles from{' '}
                    <a href="https://www.gelmar.co.za/handles.html" target="_blank" rel="noreferrer">
                      gelmar.co.za/handles
                    </a>{' '}
                    (pages 1–31). Refresh updates price each. Override for your branch. Filter to find a SKU or name.
                  </>
                }
              />

              <label className="field-label" style={{ display: 'block', marginBottom: '0.5rem' }}>
                Filter handles
                <input
                  type="search"
                  className="text-input"
                  value={handleFilter}
                  onChange={(e) => setHandleFilter(e.target.value)}
                  placeholder="Name, SKU, or mm (e.g. 96)"
                  style={{ display: 'block', width: '100%', maxWidth: '28rem', marginTop: '0.25rem' }}
                />
              </label>

              <div className="table-wrap gelmar-prices">
                <table className="data-table data-table-compact">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Handle</th>
                      <th>{ratePerUnitLabel(settings, 'each')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHandleGroups.flatMap((g) =>
                      g.handles.map((h) => (
                        <tr key={h.id}>
                          <td>{h.sku ?? '—'}</td>
                          <td>{h.name}</td>
                          <td>
                            <NumberInput
                              className="price-input-inline"
                              step={0.01}
                              value={handlePrices[h.id] ?? h.defaultPrice}
                              onChange={(n) => onHandlePricesChange({ ...handlePrices, [h.id]: n })}
                            />
                          </td>
                        </tr>
                      )),
                    )}
                    {filteredHandleGroups.every((g) => g.handles.length === 0) && (
                      <tr>
                        <td colSpan={3}>
                          <span className="hint">No handles match that filter.</span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          }
        />

      </CollapsibleSection>



      <CollapsibleSection title="Screw packs — Gelmar (price per pack)">

        <CustomHardwareEditor
          category="screws"
          categoryLabel="screw packs"
          useGelmar={hardwarePricing.useGelmarCatalog.screws}
          onUseGelmarChange={(v) => setUseGelmar('screws', v)}
          items={hardwarePricing.customCatalog.screws}
          onItemsChange={(items) => setCustomCatalog('screws', items)}
          packMode
          currencySymbol={currencySymbol}
          gelmarPanel={
            <>
              <GelmarPriceRefreshPanel
                snapshotScrapedAt={GELMAR_SCREWS_SCRAPED_AT}
                liveAt={screwRefresh.liveAt}
                refreshing={refreshingScrews}
                onRefresh={refreshGelmarScrews}
                note={screwRefresh.note}
                error={screwRefresh.error}
                changes={screwRefresh.changes}
                checked={screwRefresh.checked}
                formatPrice={fmt}
                hint="Gelmar screw pack prices. Refresh pulls pack prices from each product page on gelmar.co.za."
              />

              <p className="hint">
                Usage: chipboard {DEFAULT_SCREW_USAGE.chipboardPerCupboard}/cupboard · drywall 3.5×28 mm{' '}
                {DEFAULT_SCREW_USAGE.drywall28PerDrawerFront}/drawer front · 3.5×32 mm {DEFAULT_SCREW_USAGE.drywall32PerCupboard}/cupboard · 6×32 mm{' '}
                {DEFAULT_SCREW_USAGE.drywall6PerCupboard}/cupboard + {DEFAULT_SCREW_USAGE.drywall6PerDrawer}/drawer. Packs rounded up on cost estimate.
              </p>

              <div className="table-wrap gelmar-prices">
                <table className="data-table data-table-compact">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Spec</th>
                      <th>Pack</th>
                      <th>{ratePerUnitLabel(settings, 'pack')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SCREW_CATALOG.map((s) => (
                      <tr key={s.id}>
                        <td>{s.sku}</td>
                        <td>
                          {s.diameterMm}×{s.lengthMm} mm
                        </td>
                        <td>{s.packSize}</td>
                        <td>
                          <NumberInput
                            
                            className="price-input-inline"
                            step={0.01}
                            value={screwPrices[s.id] ?? s.defaultPackPrice}
                            onChange={(n) => onScrewPricesChange({ ...screwPrices, [s.id]: n })}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          }
        />

      </CollapsibleSection>



      <CollapsibleSection title="Connecting fittings — Gelmar (price per pack)">

        <CustomHardwareEditor
          category="connectingFittings"
          categoryLabel="connecting fittings"
          useGelmar={hardwarePricing.useGelmarCatalog.connectingFittings}
          onUseGelmarChange={(v) => setUseGelmar('connectingFittings', v)}
          items={hardwarePricing.customCatalog.connectingFittings}
          onItemsChange={(items) => setCustomCatalog('connectingFittings', items)}
          packMode
          currencySymbol={currencySymbol}
          gelmarPanel={
            <>
              <GelmarPriceRefreshPanel
                snapshotScrapedAt={GELMAR_CONNECTING_FITTINGS_SCRAPED_AT}
                liveAt={fittingRefresh.liveAt}
                refreshing={refreshingFittings}
                onRefresh={refreshGelmarFittings}
                note={fittingRefresh.note}
                error={fittingRefresh.error}
                changes={fittingRefresh.changes}
                checked={fittingRefresh.checked}
                formatPrice={fmt}
                hint="Gelmar connecting fitting pack prices. Refresh pulls pack prices from gelmar.co.za."
              />

              <p className="hint">
                Corner blocks per cupboard: visible sides, shelves, top fillers (2 granite / 3 wooden), +4 for melamine backing inside carcass.
              </p>

              <div className="table-wrap gelmar-prices">
                <table className="data-table data-table-compact">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Item</th>
                      <th>Pack</th>
                      <th>{ratePerUnitLabel(settings, 'pack')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CONNECTING_FITTING_CATALOG.map((f) => (
                      <tr key={f.id}>
                        <td>{f.sku}</td>
                        <td>
                          {f.lengthMm}×{f.widthMm}×{f.heightMm} mm corner block
                        </td>
                        <td>{f.packSize}</td>
                        <td>
                          <NumberInput
                            
                            className="price-input-inline"
                            step={0.01}
                            value={connectingFittingPrices[f.id] ?? f.defaultPackPrice}
                            onChange={(n) =>
                              onConnectingFittingPricesChange({ ...connectingFittingPrices, [f.id]: n })
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          }
        />

      </CollapsibleSection>



      <CollapsibleSection title="Client quote — terms &amp; validity">

        <p className="hint">Used on the Client quote PDF (Cut list → Client quote). Panel sizes are never included.</p>

        <div className="form-grid form-grid-3">

          <label>
            Valid for (days)
            <NumberInput  min={1} max={365} value={terms.validityDays} onChange={(n) => patchTerms({ validityDays: n })} />
          </label>

          <label>
            Deposit (%)
            <NumberInput  min={0} max={100} value={terms.depositPercent} onChange={(n) => patchTerms({ depositPercent: n })} />
          </label>

          <label className="span-2">
            Payment terms
            <input value={terms.paymentNote} onChange={(e) => patchTerms({ paymentNote: e.target.value })} placeholder="e.g. Balance on completion via EFT." />
          </label>

          <label className="span-2">
            Extra terms (optional)
            <textarea rows={2} value={terms.extraNotes} onChange={(e) => patchTerms({ extraNotes: e.target.value })} placeholder="Warranty, lead time, access to site…" />
          </label>

        </div>

      </CollapsibleSection>



      <CollapsibleSection title="Installation labour — rates">

        <p className="hint">
          Per cupboard by unit type + per door leaf + per drawer + wall-mount premium. Minimum job and travel added on the cut list. Supply (boards/hardware) is separate.
        </p>

        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={install.enabled}
            onChange={(e) => patchInstall({ enabled: e.target.checked })}
          />
          Include installation on cut list &amp; quote
        </label>

        <div className="form-grid form-grid-3 sheet-settings-row">

          <label>
            {priceInputLabel(settings, 'Kitchen base / cupboard')}
            <NumberInput  min={0} value={install.kitchenBasePerCupboard} onChange={(n) => patchInstall({ kitchenBasePerCupboard: n })} />
          </label>

          <label>
            {priceInputLabel(settings, 'Wall unit / cupboard')}
            <NumberInput  min={0} value={install.wallUnitPerCupboard} onChange={(n) => patchInstall({ wallUnitPerCupboard: n })} />
          </label>

          <label>
            {priceInputLabel(settings, 'Bedroom / cupboard')}
            <NumberInput  min={0} value={install.bedroomPerCupboard} onChange={(n) => patchInstall({ bedroomPerCupboard: n })} />
          </label>

          <label>
            {priceInputLabel(settings, 'Per door leaf')}
            <NumberInput  min={0} value={install.perDoorLeaf} onChange={(n) => patchInstall({ perDoorLeaf: n })} />
          </label>

          <label>
            {priceInputLabel(settings, 'Per drawer')}
            <NumberInput  min={0} value={install.perDrawer} onChange={(n) => patchInstall({ perDrawer: n })} />
          </label>

          <label>
            {priceInputLabel(settings, 'Wall-mount premium / cupboard')}
            <NumberInput  min={0} value={install.wallMountPremium} onChange={(n) => patchInstall({ wallMountPremium: n })} title="Added when unit mount type is wall" />
          </label>

          <label>
            {priceInputLabel(settings, 'Minimum job')}
            <NumberInput  min={0} value={install.minimumJob} onChange={(n) => patchInstall({ minimumJob: n })} />
          </label>

          <label>
            {priceInputLabel(settings, 'Travel fee')}
            <NumberInput  min={0} value={install.travelFee} onChange={(n) => patchInstall({ travelFee: n })} />
          </label>

        </div>

      </CollapsibleSection>

    </>

  );

}



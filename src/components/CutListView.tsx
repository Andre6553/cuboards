import { useMemo, useState } from 'react';
import { generateCutList } from '../lib/calculator';
import { getDoorDrawerEdgingWarnings } from '../lib/edgingWarnings';
import { getDrawerCutListWarnings, jobNeedsPostformTopQuote, POSTFORM_TOP_NOTICE } from '../lib/cutListWarnings';
import { screwLineDetail } from '../lib/screwRules';
import { connectingFittingLineDetail } from '../lib/connectingFittingRules';
import { getConnectingFittingById } from '../lib/connectingFittingCatalog';
import { UNIT_TYPE_LABELS } from '../lib/constants';
import type { Unit } from '../types';
import { CUT_SIZE_MODE_CUTLIST_HINT, CUT_SIZE_MODE_LABELS, formatCutListDimensions } from '../lib/edgingCutSize';
import { formatMoney, resolveQuoteCurrency } from '../lib/currency';
import { exportCutListPdf, type CutListPdfMode } from '../lib/pdf';
import { exportTimbercityCutListPdf } from '../lib/timbercityPdf';
import { nestHardwareByDetail } from '../lib/hardwareNest';
import { buildHardwareShoppingList } from '../lib/hardwareShopping';
import { exportHardwareShoppingPdf } from '../lib/hardwareShoppingPdf';
import { HardwareShoppingView } from './HardwareShoppingView';
import { TimbercityFormView } from './TimbercityFormView';
import { GroupedCutTable } from './CutListTables';
import { QuoteCostSummary, QuoteCostSummaryCompact } from './QuoteCostSummary';
import { SheetMapView } from './SheetMapView';
import { grainLabel, MIN_OFFCUT_MM, resolveSawKerfMm } from '../lib/sheetLayout';
import {
  buildFactoryCutListGroups,
  factoryTickCell,
  type FactoryCutListGroupHeading,
} from '../lib/factoryCutList';
import {
  summarizeUnassignedOrderSupplierPieces,
  filterPiecesForOrderSupplier,
  filterSheetMapGroupsForOrderSupplier,
  listOrderSuppliersOnJob,
} from '../lib/orderSupplier';
import { buildPerUnitBreakdownSections } from '../lib/perUnitBreakdown';
import type { Job } from '../types';

interface Props {
  job: Job;
}

function FactoryCutListGroupTitle({ heading }: { heading: FactoryCutListGroupHeading }) {
  return (
    <h4 className="factory-cutlist-group-title">
      <strong>Board type</strong>
      {' - '}
      {heading.boardType}
      {heading.edgingType != null && heading.thicknessMm != null && (
        <>
          {' -/- '}
          <strong>Edging Type</strong>
          {' - '}
          {heading.edgingType}
          {' - '}
          <strong>Thickness</strong>
          {' - '}
          {heading.thicknessMm} mm
        </>
      )}
    </h4>
  );
}

function FactoryCutListTable({
  job,
  pieces,
}: {
  job: Job;
  pieces: ReturnType<typeof generateCutList>['pieces'];
}) {
  const groups = buildFactoryCutListGroups(job, pieces);
  if (groups.length === 0) {
    return <p className="hint">No board or masonite parts on this job.</p>;
  }
  return (
    <>
      {groups.map((group, gi) => (
        <div key={gi} className="cutlist-group factory-cutlist-group">
          <FactoryCutListGroupTitle heading={group.groupHeading} />
          <div className="table-wrap factory-cutlist-wrap">
            <table className="data-table factory-cutlist-table">
              <thead>
                <tr>
                  <th>Unit ID</th>
                  <th>Description</th>
                  <th>Board colour</th>
                  <th>Board Finish</th>
                  <th>Length (mm)</th>
                  <th>Width (mm)</th>
                  <th>Qty</th>
                  <th>L1</th>
                  <th>L2</th>
                  <th>B1</th>
                  <th>B2</th>
                  <th>Thick</th>
                  <th>Edging colour</th>
                  <th>Holes</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.unitId}</td>
                    <td>{r.description}</td>
                    <td>{r.boardColour}</td>
                    <td>{r.finish}</td>
                    <td>{r.lengthMm}</td>
                    <td>{r.widthMm}</td>
                    <td><strong>{r.qty}</strong></td>
                    <td className="factory-tick">{factoryTickCell(r.edging.l1)}</td>
                    <td className="factory-tick">{factoryTickCell(r.edging.l2)}</td>
                    <td className="factory-tick">{factoryTickCell(r.edging.b1)}</td>
                    <td className="factory-tick">{factoryTickCell(r.edging.b2)}</td>
                    <td>{r.edgingThickMm ?? ''}</td>
                    <td>{r.edgingColour}</td>
                    <td>{r.hingeHoles}</td>
                    <td>{r.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  );
}

function QuoteScopeTable({ units }: { units: Unit[] }) {
  const active = units.filter((u) => (u.unitQty ?? 0) > 0);
  if (active.length === 0) return null;
  return (
    <>
      <h3 className="section-title">Scope of work</h3>
      <p className="hint">Summary for your client — no panel sizes on this view.</p>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Unit</th>
              <th>Type</th>
              <th>Qty</th>
              <th>Size (W × H × D mm)</th>
            </tr>
          </thead>
          <tbody>
            {active.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{UNIT_TYPE_LABELS[u.type]}</td>
                <td>{u.unitQty}</td>
                <td>{u.width} × {u.height} × {u.depth}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

type CutListViewMode = CutListPdfMode | 'hardware';
type FactoryFormat = 'cuboards' | 'timbercity';

export function CutListView({ job }: Props) {
  const [mode, setMode] = useState<CutListViewMode>('full');
  const [factoryOrderSupplier, setFactoryOrderSupplier] = useState<string>('');
  const [factoryFormat, setFactoryFormat] = useState<FactoryFormat>('cuboards');
  const factory = mode === 'factory';
  const quote = mode === 'quote';
  const hardware = mode === 'hardware';
  const showCutLists = !quote && !hardware;
  const showPricingDetail = !factory && !hardware;
  const showTechnical = mode === 'full';
  const result = generateCutList(job);
  const perUnitSections = useMemo(
    () => buildPerUnitBreakdownSections(job, result.pieces),
    [job, result.pieces],
  );
  const orderSuppliersOnJob = useMemo(
    () => listOrderSuppliersOnJob(job, result.pieces),
    [job, result.pieces],
  );
  const factoryPieces = useMemo(
    () =>
      factory && factoryOrderSupplier
        ? filterPiecesForOrderSupplier(job, result.pieces, factoryOrderSupplier)
        : result.pieces,
    [factory, factoryOrderSupplier, job, result.pieces],
  );
  const factorySheetMaps = useMemo(
    () =>
      factory && factoryOrderSupplier
        ? filterSheetMapGroupsForOrderSupplier(
            job,
            result.sheetMaps,
            factoryOrderSupplier,
            result.pieces,
          )
        : result.sheetMaps,
    [factory, factoryOrderSupplier, job, result.sheetMaps, result.pieces],
  );
  const unassignedOrder = useMemo(
    () => (factory ? summarizeUnassignedOrderSupplierPieces(job, result.pieces) : null),
    [factory, job, result.pieces],
  );
  const showSheetMaps =
    showCutLists && (factory ? factorySheetMaps.length > 0 : result.sheetMaps.length > 0);
  const fmt = (n: number) => formatMoney(n, job.settings);
  const currencySymbol = resolveQuoteCurrency(job.settings).symbol;
  const edgingWarnings = getDoorDrawerEdgingWarnings(job);
  const drawerWarnings = getDrawerCutListWarnings(job);
  const showPostformTopNotice = jobNeedsPostformTopQuote(job);
  const hasDrawerParts = result.pieces.some((p) => p.category === 'drawer');
  const hasDrawerRunners = result.hardware.some((h) => h.description === 'Drawer runner pair');
  // Kickplate strips have their own table above; keep them out of Hardware so nothing shows twice.
  // Same item + detail across units → one nested line (qty + total).
  const hardwareRows = nestHardwareByDetail(
    result.hardware.filter((h) => h.description !== 'Plastic kickplate strip'),
  );
  const hardwareTotal = hardwareRows.reduce((sum, h) => sum + h.subtotal, 0);
  const screwsTotal = result.screws.reduce((sum, s) => sum + s.subtotal, 0);
  const sizeMode = job.settings.cutSizeMode ?? 'final';
  const hasGrainParts = result.pieces.some((p) => p.grain !== 'none');
  const sawKerfMm = resolveSawKerfMm(job.settings);

  return (
    <section className="card cutlist-card">
      <div className="cutlist-header">
        <div>
          <h2>
            {factory
              ? 'Factory cut list'
              : quote
                ? 'Client quotation'
                : hardware
                  ? 'Hardware shopping'
                  : 'Full cut list'}
          </h2>
          <p className="hint">
            {factory
              ? factoryFormat === 'timbercity'
                ? 'Timbercity Client Cutting List — one form per board + edging, Finished Size, Length = grain. Edge Length/Width as 1/2 Long or Short. Download matches this view.'
                : 'Cuboards factory table — grouped by board type + edging tape. Choose a cut house to filter boards; PDF matches this view.'
              : quote
                ? 'Client-facing: scope of work and quotation total only — no supply breakdown or cut sizes.'
                : hardware
                  ? 'Store list: quantity, SKU and supplier. Tick items on your phone as you pick them up, or download a PDF with empty tick boxes.'
                  : 'Full job sheet: cuts plus hardware, screws, installation, and the quote.'}
          </p>
        </div>
        <div className="cutlist-header-actions">
          <div className="tab-bar">
            <button type="button" className={`tab ${factory ? 'active' : ''}`} onClick={() => setMode('factory')}>
              Factory
            </button>
            <button type="button" className={`tab ${quote ? 'active' : ''}`} onClick={() => setMode('quote')}>
              Client quote
            </button>
            <button type="button" className={`tab ${!factory && !quote && !hardware ? 'active' : ''}`} onClick={() => setMode('full')}>
              Full
            </button>
            <button type="button" className={`tab ${hardware ? 'active' : ''}`} onClick={() => setMode('hardware')}>
              Hardware shopping
            </button>
          </div>
          {factory && !hardware ? (
            <div className="tab-bar factory-format-toggle" role="group" aria-label="Factory cut list format">
              <button
                type="button"
                className={`tab ${factoryFormat === 'cuboards' ? 'active' : ''}`}
                onClick={() => setFactoryFormat('cuboards')}
              >
                Cuboards
              </button>
              <button
                type="button"
                className={`tab ${factoryFormat === 'timbercity' ? 'active' : ''}`}
                onClick={() => setFactoryFormat('timbercity')}
              >
                Timbercity
              </button>
            </div>
          ) : null}
          {factory && !hardware && orderSuppliersOnJob.length > 0 ? (
            <label className="factory-order-supplier-filter">
              Send to cut house
              <select
                className="table-input table-select"
                value={factoryOrderSupplier}
                onChange={(e) => setFactoryOrderSupplier(e.target.value)}
              >
                <option value="">All boards (combined)</option>
                {orderSuppliersOnJob.map((s) => (
                  <option key={s} value={s}>
                    {s} only
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (hardware) {
                void exportHardwareShoppingPdf(job, buildHardwareShoppingList(job, result)).catch(() => {
                  alert('Could not create PDF. Check your connection and try again.');
                });
                return;
              }
              if (factory && factoryFormat === 'timbercity') {
                void exportTimbercityCutListPdf(job, result, {
                  factoryOrderSupplier: factoryOrderSupplier || null,
                }).catch((err: unknown) => {
                  alert(err instanceof Error ? err.message : 'Could not create PDF. Check your connection and try again.');
                });
                return;
              }
              void exportCutListPdf(job, result, mode, {
                factoryOrderSupplier: factory ? factoryOrderSupplier || null : null,
              }).catch(() => {
                alert('Could not create PDF. Check your connection and try again.');
              });
            }}
          >
            {hardware
              ? 'Download shopping PDF'
              : factory
                ? factoryFormat === 'timbercity'
                  ? 'Download Timbercity form'
                  : 'Download factory PDF'
                : `Download ${quote ? 'client quote' : 'full'} PDF`}
            {factory && factoryOrderSupplier ? ` (${factoryOrderSupplier})` : ''}
          </button>
        </div>
      </div>
      {factory && unassignedOrder && unassignedOrder.total > 0 ? (
        <div className="cutlist-warnings" role="note">
          <strong>Order from not set on some boards</strong>
          <p className="hint">
            {unassignedOrder.total} cut-list line(s) have no cut house. They appear only in{' '}
            <strong>All boards</strong> — not in a single-supplier PDF.
            {unassignedOrder.masoniteLines > 0 && unassignedOrder.otherLines === 0 ? (
              <>
                {' '}
                These look like <strong>masonite backs</strong> ({unassignedOrder.masoniteLines}) — set{' '}
                <strong>Prices &amp; settings → Masonite → Order from</strong>, or{' '}
                <strong>Default cut house</strong> on this job.
              </>
            ) : (
              <>
                {' '}
                Set <strong>Order from</strong> on each board under Prices &amp; settings,{' '}
                <strong>Masonite → Order from</strong> for masonite backs, or job{' '}
                <strong>Default cut house</strong>.
              </>
            )}
          </p>
        </div>
      ) : null}
      {drawerWarnings.length > 0 && (
        <div className="cutlist-warnings" role="alert">
          <strong>Drawers not on cut list</strong>
          <ul>
            {drawerWarnings.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      {edgingWarnings.length > 0 && (
        <div className="cutlist-warnings" role="alert">
          <strong>Edging thickness mismatch</strong>
          <ul>
            {edgingWarnings.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      {(quote || showPostformTopNotice) && showPostformTopNotice && (
        <div className="cutlist-warnings" role="note">
          <strong>Postform tops not included</strong>
          <p>{POSTFORM_TOP_NOTICE}</p>
        </div>
      )}
      {showTechnical && result.sheetWarnings.length > 0 && (
        <div className="cutlist-warnings" role="alert">
          <strong>Part too long for grain direction</strong>
          <ul>
            {result.sheetWarnings.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      {showTechnical && (
      <p className="cutlist-size-mode-alert">
        Size mode: {CUT_SIZE_MODE_LABELS[sizeMode]} — {CUT_SIZE_MODE_CUTLIST_HINT[sizeMode]}
      </p>
      )}
      {showTechnical && hasGrainParts && (
        <p className="hint">
          Grain: sides, doors, drawer fronts and wood kickplates on grain boards are marked <strong>Top to bottom</strong> — grain
          runs along the first size (Length). On grain boards the sheet maps nest every part with that Length along the sheet
          grain (no free rotate). Non-grain boards can still rotate parts to pack tighter.
        </p>
      )}

      {job.units.length === 0 ? (
        <p className="hint">Add at least one unit to generate a cut list.</p>
      ) : job.units.every((u) => (u.unitQty ?? 0) <= 0) ? (
        <p className="hint">No units on the cut list — set cupboard quantity to 1 or more on at least one unit.</p>
      ) : (
        <>
          {hardware && <HardwareShoppingView job={job} result={result} />}

          {quote && (
            <>
              <QuoteScopeTable units={job.units} />
              <QuoteCostSummaryCompact settings={job.settings} result={result} />
            </>
          )}

          {showCutLists && (
          <>
          {factory ? (
            <>
              <h3 className="section-title">
                {factoryFormat === 'timbercity' ? 'Timbercity cutting list' : 'Cutting list'}
                {factoryOrderSupplier ? ` — ${factoryOrderSupplier}` : ''}
              </h3>
              {factoryPieces.length === 0 ? (
                <p className="hint">No parts assigned to this cut house. Set <strong>Order from</strong> on each board in Prices &amp; settings.</p>
              ) : factoryFormat === 'timbercity' ? (
                <TimbercityFormView job={job} pieces={factoryPieces} />
              ) : (
                <FactoryCutListTable job={job} pieces={factoryPieces} />
              )}
            </>
          ) : (
            <>
          <h3 className="section-title">Board cut list</h3>
          <p className="hint">
            One table per board material and edging tape — carcass, doors and drawer parts together.
            Masonite backs and drawer bottoms are listed under Masonite.
            {!hasDrawerParts && !drawerWarnings.length && (
              <> No drawer parts on this job — add drawers on a unit and set <strong>Qty per cupboard</strong> to 1 or more.</>
            )}
          </p>
          <GroupedCutTable groups={result.boardGroups} />

          <h3 className="section-title">Masonite cut list</h3>
          <p className="hint">Carcass backs and drawer bottoms — 2 mm smaller on length and width.</p>
          <GroupedCutTable groups={result.masoniteGroups} showEdging={false} />
            </>
          )}

          {showTechnical && (
            <>
              <h3 className="section-title">Board offcuts (suggested keepers)</h3>
              <p className="hint">
                Leftover rectangles after nesting your panel sizes on {job.settings.sheetWidth} × {job.settings.sheetHeight}{' '}
                mm melamine (masonite uses its own sheet size). Includes {sawKerfMm} mm saw kerf between parts (Job settings). Listed only
                if both sides are at least {MIN_OFFCUT_MM} mm.
                {' '}
                <strong>Board wastage %</strong> (Prices &amp; settings) adds extra area when <em>counting sheets for the quote</em> — it
                does not change panel sizes or this nest. Extra sheets from wastage are not shown here.
              </p>
              {result.boardOffcuts.length === 0 ? (
                <p className="hint">No offcuts large enough to list — or no board parts on this job.</p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Material</th>
                        <th>Sheet #</th>
                        <th>Size (W × L mm)</th>
                        <th>Area (m²)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.boardOffcuts.map((o, i) => (
                        <tr key={`${o.materialId}-${o.sheetIndex}-${i}`}>
                          <td>{o.materialName}</td>
                          <td>{o.sheetIndex}</td>
                          <td>
                            {o.widthMm} × {o.lengthMm}
                          </td>
                          <td>{(o.areaMm2 / 1_000_000).toFixed(3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {showSheetMaps && (
            <>
              <h3 className="section-title">Visual sheet maps</h3>
              <p className="hint">
                Panel-saw style layout: rip strips across the sheet, then crosscut along the grain. Each part shows{' '}
                <strong>Length × Height (mm)</strong> — on grain boards Length stays along sheet grain (→), matching the cut
                list. Nest tries to fill the first <strong>Buy as</strong> step (¼ / ⅓ / ½) before using more of the sheet.
                Non-grain boards may rotate parts. Tap a sheet for full screen. See the <strong>colour key</strong> under the
                maps. Included on <strong>Factory</strong> and <strong>Full</strong> PDF downloads.
              </p>
              <SheetMapView groups={factory ? factorySheetMaps : result.sheetMaps} />
            </>
          )}
          </>
          )}

          {showCutLists && result.consolidatedEdging.length > 0 && (
            <>
              <h3 className="section-title">Edging tape</h3>
              {factory ? (
                <p className="hint">
                  Edging types used on this job (per-piece edging is on each cut table above). Metres are calculated in
                  the factory software.
                </p>
              ) : (
                <p className="hint">Total metres per edging type — order tape by length, not per board or pattern.</p>
              )}
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Edging material</th>
                      <th>Thickness</th>
                      {!factory && <th>Total (m)</th>}
                      {!factory && <th>{currencySymbol}/m</th>}
                      {!factory && <th>Cost</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {result.consolidatedEdging.map((e, i) => (
                      <tr key={i}>
                        <td>{e.edgingMaterialName}</td>
                        <td>{e.thickness} mm</td>
                        {!factory && <td>{e.totalLm.toFixed(2)}</td>}
                        {!factory && <td>{fmt(e.pricePerMetre)}</td>}
                        {!factory && <td>{fmt(e.subtotal)}</td>}
                      </tr>
                    ))}
                    {!factory && (
                      <tr className="total-row">
                        <td colSpan={2}><strong>Edging total</strong></td>
                        <td>
                          <strong>
                            {result.consolidatedEdging.reduce((sum, e) => sum + e.totalLm, 0).toFixed(2)}
                          </strong>
                        </td>
                        <td></td>
                        <td>
                          <strong>
                            {fmt(result.consolidatedEdging.reduce((sum, e) => sum + e.subtotal, 0))}
                          </strong>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {showCutLists && (result.countertopCutPieces.length > 0 || (showPricingDetail && result.countertopLines.length > 0)) && (
            <>
              <h3 className="section-title">Countertops</h3>
              {result.countertopCutPieces.length > 0 ? (
                <>
                  <p className="hint">
                    Cut sizes from the Install plan Tops layer. A run longer than the catalog stock length
                    is split into pieces that fit. Leftover from one top can be used for another cupboard.
                    Buy by slab type nests those offcuts onto the stock length.
                  </p>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Product</th>
                          <th>Cut (mm)</th>
                          <th>Qty</th>
                          <th>Covers</th>
                          <th>Stock (mm)</th>
                          <th>Leftover (mm)</th>
                          <th>Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.countertopCutPieces.map((piece, i) => (
                          <tr key={`${piece.topId}-${i}`}>
                            <td>
                              {piece.kind === 'granite' ? 'Granite' : 'Wooden'} · {piece.typeLabel}
                            </td>
                            <td>{piece.lengthMm} × {piece.depthMm}</td>
                            <td>{piece.qty}</td>
                            <td>{piece.coveredUnits || '—'}</td>
                            <td>{piece.stockLengthMm}</td>
                            <td>{piece.leftoverMm}</td>
                            <td>{[piece.joinNote, piece.grainNote].filter(Boolean).join(' · ') || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <>
                  <p className="hint">
                    One slab per cupboard when the top fits on the catalog slab; otherwise area is rounded up per cupboard.
                    Grouped buy list rolls up the same slab product.
                  </p>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Unit</th>
                          <th>Type</th>
                          <th>Top (mm)</th>
                          <th>Slab (mm)</th>
                          <th>Cupboards</th>
                          <th>Slabs</th>
                          {!factory && <th>{currencySymbol}/slab</th>}
                          {!factory && <th>Subtotal</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {result.countertopLines.map((line, i) => (
                          <tr key={i}>
                            <td>{line.unitName}</td>
                            <td>{line.typeLabel}</td>
                            <td>{line.topLengthMm} × {line.topWidthMm}</td>
                            <td>{line.slabLengthMm} × {line.slabWidthMm}</td>
                            <td>{line.cupboardQty}</td>
                            <td>{line.slabsNeeded}</td>
                            {!factory && <td>{fmt(line.pricePerSlab)}</td>}
                            {!factory && <td>{fmt(line.subtotal)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {!factory && result.countertopPurchases.length > 0 && (
                <>
                  <h4 className="section-title" style={{ marginTop: '1rem' }}>Buy by slab type</h4>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Kind · product</th>
                          <th>Slab (mm)</th>
                          <th>Slabs to buy</th>
                          <th>{currencySymbol}/slab</th>
                          <th>Subtotal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.countertopPurchases.map((p, i) => (
                          <tr key={i}>
                            <td>{p.kind === 'granite' ? 'Granite' : 'Wooden'} · {p.typeLabel}</td>
                            <td>{p.slabLengthMm} × {p.slabWidthMm}</td>
                            <td>{p.slabsToBuy}</td>
                            <td>{fmt(p.pricePerSlab)}</td>
                            <td>{fmt(p.subtotal)}</td>
                          </tr>
                        ))}
                        <tr className="total-row">
                          <td colSpan={4}><strong>Countertop total</strong></td>
                          <td>
                            <strong>
                              {fmt(result.countertopPurchases.reduce((sum, p) => sum + p.subtotal, 0))}
                            </strong>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}

          {showPricingDetail && showTechnical && result.plasticKickplates.length > 0 && (
            <>
              <h3 className="section-title">Plastic kickplate</h3>
              <p className="hint">
                Run lengths are what you install. Buy whole 3 m strips only — the job buy list rounds each
                height up (e.g. 3.5 m needed → 2 × 3 m strips).
              </p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Unit</th>
                      <th>Coverage</th>
                      <th>Run (mm)</th>
                      <th>Product · H×W (mm)</th>
                      <th>Cupboards</th>
                      <th>Needed (m)</th>
                      {!factory && <th>{currencySymbol}/m</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {result.plasticKickplates.map((p, i) => (
                      <tr key={i}>
                        <td>{p.unitName}</td>
                        <td>{p.coverageLabel}</td>
                        <td>{p.lengthMm}</td>
                        <td>{p.productName} · {p.stripHeight} × {p.stripWidth}</td>
                        <td>{p.cupboardQty}</td>
                        <td>{p.totalMetres.toFixed(2)}</td>
                        {!factory && <td>{fmt(p.pricePerMetre)}</td>}
                      </tr>
                    ))}
                    <tr className="total-row">
                      <td colSpan={5}><strong>Needed total</strong></td>
                      <td><strong>{result.plasticKickplateTotalMetres.toFixed(2)}</strong></td>
                      {!factory && <td></td>}
                    </tr>
                  </tbody>
                </table>
              </div>
              {!factory && result.plasticKickplatePurchases.length > 0 && (
                <>
                  <h4 className="section-title" style={{ marginTop: '1rem' }}>Buy (3 m strips)</h4>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Product · H×W (mm)</th>
                          <th>Needed (m)</th>
                          <th>Strips to buy</th>
                          <th>Billable (m)</th>
                          <th>{currencySymbol}/m</th>
                          <th>Subtotal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.plasticKickplatePurchases.map((p, i) => (
                          <tr key={i}>
                            <td>{p.productName} · {p.stripHeight} × {p.stripWidth}</td>
                            <td>{p.neededMetres.toFixed(2)}</td>
                            <td>{p.stripsToBuy} × 3 m</td>
                            <td>{p.billableMetres.toFixed(2)}</td>
                            <td>{fmt(p.pricePerMetre)}</td>
                            <td>{fmt(p.subtotal)}</td>
                          </tr>
                        ))}
                        <tr className="total-row">
                          <td colSpan={5}><strong>Buy total</strong></td>
                          <td>
                            <strong>
                              {fmt(result.plasticKickplatePurchases.reduce((sum, p) => sum + p.subtotal, 0))}
                            </strong>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}

          {showPricingDetail && showTechnical && hardwareRows.length > 0 && (
            <>
              <h3 className="section-title">Hardware</h3>
              {!hasDrawerRunners && job.units.some((u) => (u.unitQty ?? 0) > 0 && u.drawers.length > 0) && (
                <p className="hint">No drawer runner pairs on this job — check each unit&apos;s Drawers section and set <strong>Qty per cupboard</strong> to 1 or more.</p>
              )}
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Unit</th>
                      <th>Qty</th>
                      <th>Detail</th>
                      <th>Unit price</th>
                      <th>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hardwareRows.map((h, i) => (
                      <tr key={i}>
                        <td>{h.description}</td>
                        <td>{h.unitName}</td>
                        <td>{h.qty}</td>
                        <td>{h.detail}</td>
                        <td>{fmt(h.pricePerPair)}</td>
                        <td>{fmt(h.subtotal)}</td>
                      </tr>
                    ))}
                    <tr className="total-row">
                      <td colSpan={5}><strong>Hardware total</strong></td>
                      <td><strong>{fmt(hardwareTotal)}</strong></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}

          {showPricingDetail && showTechnical && result.screws.length > 0 && (
            <>
              <h3 className="section-title">Screws &amp; fittings (job total)</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>SKU</th>
                      <th>Qty needed</th>
                      <th>Packs</th>
                      <th>Pack price</th>
                      <th>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.screws.map((s) => (
                      <tr key={s.screwId}>
                        <td>{s.name}</td>
                        <td>{s.sku}</td>
                        <td title={s.usageDetail}>{s.totalScrews}</td>
                        <td>{s.packsNeeded} × {s.packSize}</td>
                        <td>{fmt(s.packPrice)}</td>
                        <td>{fmt(s.subtotal)}</td>
                      </tr>
                    ))}
                    <tr className="total-row">
                      <td colSpan={5}><strong>Screws &amp; fittings total</strong></td>
                      <td><strong>{fmt(screwsTotal)}</strong></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="hint">
                {result.screws.map((s) =>
                  getConnectingFittingById(s.screwId) ? connectingFittingLineDetail(s) : screwLineDetail(s),
                ).join(' · ')}
              </p>
            </>
          )}

          {showPricingDetail && result.install && !quote && (
            <>
              <h3 className="section-title">Installation estimate</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Unit</th>
                      <th>Type</th>
                      <th>Qty</th>
                      <th>Base</th>
                      <th>Doors</th>
                      <th>Drawers</th>
                      <th>Wall</th>
                      <th>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.install.lines.map((line) => (
                      <tr key={line.unitName}>
                        <td>{line.unitName}</td>
                        <td>{UNIT_TYPE_LABELS[line.unitType]}</td>
                        <td>{line.cupboardQty}</td>
                        <td>{fmt(line.baseSubtotal)}</td>
                        <td>{line.doorLeaves > 0 ? fmt(line.doorSubtotal) : '—'}</td>
                        <td>{line.drawerCount > 0 ? fmt(line.drawerSubtotal) : '—'}</td>
                        <td>{line.wallPremium > 0 ? fmt(line.wallPremium) : '—'}</td>
                        <td>{fmt(line.subtotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {!quote && (
                      <tr>
                        <td colSpan={7}>Labour subtotal</td>
                        <td>{fmt(result.install.laborSubtotal)}</td>
                      </tr>
                    )}
                    {!quote && result.install.minimumApplied > 0 && (
                      <tr>
                        <td colSpan={7}>Minimum job ({fmt(result.install.minimumJob)})</td>
                        <td>+{fmt(result.install.minimumApplied)}</td>
                      </tr>
                    )}
                    {!quote && result.install.travelFee > 0 && (
                      <tr>
                        <td colSpan={7}>Travel (quoted separately)</td>
                        <td>{fmt(result.install.travelFee)}</td>
                      </tr>
                    )}
                    <tr>
                      <td colSpan={7}><strong>Installation total</strong></td>
                      <td><strong>{fmt(result.install.installationTotal)}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}

          {showPricingDetail && !quote && (
          <>
          <h3 className="section-title">Cost estimate</h3>
          <QuoteCostSummary settings={job.settings} result={result} fmt={fmt} />
          {showTechnical && showPostformTopNotice && (
            <p className="hint hint-inline warn">{POSTFORM_TOP_NOTICE}</p>
          )}
          </>
          )}
          {quote && (
            <p className="hint quote-terms-hint">
              PDF includes exclusions (VAT, postform, appliances, etc.) and validity date. Panel cut lists stay on Factory / Full only.
            </p>
          )}
          {showTechnical && (
            <p className="hint">
              Board sheet counts use <strong>max(area + wastage %, panel nesting + saw kerf)</strong>, rounded up to each
              material&apos;s <strong>Buy as</strong> step (⅓, ¼, ½, or full). Match sheet maps before ordering.
            </p>
          )}

          {showTechnical && (
          <details className="detail-breakdown">
            <summary>Per-unit breakdown</summary>
            <p className="hint">
              One block per cupboard line on the job — every part size listed for that unit only. The board cut list
              above merges identical sizes across units by material; this view does not.
            </p>
            {perUnitSections.length === 0 ? (
              <p className="hint">No parts — set cupboard quantity to 1 or more on your units.</p>
            ) : (
              perUnitSections.map((section) => (
                <div key={section.unitId} className="per-unit-breakdown-block">
                  <h4 className="per-unit-breakdown-title">
                    {section.unitName}
                    <span className="per-unit-breakdown-meta">
                      {' · '}
                      {section.unitTypeLabel}
                      {' · '}
                      Qty {section.unitQty}
                      {' · '}
                      {section.sizeLabel}
                    </span>
                  </h4>
                  {section.pieces.length === 0 ? (
                    <p className="hint">No cut parts for this unit.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Section</th>
                            <th>Material</th>
                            <th>Part</th>
                            <th>L × H (mm)</th>
                            <th>Qty</th>
                            <th>Grain</th>
                            <th>Notes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.pieces.map((p, i) => (
                            <tr key={`${p.partName}-${p.width}-${p.length}-${p.materialId}-${i}`}>
                              <td>{p.category}</td>
                              <td>{p.materialName}</td>
                              <td>{p.partName}</td>
                              <td>{formatCutListDimensions(p.width, p.length, p.longAlong ?? 'length')}</td>
                              <td>{p.qty}</td>
                              <td>{grainLabel(p.grain)}</td>
                              <td>
                                {p.notes}
                                {p.bottomType ? ` · ${p.bottomType}` : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))
            )}
          </details>
          )}
        </>
      )}
    </section>
  );
}

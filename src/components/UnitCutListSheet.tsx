import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { generateCutList } from '../lib/calculator';
import { UNIT_TYPE_LABELS } from '../lib/constants';
import { formatMoney } from '../lib/currency';
import { nestHardwareByDetail } from '../lib/hardwareNest';
import { jobForSingleUnit } from '../lib/perUnitBreakdown';
import type { Job } from '../types';
import { GroupedCutTable } from './CutListTables';

interface Props {
  job: Job;
  unitId: string;
  onClose: () => void;
}

export function UnitCutListSheet({ job, unitId, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const unitJob = useMemo(() => jobForSingleUnit(job, unitId), [job, unitId]);
  const result = useMemo(() => (unitJob ? generateCutList(unitJob) : null), [unitJob]);
  const unit = unitJob?.units[0];

  const hardwareRows = useMemo(
    () =>
      nestHardwareByDetail(
        (result?.hardware ?? []).filter((h) => h.description !== 'Plastic kickplate strip'),
      ),
    [result],
  );

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!unit || !result) return null;

  const fmt = (n: number) => formatMoney(n, job.settings);
  const qty = Math.max(0, unit.unitQty ?? 0);
  const hardwareTotal = hardwareRows.reduce((sum, h) => sum + h.subtotal, 0);
  const hasMasonite = result.masoniteGroups.some((g) => g.items.length > 0);

  const sheet = (
    <div
      className="unit-cutlist-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unit-cutlist-sheet-title"
    >
      <button type="button" className="unit-cutlist-sheet-scrim" onClick={onClose} aria-label="Close cut list" />
      <div className="unit-cutlist-sheet-panel">
        <header className="unit-cutlist-sheet-header">
          <div>
            <h3 id="unit-cutlist-sheet-title" className="unit-cutlist-sheet-title">
              {unit.name}
            </h3>
            <p className="unit-cutlist-sheet-meta">
              {UNIT_TYPE_LABELS[unit.type]}
              {' · '}
              {unit.width} × {unit.height} × {unit.depth} mm
              {' · '}
              Qty {qty}
              {' · '}
              this cupboard only
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-secondary unit-cutlist-sheet-close"
            onClick={onClose}
          >
            Close
          </button>
        </header>
        <div className="unit-cutlist-sheet-body">
          {qty <= 0 ? (
            <p className="hint">No cut parts — set cupboard quantity to 1 or more on this unit.</p>
          ) : (
            <>
              <h4 className="section-title">Board cut list</h4>
              <GroupedCutTable groups={result.boardGroups} />

              {hasMasonite && (
                <>
                  <h4 className="section-title">Masonite</h4>
                  <GroupedCutTable groups={result.masoniteGroups} showEdging={false} />
                </>
              )}

              {result.consolidatedEdging.length > 0 && (
                <>
                  <h4 className="section-title">Edging tape</h4>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Edging material</th>
                          <th>Thickness</th>
                          <th>Total (m)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.consolidatedEdging.map((e, i) => (
                          <tr key={i}>
                            <td>{e.edgingMaterialName}</td>
                            <td>{e.thickness} mm</td>
                            <td>{e.totalLm.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {result.plasticKickplates.length > 0 && (
                <>
                  <h4 className="section-title">Plastic kickplate</h4>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Coverage</th>
                          <th>Run (mm)</th>
                          <th>Product · H×W (mm)</th>
                          <th>Needed (m)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.plasticKickplates.map((p, i) => (
                          <tr key={i}>
                            <td>{p.coverageLabel}</td>
                            <td>{p.lengthMm}</td>
                            <td>
                              {p.productName} · {p.stripHeight} × {p.stripWidth}
                            </td>
                            <td>{p.totalMetres.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {(result.countertopCutPieces.length > 0 || result.countertopLines.length > 0) && (
                <>
                  <h4 className="section-title">Countertop</h4>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Cut (mm)</th>
                          {result.countertopCutPieces.length > 0 ? <th>Note</th> : <th>Slabs</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {result.countertopCutPieces.length > 0
                          ? result.countertopCutPieces.map((piece, i) => (
                              <tr key={`${piece.topId}-${i}`}>
                                <td>{piece.typeLabel}</td>
                                <td>
                                  {piece.lengthMm} × {piece.depthMm}
                                </td>
                                <td>{[piece.joinNote, piece.grainNote].filter(Boolean).join(' · ') || '—'}</td>
                              </tr>
                            ))
                          : result.countertopLines.map((line, i) => (
                              <tr key={i}>
                                <td>{line.typeLabel}</td>
                                <td>
                                  {line.topLengthMm} × {line.topWidthMm}
                                </td>
                                <td>{line.slabsNeeded}</td>
                              </tr>
                            ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {hardwareRows.length > 0 && (
                <>
                  <h4 className="section-title">Hardware</h4>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Item</th>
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
                            <td>{h.qty}</td>
                            <td>{h.detail}</td>
                            <td>{fmt(h.pricePerPair)}</td>
                            <td>{fmt(h.subtotal)}</td>
                          </tr>
                        ))}
                        <tr className="total-row">
                          <td colSpan={4}>
                            <strong>Hardware total</strong>
                          </td>
                          <td>
                            <strong>{fmt(hardwareTotal)}</strong>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
          <p className="hint unit-cutlist-sheet-foot">
            Whole-job factory / full lists stay on the Cut list tab.
          </p>
        </div>
      </div>
    </div>
  );

  return createPortal(sheet, document.body);
}

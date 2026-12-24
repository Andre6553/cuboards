import { formatCutListDimensions } from '../lib/edgingCutSize';
import { grainLabel } from '../lib/sheetLayout';
import type { CutListGroup } from '../types';

export function GroupedCutTable({ groups, showEdging = true }: { groups: CutListGroup[]; showEdging?: boolean }) {
  if (groups.length === 0) {
    return <p className="hint">No pieces in this section.</p>;
  }

  return (
    <>
      {groups.map((group, gi) => {
        const showGrain = group.items.some((p) => p.grain !== 'none');
        return (
          <div key={gi} className="cutlist-group">
            <h4 className="subsection-title">{group.heading}</h4>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Part</th>
                    <th>Length × Height (mm)</th>
                    <th>Qty</th>
                    {showGrain && <th>Grain</th>}
                    {showEdging && <th>Edging</th>}
                  </tr>
                </thead>
                <tbody>
                  {group.items.map((p, i) => (
                    <tr key={i}>
                      <td>{p.partName}</td>
                      <td>{formatCutListDimensions(p.width, p.length, p.longAlong ?? 'length')}</td>
                      <td><strong>{p.totalQty}</strong></td>
                      {showGrain && <td>{grainLabel(p.grain)}</td>}
                      {showEdging && <td>{p.edgingLabel}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </>
  );
}

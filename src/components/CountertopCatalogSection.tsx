import type { CountertopProduct, JobSettings } from '../types';
import { newCountertopProduct, setCountertopCatalogDefault } from '../lib/countertopCatalog';
import { priceInputLabel } from '../lib/currency';
import { CollapsibleSection } from './CollapsibleSection';
import { NumberInput } from './NumberInput';

interface Props {
  title: string;
  hint: string;
  kind: 'wooden' | 'granite';
  products: CountertopProduct[];
  settings: JobSettings;
  onChange: (products: CountertopProduct[]) => void;
}

export function CountertopCatalogSection({ title, hint, kind, products, settings, onChange }: Props) {
  const patch = (id: string, patch: Partial<CountertopProduct>) => {
    onChange(products.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  return (
    <CollapsibleSection title={title}>
      <p className="hint">{hint}</p>
      <div className="table-wrap">
        <table className="data-table materials-price-table">
          <thead>
            <tr>
              <th>Type / name</th>
              <th>Length (mm)</th>
              <th>Width (mm)</th>
              <th>Size</th>
              <th>{priceInputLabel(settings, 'Price')}</th>
              <th title="Pre-select on new units when countertop type matches this list">Default</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {products.length === 0 ? (
              <tr>
                <td colSpan={7} className="hint">
                  No sizes yet — add a row for each slab you quote.
                </td>
              </tr>
            ) : (
              products.map((product) => (
                <tr key={product.id}>
                  <td data-label="Type">
                    <input
                      aria-label="Countertop type or name"
                      className="table-input"
                      value={product.typeLabel}
                      onChange={(e) => patch(product.id, { typeLabel: e.target.value })}
                    />
                  </td>
                  <td data-label="Length (mm)">
                    <NumberInput
                      aria-label="Length mm"
                      className="table-input"
                      min={1}
                      value={product.lengthMm}
                      onChange={(lengthMm) => patch(product.id, { lengthMm })}
                    />
                  </td>
                  <td data-label="Width (mm)">
                    <NumberInput
                      aria-label="Width mm"
                      className="table-input"
                      min={1}
                      value={product.widthMm}
                      onChange={(widthMm) => patch(product.id, { widthMm })}
                    />
                  </td>
                  <td data-label="Size" className="hint">
                    {product.lengthMm} × {product.widthMm}
                  </td>
                  <td data-label="Price">
                    <NumberInput
                      aria-label="Price"
                      className="table-input"
                      min={0}
                      value={product.price}
                      onChange={(price) => patch(product.id, { price })}
                    />
                  </td>
                  <td data-label="Default" className="center">
                    <label className="checkbox-label" title="Use for new units (matching countertop type)">
                      <input
                        type="checkbox"
                        checked={product.isDefault === true}
                        onChange={(e) => {
                          onChange(
                            setCountertopCatalogDefault(products, e.target.checked ? product.id : null),
                          );
                        }}
                      />
                      <span className="sr-only">Default slab for new units</span>
                    </label>
                  </td>
                  <td data-label="">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm danger"
                      onClick={() => {
                        const next = products.filter((p) => p.id !== product.id);
                        onChange(
                          product.isDefault && next.length > 0
                            ? setCountertopCatalogDefault(next, null)
                            : next,
                        );
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        style={{ marginTop: '0.75rem' }}
        onClick={() => onChange([...products, newCountertopProduct(kind)])}
      >
        + Add size
      </button>
    </CollapsibleSection>
  );
}
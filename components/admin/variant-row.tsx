'use client'

import type { Database } from '@/lib/supabase/database.types'

type VariantRowData = Database['public']['Tables']['product_variants']['Row']

export type VariantChange = {
  id: string
  price: number | string
  stock_qty: number | string
  sku: string | null
  active: boolean
}

interface VariantRowProps {
  variant: VariantRowData
  state: VariantChange
  optionKeys: string[]
  showPrice: boolean
  isDirty: boolean
  onChange: (
    variantId: string,
    field: keyof VariantChange,
    value: string | number | boolean | null
  ) => void
}

export function VariantRow({
  variant,
  state,
  optionKeys,
  showPrice,
  isDirty,
  onChange,
}: VariantRowProps) {
  const isZeroStock = Number(state.stock_qty) === 0
  const optionValues = (variant.option_values as Record<string, string>) || {}
  const variantLabel =
    optionKeys.map((k) => optionValues[k]).filter(Boolean).join(' / ') ||
    state.sku ||
    'Default variant'

  function preventEnterSubmit(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  return (
    <tr
      className={`hover:bg-adm-surface-2/60 transition-colors ${
        isDirty ? 'bg-adm-accent-tint/40' : ''
      }`}
    >
      {optionKeys.map((key) => (
        <td
          key={key}
          data-label={key}
          className="px-3.5 py-2.5 font-semibold text-adm-fg whitespace-nowrap"
        >
          {optionValues[key] || '-'}
        </td>
      ))}

      <td data-label="SKU" className="px-3.5 py-2.5">
        <input
          type="text"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={state.sku ?? ''}
          aria-label={`SKU for ${variantLabel}`}
          onKeyDown={preventEnterSubmit}
          onChange={(e) => onChange(variant.id, 'sku', e.target.value)}
          placeholder="e.g. TBL-BAMB-S"
          className="admin-touch-control w-40 sm:w-44 rounded-lg border border-adm-input-border bg-adm-surface px-2.5 py-1 font-mono text-xs text-adm-fg placeholder:text-adm-muted focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-1"
        />
      </td>

      {showPrice && (
        <td data-label="Price (BDT)" className="px-3.5 py-2.5">
          <div className="relative w-32">
            <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 text-adm-muted font-mono text-[10px] font-semibold pointer-events-none">
              Tk
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={state.price}
              aria-label={`Price in BDT for ${variantLabel}`}
              onKeyDown={preventEnterSubmit}
              onChange={(e) => onChange(variant.id, 'price', e.target.value)}
              className="admin-touch-control w-full rounded-lg border border-adm-input-border bg-adm-surface pl-7 pr-2.5 py-1 font-mono text-xs font-semibold text-adm-fg focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-1"
            />
          </div>
        </td>
      )}

      <td data-label="Stock" className="px-3.5 py-2.5">
        <div className="flex items-center gap-2 justify-end sm:justify-start">
          <input
            type="number"
            inputMode="numeric"
            min="0"
            value={state.stock_qty}
            aria-label={`Stock quantity for ${variantLabel}`}
            onKeyDown={preventEnterSubmit}
            onChange={(e) => onChange(variant.id, 'stock_qty', e.target.value)}
            className={`admin-touch-control w-22 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 ${
              isZeroStock
                ? 'border-adm-danger-border bg-adm-danger-bg text-adm-danger focus-visible:outline-adm-danger'
                : 'border-adm-input-border bg-adm-surface text-adm-fg focus-visible:outline-adm-accent'
            }`}
          />
          {isZeroStock && (
            <span className="inline-flex items-center rounded-md bg-adm-danger-bg border border-adm-danger-border px-2 py-0.5 text-[11px] font-semibold text-adm-danger whitespace-nowrap">
              Out of Stock
            </span>
          )}
        </div>
      </td>

      <td data-label="Status" className="px-3.5 py-2.5 text-center">
        <div className="flex items-center justify-end sm:justify-center">
          <button
            type="button"
            role="switch"
            aria-checked={state.active}
            aria-label={`Toggle ${variantLabel} active`}
            onClick={() => onChange(variant.id, 'active', !state.active)}
            className={`relative inline-flex h-6 w-10 shrink-0 cursor-pointer rounded-full border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-2 ${
              state.active
                ? 'bg-adm-accent border-adm-accent'
                : 'bg-adm-border border-adm-input-border/60'
            }`}
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-adm-surface shadow-2xs transition-transform duration-150 mt-[3px] ${
                state.active ? 'translate-x-[18px]' : 'translate-x-[3px]'
              }`}
            />
          </button>
        </div>
      </td>
    </tr>
  )
}

'use client'

import { useState, useEffect, useCallback } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { updateVariantsBulk } from '@/lib/actions/variants-bulk'
import { useProductStudio } from '@/components/admin/product-studio-context'
import { OptionManager } from '@/components/admin/option-manager'
import { VariantRow, type VariantChange } from '@/components/admin/variant-row'
import type { Database } from '@/lib/supabase/database.types'

type VariantRowData = Database['public']['Tables']['product_variants']['Row']

export type { VariantChange }

export function VariantTable({
  productId,
  variants,
  initialOptions = [],
}: {
  productId: string
  variants: VariantRowData[]
  initialOptions?: { name: string; values: string[] }[]
}) {
  const studio = useProductStudio()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [changes, setChanges] = useState<Record<string, VariantChange>>({})
  const [showOptions, setShowOptions] = useState(false)

  useEffect(() => {
    studio?.setHasVariantChanges(Object.keys(changes).length > 0)
  }, [changes, studio])

  const executeSave = useCallback(async (): Promise<boolean> => {
    setError(null)
    setSuccess(false)
    const updates = Object.values(changes)
    if (updates.length === 0) return true

    const res = await updateVariantsBulk(productId, updates)
    if (res.error) {
      setError(res.error)
      return false
    }
    setSuccess(true)
    setChanges({})
    return true
  }, [changes, productId])

  useEffect(() => {
    if (studio?.registerVariantSaveHandler) {
      studio.registerVariantSaveHandler(executeSave)
    }
  }, [studio, executeSave])

  const optionKeys: string[] = []
  variants.forEach((v) => {
    if (v.option_values && typeof v.option_values === 'object') {
      Object.keys(v.option_values).forEach((k) => {
        if (!optionKeys.includes(k)) {
          optionKeys.push(k)
        }
      })
    }
  })

  const showPriceColumn = variants.length > 1 || optionKeys.length > 0

  function getVariantState(variant: VariantRowData): VariantChange {
    if (changes[variant.id]) {
      return changes[variant.id]
    }
    return {
      id: variant.id,
      price: variant.price,
      stock_qty: variant.stock_qty,
      sku: variant.sku,
      active: variant.active,
    }
  }

  function handleChange(
    variantId: string,
    field: keyof VariantChange,
    value: string | number | boolean | null
  ) {
    setSuccess(false)
    const variant = variants.find((v) => v.id === variantId)
    if (!variant) return

    setChanges((prev) => {
      const currentState = prev[variantId] || {
        id: variant.id,
        price: variant.price,
        stock_qty: variant.stock_qty,
        sku: variant.sku,
        active: variant.active,
      }
      return {
        ...prev,
        [variantId]: {
          ...currentState,
          [field]: value,
        },
      }
    })
  }

  function handleBulkToggle(active: boolean) {
    setSuccess(false)
    setChanges((prev) => {
      const nextChanges = { ...prev }
      variants.forEach((v) => {
        const current = prev[v.id] || {
          id: v.id,
          price: v.price,
          stock_qty: v.stock_qty,
          sku: v.sku,
          active: v.active,
        }
        nextChanges[v.id] = {
          ...current,
          active,
        }
      })
      return nextChanges
    })
  }

  const changedCount = Object.keys(changes).length

  return (
    <div className="rounded-2xl border border-adm-border bg-adm-surface p-4 sm:p-5 shadow-subtle space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="admin-section-title text-adm-fg">Variants &amp; Options</h2>
          <span className="inline-flex items-center rounded-full bg-adm-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-adm-muted border border-adm-border tabular-nums">
            {variants.length} {variants.length === 1 ? 'SKU' : 'SKUs'}
          </span>
          {changedCount > 0 && (
            <span className="inline-flex items-center rounded-full bg-adm-accent-tint px-2 py-0.5 text-[11px] font-semibold text-adm-accent-text border border-adm-accent-border">
              {changedCount} unsaved
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!showOptions && initialOptions.length > 0 && (
            <div className="hidden md:flex flex-wrap items-center gap-1.5 mr-1">
              {initialOptions.map((opt) => (
                <span
                  key={opt.name}
                  className="inline-flex items-center rounded-lg bg-adm-surface-2 px-2 py-1 text-[11px] font-medium text-adm-fg-2 border border-adm-border"
                >
                  {opt.name}: {opt.values.join(', ')}
                </span>
              ))}
            </div>
          )}

          <button
            type="button"
            aria-expanded={showOptions}
            aria-controls="product-options-drawer"
            onClick={() => setShowOptions((prev) => !prev)}
            className={`admin-touch-control inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              showOptions
                ? 'border-adm-accent-border bg-adm-accent-tint text-adm-accent-text'
                : 'border-adm-border bg-adm-surface text-adm-fg hover:bg-adm-surface-2'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {showOptions
              ? 'Hide Options'
              : initialOptions.length > 0
                ? 'Edit Options'
                : 'Add Options'}
          </button>

          {variants.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => handleBulkToggle(true)}
                className="admin-touch-control rounded-xl border border-adm-border bg-adm-surface px-3 py-1.5 text-xs font-semibold text-adm-fg hover:bg-adm-surface-2 transition-colors cursor-pointer"
              >
                Publish All
              </button>
              <button
                type="button"
                onClick={() => handleBulkToggle(false)}
                className="admin-touch-control rounded-xl border border-adm-border bg-adm-surface px-3 py-1.5 text-xs font-semibold text-adm-fg hover:bg-adm-surface-2 transition-colors cursor-pointer"
              >
                Draft All
              </button>
            </>
          )}
        </div>
      </div>

      {showOptions && (
        <div id="product-options-drawer">
          <OptionManager
            productId={productId}
            initialOptions={initialOptions}
            embedded
            hasUnsavedVariantChanges={changedCount > 0}
            onSaved={() => setChanges({})}
          />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-adm-danger-border bg-adm-danger-bg px-3 py-2 text-xs font-medium text-adm-danger"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="rounded-xl border border-adm-success-border bg-adm-success-bg px-3 py-2 text-xs font-medium text-adm-success"
        >
          Variants updated.
        </div>
      )}

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="variants-table-caption"
        className="admin-table-region rounded-xl border border-adm-border"
      >
        <table className="admin-responsive-table w-full text-sm text-adm-fg-2">
          <caption id="variants-table-caption" className="sr-only">
            SKU variants pricing and inventory table
          </caption>
          <thead>
            <tr className="border-b border-adm-border bg-adm-surface-2/70 text-left text-xs font-medium text-adm-muted">
              {optionKeys.map((key) => (
                <th scope="col" key={key} className="px-3.5 py-2.5">
                  {key}
                </th>
              ))}
              <th scope="col" className="px-3.5 py-2.5">SKU</th>
              {showPriceColumn && (
                <th scope="col" className="px-3.5 py-2.5">Price (BDT)</th>
              )}
              <th scope="col" className="px-3.5 py-2.5">Stock</th>
              <th scope="col" className="px-3.5 py-2.5 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-adm-border bg-adm-surface">
            {variants.map((v) => (
              <VariantRow
                key={v.id}
                variant={v}
                state={getVariantState(v)}
                optionKeys={optionKeys}
                showPrice={showPriceColumn}
                isDirty={!!changes[v.id]}
                onChange={handleChange}
              />
            ))}
          </tbody>
        </table>
      </div>

      {!showPriceColumn && (
        <p className="text-[11px] text-adm-muted">
          Single-SKU product — price uses Base Price above. Click{' '}
          <span className="font-medium text-adm-fg-2">Add Options</span> to configure size, color, or variant pricing.
        </p>
      )}
    </div>
  )
}

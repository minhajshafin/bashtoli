'use client'

import type { ProductActionState } from '@/lib/actions/products'
import type { Database } from '@/lib/supabase/database.types'
import type { ProductFormValues } from './product-studio-header'

type CategoryRow = Database['public']['Tables']['categories']['Row']
type ProductRow = Database['public']['Tables']['products']['Row']

interface ProductSidebarCardsProps {
  mode: 'create' | 'edit'
  product?: ProductRow
  categories: CategoryRow[]
  formData: ProductFormValues
  activeFieldErrors?: ProductActionState['fieldErrors']
  isDeleting?: boolean
  onFieldChange: <K extends keyof ProductFormValues>(
    field: K,
    value: ProductFormValues[K]
  ) => void
  onDeleteProduct?: () => void
}

export function ProductSidebarCards({
  mode,
  categories,
  formData,
  activeFieldErrors,
  onFieldChange,
}: ProductSidebarCardsProps) {
  return (
    <div className="lg:col-span-1 space-y-4">
      {/* Publish & Pricing */}
      <div className="rounded-2xl border border-adm-border bg-adm-surface p-4 shadow-subtle space-y-3">
        <h2 className="text-sm font-semibold text-adm-fg">Publish &amp; Pricing</h2>

        <div className="space-y-1">
          <label
            htmlFor="product-active"
            className="admin-touch-control flex items-center justify-between gap-3 rounded-xl px-2 py-1 -mx-2 transition-colors hover:bg-adm-surface-2/70 cursor-pointer"
          >
            <div className="min-w-0">
              <span className="text-xs font-semibold text-adm-fg">Published</span>
              <span className="ml-2 text-[11px] text-adm-muted">
                {formData.active ? 'Visible on store' : 'Draft'}
              </span>
            </div>
            <span className="relative inline-flex items-center shrink-0">
              <input
                type="checkbox"
                role="switch"
                aria-checked={formData.active}
                id="product-active"
                name="active"
                checked={formData.active}
                onChange={(e) => onFieldChange('active', e.target.checked)}
                className="sr-only peer"
              />
              <span className="w-9 h-5 bg-adm-border border border-adm-input-border/60 rounded-full peer peer-focus-visible:outline-2 peer-focus-visible:outline-adm-accent peer-focus-visible:outline-offset-2 peer-checked:bg-adm-accent peer-checked:border-adm-accent transition-colors relative after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-3.5 after:w-3.5 after:rounded-full after:bg-adm-surface after:shadow-2xs after:transition-transform peer-checked:after:translate-x-4" />
            </span>
          </label>

          <label
            htmlFor="product-featured"
            className="admin-touch-control flex items-center justify-between gap-3 rounded-xl px-2 py-1 -mx-2 transition-colors hover:bg-adm-surface-2/70 cursor-pointer"
          >
            <div className="min-w-0">
              <span className="text-xs font-semibold text-adm-fg">Featured</span>
              <span className="ml-2 text-[11px] text-adm-muted">Homepage sections</span>
            </div>
            <span className="relative inline-flex items-center shrink-0">
              <input
                type="checkbox"
                role="switch"
                aria-checked={formData.featured}
                id="product-featured"
                name="featured"
                checked={formData.featured}
                onChange={(e) => onFieldChange('featured', e.target.checked)}
                className="sr-only peer"
              />
              <span className="w-9 h-5 bg-adm-border border border-adm-input-border/60 rounded-full peer peer-focus-visible:outline-2 peer-focus-visible:outline-adm-accent peer-focus-visible:outline-offset-2 peer-checked:bg-adm-accent peer-checked:border-adm-accent transition-colors relative after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:h-3.5 after:w-3.5 after:rounded-full after:bg-adm-surface after:shadow-2xs after:transition-transform peer-checked:after:translate-x-4" />
            </span>
          </label>
        </div>

        <div
          className={`pt-3 border-t border-adm-border ${
            mode === 'create' ? 'grid grid-cols-2 gap-2.5' : ''
          }`}
        >
          <div className="space-y-1">
            <label htmlFor="product-price" className="block text-xs font-medium text-adm-fg-2">
              Base Price (BDT) <span className="text-adm-danger">*</span>
            </label>
            <div className="relative rounded-xl border border-adm-input-border focus-within:outline-2 focus-within:outline-adm-accent focus-within:outline-offset-1 bg-adm-surface">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-adm-muted font-mono font-semibold text-xs select-none">
                Tk
              </span>
              <input
                id="product-price"
                name="base_price"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                max="1000000"
                required
                value={formData.base_price}
                onChange={(e) => onFieldChange('base_price', e.target.value)}
                aria-invalid={Boolean(activeFieldErrors?.base_price)}
                placeholder="450"
                className="admin-touch-control block w-full rounded-xl pl-8 pr-3 py-1.5 font-mono text-sm font-semibold text-adm-fg placeholder:text-adm-muted outline-none bg-transparent"
              />
            </div>
            {activeFieldErrors?.base_price && (
              <p className="text-xs text-adm-danger font-medium">
                {activeFieldErrors.base_price[0]}
              </p>
            )}
          </div>

          {mode === 'create' && (
            <div className="space-y-1">
              <label htmlFor="product-initial-stock" className="block text-xs font-medium text-adm-fg-2">
                Initial Stock
              </label>
              <input
                id="product-initial-stock"
                name="initial_stock_qty"
                type="number"
                inputMode="numeric"
                min="0"
                max="100000"
                step="1"
                value={formData.initial_stock_qty}
                onChange={(e) => onFieldChange('initial_stock_qty', e.target.value)}
                aria-invalid={Boolean(activeFieldErrors?.initial_stock_qty)}
                placeholder="0"
                className="admin-touch-control block w-full rounded-xl border border-adm-input-border bg-adm-surface px-3 py-1.5 font-mono text-sm font-semibold text-adm-fg placeholder:text-adm-muted focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-1 transition-colors"
              />
              {activeFieldErrors?.initial_stock_qty && (
                <p className="text-xs text-adm-danger font-medium">
                  {activeFieldErrors.initial_stock_qty[0]}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Categories */}
      <fieldset
        aria-labelledby="product-categories-legend"
        className="rounded-2xl border border-adm-border bg-adm-surface p-4 shadow-subtle space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <legend
            id="product-categories-legend"
            className="text-sm font-semibold text-adm-fg float-none"
          >
            Categories
          </legend>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-adm-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-adm-muted border border-adm-border tabular-nums">
              {formData.category_ids.length} selected
            </span>
            {formData.category_ids.length > 0 && (
              <button
                type="button"
                onClick={() => onFieldChange('category_ids', [])}
                className="text-xs font-medium text-adm-muted hover:text-adm-fg transition-colors cursor-pointer"
              >
                Clear all
              </button>
            )}
          </div>
        </div>

        <input type="hidden" name="category_ids_present" value="1" />

        {categories.length === 0 ? (
          <p className="text-xs text-adm-muted">No categories available yet.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto flex flex-wrap gap-1.5 pr-0.5">
            {categories.map((cat) => {
              const checked = formData.category_ids.includes(cat.id)
              const inputId = `product-category-${cat.id}`
              return (
                <label
                  key={cat.id}
                  htmlFor={inputId}
                  className={`admin-touch-control inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                    checked
                      ? 'border-adm-accent-border bg-adm-accent-tint/60 text-adm-fg'
                      : 'border-adm-border bg-adm-surface-2/40 text-adm-fg-2 hover:bg-adm-surface-2 hover:text-adm-fg'
                  }`}
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    name="category_ids"
                    value={cat.id}
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? Array.from(new Set([...formData.category_ids, cat.id]))
                        : formData.category_ids.filter((id) => id !== cat.id)
                      onFieldChange('category_ids', next)
                    }}
                    className="h-3.5 w-3.5 shrink-0 rounded border-adm-input-border accent-adm-accent cursor-pointer focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-2"
                  />
                  <span className="truncate max-w-[160px]">{cat.name}</span>
                </label>
              )
            })}
          </div>
        )}

        {(activeFieldErrors?.category_ids || activeFieldErrors?.category_id) && (
          <p className="text-xs text-adm-danger font-medium">
            {activeFieldErrors.category_ids?.[0] ?? activeFieldErrors.category_id?.[0]}
          </p>
        )}
      </fieldset>
    </div>
  )
}

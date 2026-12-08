'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { FolderTree, Search, X, AlertCircle } from 'lucide-react'
import type { Database } from '@/lib/supabase/database.types'
import type { BulkProductCategoryMode } from '@/lib/validations/product'
import type { ProductWithCategory } from './product-list'

type CategoryRow = Database['public']['Tables']['categories']['Row']

interface BulkCategoryDialogProps {
  isOpen: boolean
  categories: CategoryRow[]
  selectedCount: number
  selectedProductsPreview: ProductWithCategory[]
  isPending: boolean
  onClose: () => void
  onApply: (mode: BulkProductCategoryMode, categoryIds: string[]) => Promise<void>
}

const MODE_OPTIONS: Array<{
  value: BulkProductCategoryMode
  label: string
  hint: string
}> = [
  {
    value: 'add',
    label: 'Add',
    hint: 'Add selected categories while keeping each product’s existing categories.',
  },
  {
    value: 'replace',
    label: 'Replace',
    hint: 'Replace all existing categories on selected products with the chosen ones.',
  },
  {
    value: 'remove',
    label: 'Remove',
    hint: 'Remove selected categories without touching any other assigned categories.',
  },
]

function isOutsideDialog(e: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement) {
  const r = dialog.getBoundingClientRect()
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
}

/**
 * Modal dialog for bulk-updating categories across selected products.
 * Built on native `<dialog>` with `showModal()` for top-layer modality and focus trapping.
 */
export function BulkCategoryDialog({
  isOpen,
  categories,
  selectedCount,
  selectedProductsPreview,
  isPending,
  onClose,
  onApply,
}: BulkCategoryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const pressedOutsideRef = useRef(false)

  const [mode, setMode] = useState<BulkProductCategoryMode>('add')
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([])
  const [categorySearch, setCategorySearch] = useState('')
  const [wasOpen, setWasOpen] = useState(false)

  if (isOpen !== wasOpen) {
    setWasOpen(isOpen)
    if (isOpen) {
      setMode('add')
      setSelectedCategoryIds([])
      setCategorySearch('')
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (isOpen) {
      dialog.setAttribute('closedby', 'any')
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal()
      } else {
        dialog.setAttribute('open', '')
      }
    } else {
      if (typeof dialog.close === 'function') {
        if (dialog.open) {
          dialog.returnValue = ''
          dialog.close()
        }
      } else {
        dialog.removeAttribute('open')
      }
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const hasNativeDialog =
      typeof HTMLDialogElement !== 'undefined' &&
      typeof HTMLDialogElement.prototype.showModal === 'function'

    if (hasNativeDialog) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, isPending, onClose])

  const previewCategoryCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const product of selectedProductsPreview) {
      const assigned = product.productCategories?.length
        ? product.productCategories
        : product.categories
          ? [product.categories]
          : []
      const seen = new Set<string>()
      for (const cat of assigned) {
        if (!seen.has(cat.id)) {
          seen.add(cat.id)
          counts.set(cat.id, (counts.get(cat.id) ?? 0) + 1)
        }
      }
    }
    return counts
  }, [selectedProductsPreview])

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase()
    if (!q) return categories
    return categories.filter((cat) => cat.name.toLowerCase().includes(q))
  }, [categories, categorySearch])

  const toggleCategory = (id: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const activeModeMeta = MODE_OPTIONS.find((m) => m.value === mode) ?? MODE_OPTIONS[0]
  const canSubmit =
    !isPending &&
    (mode === 'replace' || selectedCategoryIds.length > 0) &&
    categories.length > 0

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    await onApply(mode, selectedCategoryIds)
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="bulk-category-dialog-title"
      aria-describedby="bulk-category-dialog-desc"
      className="admin-theme admin-dialog admin-dialog-wide"
      onCancel={(e) => {
        e.preventDefault()
        if (!isPending) onClose()
      }}
      onPointerDown={(e) => {
        const dialog = dialogRef.current
        if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return
        pressedOutsideRef.current = isOutsideDialog(e, dialog)
      }}
      onPointerUp={(e) => {
        const dialog = dialogRef.current
        if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return
        if (pressedOutsideRef.current && isOutsideDialog(e, dialog) && !isPending) {
          onClose()
        }
        pressedOutsideRef.current = false
      }}
    >
      {isOpen && (
        <form
          onSubmit={handleSubmit}
          className="relative w-full rounded-2xl border border-adm-border bg-adm-surface p-5 sm:p-6 text-adm-fg shadow-elevation-3"
        >
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            className="absolute right-3 top-3 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-adm-muted hover:bg-adm-surface-2 hover:text-adm-fg transition-colors disabled:opacity-50 cursor-pointer"
            aria-label="Close bulk category dialog"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex items-start gap-3.5 pr-10">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-adm-accent-border bg-adm-accent-tint text-adm-accent-text">
              <FolderTree className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="bulk-category-dialog-title"
                className="text-base font-bold text-adm-fg leading-snug tracking-tight"
              >
                Edit Categories
              </h2>
              <p
                id="bulk-category-dialog-desc"
                className="mt-1 text-xs sm:text-sm text-adm-muted"
              >
                Updating{' '}
                <span className="font-semibold text-adm-fg">
                  {selectedCount.toLocaleString()} selected product
                  {selectedCount === 1 ? '' : 's'}
                </span>
                .
              </p>
            </div>
          </div>

          {/* Mode Selector */}
          <div className="mt-5 space-y-2">
            <span className="block text-xs font-semibold text-adm-fg-2">
              Update Mode
            </span>
            <div
              role="radiogroup"
              aria-label="Category update mode"
              className="grid grid-cols-3 gap-1.5 rounded-xl border border-adm-border bg-adm-surface-2 p-1"
            >
              {MODE_OPTIONS.map((option) => {
                const selected = mode === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={isPending}
                    onClick={() => setMode(option.value)}
                    className={`min-h-[40px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-adm-surface text-adm-fg border border-adm-border shadow-subtle'
                        : 'text-adm-muted hover:text-adm-fg border border-transparent'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-adm-muted leading-relaxed">
              {activeModeMeta.hint}
            </p>
          </div>

          {/* Category Search + Selection */}
          <fieldset className="mt-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <legend className="text-xs font-semibold text-adm-fg-2 float-none">
                Categories
              </legend>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-adm-border bg-adm-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-adm-muted tabular-nums">
                  {selectedCategoryIds.length} chosen
                </span>
                {selectedCategoryIds.length > 0 && (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => setSelectedCategoryIds([])}
                    className="text-xs font-medium text-adm-muted hover:text-adm-fg transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {categories.length > 6 && (
              <div className="relative">
                <label htmlFor="bulk-category-search" className="sr-only">
                  Filter categories
                </label>
                <input
                  id="bulk-category-search"
                  type="search"
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                  placeholder="Filter categories…"
                  className="w-full min-h-[40px] rounded-xl border border-adm-input-border bg-adm-surface pl-9 pr-3 text-xs text-adm-fg placeholder:text-adm-muted focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-1"
                />
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-adm-muted"
                  aria-hidden="true"
                />
              </div>
            )}

            {categories.length === 0 ? (
              <p className="rounded-xl border border-dashed border-adm-border bg-adm-surface-2/40 px-3 py-4 text-center text-xs text-adm-muted">
                No categories found. Create categories first under Catalog &gt; Categories.
              </p>
            ) : filteredCategories.length === 0 ? (
              <p className="rounded-xl border border-dashed border-adm-border bg-adm-surface-2/40 px-3 py-4 text-center text-xs text-adm-muted">
                No categories match &ldquo;{categorySearch.trim()}&rdquo;.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-0.5">
                {filteredCategories.map((cat) => {
                  const checked = selectedCategoryIds.includes(cat.id)
                  const previewCount = previewCategoryCounts.get(cat.id) ?? 0
                  const inputId = `bulk-cat-${cat.id}`
                  return (
                    <label
                      key={cat.id}
                      htmlFor={inputId}
                      className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        checked
                          ? 'border-adm-accent-border bg-adm-accent-tint/60 text-adm-fg'
                          : 'border-adm-border bg-adm-surface-2/40 text-adm-fg-2 hover:bg-adm-surface-2 hover:text-adm-fg'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          id={inputId}
                          type="checkbox"
                          checked={checked}
                          disabled={isPending}
                          onChange={() => toggleCategory(cat.id)}
                          className="h-4 w-4 shrink-0 rounded border-adm-input-border accent-adm-accent cursor-pointer focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-2"
                        />
                        <span className="truncate">{cat.name}</span>
                      </span>
                      {selectedProductsPreview.length > 0 && previewCount > 0 && (
                        <span
                          title={`Currently assigned to ${previewCount} of ${selectedProductsPreview.length} selected products on this page`}
                          className="shrink-0 rounded-md bg-adm-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-adm-muted border border-adm-border tabular-nums"
                        >
                          {previewCount}/{selectedProductsPreview.length}
                        </span>
                      )}
                    </label>
                  )
                })}
              </div>
            )}
          </fieldset>

          {mode === 'replace' && selectedCategoryIds.length === 0 && categories.length > 0 && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-adm-warning-border bg-adm-warning-bg px-3 py-2.5 text-xs text-adm-warning">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                No categories chosen — applying Replace will clear all categories and mark the selected products as{' '}
                <strong className="font-semibold">Uncategorized</strong>.
              </span>
            </div>
          )}

          <div className="mt-6 flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-4 border-t border-adm-border">
            <button
              type="button"
              disabled={isPending}
              onClick={onClose}
              className="w-full sm:w-auto min-h-[44px] rounded-xl border border-adm-input-border/70 bg-adm-surface px-5 py-2 text-xs font-semibold text-adm-fg hover:bg-adm-surface-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full sm:w-auto min-h-[44px] rounded-xl bg-adm-accent px-5 py-2 text-xs font-semibold text-adm-accent-fg hover:bg-adm-accent-hover transition-colors shadow-elevation-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isPending
                ? 'Updating…'
                : mode === 'replace' && selectedCategoryIds.length === 0
                  ? `Clear categories (${selectedCount})`
                  : `Apply to ${selectedCount.toLocaleString()} product${selectedCount === 1 ? '' : 's'}`}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

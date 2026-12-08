'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { Banknote, X, AlertCircle, ArrowRight } from 'lucide-react'
import type { BulkProductPriceMode } from '@/lib/validations/product'
import {
  computeAdjustedPrice,
  MAX_PRODUCT_PRICE,
  MIN_PRODUCT_PRICE,
} from '@/lib/utils/bulk-price'
import type { ProductWithCategory } from './product-list'

interface BulkPriceDialogProps {
  isOpen: boolean
  selectedCount: number
  selectedProductsPreview: ProductWithCategory[]
  isPending: boolean
  onClose: () => void
  onApply: (payload: {
    mode: BulkProductPriceMode
    value: number
    roundToInteger: boolean
    updateAllVariants: boolean
  }) => Promise<void>
}

const MODE_OPTIONS: Array<{
  value: BulkProductPriceMode
  label: string
  hint: string
  placeholder: string
  unitLabel: string
}> = [
  {
    value: 'set',
    label: 'Set Price',
    hint: 'Set every selected product to an exact base price (BDT).',
    placeholder: 'e.g. 250',
    unitLabel: 'Tk',
  },
  {
    value: 'adjust_amount',
    label: 'Adjust ±Tk',
    hint: 'Add or subtract a fixed Tk amount (use negative like -20 to discount).',
    placeholder: 'e.g. 25 or -20',
    unitLabel: 'Tk',
  },
  {
    value: 'adjust_percent',
    label: 'Adjust ±%',
    hint: 'Increase or decrease prices by percentage (e.g. 10 for +10%, -15 for -15%).',
    placeholder: 'e.g. 10 or -15',
    unitLabel: '%',
  },
]

function isOutsideDialog(
  e: React.PointerEvent<HTMLDialogElement>,
  dialog: HTMLDialogElement
) {
  const r = dialog.getBoundingClientRect()
  return (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  )
}

/**
 * Modal dialog for bulk-updating product prices with a live Before -> After preview.
 * Built on native `<dialog>` with `showModal()`.
 */
export function BulkPriceDialog({
  isOpen,
  selectedCount,
  selectedProductsPreview,
  isPending,
  onClose,
  onApply,
}: BulkPriceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const pressedOutsideRef = useRef(false)

  const [mode, setMode] = useState<BulkProductPriceMode>('adjust_percent')
  const [rawValue, setRawValue] = useState('')
  const [roundToInteger, setRoundToInteger] = useState(true)
  const [updateAllVariants, setUpdateAllVariants] = useState(false)
  const [wasOpen, setWasOpen] = useState(false)

  if (isOpen !== wasOpen) {
    setWasOpen(isOpen)
    if (isOpen) {
      setMode('adjust_percent')
      setRawValue('')
      setRoundToInteger(true)
      setUpdateAllVariants(false)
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

  const parsedValue = rawValue.trim() === '' ? NaN : Number(rawValue)
  const hasValidNumber = Number.isFinite(parsedValue)
  const isModeValueValid =
    hasValidNumber &&
    (mode === 'set'
      ? parsedValue >= MIN_PRODUCT_PRICE && parsedValue <= MAX_PRODUCT_PRICE
      : mode === 'adjust_percent'
        ? parsedValue > -100 && parsedValue <= 1000
        : parsedValue >= -MAX_PRODUCT_PRICE && parsedValue <= MAX_PRODUCT_PRICE)

  const previewRows = useMemo(() => {
    if (!isModeValueValid) return []
    return selectedProductsPreview.slice(0, 5).map((p) => {
      const current = Number(p.base_price)
      const next = computeAdjustedPrice(current, mode, parsedValue, roundToInteger)
      const isOutOfBounds =
        !Number.isFinite(next) ||
        next < MIN_PRODUCT_PRICE ||
        next > MAX_PRODUCT_PRICE
      return {
        id: p.id,
        name: p.name,
        current,
        next,
        isOutOfBounds,
      }
    })
  }, [isModeValueValid, selectedProductsPreview, mode, parsedValue, roundToInteger])

  const hasOutOfBoundsPreview = previewRows.some((r) => r.isOutOfBounds)
  const activeModeMeta = MODE_OPTIONS.find((m) => m.value === mode) ?? MODE_OPTIONS[0]
  const canSubmit = !isPending && isModeValueValid && !hasOutOfBoundsPreview

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    await onApply({
      mode,
      value: parsedValue,
      roundToInteger,
      updateAllVariants,
    })
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="bulk-price-dialog-title"
      aria-describedby="bulk-price-dialog-desc"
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
            aria-label="Close bulk price dialog"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex items-start gap-3.5 pr-10">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-adm-accent-border bg-adm-accent-tint text-adm-accent-text">
              <Banknote className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="bulk-price-dialog-title"
                className="text-base font-bold text-adm-fg leading-snug tracking-tight"
              >
                Edit Prices
              </h2>
              <p
                id="bulk-price-dialog-desc"
                className="mt-1 text-xs sm:text-sm text-adm-muted"
              >
                Adjusting prices for{' '}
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
              Adjustment Mode
            </span>
            <div
              role="radiogroup"
              aria-label="Price adjustment mode"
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
                    className={`min-h-[40px] rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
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

          {/* Value Input */}
          <div className="mt-4 space-y-1.5">
            <label
              htmlFor="bulk-price-value"
              className="block text-xs font-semibold text-adm-fg-2"
            >
              {mode === 'set'
                ? 'New Base Price (BDT)'
                : mode === 'adjust_amount'
                  ? 'Amount Adjustment (BDT)'
                  : 'Percentage Adjustment (%)'}
            </label>
            <div className="relative rounded-xl border border-adm-input-border bg-adm-surface focus-within:outline-2 focus-within:outline-adm-accent focus-within:outline-offset-1">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 font-mono text-xs font-semibold text-adm-muted select-none">
                {activeModeMeta.unitLabel}
              </span>
              <input
                id="bulk-price-value"
                type="number"
                step="0.01"
                inputMode="decimal"
                disabled={isPending}
                value={rawValue}
                onChange={(e) => setRawValue(e.target.value)}
                placeholder={activeModeMeta.placeholder}
                className="min-h-[44px] w-full rounded-xl bg-transparent pl-10 pr-3.5 py-2 font-mono text-sm font-semibold text-adm-fg placeholder:text-adm-muted outline-none"
              />
            </div>
          </div>

          {/* Options */}
          <div className="mt-4 space-y-2">
            {mode !== 'set' && (
              <label className="flex min-h-[38px] items-center gap-2.5 text-xs text-adm-fg-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={roundToInteger}
                  disabled={isPending}
                  onChange={(e) => setRoundToInteger(e.target.checked)}
                  className="h-4 w-4 rounded border-adm-input-border accent-adm-accent cursor-pointer"
                />
                <span>Round adjusted prices to whole Tk</span>
              </label>
            )}

            <label className="flex min-h-[38px] items-center gap-2.5 text-xs text-adm-fg-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={updateAllVariants}
                disabled={isPending}
                onChange={(e) => setUpdateAllVariants(e.target.checked)}
                className="h-4 w-4 rounded border-adm-input-border accent-adm-accent cursor-pointer"
              />
              <span>
                Also update custom multi-variant prices (single/matching variants always sync)
              </span>
            </label>
          </div>

          {/* Live Preview */}
          {previewRows.length > 0 && (
            <div className="mt-4 rounded-xl border border-adm-border bg-adm-surface-2/50 p-3 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-adm-muted">
                Preview ({previewRows.length}
                {selectedCount > previewRows.length
                  ? ` of ${selectedCount.toLocaleString()}`
                  : ''}
                )
              </p>
              <ul className="space-y-1.5 text-xs">
                {previewRows.map((row) => (
                  <li
                    key={row.id}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="truncate font-medium text-adm-fg">
                      {row.name}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono tabular-nums">
                      <span className="text-adm-muted">
                        Tk {row.current.toLocaleString()}
                      </span>
                      <ArrowRight
                        className="h-3 w-3 text-adm-muted"
                        aria-hidden="true"
                      />
                      <span
                        className={
                          row.isOutOfBounds
                            ? 'font-semibold text-adm-danger'
                            : 'font-semibold text-adm-fg'
                        }
                      >
                        Tk {row.next.toLocaleString()}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {hasOutOfBoundsPreview && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-adm-danger-border bg-adm-danger-bg px-3 py-2.5 text-xs text-adm-danger">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                One or more resulting prices fall outside the allowed range (Tk 0 – Tk 1,000,000).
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
                : `Apply to ${selectedCount.toLocaleString()} product${selectedCount === 1 ? '' : 's'}`}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

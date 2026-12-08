'use client'

import { useEffect, useRef } from 'react'
import { CheckCircle2, Truck, PackageCheck, Navigation, XCircle, X } from 'lucide-react'

export type BulkOrderStatusTarget =
  | 'confirmed'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'

interface OrderBulkToolbarProps {
  totalVisible: number
  selectedCount: number
  allSelected: boolean
  someSelected: boolean
  isPending: boolean
  onToggleSelectAll: () => void
  onUpdateStatus: (status: BulkOrderStatusTarget) => void
  onClear: () => void
}

export function OrderBulkToolbar({
  totalVisible,
  selectedCount,
  allSelected,
  someSelected,
  isPending,
  onToggleSelectAll,
  onUpdateStatus,
  onClear,
}: OrderBulkToolbarProps) {
  const selectAllRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected
    }
  }, [someSelected])

  if (totalVisible === 0) {
    return null
  }

  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-adm-border bg-adm-surface-2/95 backdrop-blur-md px-4 sm:px-6 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex min-h-[44px] items-center gap-2.5 cursor-pointer text-xs font-semibold text-adm-fg select-none">
          <input
            ref={selectAllRef}
            type="checkbox"
            checked={allSelected}
            onChange={onToggleSelectAll}
            aria-label="Select all orders on this page"
            className="h-4 w-4 rounded border-adm-input-border accent-adm-accent cursor-pointer focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-2"
          />
          <span>Select all</span>
        </label>

        {selectedCount > 0 && (
          <span className="inline-flex items-center rounded-full border border-adm-border bg-adm-surface px-2.5 py-1 font-mono text-xs font-semibold text-adm-fg tabular-nums">
            {selectedCount} selected
          </span>
        )}
      </div>

      {selectedCount > 0 && (
        <div
          role="group"
          aria-label="Bulk order status actions"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            disabled={isPending}
            onClick={() => onUpdateStatus('confirmed')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-adm-info-border bg-adm-info-bg px-3 py-1.5 text-xs font-semibold text-adm-info transition-colors hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Confirm
          </button>

          <button
            type="button"
            disabled={isPending}
            onClick={() => onUpdateStatus('shipped')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface px-3 py-1.5 text-xs font-semibold text-adm-fg transition-colors hover:bg-adm-surface-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            Ship
          </button>

          <button
            type="button"
            disabled={isPending}
            onClick={() => onUpdateStatus('out_for_delivery')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface px-3 py-1.5 text-xs font-semibold text-adm-fg transition-colors hover:bg-adm-surface-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
            Out for Delivery
          </button>

          <button
            type="button"
            disabled={isPending}
            onClick={() => onUpdateStatus('delivered')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-adm-success-border bg-adm-success-bg px-3 py-1.5 text-xs font-semibold text-adm-success transition-colors hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Deliver
          </button>

          <button
            type="button"
            disabled={isPending}
            onClick={() => onUpdateStatus('cancelled')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-adm-danger-border bg-adm-danger-bg px-3 py-1.5 text-xs font-semibold text-adm-danger transition-colors hover:bg-adm-danger hover:text-adm-danger-fg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Cancel Orders
          </button>

          <button
            type="button"
            disabled={isPending}
            onClick={onClear}
            aria-label="Clear selected orders"
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-transparent px-3 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-surface hover:text-adm-fg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </button>
        </div>
      )}
    </div>
  )
}

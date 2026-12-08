'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import {
  Edit2,
  Copy,
  Check,
  Package,
  Banknote,
  CheckCircle2,
  FileEdit,
  FolderTree,
  Star,
  StarOff,
  Trash2,
  X,
} from 'lucide-react'
import { useToast } from '@/components/ui/toast'
import { useAdminConfirm } from '@/components/admin/admin-confirm-dialog'
import { BulkCategoryDialog } from '@/components/admin/bulk-category-dialog'
import { BulkPriceDialog } from '@/components/admin/bulk-price-dialog'
import {
  bulkDeleteProducts,
  bulkUpdateProductCategories,
  bulkUpdateProductFeatured,
  bulkUpdateProductPrices,
  bulkUpdateProductStatus,
} from '@/lib/actions/product-bulk'
import type {
  BulkProductCategoryMode,
  BulkProductPriceMode,
  BulkProductSelection,
} from '@/lib/validations/product'
import {
  SmartStatusToggle,
  FeaturedToggle,
  DeleteProductButton,
} from '@/components/admin/product-row-controls'
import type { Database } from '@/lib/supabase/database.types'

type ProductRow = Database['public']['Tables']['products']['Row']
type CategoryRow = Database['public']['Tables']['categories']['Row']

export type ProductWithCategory = ProductRow & {
  categories: CategoryRow | null
  productCategories?: CategoryRow[]
}

export interface ProductListProps {
  products: ProductWithCategory[]
  categories?: CategoryRow[]
  thumbnails?: Record<string, { url: string; alt_text: string | null }>
  totalCount?: number
  currentFilters?: {
    status?: string
    search?: string
    category?: string
  }
}

function normalizeStatusFilter(status?: string): 'all' | 'active' | 'draft' {
  if (status === 'active') return 'active'
  if (status === 'draft' || status === 'inactive') return 'draft'
  return 'all'
}

export function ProductList({
  products,
  categories = [],
  thumbnails = {},
  totalCount,
  currentFilters,
}: ProductListProps) {
  const router = useRouter()
  const { toast } = useToast()
  const confirm = useAdminConfirm()
  const selectAllRef = useRef<HTMLInputElement>(null)
  const lastInteractedIndexRef = useRef<number | null>(null)
  const shiftKeyRef = useRef(false)

  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [selectAllMatching, setSelectAllMatching] = useState(false)
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set())
  const [draftOverriddenIds, setDraftOverriddenIds] = useState<Set<string>>(() => new Set())
  const [featuredOverrides, setFeaturedOverrides] = useState<Map<string, boolean>>(() => new Map())
  const [isBulkPending, setIsBulkPending] = useState(false)
  const [isCategoryDialogOpen, setIsCategoryDialogOpen] = useState(false)
  const [isPriceDialogOpen, setIsPriceDialogOpen] = useState(false)

  const normalizedStatus = normalizeStatusFilter(currentFilters?.status)
  const trimmedSearch = currentFilters?.search?.trim() || ''
  const trimmedCategory = currentFilters?.category?.trim() || ''
  const filterKey = `${normalizedStatus}::${trimmedSearch}::${trimmedCategory}`
  const pageIdsSignature = products.map((p) => p.id).join(',')

  const [prevFilterKey, setPrevFilterKey] = useState(filterKey)
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey)
    setSelectedIds(new Set())
    setSelectAllMatching(false)
    setExcludedIds(new Set())
    setDraftOverriddenIds(new Set())
    setFeaturedOverrides(new Map())
  }

  const [prevPageIdsSignature, setPrevPageIdsSignature] = useState(pageIdsSignature)
  if (prevPageIdsSignature !== pageIdsSignature) {
    setPrevPageIdsSignature(pageIdsSignature)
    setDraftOverriddenIds(new Set())
    setFeaturedOverrides(new Map())
    if (!selectAllMatching) {
      const currentIdSet = new Set(products.map((p) => p.id))
      setSelectedIds((prev) => {
        const next = new Set<string>()
        for (const id of prev) {
          if (currentIdSet.has(id)) next.add(id)
        }
        return next
      })
    }
  }

  useEffect(() => {
    lastInteractedIndexRef.current = null
  }, [filterKey, pageIdsSignature])

  const effectiveTotalCount = Math.max(totalCount ?? products.length, products.length)
  const selectedOnPageCount = selectAllMatching
    ? products.reduce((acc, p) => acc + (excludedIds.has(p.id) ? 0 : 1), 0)
    : products.reduce((acc, p) => acc + (selectedIds.has(p.id) ? 1 : 0), 0)
  const allPageSelected =
    products.length > 0 && selectedOnPageCount === products.length
  const somePageSelected = selectedOnPageCount > 0 && !allPageSelected
  const selectedCount = selectAllMatching
    ? Math.max(0, effectiveTotalCount - excludedIds.size)
    : selectedIds.size
  const hasAnySelection = selectedCount > 0

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected
    }
  }, [somePageSelected])

  useEffect(() => {
    try {
      const msg = sessionStorage.getItem('admin_product_toast')
      if (msg) {
        sessionStorage.removeItem('admin_product_toast')
        toast(msg, 'success')
      }
    } catch {
      // Ignore
    }
  }, [toast])

  const handleCopy = (slug: string) => {
    navigator.clipboard.writeText(slug)
    setCopiedId(slug)
    setTimeout(() => setCopiedId(null), 1800)
  }

  const toggleSelectAllOnPage = () => {
    lastInteractedIndexRef.current = null
    if (allPageSelected || selectAllMatching) {
      setSelectedIds(new Set())
      setSelectAllMatching(false)
      setExcludedIds(new Set())
      return
    }
    setSelectedIds(new Set(products.map((p) => p.id)))
  }

  const toggleRowSelection = (id: string, rowIndex: number, isShiftClick: boolean) => {
    const anchorIndex = lastInteractedIndexRef.current
    if (
      isShiftClick &&
      anchorIndex !== null &&
      anchorIndex >= 0 &&
      anchorIndex < products.length
    ) {
      const start = Math.min(anchorIndex, rowIndex)
      const end = Math.max(anchorIndex, rowIndex)
      const rangeIds = products.slice(start, end + 1).map((p) => p.id)
      const currentChecked = selectAllMatching
        ? !excludedIds.has(id)
        : selectedIds.has(id)
      const targetChecked = !currentChecked

      if (selectAllMatching) {
        setExcludedIds((prev) => {
          const next = new Set(prev)
          for (const rangeId of rangeIds) {
            if (targetChecked) next.delete(rangeId)
            else next.add(rangeId)
          }
          return next
        })
      } else {
        setSelectedIds((prev) => {
          const next = new Set(prev)
          for (const rangeId of rangeIds) {
            if (targetChecked) next.add(rangeId)
            else next.delete(rangeId)
          }
          return next
        })
      }

      lastInteractedIndexRef.current = rowIndex
      return
    }

    lastInteractedIndexRef.current = rowIndex

    if (selectAllMatching) {
      setExcludedIds((prev) => {
        const next = new Set(prev)
        if (next.has(id)) {
          next.delete(id)
        } else {
          next.add(id)
        }
        return next
      })
      return
    }

    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const clearSelection = () => {
    lastInteractedIndexRef.current = null
    setSelectedIds(new Set())
    setSelectAllMatching(false)
    setExcludedIds(new Set())
  }

  const buildSelectionPayload = (idsOverride?: string[]): BulkProductSelection => {
    if (idsOverride) {
      return { scope: 'ids', productIds: idsOverride }
    }
    if (selectAllMatching) {
      return {
        scope: 'filter',
        status: normalizedStatus,
        search: trimmedSearch,
        category: trimmedCategory,
        excludedIds: Array.from(excludedIds),
      }
    }
    return { scope: 'ids', productIds: Array.from(selectedIds) }
  }

  const visibleSelectedProducts = selectAllMatching
    ? products.filter((p) => !excludedIds.has(p.id))
    : products.filter((p) => selectedIds.has(p.id))

  const isRowEffectiveActive = (product: ProductWithCategory) =>
    product.active && !draftOverriddenIds.has(product.id)

  const handleMovedActiveToDraft = async (
    selectionToDraft: BulkProductSelection,
    localDraftIds: string[]
  ): Promise<boolean> => {
    setIsBulkPending(true)
    const statusRes = await bulkUpdateProductStatus({
      active: false,
      selection: selectionToDraft,
    })
    setIsBulkPending(false)

    if (statusRes.error) {
      toast(statusRes.error, 'error')
      return false
    }

    const updatedCount = statusRes.updatedCount ?? localDraftIds.length

    if (localDraftIds.length > 0) {
      setDraftOverriddenIds((prev) => {
        const next = new Set(prev)
        for (const id of localDraftIds) next.add(id)
        return next
      })
    }

    if (normalizedStatus === 'active') {
      clearSelection()
      toast(
        `Moved ${updatedCount} product${updatedCount === 1 ? '' : 's'} to Draft. Switch to the Draft or All tab to delete.`,
        'info'
      )
    } else {
      toast(
        `Moved ${updatedCount} active product${updatedCount === 1 ? '' : 's'} to Draft. Click Delete again to delete.`,
        'success'
      )
    }

    router.refresh()
    return true
  }

  const handleBulkStatus = async (active: boolean) => {
    if (!hasAnySelection || isBulkPending) return

    setIsBulkPending(true)
    const res = await bulkUpdateProductStatus({
      active,
      selection: buildSelectionPayload(),
    })
    setIsBulkPending(false)

    if (res.error) {
      toast(res.error, 'error')
      return
    }

    const updatedCount = res.updatedCount ?? selectedCount
    const affectedPageIds = selectAllMatching
      ? products.filter((p) => !excludedIds.has(p.id)).map((p) => p.id)
      : Array.from(selectedIds)

    setDraftOverriddenIds((prev) => {
      const next = new Set(prev)
      for (const id of affectedPageIds) {
        if (active) {
          next.delete(id)
        } else {
          next.add(id)
        }
      }
      return next
    })

    const statusLeavesCurrentTab =
      (normalizedStatus === 'active' && !active) ||
      (normalizedStatus === 'draft' && active)

    if (statusLeavesCurrentTab) {
      clearSelection()
    }

    toast(
      `Updated ${updatedCount} product${updatedCount === 1 ? '' : 's'} to ${active ? 'Active' : 'Draft'}.`,
      'success'
    )
    router.refresh()
  }

  const handleBulkFeatured = async (featured: boolean) => {
    if (!hasAnySelection || isBulkPending) return

    setIsBulkPending(true)
    const res = await bulkUpdateProductFeatured({
      featured,
      selection: buildSelectionPayload(),
    })
    setIsBulkPending(false)

    if (res.error) {
      toast(res.error, 'error')
      return
    }

    const updatedCount = res.updatedCount ?? selectedCount
    const affectedPageIds = selectAllMatching
      ? products.filter((p) => !excludedIds.has(p.id)).map((p) => p.id)
      : Array.from(selectedIds)

    setFeaturedOverrides((prev) => {
      const next = new Map(prev)
      for (const id of affectedPageIds) {
        next.set(id, featured)
      }
      return next
    })

    toast(
      `${featured ? 'Featured' : 'Unfeatured'} ${updatedCount} product${updatedCount === 1 ? '' : 's'}.`,
      'success'
    )
    router.refresh()
  }

  const handleBulkCategories = async (
    mode: BulkProductCategoryMode,
    categoryIds: string[]
  ) => {
    if (!hasAnySelection || isBulkPending) return

    setIsBulkPending(true)
    const res = await bulkUpdateProductCategories({
      mode,
      categoryIds,
      selection: buildSelectionPayload(),
    })
    setIsBulkPending(false)

    if (res.error) {
      toast(res.error, 'error')
      return
    }

    setIsCategoryDialogOpen(false)
    const updatedCount = res.updatedCount ?? selectedCount
    const suffix = updatedCount === 1 ? '' : 's'

    if (mode === 'add') {
      toast(`Added categories to ${updatedCount} product${suffix}.`, 'success')
    } else if (mode === 'remove') {
      toast(`Removed categories from ${updatedCount} product${suffix}.`, 'success')
    } else if (categoryIds.length === 0) {
      toast(`Cleared categories on ${updatedCount} product${suffix}.`, 'success')
    } else {
      toast(`Updated categories for ${updatedCount} product${suffix}.`, 'success')
    }

    const activeCategoryRow = categories.find((c) => c.slug === trimmedCategory)
    const categoryLeavesCurrentFilter =
      (trimmedCategory === 'uncategorized' &&
        (mode === 'add' || (mode === 'replace' && categoryIds.length > 0))) ||
      (Boolean(activeCategoryRow) &&
        ((mode === 'replace' && !categoryIds.includes(activeCategoryRow!.id)) ||
          (mode === 'remove' && categoryIds.includes(activeCategoryRow!.id))))

    if (categoryLeavesCurrentFilter) {
      clearSelection()
    }

    router.refresh()
  }

  const handleBulkPrice = async (payload: {
    mode: BulkProductPriceMode
    value: number
    roundToInteger: boolean
    updateAllVariants: boolean
  }) => {
    if (!hasAnySelection || isBulkPending) return

    setIsBulkPending(true)
    const res = await bulkUpdateProductPrices({
      ...payload,
      selection: buildSelectionPayload(),
    })
    setIsBulkPending(false)

    if (res.error) {
      toast(res.error, 'error')
      return
    }

    setIsPriceDialogOpen(false)
    const updatedCount = res.updatedCount ?? selectedCount
    toast(
      `Updated prices for ${updatedCount} product${updatedCount === 1 ? '' : 's'}.`,
      'success'
    )
    router.refresh()
  }

  const handleBulkDelete = async () => {
    if (!hasAnySelection || isBulkPending) return

    const visibleSelected = visibleSelectedProducts
    const visibleActive = visibleSelected.filter(isRowEffectiveActive)

    if (visibleActive.length > 0) {
      const activeTitle = selectAllMatching
        ? 'Active products must be Draft before deleting'
        : visibleActive.length === 1
          ? `"${visibleActive[0].name}" is currently Active`
          : `${visibleActive.length} selected products are currently Active`

      const changeToDraft = await confirm({
        title: activeTitle,
        description:
          'Active products cannot be deleted directly. Change active product(s) to Draft first so they can be deleted, keeping your selection intact.',
        confirmText: 'Change to Draft',
        cancelText: 'Cancel',
        variant: 'warning',
      })

      if (!changeToDraft) return

      const selectionForDraft = selectAllMatching
        ? buildSelectionPayload()
        : buildSelectionPayload(visibleActive.map((p) => p.id))
      await handleMovedActiveToDraft(
        selectionForDraft,
        visibleActive.map((p) => p.id)
      )
      return
    }

    const confirmed = await confirm({
      title: `Delete ${selectedCount} draft product${selectedCount === 1 ? '' : 's'}?`,
      description:
        'Draft products that appear in existing customer orders will be safely kept as Draft. All other selected drafts will be permanently deleted.',
      confirmText: selectedCount === 1 ? 'Delete Product' : 'Delete Products',
      cancelText: 'Keep Products',
      variant: 'danger',
    })

    if (!confirmed) return

    setIsBulkPending(true)
    const res = await bulkDeleteProducts({
      selection: buildSelectionPayload(),
    })
    setIsBulkPending(false)

    if (res.requiresDraftFirst) {
      const remainingActiveCount = res.activeCount ?? res.activeProductIds?.length ?? 1
      const changeToDraft = await confirm({
        title: `${remainingActiveCount} selected product${remainingActiveCount === 1 ? ' is' : 's are'} still Active`,
        description:
          'Active products cannot be deleted directly. Change remaining active product(s) to Draft first, keeping your selection intact.',
        confirmText: 'Change to Draft',
        cancelText: 'Cancel',
        variant: 'warning',
      })

      if (!changeToDraft) return

      const activeIds = res.activeProductIds ?? []
      const selectionForDraft =
        activeIds.length > 0
          ? buildSelectionPayload(activeIds)
          : buildSelectionPayload()
      await handleMovedActiveToDraft(selectionForDraft, activeIds)
      return
    }

    if (res.error) {
      toast(res.error, 'error')
      return
    }

    const deletedCount = res.deletedCount ?? 0
    const skippedCount = res.skippedOrderedCount ?? 0

    if (deletedCount > 0 && skippedCount > 0) {
      toast(
        `Deleted ${deletedCount} product${deletedCount === 1 ? '' : 's'}. ${skippedCount} kept as Draft because they appear in existing orders.`,
        'info'
      )
    } else if (skippedCount > 0) {
      toast(
        `No products deleted: ${skippedCount} selected product${skippedCount === 1 ? ' appears' : 's appear'} in existing orders (kept as Draft).`,
        'info'
      )
    } else {
      toast(
        `Deleted ${deletedCount} product${deletedCount === 1 ? '' : 's'}.`,
        'success'
      )
    }

    clearSelection()
    router.refresh()
  }

  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-adm-border bg-adm-surface py-14 px-4 text-center shadow-subtle">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-adm-surface-2 border border-adm-border text-adm-muted">
          <Package className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-semibold text-adm-fg">No products found</p>
        <Link
          href="/admin/products/new"
          className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-adm-accent px-5 py-2 text-xs font-semibold text-adm-accent-fg transition-colors hover:bg-adm-accent-hover"
        >
          Add Product
        </Link>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-2xl border border-adm-border bg-adm-surface shadow-subtle">
      {/* Selection & Bulk Action Toolbar (pinned above the scrolling products list) */}
      <div className="sticky top-0 z-20 shrink-0 flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-adm-border bg-adm-surface-2/95 backdrop-blur-md px-4 sm:px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="inline-flex items-center gap-2.5 min-h-[44px] cursor-pointer text-xs font-semibold text-adm-fg select-none">
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allPageSelected || selectAllMatching}
              onChange={toggleSelectAllOnPage}
              aria-label="Select all products on this page"
              className="h-4 w-4 rounded border-adm-input-border accent-adm-accent cursor-pointer focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-2"
            />
            <span>Select all</span>
          </label>

          {hasAnySelection && (
            <span className="inline-flex items-center rounded-full bg-adm-surface px-2.5 py-1 font-mono text-xs font-semibold text-adm-fg border border-adm-border tabular-nums">
              {selectAllMatching
                ? `${selectedCount.toLocaleString()} matching selected`
                : `${selectedIds.size} selected`}
            </span>
          )}

          {allPageSelected &&
            effectiveTotalCount > products.length &&
            !selectAllMatching && (
              <button
                type="button"
                onClick={() => {
                  setSelectAllMatching(true)
                  setExcludedIds(new Set())
                }}
                className="min-h-[44px] inline-flex items-center text-xs font-semibold text-adm-accent-text hover:underline cursor-pointer"
              >
                Select all {effectiveTotalCount.toLocaleString()} matching products
              </button>
            )}

          {selectAllMatching && (
            <button
              type="button"
              onClick={() => {
                setSelectAllMatching(false)
                setExcludedIds(new Set())
                setSelectedIds(new Set(products.map((p) => p.id)))
              }}
              className="min-h-[44px] inline-flex items-center text-xs font-medium text-adm-muted hover:text-adm-fg cursor-pointer"
            >
              Select only this page ({products.length})
            </button>
          )}
        </div>

        {hasAnySelection && (
          <div
            role="group"
            aria-label="Bulk product actions"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => setIsCategoryDialogOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-adm-accent-border bg-adm-accent-tint/60 px-3.5 py-2 text-xs font-semibold text-adm-accent-text transition-colors hover:bg-adm-accent-tint disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <FolderTree className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Categories
            </button>

            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => setIsPriceDialogOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface px-3.5 py-2 text-xs font-semibold text-adm-fg transition-colors hover:bg-adm-surface-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Price
            </button>

            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => handleBulkStatus(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-adm-success-border bg-adm-success-bg px-3.5 py-2 text-xs font-semibold text-adm-success transition-colors hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Set Active
            </button>

            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => handleBulkStatus(false)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface px-3.5 py-2 text-xs font-semibold text-adm-fg transition-colors hover:bg-adm-surface-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <FileEdit className="h-3.5 w-3.5" aria-hidden="true" />
              Set Draft
            </button>

            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => handleBulkFeatured(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-adm-warning-border bg-adm-warning-bg px-3.5 py-2 text-xs font-semibold text-adm-warning transition-colors hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Star className="h-3.5 w-3.5" aria-hidden="true" />
              Feature
            </button>

            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => handleBulkFeatured(false)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface px-3.5 py-2 text-xs font-semibold text-adm-fg transition-colors hover:bg-adm-surface-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <StarOff className="h-3.5 w-3.5" aria-hidden="true" />
              Unfeature
            </button>

            <button
              type="button"
              disabled={isBulkPending}
              onClick={handleBulkDelete}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-adm-danger-border bg-adm-danger-bg px-3.5 py-2 text-xs font-semibold text-adm-danger transition-colors hover:bg-adm-danger hover:text-adm-danger-fg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Delete
            </button>

            <button
              type="button"
              disabled={isBulkPending}
              onClick={clearSelection}
              aria-label="Clear selection"
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-transparent px-3 py-2 text-xs font-medium text-adm-muted hover:text-adm-fg hover:bg-adm-surface transition-colors disabled:opacity-50 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </button>
          </div>
        )}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="products-table-caption"
        className="admin-table-region admin-products-table-region min-h-0 flex-1 rounded-b-2xl"
      >
        <table className="admin-responsive-table w-full text-sm text-adm-fg-2">
          <caption id="products-table-caption" className="sr-only">
            Store catalog products
          </caption>
          <thead className="sticky top-0 z-10 bg-adm-surface-2">
            <tr className="border-b border-adm-border text-left text-xs font-medium text-adm-muted">
              <th scope="col" className="w-12 pl-4 sm:pl-6 pr-2 py-3">
                <span className="sr-only">Select</span>
              </th>
              <th scope="col" className="px-4 sm:px-6 py-3">
                Product
              </th>
              <th scope="col" className="px-6 py-3">
                Categories
              </th>
              <th scope="col" className="px-6 py-3 text-right">
                Price
              </th>
              <th scope="col" className="px-6 py-3 text-center">
                Status
              </th>
              <th scope="col" className="px-6 py-3 text-center">
                Featured
              </th>
              <th scope="col" className="px-6 py-3 text-right">
                Actions
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-adm-border bg-adm-surface">
            {products.map((product, rowIndex) => {
              const rowChecked = selectAllMatching
                ? !excludedIds.has(product.id)
                : selectedIds.has(product.id)
              const effectivelyActive = isRowEffectiveActive(product)
              const effectivelyFeatured =
                featuredOverrides.get(product.id) ?? product.featured
              const thumbnail = thumbnails[product.id]
              const assignedCategories =
                product.productCategories?.length
                  ? product.productCategories
                  : product.categories
                    ? [product.categories]
                    : []

              return (
                <tr
                  key={product.id}
                  className={`transition-colors ${
                    rowChecked
                      ? 'bg-adm-accent-tint/25 hover:bg-adm-accent-tint/40'
                      : 'hover:bg-adm-surface-2/60'
                  }`}
                >
                  <td data-label="Select" className="pl-4 sm:pl-6 pr-2 py-3.5 align-middle">
                    <label className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center sm:justify-start cursor-pointer -my-2">
                      <input
                        type="checkbox"
                        checked={rowChecked}
                        onClick={(e) => {
                          shiftKeyRef.current = e.shiftKey
                        }}
                        onChange={() => {
                          const isShift = shiftKeyRef.current
                          shiftKeyRef.current = false
                          toggleRowSelection(product.id, rowIndex, isShift)
                        }}
                        aria-label={`Select ${product.name}`}
                        className="h-4 w-4 rounded border-adm-input-border accent-adm-accent cursor-pointer focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-2"
                      />
                    </label>
                  </td>

                  <th scope="row" className="px-4 sm:px-6 py-3.5 font-medium text-adm-fg text-left">
                    <div className="flex items-center gap-3.5">
                      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-adm-surface-2 border border-adm-border text-adm-muted">
                        {thumbnail ? (
                          <Image
                            src={thumbnail.url}
                            alt={thumbnail.alt_text || product.name}
                            fill
                            sizes="36px"
                            unoptimized
                            className="object-cover"
                          />
                        ) : (
                          <Package className="h-4 w-4" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-adm-fg text-sm">
                          {product.name}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono text-xs text-adm-muted truncate max-w-[170px]">
                            /{product.slug}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(product.slug)}
                            aria-label={`Copy slug ${product.slug}`}
                            title="Copy product slug"
                            className="p-1 -m-1 text-adm-muted hover:text-adm-fg transition-colors cursor-pointer"
                          >
                            {copiedId === product.slug ? (
                              <Check className="h-3 w-3 text-adm-success" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3 w-3" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </th>

                  <td data-label="Categories" className="px-6 py-3.5">
                    {assignedCategories.length > 0 ? (
                      <div className="flex flex-wrap justify-end sm:justify-start gap-1.5">
                        {assignedCategories.map((cat) => (
                          <span
                            key={cat.id}
                            className="inline-flex items-center rounded-lg bg-adm-surface-2 px-2.5 py-1 text-xs font-medium text-adm-fg border border-adm-border"
                          >
                            {cat.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-adm-muted text-xs">Uncategorized</span>
                    )}
                  </td>

                  <td
                    data-label="Price"
                    className="px-6 py-3.5 text-right font-mono font-semibold text-adm-fg whitespace-nowrap tabular-nums"
                  >
                    Tk{' '}
                    {product.base_price.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </td>

                  <td data-label="Status" className="px-6 py-3.5 text-center">
                    <div className="flex items-center justify-center">
                      <SmartStatusToggle
                        id={product.id}
                        name={product.name}
                        active={effectivelyActive}
                        onActiveChange={(nextActive) => {
                          setDraftOverriddenIds((prev) => {
                            const next = new Set(prev)
                            if (nextActive) {
                              next.delete(product.id)
                            } else {
                              next.add(product.id)
                            }
                            return next
                          })
                        }}
                      />
                    </div>
                  </td>

                  <td data-label="Featured" className="px-6 py-3.5 text-center">
                    <div className="flex items-center justify-center">
                      <FeaturedToggle
                        id={product.id}
                        name={product.name}
                        featured={effectivelyFeatured}
                      />
                    </div>
                  </td>

                  <td data-label="Actions" className="px-6 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <Link
                        id={`edit-product-${product.id}`}
                        href={`/admin/products/${product.id}`}
                        aria-label={`Edit ${product.name}`}
                        title="Edit product"
                        className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-adm-muted hover:text-adm-accent-text hover:bg-adm-accent-tint transition-colors border border-transparent hover:border-adm-accent-border"
                      >
                        <Edit2 className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      <DeleteProductButton
                        id={product.id}
                        name={product.name}
                        active={effectivelyActive}
                        onMovedToDraft={() => {
                          setDraftOverriddenIds((prev) => {
                            const next = new Set(prev)
                            next.add(product.id)
                            return next
                          })
                        }}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <BulkCategoryDialog
        isOpen={isCategoryDialogOpen}
        categories={categories}
        selectedCount={selectedCount}
        selectedProductsPreview={visibleSelectedProducts}
        isPending={isBulkPending}
        onClose={() => setIsCategoryDialogOpen(false)}
        onApply={handleBulkCategories}
      />

      <BulkPriceDialog
        isOpen={isPriceDialogOpen}
        selectedCount={selectedCount}
        selectedProductsPreview={visibleSelectedProducts}
        isPending={isBulkPending}
        onClose={() => setIsPriceDialogOpen(false)}
        onApply={handleBulkPrice}
      />
    </div>
  )
}

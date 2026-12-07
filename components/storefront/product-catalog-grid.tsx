'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import type { ProductWithDetails } from '@/lib/queries/products'
import { ProductCard } from '@/components/storefront/product-card'
import {
  STOREFRONT_AUTO_LOAD_BATCHES,
  STOREFRONT_PRODUCTS_PAGE_SIZE,
  type StorefrontSortValue,
} from '@/lib/constants/catalog'

interface ProductCatalogGridProps {
  initialProducts: ProductWithDetails[]
  totalCount: number
  lowStockThreshold: number
  categorySlug?: string
  searchQuery?: string
  sort: StorefrontSortValue
  pageSize?: number
  maxAutoLoads?: number
}

interface CatalogBatchResponse {
  products: ProductWithDetails[]
  totalCount: number
  page: number
  limit: number
  hasMore: boolean
  lowStockThreshold?: number
}

interface CatalogSnapshot {
  extraProducts: ProductWithDetails[]
  currentPage: number
  autoLoadsUsed: number
  totalCount: number
  scrollY: number
  savedAt: number
}

const SNAPSHOT_TTL_MS = 15 * 60 * 1000
const SNAPSHOT_PREFIX = 'bashtoli_shop_snapshot:'

let lastPopStateTimestamp = 0
let popStateListenerAttached = false

function ensurePopStateListener() {
  if (typeof window === 'undefined' || popStateListenerAttached) return
  popStateListenerAttached = true
  window.addEventListener('popstate', () => {
    lastPopStateTimestamp = Date.now()
  })
}

function isBackForwardNavigation(): boolean {
  if (typeof window === 'undefined') return false
  if (Date.now() - lastPopStateTimestamp < 3000) return true
  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    const entries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    if (entries[0]?.type === 'back_forward') return true
  }
  return false
}

export function mergeUniqueProducts(
  existing: ProductWithDetails[],
  incoming: ProductWithDetails[]
): ProductWithDetails[] {
  if (incoming.length === 0) return existing
  const seenIds = new Set(existing.map((item) => item.id))
  const uniqueIncoming = incoming.filter((item) => {
    if (seenIds.has(item.id)) return false
    seenIds.add(item.id)
    return true
  })
  return uniqueIncoming.length > 0 ? [...existing, ...uniqueIncoming] : existing
}

function buildCatalogApiUrl(params: {
  categorySlug?: string
  searchQuery?: string
  sort: StorefrontSortValue
  page: number
  limit: number
}): string {
  const qs = new URLSearchParams()
  if (params.categorySlug) qs.set('category', params.categorySlug)
  if (params.searchQuery) qs.set('q', params.searchQuery)
  qs.set('sort', params.sort)
  qs.set('page', String(params.page))
  qs.set('limit', String(params.limit))
  return `/api/products?${qs.toString()}`
}

function readSnapshot(storageKey: string): CatalogSnapshot | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CatalogSnapshot
    if (!parsed || typeof parsed.savedAt !== 'number') return null
    if (Date.now() - parsed.savedAt > SNAPSHOT_TTL_MS) {
      window.sessionStorage.removeItem(storageKey)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function writeSnapshot(storageKey: string, snapshot: CatalogSnapshot): void {
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(snapshot))
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function clearSnapshot(storageKey: string): void {
  try {
    window.sessionStorage.removeItem(storageKey)
  } catch {
    // Ignore storage errors
  }
}

export function ProductCatalogGrid({
  initialProducts,
  totalCount,
  lowStockThreshold,
  categorySlug,
  searchQuery,
  sort,
  pageSize = STOREFRONT_PRODUCTS_PAGE_SIZE,
  maxAutoLoads = STOREFRONT_AUTO_LOAD_BATCHES,
}: ProductCatalogGridProps) {
  const [products, setProducts] = useState<ProductWithDetails[]>(initialProducts)
  const [liveTotalCount, setLiveTotalCount] = useState<number>(totalCount)
  const [liveLowStockThreshold, setLiveLowStockThreshold] = useState<number>(lowStockThreshold)
  const [currentPage, setCurrentPage] = useState<number>(1)
  const [autoLoadsUsed, setAutoLoadsUsed] = useState<number>(0)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState<string>('')

  const productsRef = useRef<ProductWithDetails[]>(initialProducts)
  const inFlightRef = useRef(false)
  const abortControllerRef = useRef<AbortController | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const loadMoreBtnRef = useRef<HTMLButtonElement | null>(null)
  const endMarkerRef = useRef<HTMLParagraphElement | null>(null)

  const filterKey = useMemo(
    () => JSON.stringify([categorySlug ?? '', searchQuery ?? '', sort]),
    [categorySlug, searchQuery, sort]
  )
  const storageKey = `${SNAPSHOT_PREFIX}${filterKey}`

  const hasMore = products.length < liveTotalCount
  const remainingCount = Math.max(0, liveTotalCount - products.length)
  const nextBatchCount = Math.min(pageSize, remainingCount)
  const isAutoLoadActive = hasMore && autoLoadsUsed < maxAutoLoads && !error
  const progressPercent =
    liveTotalCount > 0 ? Math.min(100, Math.round((products.length / liveTotalCount) * 100)) : 100

  useEffect(() => {
    ensurePopStateListener()
  }, [])

  // Restore extra loaded pages + scroll on Back navigation, or clear stale snapshot on fresh visit
  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false

    if (!isBackForwardNavigation()) {
      clearSnapshot(storageKey)
      return () => {
        cancelled = true
        controller.abort()
      }
    }

    const snapshot = readSnapshot(storageKey)
    if (!snapshot) {
      return () => {
        cancelled = true
        controller.abort()
      }
    }

    const restoredExtra = Array.isArray(snapshot.extraProducts) ? snapshot.extraProducts : []
    const hasExtra = restoredExtra.length > 0 && snapshot.currentPage > 1

    if (hasExtra) {
      const mergedRestored = mergeUniqueProducts(productsRef.current, restoredExtra)
      productsRef.current = mergedRestored
      setProducts(mergedRestored)
      setCurrentPage(snapshot.currentPage)
      setAutoLoadsUsed(snapshot.autoLoadsUsed)
      setLiveTotalCount((prev) => Math.max(prev, snapshot.totalCount))
    }

    if (snapshot.scrollY > 0) {
      requestAnimationFrame(() => {
        if (!cancelled && (hasExtra || window.scrollY < 10)) {
          window.scrollTo({ top: snapshot.scrollY, behavior: 'auto' })
        }
      })
    }

    // Silently refresh restored batches so stock/prices reflect any admin changes
    if (hasExtra) {
      const pagesToRefresh = Array.from({ length: snapshot.currentPage - 1 }, (_, idx) => idx + 2)
      Promise.all(
        pagesToRefresh.map(async (pageNum) => {
          const res = await fetch(
            buildCatalogApiUrl({
              categorySlug,
              searchQuery,
              sort,
              page: pageNum,
              limit: pageSize,
            }),
            { signal: controller.signal, headers: { Accept: 'application/json' } }
          )
          if (!res.ok) return null
          return (await res.json()) as CatalogBatchResponse
        })
      )
        .then((results) => {
          if (cancelled) return
          let refreshed = [...initialProducts]
          let latestTotal = totalCount
          let latestThreshold = lowStockThreshold
          for (const batch of results) {
            if (!batch) continue
            refreshed = mergeUniqueProducts(refreshed, batch.products)
            latestTotal = Math.max(refreshed.length, batch.totalCount)
            if (typeof batch.lowStockThreshold === 'number') {
              latestThreshold = batch.lowStockThreshold
            }
          }
          productsRef.current = refreshed
          setProducts(refreshed)
          setLiveTotalCount(latestTotal)
          setLiveLowStockThreshold(latestThreshold)
        })
        .catch(() => {
          // Ignore background refresh aborts or transient errors
        })
    }

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [
    storageKey,
    categorySlug,
    searchQuery,
    sort,
    pageSize,
    initialProducts,
    totalCount,
    lowStockThreshold,
  ])

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  const loadNextBatch = useCallback(
    async (trigger: 'auto' | 'manual') => {
      if (inFlightRef.current || !hasMore) return

      inFlightRef.current = true
      setIsLoading(true)
      setError(null)

      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      const nextPage = currentPage + 1
      const wasButtonFocused =
        trigger === 'manual' &&
        typeof document !== 'undefined' &&
        document.activeElement === loadMoreBtnRef.current

      try {
        const res = await fetch(
          buildCatalogApiUrl({
            categorySlug,
            searchQuery,
            sort,
            page: nextPage,
            limit: pageSize,
          }),
          {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          }
        )

        if (!res.ok) {
          if (res.status === 429) {
            setError('Too many requests right now. Please wait a moment and try again.')
          } else {
            setError('Unable to load more pieces right now. Please try again.')
          }
          return
        }

        const data = (await res.json()) as CatalogBatchResponse
        const incoming = Array.isArray(data.products) ? data.products : []

        const mergedProducts = mergeUniqueProducts(productsRef.current, incoming)
        productsRef.current = mergedProducts
        setProducts(mergedProducts)

        const mergedCount = mergedProducts.length
        const nextTotal =
          incoming.length === 0
            ? mergedCount
            : typeof data.totalCount === 'number'
              ? Math.max(mergedCount, data.totalCount)
              : liveTotalCount
        const nextAutoLoadsUsed =
          trigger === 'auto' ? autoLoadsUsed + 1 : Math.max(autoLoadsUsed, maxAutoLoads)
        const nextHasMore = mergedCount < nextTotal

        setCurrentPage(nextPage)
        setLiveTotalCount(nextTotal)
        setAutoLoadsUsed(nextAutoLoadsUsed)
        if (typeof data.lowStockThreshold === 'number') {
          setLiveLowStockThreshold(data.lowStockThreshold)
        }

        setAnnouncement(`Showing ${mergedCount} of ${nextTotal} pieces.`)

        writeSnapshot(storageKey, {
          extraProducts: mergedProducts.slice(initialProducts.length),
          currentPage: nextPage,
          autoLoadsUsed: nextAutoLoadsUsed,
          totalCount: nextTotal,
          scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
          savedAt: Date.now(),
        })

        if (wasButtonFocused && !nextHasMore) {
          requestAnimationFrame(() => {
            endMarkerRef.current?.focus({ preventScroll: true })
          })
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return
        setError('Unable to load more pieces right now. Check your connection and try again.')
      } finally {
        inFlightRef.current = false
        setIsLoading(false)
      }
    },
    [
      hasMore,
      currentPage,
      categorySlug,
      searchQuery,
      sort,
      pageSize,
      liveTotalCount,
      autoLoadsUsed,
      maxAutoLoads,
      storageKey,
      initialProducts.length,
    ]
  )

  // Auto-load next batch while below the automatic scroll threshold
  useEffect(() => {
    if (!isAutoLoadActive || isLoading) return
    const target = sentinelRef.current
    if (!target || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadNextBatch('auto')
        }
      },
      {
        root: null,
        rootMargin: '400px 0px',
        threshold: 0,
      }
    )

    observer.observe(target)
    return () => observer.disconnect()
  }, [isAutoLoadActive, isLoading, loadNextBatch])

  // Record exact scroll position when navigating to a product detail page
  const handleGridClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement | null)?.closest('a[href^="/products/"]')
    if (!anchor) return
    writeSnapshot(storageKey, {
      extraProducts: productsRef.current.slice(initialProducts.length),
      currentPage,
      autoLoadsUsed,
      totalCount: liveTotalCount,
      scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      savedAt: Date.now(),
    })
  }

  return (
    <div onClickCapture={handleGridClickCapture}>
      {/* Results status bar */}
      <div className="flex items-center justify-between mb-3.5 sm:mb-6 pb-2 sm:pb-3 border-b border-forest-900/10">
        <p className="text-[11px] sm:text-xs font-sans text-forest-700">
          Showing <span className="font-semibold text-forest-950">{products.length}</span> of{' '}
          <span className="font-semibold text-forest-950">{liveTotalCount}</span> pieces
          {searchQuery && (
            <>
              {' '}
              for &ldquo;<span className="font-semibold text-forest-950">{searchQuery}</span>&rdquo;
            </>
          )}
        </p>

        {(categorySlug || searchQuery) && (
          <Link
            href="/products"
            className="text-[11px] sm:text-xs font-sans font-medium text-forest-600 hover:text-gold-700 transition-colors"
          >
            Reset filters &rarr;
          </Link>
        )}
      </div>

      {/* Screen reader batch completion announcer */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>

      {/* Gallery Grid (2-col mobile, 3-col tablet, 4-col laptop, 5-col desktop) */}
      <ul
        role="list"
        className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-5 list-none m-0 p-0"
      >
        {products.map((product, idx) => (
          <li key={product.id} className="flex min-w-0 [&>*]:w-full">
            <ProductCard
              product={product}
              lowStockThreshold={liveLowStockThreshold}
              priority={idx < 2}
              loading={idx < 2 ? 'eager' : 'lazy'}
            />
          </li>
        ))}
      </ul>

      {/* Hybrid Auto-Scroll Sentinel & Tactile Load More Control */}
      {hasMore ? (
        <div
          ref={sentinelRef}
          className="mt-10 sm:mt-14 flex flex-col items-center justify-center gap-3.5 text-center"
        >
          <div className="flex flex-col items-center gap-2 w-full max-w-xs">
            <p className="text-xs font-sans text-forest-700 tabular-nums">
              Showing <span className="font-semibold text-forest-950">{products.length}</span> of{' '}
              <span className="font-semibold text-forest-950">{liveTotalCount}</span> pieces
            </p>
            <div
              className="h-1 w-full overflow-hidden rounded-full bg-forest-900/10"
              role="progressbar"
              aria-label="Catalog items loaded"
              aria-valuemin={0}
              aria-valuemax={liveTotalCount}
              aria-valuenow={products.length}
            >
              <div
                className="h-full rounded-full bg-gold-600 transition-[width] duration-normal ease-out motion-reduce:transition-none"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {error ? (
            <div role="alert" className="flex flex-col items-center gap-2.5">
              <p className="text-xs font-sans font-medium text-terracotta-700">{error}</p>
              <button
                ref={loadMoreBtnRef}
                type="button"
                onClick={() => void loadNextBatch('manual')}
                className="btn-secondary inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 py-2.5 text-xs font-sans font-semibold"
              >
                Try again
              </button>
            </div>
          ) : (
            <button
              ref={loadMoreBtnRef}
              type="button"
              onClick={() => {
                if (!isLoading) void loadNextBatch('manual')
              }}
              aria-disabled={isLoading ? 'true' : undefined}
              aria-busy={isLoading ? 'true' : undefined}
              className={`btn-secondary inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 py-2.5 text-xs font-sans font-semibold tracking-wide transition-colors ${
                isLoading ? 'opacity-75 cursor-wait' : ''
              }`}
            >
              {isLoading ? (
                <>
                  <svg
                    className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none text-forest-700"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="3"
                    />
                    <path
                      className="opacity-85"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
                    />
                  </svg>
                  <span>Loading more pieces…</span>
                </>
              ) : (
                <span>
                  Show {nextBatchCount} more ({remainingCount} remaining)
                </span>
              )}
            </button>
          )}
        </div>
      ) : (
        liveTotalCount > pageSize && (
          <div className="mt-10 sm:mt-14 flex items-center justify-center gap-3 text-center">
            <span className="h-px w-8 bg-forest-900/15" aria-hidden="true" />
            <p
              ref={endMarkerRef}
              tabIndex={-1}
              className="text-xs font-sans text-forest-600 focus:outline-none"
            >
              You&apos;ve viewed all {liveTotalCount} pieces
            </p>
            <span className="h-px w-8 bg-forest-900/15" aria-hidden="true" />
          </div>
        )
      )}
    </div>
  )
}

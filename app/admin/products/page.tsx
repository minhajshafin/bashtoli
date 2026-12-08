import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Plus, Search, X, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  fetchAdminCategories,
  fetchAdminProducts,
  fetchAdminProductThumbnails,
  ADMIN_PRODUCTS_PAGE_SIZE,
  type AdminProductListItem,
  type AdminProductThumbnail,
} from '@/lib/queries/admin-products'
import { ProductList } from '@/components/admin/product-list'
import { AdminProductCategoryFilter } from '@/components/admin/admin-product-category-filter'
import type { Database } from '@/lib/supabase/database.types'

type CategoryRow = Database['public']['Tables']['categories']['Row']

export const metadata: Metadata = {
  title: 'Products',
  description: 'Manage store catalog, prices, and status.',
}

export const instant = false

interface PageProps {
  searchParams: Promise<{
    status?: string
    search?: string
    category?: string
    page?: string
  }>
}

export default async function ProductsPage({ searchParams }: PageProps) {
  await connection()
  const {
    status = 'all',
    search = '',
    category = 'all',
    page: pageParam = '1',
  } = await searchParams

  const parsedPage = Math.max(1, parseInt(pageParam, 10) || 1)

  let products: AdminProductListItem[] = []
  let categories: CategoryRow[] = []
  let thumbnails: Record<string, AdminProductThumbnail> = {}
  let totalCount = 0

  try {
    const [result, fetchedCategories] = await Promise.all([
      fetchAdminProducts({ status, search, category, page: parsedPage }),
      fetchAdminCategories(),
    ])
    products = result.products
    totalCount = result.totalCount
    categories = fetchedCategories
    thumbnails = await fetchAdminProductThumbnails(products.map((p) => p.id))
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : typeof err === 'object' &&
            err !== null &&
            'message' in err &&
            typeof (err as { message: unknown }).message === 'string'
          ? (err as { message: string }).message
          : 'Unknown error'

    return (
      <div
        role="alert"
        className="rounded-2xl border border-adm-danger-border bg-adm-danger-bg p-6 text-sm font-medium text-adm-danger"
      >
        Failed to load products: {message}
      </div>
    )
  }

  const safeTotal = totalCount
  const totalPages = Math.ceil(safeTotal / ADMIN_PRODUCTS_PAGE_SIZE)
  const offset = (parsedPage - 1) * ADMIN_PRODUCTS_PAGE_SIZE

  const buildUrl = (overrides: {
    status?: string
    search?: string
    category?: string
    page?: number
  }) => {
    const params = new URLSearchParams()
    const nextStatus = overrides.status ?? status
    const nextSearch = (overrides.search ?? search).trim()
    const nextCategory = (overrides.category ?? category).trim()
    const nextPage = overrides.page ?? 1

    if (nextStatus && nextStatus !== 'all') params.set('status', nextStatus)
    if (nextSearch) params.set('search', nextSearch)
    if (nextCategory && nextCategory !== 'all') params.set('category', nextCategory)
    params.set('page', String(nextPage))
    return `/admin/products?${params.toString()}`
  }

  const pageUrl = (p: number) => buildUrl({ page: p })

  const filterTabs = [
    { label: 'All Products', value: 'all' },
    { label: 'Active', value: 'active' },
    { label: 'Draft', value: 'draft' },
  ]

  return (
    <div className="admin-products-workspace flex flex-col gap-5 animate-fade-in">
      {/* Header */}
      <div className="shrink-0 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-adm-border">
        <div className="flex items-center gap-3">
          <h1 className="admin-page-title text-adm-fg">Products</h1>
          <span className="rounded-full bg-adm-surface-2 border border-adm-border px-2.5 py-0.5 font-mono text-xs font-semibold text-adm-muted">
            {safeTotal.toLocaleString()}
          </span>
        </div>

        <Link
          id="new-product-btn"
          href="/admin/products/new"
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-adm-accent px-4 py-2 text-xs sm:text-sm font-semibold text-adm-accent-fg transition-colors hover:bg-adm-accent-hover shadow-elevation-1 cursor-pointer shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Product</span>
        </Link>
      </div>

      {/* Filter Toolbar: Status Tabs + Category Select + Search Bar */}
      <div className="shrink-0 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <nav
            aria-label="Product status filter"
            className="flex items-center gap-1 p-1 bg-adm-surface-2 rounded-xl border border-adm-border shrink-0 overflow-x-auto"
          >
            {filterTabs.map((tab) => {
              const isActive = status === tab.value || (tab.value === 'all' && !status)
              return (
                <Link
                  key={tab.value}
                  href={buildUrl({ status: tab.value, page: 1 })}
                  className={`inline-flex min-h-[36px] items-center justify-center px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-adm-surface text-adm-fg border border-adm-border shadow-subtle'
                      : 'text-adm-muted hover:text-adm-fg'
                  }`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  {tab.label}
                </Link>
              )
            })}
          </nav>

          <AdminProductCategoryFilter
            categories={categories}
            currentCategory={category}
            currentStatus={status}
            currentSearch={search}
          />
        </div>

        <search className="flex-1 lg:max-w-md">
          <form
            method="get"
            action="/admin/products"
            className="flex items-center gap-2"
          >
            {status && status !== 'all' && (
              <input type="hidden" name="status" value={status} />
            )}
            {category && category !== 'all' && (
              <input type="hidden" name="category" value={category} />
            )}
            <input type="hidden" name="page" value="1" />

            <div className="relative flex-1">
              <label htmlFor="admin-products-search" className="sr-only">
                Search products by name
              </label>
              <input
                id="admin-products-search"
                type="search"
                name="search"
                defaultValue={search}
                placeholder="Search products…"
                className="w-full min-h-[44px] pl-10 pr-9 rounded-xl border border-adm-input-border bg-adm-surface text-sm text-adm-fg placeholder:text-adm-muted focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-1"
              />
              <div
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-adm-muted pointer-events-none"
                aria-hidden="true"
              >
                <Search className="h-4 w-4" />
              </div>

              {search.trim() && (
                <Link
                  href={buildUrl({ search: '', page: 1 })}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-adm-muted hover:text-adm-fg rounded-lg"
                  aria-label="Clear search"
                  title="Clear search"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>

            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-adm-accent text-adm-accent-fg text-xs font-semibold hover:bg-adm-accent-hover transition-colors cursor-pointer shrink-0"
            >
              Search
            </button>
          </form>
        </search>
      </div>

      <ProductList
        products={products}
        categories={categories}
        thumbnails={thumbnails}
        totalCount={safeTotal}
        currentFilters={{ status, search, category }}
      />

      {totalPages > 1 && (
        <div className="shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-adm-border pt-4">
          <p className="font-mono text-xs text-adm-muted">
            Showing{' '}
            <span className="font-semibold text-adm-fg">
              {offset + 1}–{Math.min(offset + ADMIN_PRODUCTS_PAGE_SIZE, safeTotal)}
            </span>{' '}
            of{' '}
            <span className="font-semibold text-adm-fg">
              {safeTotal.toLocaleString()}
            </span>{' '}
            products
          </p>

          <div className="flex items-center gap-2">
            {parsedPage > 1 ? (
              <Link
                href={pageUrl(parsedPage - 1)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface px-4 text-xs font-semibold text-adm-fg hover:bg-adm-surface-2 transition-colors"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </Link>
            ) : (
              <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface-2/60 px-4 text-xs font-medium text-adm-muted cursor-not-allowed select-none">
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </span>
            )}

            <span className="font-mono text-xs font-semibold text-adm-muted px-2">
              {parsedPage} / {totalPages}
            </span>

            {parsedPage < totalPages ? (
              <Link
                href={pageUrl(parsedPage + 1)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface px-4 text-xs font-semibold text-adm-fg hover:bg-adm-surface-2 transition-colors"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface-2/60 px-4 text-xs font-medium text-adm-muted cursor-not-allowed select-none">
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

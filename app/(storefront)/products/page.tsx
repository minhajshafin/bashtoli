import { Suspense } from 'react'
import Link from 'next/link'
import { getStorefrontProducts, getStorefrontCategories } from '@/lib/queries/products'
import { getLowStockThreshold } from '@/lib/queries/store-settings'
import { ProductCard } from '@/components/storefront/product-card'
import { CategoryFilter } from '@/components/storefront/category-filter'
import { SortDropdown } from '@/components/storefront/sort-dropdown'
import { Pagination } from '@/components/storefront/pagination'
import { BambooPaperWatermark } from '@/components/storefront/bamboo-motifs'

interface ProductsPageProps {
  searchParams: Promise<{
    category?: string
    q?: string
    sort?: string
    page?: string
  }>
}

export const metadata = {
  title: 'Stationery Catalog & Goods',
  description: 'Explore handpicked notebooks, artisanal pens, and paper goods crafted with care at Bashtoli Stationery, Dhaka.',
  alternates: {
    canonical: 'https://bashtoli.com/products',
  },
  openGraph: {
    title: 'Stationery Catalog & Goods',
    description: 'Explore handpicked notebooks, artisanal pens, and paper goods crafted with care at Bashtoli Stationery, Dhaka.',
    url: 'https://bashtoli.com/products',
    siteName: 'Bashtoli Stationery',
    locale: 'en_US',
    type: 'website',
  },
}

/**
 * Direction A: The "Ginza Itoya" Unified Archival Canvas.
 * 100% seamless warm alabaster laid paper canvas with an airy gallery masthead,
 * horizontal collection ribbon, and full-bleed 4-column product grid.
 */
export default async function ProductsPage({ searchParams }: ProductsPageProps) {
  const resolvedSearchParams = await searchParams
  const activeCategorySlug = resolvedSearchParams.category
  const searchQuery = resolvedSearchParams.q
  const sortParam = resolvedSearchParams.sort
  const validSorts = ['featured', 'price-asc', 'price-desc', 'new'] as const
  type SortValue = (typeof validSorts)[number]
  const sort: SortValue = (validSorts as readonly string[]).includes(sortParam ?? '')
    ? (sortParam as SortValue)
    : 'new'
  const currentPage = Math.max(1, parseInt(resolvedSearchParams.page || '1', 10))

  const limit = 12

  // Fetch products, categories, and persisted low-stock threshold concurrently
  const [{ products, totalCount }, categories, lowStockThreshold] = await Promise.all([
    getStorefrontProducts({
      categorySlug: activeCategorySlug,
      search: searchQuery,
      sort,
      page: currentPage,
      limit,
    }),
    getStorefrontCategories(),
    getLowStockThreshold(),
  ])

  const totalPages = Math.ceil(totalCount / limit)
  const activeCategory = categories.find((cat) => cat.slug === activeCategorySlug)

  return (
    <div className="relative min-h-screen bg-cream-50 bg-laid-paper flex flex-col">
      {/* 1. Gallery Header (Deep Sumi Forest Architectural Header) */}
      <div className="w-full bg-forest-950 text-cream-50 border-b border-forest-800/80 bg-laid-paper-dark">
        <div className="max-w-[1440px] xl:max-w-[1520px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 pt-6 pb-5 sm:pt-8 sm:pb-7 lg:pt-10 lg:pb-8">
          {/* Eyebrow */}
          <div className="inline-flex items-center gap-2 mb-2 sm:mb-2.5">
            <span className="h-px w-3 sm:w-3.5 bg-gold-400/80" />
            <span className="text-[10px] sm:text-[11px] font-sans font-semibold uppercase tracking-[0.2em] text-gold-300">
              Catalogue &middot; Curated Goods
            </span>
          </div>

          {/* Main Title Row: Title on Left, Sort on Right — balanced on mobile */}
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-sans font-semibold text-2xl sm:text-3xl lg:text-[34px] text-cream-50 tracking-tight leading-tight truncate">
              {activeCategory ? activeCategory.name : 'Writing & Paper Goods'}
            </h1>

            <div className="shrink-0">
              <Suspense>
                <SortDropdown theme="dark" />
              </Suspense>
            </div>
          </div>

          {/* Subtitle: hidden on mobile to maximize product visibility */}
          <p className="hidden sm:block text-xs sm:text-sm text-forest-300 font-light mt-2 max-w-2xl lg:max-w-3xl leading-relaxed">
            {activeCategory
              ? `Selected pieces in our ${activeCategory.name.toLowerCase()} collection, crafted for daily writing and\u00A0reflection.`
              : `Handpicked notebooks, artisanal pens, and paper goods crafted with care for thoughtful daily\u00A0use.`}
          </p>
        </div>
      </div>

      {/* 2. Collection Filter Ribbon (Sticky Deep Forest Ribbon) */}
      <div className="w-full bg-forest-950/95 border-b border-forest-800/80 sticky top-11 sm:top-16 z-30 backdrop-blur-md">
        <div className="max-w-[1440px] xl:max-w-[1520px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 py-2 sm:py-2.5">
          <Suspense>
            <CategoryFilter categories={categories} activeCategorySlug={activeCategorySlug} theme="dark" />
          </Suspense>
        </div>
      </div>

      {/* 3. Main Full-Width Product Gallery Canvas */}
      <div className="flex-1 max-w-[1440px] xl:max-w-[1520px] w-full mx-auto px-3 sm:px-6 lg:px-8 xl:px-10 py-4 sm:py-7 lg:py-9 pb-24 sm:pb-16">
        {/* Results status bar */}
        <div className="flex items-center justify-between mb-3.5 sm:mb-6 pb-2 sm:pb-3 border-b border-forest-900/10">
          <p className="text-[11px] sm:text-xs font-sans text-forest-700">
            Showing <span className="font-semibold text-forest-950">{products.length}</span> of{' '}
            <span className="font-semibold text-forest-950">{totalCount}</span> pieces
            {searchQuery && (
              <>
                {' '}
                for &ldquo;<span className="font-semibold text-forest-950">{searchQuery}</span>&rdquo;
              </>
            )}
          </p>

          {(activeCategorySlug || searchQuery) && (
            <Link
              href="/products"
              className="text-[11px] sm:text-xs font-sans font-medium text-forest-600 hover:text-gold-700 transition-colors"
            >
              Reset filters &rarr;
            </Link>
          )}
        </div>

        {/* Gallery Grid (2-col mobile, 3-col tablet, 4-col laptop, 5-col desktop) */}
        {products.length > 0 ? (
          <>
            <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-5">
              {products.map((product, idx) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  lowStockThreshold={lowStockThreshold}
                  priority={idx < 2}
                  loading={idx < 2 ? 'eager' : 'lazy'}
                />
              ))}
            </div>

            {/* Tactile Pagination */}
            <div className="mt-8 sm:mt-16">
              <Pagination currentPage={currentPage} totalPages={totalPages} />
            </div>
          </>
        ) : (
          /* Tactile Stationery Empty State */
          <div className="relative overflow-hidden flex flex-col items-center justify-center rounded-3xl border border-forest-900/15 bg-cream-50/80 py-18 px-6 text-center my-6">
            <BambooPaperWatermark
              theme="light"
              className="top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 opacity-30"
            />

            <div className="relative z-10 flex h-14 w-14 items-center justify-center rounded-full bg-cream-200 border border-gold-500/30 text-gold-700 mb-4">
              <svg
                className="h-7 w-7 stroke-[1.5]"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25"
                />
              </svg>
            </div>

            <h3 className="relative z-10 font-display font-medium text-xl sm:text-[1.35rem] text-forest-950 mb-2">
              {searchQuery ? `No products found for "${searchQuery}"` : 'No items in this collection'}
            </h3>

            <p className="relative z-10 text-xs sm:text-[13px] text-forest-750 max-w-sm mb-6 leading-relaxed font-sans">
              {searchQuery
                ? `We could not find any stationery matching "${searchQuery}". Check your spelling or explore our complete catalogue.`
                : 'We could not find any active stationery pieces matching your current filters.'}
            </p>

            <div className="relative z-10 flex flex-wrap gap-2.5 justify-center">
              <Link
                href="/products"
                className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-sans font-medium"
              >
                {searchQuery ? 'Clear Search' : 'View All Collections'}
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

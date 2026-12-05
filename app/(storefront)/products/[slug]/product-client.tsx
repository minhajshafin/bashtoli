'use client'

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ImageGallery } from '@/components/storefront/image-gallery'
import { VariantSelector } from '@/components/storefront/variant-selector'
import { AddToCartButton } from '@/components/storefront/add-to-cart-button'
import { WishlistButton } from '@/components/storefront/wishlist-button'
import type { ProductDetailData } from '@/lib/queries/product-detail'
import { useCart } from '@/lib/cart/cart-context'
import { useToast } from '@/components/ui/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatPrice, formatPriceRange } from '@/lib/utils/format-price'
import {
  DEFAULT_LOW_STOCK_THRESHOLD,
  getStorefrontStockSummary,
} from '@/lib/constants/low-stock'

interface ProductDetailClientProps {
  detailData: ProductDetailData
  lowStockThreshold?: number
  isLoggedIn?: boolean
  initialIsWishlisted?: boolean
}

export function ProductDetailClient({
  detailData,
  lowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD,
  isLoggedIn = false,
  initialIsWishlisted = false,
}: ProductDetailClientProps) {
  const { product, images, variants, options } = detailData
  const router = useRouter()
  const { addItem } = useCart()
  const { toast } = useToast()
  const [addError, setAddError] = useState<string | null>(null)

  // State to hold user selected options
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({})
  const mainActionsRef = useRef<HTMLDivElement>(null)

  // Handle option selection
  const handleOptionChange = useCallback((optionName: string, value: string) => {
    setSelectedOptions((prev) => ({
      ...prev,
      [optionName]: value,
    }))
  }, [])

  // Determine if selection is complete
  const isSelectionComplete = useMemo(
    () => Object.keys(selectedOptions).length === options.length,
    [selectedOptions, options.length]
  )

  // Find the variant matching all selected options
  const selectedVariant = useMemo(() => {
    if (!isSelectionComplete) return undefined
    return variants.find((v) => {
      const optVals = (v.option_values || {}) as Record<string, string>
      return options.every((opt) => optVals[opt.name] === selectedOptions[opt.name])
    })
  }, [isSelectionComplete, variants, options, selectedOptions])

  // Calculate pricing range or current variant price
  const { lowestActivePrice, highestActivePrice } = useMemo(() => {
    if (variants.length === 0) {
      return { lowestActivePrice: product.base_price, highestActivePrice: product.base_price }
    }
    const prices = variants.map((v) => v.price)
    return { lowestActivePrice: Math.min(...prices), highestActivePrice: Math.max(...prices) }
  }, [variants, product.base_price])

  const productStockSummary = useMemo(
    () => getStorefrontStockSummary(variants, lowStockThreshold),
    [variants, lowStockThreshold]
  )

  // Render price: single price or range if not selected yet
  const renderPrice = useCallback(() => {
    if (selectedVariant) {
      return formatPrice(selectedVariant.price)
    }
    return formatPriceRange(lowestActivePrice, highestActivePrice)
  }, [selectedVariant, lowestActivePrice, highestActivePrice])

  const variantName = useMemo(() => {
    return Object.keys(selectedOptions).length > 0
      ? Object.values(selectedOptions).join(' / ')
      : 'Standard'
  }, [selectedOptions])

  // Handle Add to Cart via CartContext
  const handleAddToCart = useCallback((qty: number = 1) => {
    const targetVariant = selectedVariant || (variants.length === 1 ? variants[0] : undefined)
    if (!targetVariant) return

    const primaryImage = images?.[0]
    const imageUrl = primaryImage?.url || null

    try {
      addItem({
        variant_id: targetVariant.id,
        product_id: product.id,
        name: product.name,
        variant_name: variantName,
        price: targetVariant.price,
        image_url: imageUrl,
      }, qty)
      setAddError(null)
      toast(`Added "${product.name}" to your bag!`, 'success')
    } catch {
      setAddError('Could not add item to bag. Please try again.')
    }
  }, [selectedVariant, variants, images, addItem, product.id, product.name, variantName, toast])

  // Handle Buy Now -> adds item and directs straight to checkout
  const handleBuyNow = useCallback((qty: number = 1) => {
    const targetVariant = selectedVariant || (variants.length === 1 ? variants[0] : undefined)
    if (!targetVariant) return
    handleAddToCart(qty)
    router.push('/checkout')
  }, [selectedVariant, variants, handleAddToCart, router])

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-12 pb-6 md:pb-0 items-center">
        {/* Left - Image Gallery */}
        <div className="flex justify-center md:justify-start">
          <ImageGallery
            images={images}
            fallbackName={product.name}
            productId={product.id}
            productName={product.name}
            isLoggedIn={isLoggedIn}
            initialIsWishlisted={initialIsWishlisted}
          />
        </div>

        {/* Right - Product details & purchasing options */}
        <div className="flex flex-col max-w-xl">
          {/* Category & Featured tag */}
          <div className="flex flex-wrap items-center gap-2 mb-1.5 mt-2 sm:mt-0">
            {(() => {
              const assignedCategories =
                product.productCategories?.length
                  ? product.productCategories
                  : product.categories
                    ? [product.categories]
                    : []

              return assignedCategories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/products?category=${encodeURIComponent(cat.slug)}`}
                  className="inline-flex items-center min-h-[28px] px-2.5 py-0.5 rounded-full border border-forest-200/80 bg-forest-50/70 text-[10px] sm:text-[11px] uppercase tracking-[0.16em] font-sans font-medium text-forest-700 hover:bg-forest-100 hover:text-forest-900 transition-colors"
                >
                  {cat.name}
                </Link>
              ))
            })()}
            {product.featured && (
              <Badge variant="accent" size="sm">
                Featured
              </Badge>
            )}
          </div>

          {/* Title */}
          <h1 className="text-2xl sm:text-[1.75rem] lg:text-3xl font-medium text-forest-950 tracking-[-0.015em] font-display leading-[1.15]">
            {product.name}
          </h1>

          {/* Price & Stock Row */}
          <div className="my-2 pb-2.5 border-b border-forest-200/70 flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-bold text-forest-950 font-price">{renderPrice()}</span>
              <span className="text-[11px] font-sans font-normal text-forest-500 uppercase tracking-wider">
                (incl. VAT)
              </span>
            </div>

            {/* In Stock / Low Stock / Sold Out Badge */}
            {(isSelectionComplete || productStockSummary.isSoldOut || productStockSummary.isLowStock) && (
              <div className="shrink-0">
                {isSelectionComplete ? (
                  selectedVariant?.stock_qty === 0 || !selectedVariant ? (
                    <Badge variant="danger" size="md" className="gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-btn-danger-bg" />
                      Sold Out
                    </Badge>
                  ) : selectedVariant.stock_qty <= lowStockThreshold ? (
                    <Badge variant="warning" size="md" className="gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-btn-warning-bg motion-safe:animate-pulse" />
                      Only {selectedVariant.stock_qty} left
                    </Badge>
                  ) : (
                    <Badge variant="success" size="md" className="gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-forest-600" />
                      In Stock
                    </Badge>
                  )
                ) : productStockSummary.isSoldOut ? (
                  <Badge variant="danger" size="md" className="gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-btn-danger-bg" />
                    Sold Out
                  </Badge>
                ) : (
                  <Badge variant="warning" size="md" className="gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-btn-warning-bg motion-safe:animate-pulse" />
                    Only {productStockSummary.totalStock} left
                  </Badge>
                )}
              </div>
            )}
          </div>

          {/* Product Description */}
          {product.description ? (
            <div className="text-forest-700/90 leading-relaxed mb-3 text-xs sm:text-[13px] font-sans text-pretty">
              <p>{product.description}</p>
            </div>
          ) : (
            <p className="text-forest-400 text-xs italic mb-3">No description provided for this product.</p>
          )}

          {/* Variant Selector */}
          <VariantSelector
            options={options}
            variants={variants}
            selectedOptions={selectedOptions}
            onChange={handleOptionChange}
          />

          {/* Qty Picker & Add to Bag & Buy Now & Wishlist */}
          <div ref={mainActionsRef} className="mt-2.5 flex flex-col gap-3">
            {addError && (
              <div className="rounded-md border border-terracotta-400/40 bg-terracotta-100 p-3 text-xs font-sans text-terracotta-700 flex items-center justify-between gap-2 animate-fade-in">
                <div className="flex items-center gap-2">
                  <svg className="h-4 w-4 shrink-0 text-terracotta-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
                  </svg>
                  <span>{addError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddToCart(1)}
                  className="px-2.5 py-1 rounded bg-terracotta-600 text-white font-semibold text-[11px] hover:bg-terracotta-700 cursor-pointer transition-colors"
                >
                  Retry
                </button>
              </div>
            )}
            <div className="flex items-end gap-3">
              <div className="flex-1">
                <AddToCartButton
                  variantId={selectedVariant?.id}
                  stockQty={isSelectionComplete ? selectedVariant?.stock_qty ?? 0 : undefined}
                  onAddToCart={handleAddToCart}
                  onBuyNow={handleBuyNow}
                />
              </div>
              {/* Desktop Wishlist Button */}
              <div className="hidden sm:block pb-0.5">
                <WishlistButton
                  productId={product.id}
                  productName={product.name}
                  isLoggedIn={isLoggedIn}
                  initialIsWishlisted={initialIsWishlisted}
                  variant="detail"
                />
              </div>
            </div>
          </div>

          {/* Collapsible Stationery Details & Guarantees (Native details/summary for zero hydration overhead) */}
          <div className="mt-5 border-t border-forest-200/60 divide-y divide-forest-200/50">
            {/* Accordion 1: Shipping & Delivery */}
            <details className="group py-2.5">
              <summary className="w-full flex items-center justify-between py-1 text-left text-xs font-sans font-medium text-forest-800 hover:text-forest-950 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2">
                  <svg className="w-4 h-4 text-gold-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.12-1.243V14.25m17.25 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.25V4.875A1.125 1.125 0 0 0 13.125 3.75H4.125A1.125 1.125 0 0 0 3 4.875v9.375" />
                  </svg>
                  <span>Shipping & Nationwide Delivery</span>
                </span>
                <svg
                  className="w-3.5 h-3.5 text-forest-500 transition-transform duration-fast shrink-0 group-open:rotate-180"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                </svg>
              </summary>
              <div className="pt-2 pb-1 text-[11px] font-sans text-forest-600 leading-relaxed space-y-1.5">
                <p>&bull; <strong>Dhaka City:</strong> 24&ndash;48 hours delivery (Tk 70 flat rate).</p>
                <p>&bull; <strong>Outside Dhaka:</strong> 3&ndash;5 business days nationwide (Tk 120 flat rate).</p>
                <p>&bull; <strong>Cash on Delivery:</strong> Available across all 64 districts in Bangladesh.</p>
              </div>
            </details>

            {/* Accordion 2: Bashtoli Guarantee & Exchange */}
            <details className="group py-2.5">
              <summary className="w-full flex items-center justify-between py-1 text-left text-xs font-sans font-medium text-forest-800 hover:text-forest-950 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2">
                  <svg className="w-4 h-4 text-gold-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" />
                  </svg>
                  <span>7-Day Hassle-Free Exchange</span>
                </span>
                <svg
                  className="w-3.5 h-3.5 text-forest-500 transition-transform duration-fast shrink-0 group-open:rotate-180"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                </svg>
              </summary>
              <div className="pt-2 pb-1 text-[11px] font-sans text-forest-600 leading-relaxed space-y-1.5">
                <p>&bull; We offer a 7-day hassle-free exchange on unused stationery pieces in their original wrapping.</p>
                <p>&bull; Every order is carefully hand-inspected and cushioned in protective archival packaging.</p>
              </div>
            </details>

            {/* Accordion 3: Archival Craft & Care */}
            <details className="group py-2.5">
              <summary className="w-full flex items-center justify-between py-1 text-left text-xs font-sans font-medium text-forest-800 hover:text-forest-950 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2">
                  <svg className="w-4 h-4 text-gold-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456ZM16.894 20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 0 0 1.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 0 0 1.423 1.423l1.183.394-1.183.394a2.25 2.25 0 0 0-1.423 1.423Z" />
                  </svg>
                  <span>Materials & Archival Quality</span>
                </span>
                <svg
                  className="w-3.5 h-3.5 text-forest-500 transition-transform duration-fast shrink-0 group-open:rotate-180"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                </svg>
              </summary>
              <div className="pt-2 pb-1 text-[11px] font-sans text-forest-600 leading-relaxed space-y-1.5">
                <p>&bull; Handcrafted from sustainable bamboo fibers and archival laid paper.</p>
                <p>&bull; Tested for fountain pen bleed resistance and smooth rollerball ink flow.</p>
                <p>&bull; Store away from direct sunlight and excessive humidity.</p>
              </div>
            </details>
          </div>
        </div>
      </div>

      {/* Pinned Mobile Thumb-Zone Purchase Bar (Isolated sub-component to eliminate scroll re-renders) */}
      <MobileStickyPurchaseBar
        mainActionsRef={mainActionsRef}
        renderPrice={renderPrice}
        isSelectionComplete={isSelectionComplete}
        optionsCount={options.length}
        variantName={variantName}
        selectedVariant={selectedVariant}
        handleAddToCart={handleAddToCart}
        handleBuyNow={handleBuyNow}
      />
    </>
  )
}

/**
 * Isolated Mobile Purchase Bar
 * Encapsulates its own IntersectionObserver scroll state so the main product tree does NOT re-render on scroll.
 */
function MobileStickyPurchaseBar({
  mainActionsRef,
  renderPrice,
  isSelectionComplete,
  optionsCount,
  variantName,
  selectedVariant,
  handleAddToCart,
  handleBuyNow,
}: {
  mainActionsRef: React.RefObject<HTMLDivElement | null>
  renderPrice: () => string
  isSelectionComplete: boolean
  optionsCount: number
  variantName: string
  selectedVariant?: ProductDetailData['variants'][number]
  handleAddToCart: (qty?: number) => void
  handleBuyNow: (qty?: number) => void
}) {
  const [showStickyBar, setShowStickyBar] = useState(false)

  useEffect(() => {
    const target = mainActionsRef.current
    if (!target) return

    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(
        ([entry]) => {
          setShowStickyBar(!entry.isIntersecting && entry.boundingClientRect.top < 0)
        },
        { threshold: 0.1 }
      )
      observer.observe(target)
      return () => observer.disconnect()
    } else {
      const handleScroll = () => {
        if (mainActionsRef.current) {
          const rect = mainActionsRef.current.getBoundingClientRect()
          setShowStickyBar(rect.bottom < 0)
        }
      }
      window.addEventListener('scroll', handleScroll, { passive: true })
      return () => window.removeEventListener('scroll', handleScroll)
    }
  }, [mainActionsRef])

  return (
    <div
      className={`md:hidden fixed bottom-0 inset-x-0 z-40 bg-forest-950/98 border-t border-forest-800/80 px-4 pt-2.5 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] shadow-elevation-3 transition-[transform,opacity] duration-normal ease-smooth ${
        showStickyBar ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
      }`}
    >
      <div className="flex items-center justify-between gap-3 max-w-md mx-auto">
        {/* Price & Current Selection / Prompt */}
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold text-gold-300 font-price tracking-tight">
            {renderPrice()}
          </p>
          {!isSelectionComplete && optionsCount > 0 ? (
            <p className="text-[10px] text-gold-400 font-sans font-medium truncate flex items-center gap-1">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-gold-400 animate-pulse" />
              Select options above
            </p>
          ) : (
            <p className="text-[10px] text-cream-200/80 uppercase tracking-wider font-sans truncate font-medium">
              {variantName}
            </p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="shrink-0 flex items-center gap-2">
          {!isSelectionComplete && optionsCount > 0 ? (
            <Button
              variant="accent"
              size="md"
              onClick={() => {
                document.getElementById('variant-selector')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
              className="gap-1.5"
            >
              <span>Choose Options</span>
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 15.75 7.5-7.5 7.5 7.5" />
              </svg>
            </Button>
          ) : selectedVariant?.stock_qty === 0 ? (
            <Button
              variant="ghost"
              size="md"
              disabled
              className="bg-forest-900/60 text-cream-200/40 border border-white/5"
            >
              Sold Out
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                onClick={() => handleAddToCart(1)}
                className="gap-1.5 px-3"
                aria-label="Add to Bag"
              >
                <svg className="w-3.5 h-3.5 text-forest-900" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5V6a3.75 3.75 0 1 0-7.5 0v4.5m11.356-1.993 1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 0 1-1.12-1.243l1.264-12A1.125 1.125 0 0 1 5.513 7.5h12.974c.576 0 1.059.435 1.119 1.007Z" />
                </svg>
                <span>Add</span>
              </Button>

              <Button
                variant="accent"
                size="md"
                onClick={() => handleBuyNow(1)}
                className="gap-1.5 px-4"
                aria-label="Buy Now"
              >
                <svg className="w-3.5 h-3.5 text-forest-950" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                <span>Buy Now</span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

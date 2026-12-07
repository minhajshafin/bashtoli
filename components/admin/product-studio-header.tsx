'use client'

import Link from 'next/link'
import { ArrowLeft, ExternalLink, Star, Check } from 'lucide-react'
import type { Database } from '@/lib/supabase/database.types'

type ProductRow = Database['public']['Tables']['products']['Row']

export interface ProductFormValues {
  name: string
  slug: string
  description: string
  category_ids: string[]
  base_price: string
  active: boolean
  featured: boolean
  initial_stock_qty: string
}

interface ProductStudioHeaderProps {
  mode: 'create' | 'edit'
  product?: ProductRow
  formData: ProductFormValues
  isDirty: boolean
  isPending: boolean
  isSaving: boolean
  submitLabel: string
  onCancelCreate: () => void
  onDiscard: () => void
  onUnifiedSave: () => void
}

export function ProductStudioHeader({
  mode,
  product,
  formData,
  isDirty,
  isPending,
  isSaving,
  submitLabel,
  onCancelCreate,
  onDiscard,
  onUnifiedSave,
}: ProductStudioHeaderProps) {
  const titleText =
    mode === 'create'
      ? 'Create Product'
      : formData.name.trim() || product?.name || 'Untitled Product'

  return (
    <div className="sticky top-0 z-30 -mt-4 sm:-mt-5 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 py-2.5 sm:py-3 bg-adm-bg/95 backdrop-blur-md border-b border-adm-border transition-colors">
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 max-w-7xl mx-auto">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <Link
            href="/admin/products"
            aria-label="Back to products"
            title="Back to products"
            className="admin-touch-control inline-flex w-9 shrink-0 items-center justify-center rounded-xl border border-adm-border bg-adm-surface text-adm-muted hover:bg-adm-surface-2 hover:text-adm-fg transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h1 className="text-sm sm:text-lg font-bold text-adm-fg tracking-tight leading-snug text-balance min-w-0 break-words">
              {titleText}
            </h1>

            {mode === 'edit' && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border transition-colors ${
                    formData.active
                      ? 'bg-adm-success-bg text-adm-success border-adm-success-border'
                      : 'bg-adm-surface-2 text-adm-muted border-adm-border'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      formData.active ? 'bg-adm-success' : 'bg-adm-muted'
                    }`}
                    aria-hidden="true"
                  />
                  {formData.active ? 'Published' : 'Draft'}
                </span>

                {formData.featured && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-adm-warning-bg text-adm-warning border border-adm-warning-border">
                    <Star className="h-3 w-3 fill-adm-warning text-adm-warning" aria-hidden="true" />
                    Featured
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          {mode === 'edit' && product?.active && (
            <a
              href={`/products/${product.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Preview product on storefront"
              title="Open product page in new tab"
              className="admin-touch-control inline-flex items-center gap-1.5 rounded-xl border border-adm-border bg-adm-surface px-3 py-1.5 text-xs font-semibold text-adm-fg hover:bg-adm-surface-2 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5 text-adm-muted" aria-hidden="true" />
              <span className="hidden sm:inline">Preview</span>
            </a>
          )}

          {isDirty || mode === 'create' ? (
            <div className="flex items-center gap-2 animate-fade-in">
              <button
                type="button"
                onClick={mode === 'create' ? onCancelCreate : onDiscard}
                className="admin-touch-control rounded-xl border border-adm-border bg-adm-surface px-3.5 py-1.5 text-xs font-semibold text-adm-fg-2 hover:bg-adm-surface-2 hover:text-adm-fg transition-colors cursor-pointer"
              >
                {mode === 'create' ? 'Cancel' : 'Discard'}
              </button>
              <button
                id="product-form-submit"
                type={mode === 'create' ? 'submit' : 'button'}
                onClick={mode === 'edit' ? onUnifiedSave : undefined}
                disabled={isPending || isSaving}
                className="admin-touch-control inline-flex items-center gap-1.5 rounded-xl bg-adm-accent px-4 py-1.5 text-xs font-semibold text-adm-accent-fg hover:bg-adm-accent-hover shadow-elevation-1 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {isPending || isSaving ? (
                  <>
                    <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-adm-accent-fg border-t-transparent" />
                    Saving...
                  </>
                ) : (
                  submitLabel
                )}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-adm-muted font-medium py-1.5 px-2">
              <Check className="h-3.5 w-3.5 text-adm-success" aria-hidden="true" />
              <span>Saved</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

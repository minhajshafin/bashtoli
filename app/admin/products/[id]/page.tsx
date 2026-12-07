import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import {
  fetchAdminProductDetail,
  type AdminProductDetail,
} from '@/lib/queries/admin-products'
import { ProductForm } from '@/components/admin/product-form'
import { VariantTable } from '@/components/admin/variant-table'
import { ImageGalleryAdmin } from '@/components/admin/image-gallery-admin'

export const metadata: Metadata = {
  title: 'Edit Product',
}

export const instant = false

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function EditProductPage({ params }: PageProps) {
  await connection()
  const { id } = await params

  let detail: AdminProductDetail | null = null

  try {
    detail = await fetchAdminProductDetail(id)
  } catch (err) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-adm-danger-border bg-adm-danger-bg p-6 text-sm font-medium text-adm-danger max-w-7xl mx-auto"
      >
        Failed to load product data.{' '}
        {err instanceof Error ? err.message : 'Unknown error'}
      </div>
    )
  }

  if (!detail) notFound()

  const { product, categories, selectedCategoryIds, options, variants, images } = detail

  return (
    <ProductForm
      mode="edit"
      product={product}
      categories={categories}
      selectedCategoryIds={selectedCategoryIds}
      bottomSection={
        <VariantTable
          productId={id}
          variants={variants}
          initialOptions={options}
        />
      }
    >
      <div className="rounded-2xl border border-adm-border bg-adm-surface p-4 sm:p-5 shadow-subtle space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="admin-section-title text-adm-fg">Media</h2>
            <span className="inline-flex items-center rounded-full bg-adm-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-adm-muted border border-adm-border tabular-nums">
              {images.length}
            </span>
          </div>
          <span className="font-mono text-[11px] text-adm-muted">
            JPEG, PNG, WebP · max 5MB
          </span>
        </div>
        <ImageGalleryAdmin productId={id} images={images} />
      </div>
    </ProductForm>
  )
}

'use client'

import { useState, useTransition } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, Trash2, Loader2 } from 'lucide-react'
import {
  deleteProductImage,
  updateProductImageAlt,
  saveProductImageOrder,
} from '@/lib/actions/product-images'
import { useAdminConfirm } from '@/components/admin/admin-confirm-dialog'
import { ImageUploader } from '@/components/admin/image-uploader'
import type { Database } from '@/lib/supabase/database.types'

type ImageRow = Database['public']['Tables']['product_images']['Row']

export function ImageGalleryAdmin({
  productId,
  images,
}: {
  productId: string
  images: ImageRow[]
}) {
  const router = useRouter()
  const confirm = useAdminConfirm()
  const [isPending, startTransition] = useTransition()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const sortedImages = [...images].sort((a, b) => a.sort_order - b.sort_order)
  const selectedIndex = Math.max(
    0,
    sortedImages.findIndex((img) => img.id === selectedId)
  )
  const selectedImage = sortedImages[selectedIndex] ?? null

  async function handleDelete(imageId: string) {
    const ok = await confirm({
      title: 'Delete Product Image?',
      description:
        'Are you sure you want to delete this image? It will be permanently removed from the product gallery.',
      confirmText: 'Delete Image',
      cancelText: 'Cancel',
      variant: 'danger',
    })
    if (!ok) return

    setError(null)
    setDeletingId(imageId)
    startTransition(async () => {
      try {
        const res = await deleteProductImage(imageId)
        if (res.error) {
          setError(res.error)
        } else {
          if (selectedId === imageId) setSelectedId(null)
          router.refresh()
        }
      } finally {
        setDeletingId(null)
      }
    })
  }

  async function handleAltSave(imageId: string, altText: string) {
    const current = images.find((i) => i.id === imageId)
    if (current && (current.alt_text ?? '') === altText.trim()) {
      return
    }

    setError(null)
    setSuccessMsg(null)
    const res = await updateProductImageAlt(imageId, altText.trim())
    if (res.error) {
      setError(res.error)
    } else {
      setSuccessMsg('Alt text saved.')
      setTimeout(() => setSuccessMsg(null), 3000)
      router.refresh()
    }
  }

  function moveImage(currentIndex: number, direction: 'left' | 'right') {
    const targetIndex = direction === 'left' ? currentIndex - 1 : currentIndex + 1
    if (targetIndex < 0 || targetIndex >= sortedImages.length) {
      return
    }

    setError(null)

    const updatedImages = [...sortedImages]
    const currentSort = updatedImages[currentIndex].sort_order
    const targetSort = updatedImages[targetIndex].sort_order

    startTransition(async () => {
      const res = await saveProductImageOrder([
        { id: updatedImages[currentIndex].id, sort_order: targetSort },
        { id: updatedImages[targetIndex].id, sort_order: currentSort },
      ])

      if (res.error) {
        setError(res.error)
      } else {
        router.refresh()
      }
    })
  }

  return (
    <div className="space-y-3">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-adm-danger-border bg-adm-danger-bg px-3 py-2 text-xs font-medium text-adm-danger"
        >
          {error}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="rounded-xl border border-adm-success-border bg-adm-success-bg px-3 py-2 text-xs font-medium text-adm-success"
        >
          {successMsg}
        </div>
      )}

      {sortedImages.length === 0 ? (
        <ImageUploader productId={productId} variant="banner" />
      ) : (
        <>
          <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
            {sortedImages.map((img, index) => {
              const isSelected = selectedImage?.id === img.id
              return (
                <div
                  key={img.id}
                  className={`relative aspect-square rounded-xl border bg-adm-surface-2 overflow-hidden group transition-colors ${
                    isSelected
                      ? 'border-adm-accent ring-2 ring-adm-accent/30'
                      : 'border-adm-border hover:border-adm-input-border'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(img.id)}
                    aria-pressed={isSelected}
                    aria-label={`Select image ${index + 1}${index === 0 ? ' (Primary)' : ''}`}
                    className="relative h-full w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-[-2px]"
                  >
                    <Image
                      src={img.url}
                      alt={img.alt_text ?? 'Product Image'}
                      fill
                      sizes="(max-width: 640px) 33vw, 120px"
                      className="object-contain p-1.5"
                      unoptimized
                    />
                  </button>

                  <span
                    className={`pointer-events-none absolute top-1.5 left-1.5 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      index === 0
                        ? 'bg-adm-accent-tint/95 border-adm-accent-border text-adm-accent-text'
                        : 'bg-adm-surface/90 border-adm-border text-adm-fg'
                    }`}
                  >
                    #{index + 1}
                  </span>

                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleDelete(img.id)}
                    aria-label={`Delete image ${index + 1}`}
                    title="Delete image"
                    className="hidden sm:flex absolute top-1.5 right-1.5 h-7 w-7 items-center justify-center rounded-lg bg-adm-danger/90 text-adm-danger-fg hover:bg-adm-danger active:scale-95 transition-[transform,opacity,background-color] shadow-elevation-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {deletingId === img.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-adm-danger-fg" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              )
            })}

            <ImageUploader productId={productId} variant="tile" />
          </div>

          {selectedImage && (
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-xl border border-adm-border bg-adm-surface-2/50 p-2">
              <span className="inline-flex items-center rounded-lg border border-adm-border bg-adm-surface px-2 py-1 font-mono text-[11px] font-semibold text-adm-fg shrink-0">
                #{selectedIndex + 1}
                {selectedIndex === 0 ? ' Primary' : ''}
              </span>

              <label htmlFor={`alt-${selectedImage.id}`} className="sr-only">
                Alt text for image {selectedIndex + 1}
              </label>
              <input
                key={selectedImage.id}
                id={`alt-${selectedImage.id}`}
                type="text"
                maxLength={150}
                defaultValue={selectedImage.alt_text ?? ''}
                placeholder="Alt text for selected photo..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.stopPropagation()
                    e.currentTarget.blur()
                  }
                }}
                onBlur={(e) => handleAltSave(selectedImage.id, e.target.value)}
                className="admin-touch-control flex-1 min-w-[160px] rounded-lg border border-adm-input-border bg-adm-surface px-2.5 py-1 text-xs text-adm-fg placeholder:text-adm-muted focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-1"
              />

              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                <button
                  type="button"
                  disabled={selectedIndex === 0 || isPending}
                  onClick={() => moveImage(selectedIndex, 'left')}
                  aria-label={`Move image ${selectedIndex + 1} left`}
                  title="Move left"
                  className="admin-touch-control inline-flex w-9 items-center justify-center rounded-lg border border-adm-border bg-adm-surface text-adm-fg hover:bg-adm-surface-2 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  disabled={selectedIndex === sortedImages.length - 1 || isPending}
                  onClick={() => moveImage(selectedIndex, 'right')}
                  aria-label={`Move image ${selectedIndex + 1} right`}
                  title="Move right"
                  className="admin-touch-control inline-flex w-9 items-center justify-center rounded-lg border border-adm-border bg-adm-surface text-adm-fg hover:bg-adm-surface-2 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDelete(selectedImage.id)}
                  aria-label={`Remove selected image ${selectedIndex + 1}`}
                  title="Delete selected image"
                  className="admin-touch-control inline-flex items-center gap-1 rounded-lg border border-adm-danger-border bg-adm-surface px-2.5 text-xs font-medium text-adm-danger hover:bg-adm-danger hover:text-adm-danger-fg disabled:opacity-45 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Remove</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

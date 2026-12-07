'use client'

import { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Upload } from 'lucide-react'
import { addProductImage } from '@/lib/actions/product-images'
import {
  ADMIN_IMAGE_MAX_SIZE_MB,
  uploadAdminImageFile,
} from '@/lib/utils/admin-upload'

export function ImageUploader({
  productId,
  variant = 'banner',
}: {
  productId: string
  variant?: 'tile' | 'banner'
}) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)

  async function uploadFile(file: File) {
    setIsUploading(true)
    setError(null)

    try {
      const url = await uploadAdminImageFile({
        folder: productId,
        file,
      })

      const dbResult = await addProductImage(productId, url)

      if (dbResult.error) {
        throw new Error(dbResult.error)
      }

      router.refresh()
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'An unexpected error occurred during upload.'
      setError(message)
    } finally {
      setIsUploading(false)
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files)
      for (const file of files) {
        await uploadFile(file)
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  function handleDrag(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files)
      for (const file of files) {
        await uploadFile(file)
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      multiple
      accept=".jpg,.jpeg,.png,.webp"
      onChange={handleFileChange}
      className="hidden"
      aria-hidden="true"
      tabIndex={-1}
    />
  )

  if (variant === 'tile') {
    return (
      <div
        onDragEnter={handleDrag}
        onDragOver={handleDrag}
        onDragLeave={handleDrag}
        onDrop={handleDrop}
        className="relative"
      >
        {fileInput}
        <button
          type="button"
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
          aria-label="Upload product images"
          title={error ?? `Add JPEG, PNG, or WebP (max ${ADMIN_IMAGE_MAX_SIZE_MB}MB)`}
          className={`aspect-square w-full flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-2 text-center cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
            error
              ? 'border-adm-danger-border bg-adm-danger-bg/50 text-adm-danger'
              : dragActive
                ? 'border-adm-accent bg-adm-accent-tint/50 text-adm-accent-text'
                : 'border-adm-input-border/70 bg-adm-surface-2/40 text-adm-muted hover:border-adm-accent hover:bg-adm-surface-2/80 hover:text-adm-fg'
          }`}
        >
          {isUploading ? (
            <>
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-adm-accent border-t-transparent" />
              <span className="text-[11px] font-medium text-adm-fg">Uploading</span>
            </>
          ) : (
            <>
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span className="text-[11px] font-semibold">Add photo</span>
            </>
          )}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-adm-danger-border bg-adm-danger-bg px-3 py-2 text-xs font-medium text-adm-danger"
        >
          {error}
        </div>
      )}

      <div
        onDragEnter={handleDrag}
        onDragOver={handleDrag}
        onDragLeave={handleDrag}
        onDrop={handleDrop}
        className="w-full"
      >
        {fileInput}

        <button
          type="button"
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
          className={`w-full flex items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-4 text-left cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
            dragActive
              ? 'border-adm-accent bg-adm-accent-tint/50'
              : 'border-adm-input-border/70 bg-adm-surface-2/40 hover:border-adm-accent hover:bg-adm-surface-2/80'
          }`}
        >
          {isUploading ? (
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-adm-accent border-t-transparent" />
              <span className="text-xs font-medium text-adm-fg">Uploading...</span>
            </div>
          ) : (
            <>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-adm-accent-tint border border-adm-accent-border text-adm-accent-text">
                <Upload className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-adm-fg">
                  Drop photos here or{' '}
                  <span className="text-adm-accent-text underline underline-offset-4">browse</span>
                </p>
                <p className="font-mono text-[11px] text-adm-muted">
                  JPEG, PNG, WebP up to {ADMIN_IMAGE_MAX_SIZE_MB}MB
                </p>
              </div>
            </>
          )}
        </button>
      </div>
    </div>
  )
}

'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Star, Trash2 } from 'lucide-react'
import {
  toggleProductActive,
  toggleProductFeatured,
} from '@/lib/actions/product-status'
import { deleteProduct } from '@/lib/actions/product-delete'
import { useAdminConfirm } from '@/components/admin/admin-confirm-dialog'
import { useToast } from '@/components/ui/toast'

export function SmartStatusToggle({
  id,
  name,
  active,
  onActiveChange,
}: {
  id: string
  name: string
  active: boolean
  onActiveChange?: (nextActive: boolean) => void
}) {
  const { toast } = useToast()
  const [prevActive, setPrevActive] = useState(active)
  const [isActive, setIsActive] = useState(active)
  if (prevActive !== active) {
    setPrevActive(active)
    setIsActive(active)
  }
  const [isPending, setIsPending] = useState(false)

  async function handleToggle() {
    setIsPending(true)
    const prevVal = isActive
    const nextVal = !isActive
    setIsActive(nextVal)
    const res = await toggleProductActive(id, nextVal)
    if (res.error) {
      toast(res.error, 'error')
      setIsActive(prevVal)
    } else {
      onActiveChange?.(nextVal)
    }
    setIsPending(false)
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isActive}
      aria-label={`Toggle ${name} status`}
      onClick={handleToggle}
      disabled={isPending}
      title={isActive ? 'Set as Draft' : 'Publish'}
      className={`group inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        isActive
          ? 'bg-adm-success-bg text-adm-success border-adm-success-border'
          : 'bg-adm-surface-2 text-adm-muted border-adm-border hover:text-adm-fg'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isActive ? 'bg-adm-success' : 'bg-adm-muted'
        }`}
        aria-hidden="true"
      />
      <span>{isActive ? 'Published' : 'Draft'}</span>
    </button>
  )
}

export function FeaturedToggle({
  id,
  name,
  featured,
}: {
  id: string
  name: string
  featured: boolean
}) {
  const { toast } = useToast()
  const [prevFeatured, setPrevFeatured] = useState(featured)
  const [isFeatured, setIsFeatured] = useState(featured)
  if (prevFeatured !== featured) {
    setPrevFeatured(featured)
    setIsFeatured(featured)
  }
  const [isPending, setIsPending] = useState(false)

  async function handleToggle() {
    setIsPending(true)
    const prevVal = isFeatured
    const nextVal = !isFeatured
    setIsFeatured(nextVal)
    const res = await toggleProductFeatured(id, nextVal)
    if (res.error) {
      toast(res.error, 'error')
      setIsFeatured(prevVal)
    }
    setIsPending(false)
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isFeatured}
      aria-label={`Toggle ${name} featured`}
      onClick={handleToggle}
      disabled={isPending}
      title={isFeatured ? 'Remove from featured' : 'Feature product'}
      className={`inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl transition-colors border cursor-pointer ${
        isFeatured
          ? 'bg-adm-warning-bg text-adm-warning border-adm-warning-border'
          : 'bg-adm-surface text-adm-muted border-adm-border hover:text-adm-fg hover:bg-adm-surface-2'
      }`}
    >
      <Star
        className={`h-4 w-4 ${isFeatured ? 'fill-adm-warning text-adm-warning' : ''}`}
        aria-hidden="true"
      />
    </button>
  )
}

export function DeleteProductButton({
  id,
  name,
  active = false,
  onMovedToDraft,
}: {
  id: string
  name: string
  active?: boolean
  onMovedToDraft?: () => void
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = useAdminConfirm()

  async function handleDelete() {
    if (active) {
      const changeToDraft = await confirm({
        title: `Change "${name}" to Draft first?`,
        description:
          'Active products cannot be deleted directly. Move it to Draft first, then click Delete again.',
        confirmText: 'Change to Draft',
        cancelText: 'Keep Active',
        variant: 'warning',
      })
      if (!changeToDraft) return

      setIsPending(true)
      setError(null)
      const statusRes = await toggleProductActive(id, false)
      setIsPending(false)
      if (statusRes.error) {
        setError(statusRes.error)
        return
      }

      toast(`"${name}" moved to Draft. Click Delete again to delete.`, 'success')
      onMovedToDraft?.()
      router.refresh()
      return
    }

    const ok = await confirm({
      title: `Delete "${name}"?`,
      description:
        'Products with existing orders cannot be deleted to preserve order history. Otherwise it will be removed from the catalog.',
      confirmText: 'Delete Product',
      cancelText: 'Keep Product',
      variant: 'danger',
    })

    if (!ok) return

    setIsPending(true)
    setError(null)
    const res = await deleteProduct(id)
    if (res.error) {
      setError(res.error)
    } else {
      toast(`Deleted "${name}".`, 'success')
      router.refresh()
    }
    setIsPending(false)
  }

  return (
    <div className="text-right">
      <button
        id={`delete-product-${id}`}
        type="button"
        disabled={isPending}
        onClick={handleDelete}
        title="Delete product"
        aria-label={`Delete ${name}`}
        className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl border border-transparent text-adm-muted hover:text-adm-danger hover:bg-adm-danger-bg hover:border-adm-danger-border transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
      {error && (
        <p className="mt-1 text-[11px] text-adm-danger break-words max-w-[180px] ml-auto">
          {error}
        </p>
      )}
    </div>
  )
}

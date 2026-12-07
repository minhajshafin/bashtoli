'use client'

import { useActionState, useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, Trash2 } from 'lucide-react'
import {
  createProduct,
  updateProduct,
  type ProductActionState,
} from '@/lib/actions/products'
import { deleteProduct } from '@/lib/actions/product-delete'
import { toggleProductActive } from '@/lib/actions/product-status'
import { slugify } from '@/lib/validations/category'
import { useAdminConfirm } from '@/components/admin/admin-confirm-dialog'
import { useToast } from '@/components/ui/toast'
import { ProductStudioContext } from '@/components/admin/product-studio-context'
import {
  ProductStudioHeader,
  type ProductFormValues,
} from '@/components/admin/product-studio-header'
import { ProductGeneralCard } from '@/components/admin/product-general-card'
import { ProductSidebarCards } from '@/components/admin/product-sidebar-cards'
import type { Database } from '@/lib/supabase/database.types'

type CategoryRow = Database['public']['Tables']['categories']['Row']
type ProductRow = Database['public']['Tables']['products']['Row']

const initialState: ProductActionState = { error: null }

function sameCategorySelection(a: string[], b: string[]): boolean {
  const left = Array.from(new Set(a)).sort()
  const right = Array.from(new Set(b)).sort()
  if (left.length !== right.length) return false
  return left.every((val, idx) => val === right[idx])
}

export function ProductForm({
  mode,
  product,
  categories,
  selectedCategoryIds,
  children,
  bottomSection,
}: {
  mode: 'create' | 'edit'
  product?: ProductRow
  categories: CategoryRow[]
  selectedCategoryIds?: string[]
  children?: React.ReactNode
  bottomSection?: React.ReactNode
}) {
  const router = useRouter()
  const { toast } = useToast()
  const confirm = useAdminConfirm()
  const formRef = useRef<HTMLFormElement>(null)

  const [state, formAction, isPending] = useActionState(
    mode === 'create' ? createProduct : async () => initialState,
    initialState
  )

  const resolvedInitialCategoryIds = Array.from(
    new Set(
      selectedCategoryIds && selectedCategoryIds.length > 0
        ? selectedCategoryIds
        : product?.category_id
          ? [product.category_id]
          : []
    )
  )

  const initialValues: ProductFormValues = {
    name: product?.name ?? '',
    slug: product?.slug ?? '',
    description: product?.description ?? '',
    category_ids: resolvedInitialCategoryIds,
    base_price:
      product?.base_price !== undefined && product?.base_price !== null
        ? String(product.base_price)
        : '',
    active: product?.active ?? false,
    featured: product?.featured ?? false,
    initial_stock_qty: '0',
  }

  const [baselineValues, setBaselineValues] = useState(initialValues)
  const [formData, setFormData] = useState(initialValues)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false)
  const [serverState, setServerState] = useState<ProductActionState>(initialState)
  const [hasVariantChanges, setHasVariantChanges] = useState(false)
  const [resetSignal, setResetSignal] = useState(0)

  const variantSaveHandlerRef = useRef<(() => Promise<boolean>) | null>(null)
  const registerVariantSaveHandler = useCallback(
    (handler: () => Promise<boolean>) => {
      variantSaveHandlerRef.current = handler
    },
    []
  )

  const [prevProductActive, setPrevProductActive] = useState(Boolean(product?.active))
  const [isActiveInDb, setIsActiveInDb] = useState(Boolean(product?.active))
  if (prevProductActive !== Boolean(product?.active)) {
    setPrevProductActive(Boolean(product?.active))
    setIsActiveInDb(Boolean(product?.active))
  }

  const isProductDirty =
    mode === 'create'
      ? formData.name.trim().length > 0 ||
        formData.base_price.length > 0 ||
        formData.category_ids.length > 0
      : formData.name !== baselineValues.name ||
        formData.slug !== baselineValues.slug ||
        formData.description !== baselineValues.description ||
        !sameCategorySelection(formData.category_ids, baselineValues.category_ids) ||
        formData.base_price !== baselineValues.base_price ||
        formData.active !== baselineValues.active ||
        formData.featured !== baselineValues.featured

  const serverBaselineSignature =
    mode === 'edit' && product
      ? `${product.id}|${product.name}|${product.slug}|${product.description ?? ''}|${product.base_price}|${product.active}|${product.featured}|${resolvedInitialCategoryIds.join(',')}`
      : ''
  const [prevServerSignature, setPrevServerSignature] = useState(serverBaselineSignature)
  if (mode === 'edit' && prevServerSignature !== serverBaselineSignature) {
    setPrevServerSignature(serverBaselineSignature)
    setBaselineValues(initialValues)
    if (!isProductDirty) {
      setFormData(initialValues)
    }
  }

  const isDirty = mode === 'create' ? isProductDirty : isProductDirty || hasVariantChanges

  const activeError = mode === 'create' ? state.error : serverState.error
  const activeFieldErrors =
    mode === 'create' ? state.fieldErrors : serverState.fieldErrors

  useEffect(() => {
    try {
      const msg = sessionStorage.getItem('admin_product_toast')
      if (msg) {
        sessionStorage.removeItem('admin_product_toast')
        toast(msg, 'success')
      }
    } catch {
      // Ignore storage errors
    }
  }, [toast])

  useEffect(() => {
    if (activeError || activeFieldErrors) {
      try {
        sessionStorage.removeItem('admin_product_toast')
      } catch {
        // Ignore storage errors
      }
    }
  }, [activeError, activeFieldErrors])

  function handleNameChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value
    setFormData((prev) => ({
      ...prev,
      name: val,
      slug: mode === 'create' && !slugManuallyEdited ? slugify(val) : prev.slug,
    }))
  }

  function handleSlugChange(e: React.ChangeEvent<HTMLInputElement>) {
    setSlugManuallyEdited(true)
    setFormData((prev) => ({ ...prev, slug: e.target.value }))
  }

  function handleFieldChange<K extends keyof ProductFormValues>(
    field: K,
    value: ProductFormValues[K]
  ) {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  function handleDiscard() {
    setFormData(baselineValues)
    setSlugManuallyEdited(false)
    setServerState(initialState)
    setResetSignal((prev) => prev + 1)
    setHasVariantChanges(false)
  }

  function handleSubmit() {
    try {
      sessionStorage.setItem(
        'admin_product_toast',
        'Product created successfully! You can now add images, manage options, and adjust variants.'
      )
    } catch {
      // Ignore storage errors
    }
  }

  async function handleUnifiedSave(e?: React.FormEvent) {
    if (e) e.preventDefault()

    if (mode === 'create') {
      formRef.current?.requestSubmit()
      return
    }

    setIsSaving(true)
    let variantSuccess = true
    let productSuccess = true

    if (hasVariantChanges && variantSaveHandlerRef.current) {
      variantSuccess = await variantSaveHandlerRef.current()
    }

    if (isProductDirty && product) {
      const fd = new FormData()
      fd.set('id', product.id)
      fd.set('name', formData.name)
      fd.set('slug', formData.slug)
      fd.set('description', formData.description)
      fd.set('category_ids_present', '1')
      for (const categoryId of formData.category_ids) {
        fd.append('category_ids', categoryId)
      }
      fd.set('base_price', formData.base_price)
      if (formData.active) fd.set('active', 'on')
      if (formData.featured) fd.set('featured', 'on')

      const res = await updateProduct({ error: null }, fd)
      if (res.error || res.fieldErrors) {
        productSuccess = false
        setServerState(res)
      } else {
        setBaselineValues(formData)
        setIsActiveInDb(formData.active)
        setServerState(initialState)
      }
    }

    setIsSaving(false)

    if (variantSuccess && productSuccess) {
      if (isProductDirty && hasVariantChanges) {
        toast('Product and variants updated successfully.', 'success')
      } else if (isProductDirty) {
        toast('Product details updated successfully.', 'success')
      } else if (hasVariantChanges) {
        toast('Variants updated successfully.', 'success')
      }
      router.refresh()
    } else if (!productSuccess) {
      toast('Failed to save product details. Please check the errors.', 'error')
    } else if (!variantSuccess) {
      toast('Failed to save variant changes.', 'error')
    }
  }

  async function handleDeleteProduct() {
    if (!product) return

    if (isActiveInDb) {
      const changeToDraft = await confirm({
        title: `Change "${product.name}" to Draft first?`,
        description:
          'Active products cannot be deleted directly. Change it to Draft first, then click Delete Product again to remove it.',
        confirmText: 'Change to Draft',
        cancelText: 'Keep Active',
        variant: 'warning',
      })

      if (!changeToDraft) return

      setIsDeleting(true)
      const statusRes = await toggleProductActive(product.id, false)
      setIsDeleting(false)

      if (statusRes.error) {
        toast(statusRes.error, 'error')
        return
      }

      setIsActiveInDb(false)
      setFormData((prev) => ({ ...prev, active: false }))
      setBaselineValues((prev) => ({ ...prev, active: false }))
      toast(`"${product.name}" moved to Draft. Click Delete Product to delete.`, 'success')
      router.refresh()
      return
    }

    const ok = await confirm({
      title: `Delete product "${product.name}"?`,
      description:
        'Products with existing customer orders cannot be deleted and will be kept as Draft. Otherwise, this product will be permanently removed from the catalog.',
      confirmText: 'Delete Product',
      cancelText: 'Keep Product',
      variant: 'danger',
    })

    if (!ok) return

    setIsDeleting(true)
    const res = await deleteProduct(product.id)
    if (res.error) {
      toast(res.error, 'error')
      setIsDeleting(false)
    } else {
      toast('Product deleted successfully.', 'success')
      router.push('/admin/products')
      router.refresh()
    }
  }

  const submitLabel = mode === 'create' ? 'Create Product' : 'Save Changes'

  return (
    <ProductStudioContext.Provider
      value={{
        hasVariantChanges,
        setHasVariantChanges,
        registerVariantSaveHandler,
        resetSignal,
      }}
    >
      <form
        ref={formRef}
        action={mode === 'create' ? formAction : undefined}
        onSubmit={mode === 'edit' ? handleUnifiedSave : handleSubmit}
        className="space-y-4 sm:space-y-5"
      >
        {mode === 'edit' && product && (
          <input type="hidden" name="id" value={product.id} />
        )}

        <ProductStudioHeader
          mode={mode}
          product={product}
          formData={formData}
          isDirty={isDirty}
          isPending={isPending}
          isSaving={isSaving}
          submitLabel={submitLabel}
          onCancelCreate={() => router.push('/admin/products')}
          onDiscard={handleDiscard}
          onUnifiedSave={() => handleUnifiedSave()}
        />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5 items-start max-w-7xl mx-auto">
          <div className="lg:col-span-2 space-y-4 sm:space-y-5 min-w-0">
            {activeError && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-2xl border border-adm-danger-border bg-adm-danger-bg p-3.5 text-sm text-adm-danger shadow-subtle"
              >
                <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-bold">{activeError}</p>
                  {activeFieldErrors && (
                    <ul className="list-disc list-inside text-xs space-y-0.5">
                      {Object.entries(activeFieldErrors).map(([field, msgs]) => (
                        <li key={field}>
                          <span className="capitalize">{field.replace('_', ' ')}</span>:{' '}
                          {msgs?.join(', ')}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            <ProductGeneralCard
              formData={formData}
              activeFieldErrors={activeFieldErrors}
              onNameChange={handleNameChange}
              onSlugChange={handleSlugChange}
              onDescriptionChange={(val) => handleFieldChange('description', val)}
            />

            {children && (
              <div key={`left-${resetSignal}`} className="space-y-4 sm:space-y-5">
                {children}
              </div>
            )}
          </div>

          <ProductSidebarCards
            mode={mode}
            product={product}
            categories={categories}
            formData={formData}
            activeFieldErrors={activeFieldErrors}
            isDeleting={isDeleting}
            onFieldChange={handleFieldChange}
            onDeleteProduct={handleDeleteProduct}
          />

          {bottomSection && (
            <div key={`bottom-${resetSignal}`} className="lg:col-span-3 min-w-0">
              {bottomSection}
            </div>
          )}
        </div>

        {mode === 'edit' && product && (
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-adm-danger-border/60 bg-adm-danger-bg/30 px-4 py-3">
            <p className="text-xs text-adm-fg-2">
              <span className="font-semibold text-adm-danger">Delete product:</span>{' '}
              {isActiveInDb
                ? 'Active products must be switched to Draft before permanent removal.'
                : 'Permanently remove this draft product from the catalog.'}
            </p>
            <button
              type="button"
              onClick={handleDeleteProduct}
              disabled={isDeleting}
              className="admin-touch-control inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-adm-danger-border bg-adm-surface text-xs font-semibold text-adm-danger hover:bg-adm-danger hover:text-adm-danger-fg transition-colors disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {isDeleting ? 'Deleting...' : 'Delete Product'}
            </button>
          </div>
        )}
      </form>
    </ProductStudioContext.Provider>
  )
}

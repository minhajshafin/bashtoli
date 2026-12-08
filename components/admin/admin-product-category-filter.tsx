'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Database } from '@/lib/supabase/database.types'

type CategoryRow = Database['public']['Tables']['categories']['Row']

interface AdminProductCategoryFilterProps {
  categories: CategoryRow[]
  currentCategory: string
  currentStatus: string
  currentSearch: string
}

export function AdminProductCategoryFilter({
  categories,
  currentCategory,
  currentStatus,
  currentSearch,
}: AdminProductCategoryFilterProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  const handleChange = (nextCategory: string) => {
    const params = new URLSearchParams()
    if (currentStatus && currentStatus !== 'all') {
      params.set('status', currentStatus)
    }
    if (currentSearch.trim()) {
      params.set('search', currentSearch.trim())
    }
    if (nextCategory && nextCategory !== 'all') {
      params.set('category', nextCategory)
    }
    params.set('page', '1')

    startTransition(() => {
      router.push(`/admin/products?${params.toString()}`)
    })
  }

  return (
    <div className="shrink-0">
      <label htmlFor="admin-products-category" className="sr-only">
        Filter products by category
      </label>
      <select
        id="admin-products-category"
        aria-label="Filter products by category"
        value={currentCategory || 'all'}
        disabled={isPending}
        onChange={(e) => handleChange(e.target.value)}
        className="w-full sm:w-auto min-h-[44px] rounded-xl border border-adm-input-border bg-adm-surface px-3.5 py-2 text-xs sm:text-sm font-medium text-adm-fg focus-visible:outline-2 focus-visible:outline-adm-accent focus-visible:outline-offset-1 cursor-pointer disabled:opacity-60"
      >
        <option value="all">All Categories</option>
        <option value="uncategorized">Uncategorized</option>
        {categories.map((cat) => (
          <option key={cat.id} value={cat.slug}>
            {cat.name}
          </option>
        ))}
      </select>
    </div>
  )
}

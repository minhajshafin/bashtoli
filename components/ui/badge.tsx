import React from 'react'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'accent' | 'forest' | 'success' | 'warning' | 'danger'
  size?: 'sm' | 'md'
}

/**
 * Standardized Bashtoli Badge Primitive (Phase 2 Step 2)
 */
export function Badge({
  variant = 'default',
  size = 'md',
  className = '',
  children,
  ...props
}: BadgeProps) {
  const sizeClasses = {
    sm: 'px-2 py-0.5 text-[9px]',
    md: 'px-2.5 py-0.5 text-[10px] sm:text-[11px]',
  }[size]

  const variantClasses = {
    default: 'bg-cream-100 text-forest-800 border border-forest-900/10',
    accent: 'bg-gold-200/60 text-gold-700 border border-gold-400/40 font-semibold',
    forest: 'bg-forest-900 text-cream-50 border border-forest-800',
    success: 'bg-forest-500/10 text-forest-700 border border-forest-500/20',
    warning: 'bg-gold-200/75 text-gold-800 border border-gold-600/45',
    danger: 'bg-btn-danger-bg/10 text-btn-danger-bg border border-btn-danger-border/30',
  }[variant]

  return (
    <span
      className={`inline-flex items-center font-sans font-medium uppercase tracking-wider rounded-pill ${sizeClasses} ${variantClasses} ${className}`}
      {...props}
    >
      {children}
    </span>
  )
}

export interface LowStockBadgeProps {
  count: number
  surface?: 'light' | 'dark'
  size?: 'xs' | 'sm'
  className?: string
}

/**
 * Contrast-audited low-stock indicator pill shared across storefront product cards,
 * wishlist cards, and search result rows (zero backdrop-filter, motion-safe dot).
 */
export function LowStockBadge({
  count,
  surface = 'light',
  size = 'sm',
  className = '',
}: LowStockBadgeProps) {
  const surfaceClasses =
    surface === 'dark'
      ? 'border-gold-400/40 bg-gold-500/20 text-gold-300'
      : 'border-gold-600/50 bg-cream-50/95 text-gold-800 shadow-2xs'
  const dotClasses =
    surface === 'dark'
      ? 'bg-gold-300'
      : 'bg-btn-warning-bg'
  const sizeClasses =
    size === 'xs'
      ? 'px-2 py-0.5 text-[9px] gap-1'
      : 'px-2.5 py-0.5 text-[10px] gap-1.5'

  return (
    <span
      aria-label={`Low stock: only ${count} left`}
      className={`inline-flex items-center rounded-full border font-sans font-semibold tracking-wide whitespace-nowrap ${sizeClasses} ${surfaceClasses} ${className}`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full motion-safe:animate-pulse ${dotClasses}`}
        aria-hidden="true"
      />
      <span>Only {count} left</span>
    </span>
  )
}

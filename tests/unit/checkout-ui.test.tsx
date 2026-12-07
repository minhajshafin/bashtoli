import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { CartItem } from '@/lib/cart/guest-cart'

const mockUseCart = vi.fn()
const mockGetUser = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))

vi.mock('next/server', () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('next/image', () => ({
  default: (
    props: React.ImgHTMLAttributes<HTMLImageElement> & {
      fill?: boolean
      priority?: boolean
      sizes?: string
    }
  ) => {
    const { fill: _fill, priority: _priority, sizes: _sizes, ...rest } = props
    void _fill
    void _priority
    void _sizes
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />
  },
}))

vi.mock('@/lib/cart/cart-context', () => ({
  useCart: () => mockUseCart(),
}))

vi.mock('@/lib/queries/cart', () => ({
  checkCartItemsAvailability: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/actions/checkout', () => ({
  submitCheckout: vi.fn().mockResolvedValue({ orderNumber: 'ORD-20261207-0001' }),
}))

vi.mock('@/lib/utils/run-when-idle', () => ({
  runWhenIdle: () => () => {},
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}))

import { CheckoutForm } from '@/components/storefront/checkout-form'
import CheckoutPage from '@/app/(storefront)/checkout/page'
import { CheckoutPageSkeleton } from '@/components/storefront/skeletons/checkout-skeletons'

const SAMPLE_CART: CartItem[] = [
  {
    variant_id: 'd1111111-1111-1111-1111-111111111111',
    product_id: 'f1111111-1111-1111-1111-111111111111',
    name: 'Classic Ruled Notebook',
    variant_name: 'A5 · Ivory',
    price: 350,
    qty: 2,
    image_url: null,
  },
]

describe('Checkout UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetUser.mockResolvedValue({ data: { user: null } })
    mockUseCart.mockReturnValue({
      cart: SAMPLE_CART,
      isLoaded: true,
      subtotal: 700,
      clearCart: vi.fn(),
    })
  })

  it('renders desktop and mobile checkout CTA buttons with decoded arrows instead of &rarr;', () => {
    const { container } = render(<CheckoutForm />)

    const desktopButton = screen.getByRole('button', {
      name: 'Place Order · Cash on Delivery →',
    })
    const mobileButton = screen.getByRole('button', {
      name: 'Place Order →',
    })

    expect(desktopButton).toBeEnabled()
    expect(mobileButton).toBeEnabled()
    expect(container.textContent).not.toMatch(/&rarr;|&RARR/i)
  })

  it('disables checkout CTA buttons when cart is empty', () => {
    mockUseCart.mockReturnValue({
      cart: [],
      isLoaded: true,
      subtotal: 0,
      clearCart: vi.fn(),
    })

    render(<CheckoutForm />)

    expect(
      screen.getByRole('button', { name: 'Place Order · Cash on Delivery →' })
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Place Order →' })).toBeDisabled()
  })

  it('renders CheckoutPage without the Dispatch & Delivery · Dhaka Shop eyebrow', async () => {
    const ui = await CheckoutPage()
    const { container } = render(ui)

    expect(
      screen.getByRole('heading', { name: 'Checkout · Delivery Details' })
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Return to Shopping Bag' })).toHaveAttribute(
      'href',
      '/bag'
    )
    expect(screen.queryByText(/Dispatch\s*&\s*Delivery/i)).not.toBeInTheDocument()
    expect(container.textContent).not.toContain('Dispatch & Delivery · Dhaka Shop')
  })

  it('renders CheckoutPageSkeleton cleanly', () => {
    const { container } = render(<CheckoutPageSkeleton />)
    expect(container.querySelector('.checkout-page-root')).toBeTruthy()
  })
})

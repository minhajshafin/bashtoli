import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const mockRouterPush = vi.fn()
const mockRouterReplace = vi.fn()
const mockRouterRefresh = vi.fn()
const mockUpdateOrderStatusAction = vi.fn()
const mockBulkUpdateOrderStatusAction = vi.fn()
const mockDownloadOrdersCSV = vi.fn()
const mockDemoteUserAction = vi.fn()
const mockPromoteUserAction = vi.fn()
const mockToggleProductActive = vi.fn()
const mockToggleProductFeatured = vi.fn()
const mockDeleteProduct = vi.fn()
const mockDeleteCategory = vi.fn()
const mockUpdateLowStockThresholdAction = vi.fn()
const mockClipboardWriteText = vi.fn()

let currentSearchParams = ''

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterReplace,
    refresh: mockRouterRefresh,
  }),
  usePathname: () => '/admin/orders',
  useSearchParams: () => new URLSearchParams(currentSearchParams),
}))

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode
    href: string
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('@/lib/actions/order-status', () => ({
  updateOrderStatusAction: (...args: unknown[]) => mockUpdateOrderStatusAction(...args),
  bulkUpdateOrderStatusAction: (...args: unknown[]) =>
    mockBulkUpdateOrderStatusAction(...args),
}))

vi.mock('@/lib/utils/order-csv', () => ({
  downloadOrdersCSV: (...args: unknown[]) => mockDownloadOrdersCSV(...args),
}))

vi.mock('@/lib/actions/staff', () => ({
  demoteUserAction: (...args: unknown[]) => mockDemoteUserAction(...args),
  promoteUserAction: (...args: unknown[]) => mockPromoteUserAction(...args),
}))

vi.mock('@/lib/actions/product-status', () => ({
  toggleProductActive: (...args: unknown[]) => mockToggleProductActive(...args),
  toggleProductFeatured: (...args: unknown[]) => mockToggleProductFeatured(...args),
}))

vi.mock('@/lib/actions/product-delete', () => ({
  deleteProduct: (...args: unknown[]) => mockDeleteProduct(...args),
}))

vi.mock('@/lib/actions/categories', () => ({
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: (...args: unknown[]) => mockDeleteCategory(...args),
}))

vi.mock('@/lib/actions/store-settings', () => ({
  updateLowStockThresholdAction: (...args: unknown[]) => mockUpdateLowStockThresholdAction(...args),
}))

import { AdminConfirmDialogProvider } from '@/components/admin/admin-confirm-dialog'
import { ToastProvider } from '@/components/ui/toast'
import { OrderStatusSelect } from '@/components/admin/order-status-select'
import { OrderList } from '@/components/admin/order-list'
import { StaffList } from '@/components/admin/staff-list'
import { PromoteUserForm } from '@/components/admin/promote-user-form'
import {
  SmartStatusToggle,
  FeaturedToggle,
  DeleteProductButton,
} from '@/components/admin/product-row-controls'
import { DeleteCategoryButton } from '@/components/admin/delete-category-button'
import { DashboardStats } from '@/components/admin/dashboard-stats'
import { LowStockList } from '@/components/admin/low-stock-list'
import type { AdminOrderSummary } from '@/lib/queries/orders'
import type { StaffMember } from '@/lib/actions/staff'

function renderWithAdminProviders(ui: React.ReactNode) {
  return render(
    <ToastProvider variant="admin">
      <AdminConfirmDialogProvider>{ui}</AdminConfirmDialogProvider>
    </ToastProvider>
  )
}

const SAMPLE_ORDERS: AdminOrderSummary[] = [
  {
    id: 'ord-1',
    order_number: 'ORD-20261202-0001',
    customer_name: 'Nafis Fuad',
    phone: '01712345678',
    guest_email: 'nafis@example.com',
    fulfillment_type: 'delivery',
    total: 520,
    status: 'pending',
    created_at: '2026-12-02T10:00:00Z',
    item_count: 2,
  },
]

const SAMPLE_STAFF: StaffMember[] = [
  {
    id: 'admin-self',
    role: 'admin',
    full_name: 'Store Owner',
    email: 'owner@bashtoli.com',
    phone: '01711111111',
  },
  {
    id: 'other-admin',
    role: 'admin',
    full_name: 'Co Admin',
    email: 'co@bashtoli.com',
    phone: null,
  },
  {
    id: 'staff-1',
    role: 'staff',
    full_name: 'Tariq Islam',
    email: 'tariq@bashtoli.com',
    phone: '01812345678',
  },
]

describe('Admin UI components', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentSearchParams = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: mockClipboardWriteText.mockResolvedValue(undefined) },
      configurable: true,
    })
  })

  describe('OrderStatusSelect', () => {
    it('shows allowed options per workflow state and locks delivered/cancelled orders', () => {
      renderWithAdminProviders(
        <OrderStatusSelect orderId="ord-1" currentStatus="pending" />
      )

      const select = screen.getByLabelText('Transition Status') as HTMLSelectElement
      expect(Array.from(select.options).map((o) => o.value)).toEqual([
        'pending',
        'confirmed',
        'cancelled',
      ])

      cleanup()
      renderWithAdminProviders(
        <OrderStatusSelect orderId="ord-2" currentStatus="delivered" />
      )

      expect(screen.getByLabelText('Transition Status')).toBeDisabled()
      expect(
        screen.getByText('Order is delivered and cannot be changed further.')
      ).toBeInTheDocument()
    })

    it('requires confirmation before cancelling and rolls back status when action fails', async () => {
      mockUpdateOrderStatusAction.mockResolvedValueOnce({
        error: 'Invalid transition from pending to cancelled.',
      })

      renderWithAdminProviders(<OrderStatusSelect orderId="ord-1" currentStatus="pending" />)

      const select = screen.getByLabelText('Transition Status') as HTMLSelectElement
      fireEvent.change(select, { target: { value: 'cancelled' } })

      // Confirm modal opens and keeping order aborts mutation
      expect(screen.getByText('Cancel this Order?')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Keep Order' }))
      await waitFor(() => {
        expect(screen.queryByText('Cancel this Order?')).not.toBeInTheDocument()
      })
      expect(mockUpdateOrderStatusAction).not.toHaveBeenCalled()

      // Confirm cancellation -> executes action and rolls back on error
      fireEvent.change(select, { target: { value: 'cancelled' } })
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Order' }))

      await waitFor(() => {
        expect(mockUpdateOrderStatusAction).toHaveBeenCalledWith('ord-1', 'cancelled')
      })
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(
          'Invalid transition from pending to cancelled.'
        )
        expect(select.value).toBe('pending')
      })
    })
  })

  describe('OrderList', () => {
    it('pushes search/status filters and pagination query params, exports CSV, and copies order number', () => {
      currentSearchParams = 'page=2'
      renderWithAdminProviders(<OrderList orders={SAMPLE_ORDERS} totalCount={45} pageSize={20} />)

      const searchInput = screen.getByPlaceholderText('Search orders…')
      fireEvent.change(searchInput, { target: { value: 'ORD-20261202-0001' } })
      fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
      expect(mockRouterPush).toHaveBeenCalledWith('/admin/orders?search=ORD-20261202-0001')

      fireEvent.change(screen.getByLabelText('Filter by order status'), {
        target: { value: 'confirmed' },
      })
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/admin/orders?status=confirmed&search=ORD-20261202-0001'
      )

      fireEvent.click(screen.getByRole('button', { name: 'Next' }))
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/admin/orders?page=3&status=confirmed&search=ORD-20261202-0001'
      )

      fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
      expect(mockDownloadOrdersCSV).toHaveBeenCalledWith(SAMPLE_ORDERS)

      fireEvent.click(screen.getByRole('button', { name: 'Copy order number ORD-20261202-0001' }))
      expect(mockClipboardWriteText).toHaveBeenCalledWith('ORD-20261202-0001')
    })

    it('renders empty state and disables Export CSV when orders array is empty', () => {
      renderWithAdminProviders(<OrderList orders={[]} totalCount={0} pageSize={20} />)

      expect(screen.getByText('No orders found')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled()
    })

    it('supports multi-select checkboxes and bulk order status updates with confirmation on Cancel', async () => {
      mockBulkUpdateOrderStatusAction.mockResolvedValue({
        error: null,
        updatedCount: 2,
        unchangedCount: 0,
        skippedCount: 0,
        skippedOrderNumbers: [],
      })

      const twoOrders: AdminOrderSummary[] = [
        { ...SAMPLE_ORDERS[0], id: '11111111-1111-4111-8111-111111111111' },
        {
          ...SAMPLE_ORDERS[0],
          id: '22222222-2222-4222-8222-222222222222',
          order_number: 'ORD-20261202-0002',
          status: 'confirmed',
        },
      ]

      renderWithAdminProviders(
        <OrderList orders={twoOrders} totalCount={2} pageSize={20} />
      )

      fireEvent.click(
        screen.getByRole('checkbox', { name: 'Select all orders on this page' })
      )
      expect(screen.getByText('2 selected')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

      await waitFor(() => {
        expect(mockBulkUpdateOrderStatusAction).toHaveBeenCalledWith({
          orderIds: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'],
          status: 'confirmed',
        })
      })
      expect(mockRouterRefresh).toHaveBeenCalled()

      // Reselect and test Cancel confirmation dialog
      fireEvent.click(
        screen.getByRole('checkbox', { name: 'Select order ORD-20261202-0001' })
      )
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Orders' }))
      expect(screen.getByText('Cancel 1 order?')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Order' }))

      await waitFor(() => {
        expect(mockBulkUpdateOrderStatusAction).toHaveBeenLastCalledWith({
          orderIds: ['11111111-1111-4111-8111-111111111111'],
          status: 'cancelled',
        })
      })
    })
  })

  describe('StaffList & PromoteUserForm', () => {
    it('locks self and admin accounts and requires confirmation before demoting staff', async () => {
      mockDemoteUserAction.mockResolvedValueOnce({ error: null })

      renderWithAdminProviders(<StaffList staff={SAMPLE_STAFF} currentUserId="admin-self" />)

      expect(screen.getByText('You')).toBeInTheDocument()
      expect(screen.getAllByText('Locked')).toHaveLength(2)

      const demoteButtons = screen.getAllByRole('button', { name: 'Demote' })
      expect(demoteButtons).toHaveLength(1)

      fireEvent.click(demoteButtons[0])
      expect(screen.getByText('Demote Tariq Islam?')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Demote User' }))

      await waitFor(() => {
        expect(mockDemoteUserAction).toHaveBeenCalledWith('staff-1')
        expect(mockRouterRefresh).toHaveBeenCalled()
      })
      expect(screen.getByRole('status')).toHaveTextContent(
        'Tariq Islam has been demoted successfully.'
      )
    })

    it('PromoteUserForm displays success feedback and field/top-level errors from server action', async () => {
      mockPromoteUserAction.mockResolvedValueOnce({ error: null, success: true })

      renderWithAdminProviders(<PromoteUserForm />)

      const emailInput = screen.getByLabelText('Account Email') as HTMLInputElement
      fireEvent.change(emailInput, { target: { value: 'newstaff@example.com' } })
      fireEvent.click(screen.getByRole('button', { name: 'Add Staff' }))

      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('User promoted to staff.')
      })
      expect(mockPromoteUserAction).toHaveBeenCalledTimes(1)

      mockPromoteUserAction.mockResolvedValueOnce({
        error: 'Please fix the errors below.',
        fieldErrors: { email: ['Please enter a valid email address.'] },
      })
      fireEvent.change(emailInput, { target: { value: 'valid-format@example.com' } })
      fireEvent.click(screen.getByRole('button', { name: 'Add Staff' }))

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent('Please fix the errors below.')
        expect(screen.getByText('Please enter a valid email address.')).toBeInTheDocument()
      })
    })
  })

  describe('ProductRowControls & DeleteCategoryButton', () => {
    it('SmartStatusToggle and FeaturedToggle update optimistically and revert with toast on error', async () => {
      mockToggleProductActive.mockResolvedValueOnce({ error: 'Failed to save active flag' })
      mockToggleProductFeatured.mockResolvedValueOnce({ error: null })

      renderWithAdminProviders(
        <>
          <SmartStatusToggle id="p1" name="Brass Pen" active={true} />
          <FeaturedToggle id="p1" name="Brass Pen" featured={false} />
        </>
      )

      const statusSwitch = screen.getByRole('switch', { name: 'Toggle Brass Pen status' })
      expect(statusSwitch).toHaveAttribute('aria-checked', 'true')
      fireEvent.click(statusSwitch)

      await waitFor(() => {
        expect(mockToggleProductActive).toHaveBeenCalledWith('p1', false)
      })
      await waitFor(() => {
        expect(statusSwitch).toHaveAttribute('aria-checked', 'true')
        expect(screen.getByText('Failed to save active flag')).toBeInTheDocument()
      })

      const featSwitch = screen.getByRole('switch', { name: 'Toggle Brass Pen featured' })
      expect(featSwitch).toHaveAttribute('aria-checked', 'false')
      fireEvent.click(featSwitch)

      await waitFor(() => {
        expect(mockToggleProductFeatured).toHaveBeenCalledWith('p1', true)
      })
      expect(featSwitch).toHaveAttribute('aria-checked', 'true')
    })

    it('DeleteProductButton & DeleteCategoryButton enforce constraints and confirmation before deleting', async () => {
      mockDeleteProduct.mockResolvedValueOnce({
        error: 'Cannot delete: product appears in existing orders.',
      })
      mockDeleteCategory.mockResolvedValueOnce({ error: null })

      renderWithAdminProviders(
        <>
          <DeleteProductButton id="p1" name="Brass Pen" />
          <DeleteCategoryButton id="c-used" name="Notebooks" productCount={4} />
          <DeleteCategoryButton id="c-empty" name="Old Category" productCount={0} />
        </>
      )

      expect(screen.getByRole('button', { name: 'Delete Notebooks' })).toBeDisabled()

      fireEvent.click(screen.getByRole('button', { name: 'Delete Brass Pen' }))
      const confirmDialog = document.querySelector('dialog.admin-dialog')
      expect(confirmDialog).toHaveClass('admin-theme', 'admin-dialog')
      fireEvent.click(screen.getByRole('button', { name: 'Delete Product' }))
      await waitFor(() => {
        expect(mockDeleteProduct).toHaveBeenCalledWith('p1')
        expect(
          screen.getByText('Cannot delete: product appears in existing orders.')
        ).toBeInTheDocument()
      })

      fireEvent.click(screen.getByRole('button', { name: 'Delete Old Category' }))
      fireEvent.click(screen.getByRole('button', { name: 'Delete Category' }))
      await waitFor(() => {
        expect(mockDeleteCategory).toHaveBeenCalledTimes(1)
      })
      const fd = mockDeleteCategory.mock.calls[0][1] as FormData
      expect(fd.get('id')).toBe('c-empty')
    })
  })

  describe('LowStockList & DashboardStats', () => {
    it('persists threshold updates/resets via Server Action, surfaces errors, and copies SKU safely', async () => {
      mockClipboardWriteText.mockResolvedValue(undefined)
      mockUpdateLowStockThresholdAction.mockResolvedValueOnce({
        success: true,
        threshold: 12,
        error: null,
      })
      const items = [
        {
          id: 'v-1',
          product_id: 'p-1',
          product_name: 'Fountain Pen',
          sku: 'PEN-001',
          stock_qty: 2,
          option_values: { Nib: 'Fine' },
        },
      ]

      const { rerender } = renderWithAdminProviders(
        <LowStockList items={items} threshold={5} />
      )

      const thresholdInput = screen.getByLabelText('Threshold') as HTMLInputElement
      expect(thresholdInput).toHaveValue(5)

      fireEvent.change(thresholdInput, { target: { value: '12' } })
      fireEvent.click(screen.getByRole('button', { name: 'Update' }))

      await waitFor(() => {
        expect(mockUpdateLowStockThresholdAction).toHaveBeenCalledWith(12)
        expect(mockRouterRefresh).toHaveBeenCalledTimes(1)
        expect(screen.getByText('Low-stock threshold updated to 12 units.')).toBeInTheDocument()
      })
      expect(mockRouterPush).not.toHaveBeenCalled()

      rerender(
        <ToastProvider variant="admin">
          <AdminConfirmDialogProvider>
            <LowStockList items={items} threshold={12} />
          </AdminConfirmDialogProvider>
        </ToastProvider>
      )
      expect(screen.getByLabelText('Threshold')).toHaveValue(12)

      mockUpdateLowStockThresholdAction.mockResolvedValueOnce({
        success: false,
        error: 'Database setup required.',
      })
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
      await waitFor(() => {
        expect(mockUpdateLowStockThresholdAction).toHaveBeenCalledWith(5)
        const inlineAlert = screen
          .getAllByRole('alert')
          .find((el) => el.tagName === 'P')
        expect(inlineAlert).toHaveTextContent('Database setup required.')
        expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled()
      })

      mockUpdateLowStockThresholdAction.mockResolvedValueOnce({
        success: true,
        threshold: 5,
        error: null,
      })
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
      await waitFor(() => {
        expect(mockUpdateLowStockThresholdAction).toHaveBeenCalledTimes(3)
        expect(mockRouterRefresh).toHaveBeenCalledTimes(2)
      })

      rerender(
        <ToastProvider variant="admin">
          <AdminConfirmDialogProvider>
            <LowStockList items={items} threshold={5} />
          </AdminConfirmDialogProvider>
        </ToastProvider>
      )
      expect(screen.getByLabelText('Threshold')).toHaveValue(5)

      fireEvent.click(screen.getByRole('button', { name: 'Copy SKU PEN-001' }))
      await waitFor(() => {
        expect(mockClipboardWriteText).toHaveBeenCalledWith('PEN-001')
      })
    })

    it('renders explicit error states on LowStockList and DashboardStats instead of false healthy indicators', () => {
      renderWithAdminProviders(
        <>
          <DashboardStats
            metrics={{
              todayOrderCount: 0,
              todayRevenue: 0,
              pendingOrderCount: 0,
              lowStockCount: 0,
              error: 'database timeout',
            }}
          />
          <LowStockList items={[]} threshold={5} error="database timeout" />
        </>
      )

      expect(screen.getByText('Failed to load low stock alerts')).toBeInTheDocument()
      expect(screen.getByText('database timeout')).toBeInTheDocument()
      expect(screen.queryByText('All stock levels are healthy')).not.toBeInTheDocument()
      expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4)
    })
  })
})

// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockSend = vi.fn()
const mockResendCtor = vi.fn()

vi.mock('resend', () => ({
  Resend: class MockResend {
    emails = {
      send: (...args: unknown[]) => mockSend(...args),
    }

    constructor(apiKey: string) {
      mockResendCtor(apiKey)
    }
  },
}))

const SAMPLE_ORDER = {
  order_number: 'ORD-20261202-0042',
  access_token: 'tok-abc-123',
  customer_name: 'Ayesha Siddika',
  phone: '01712345678',
  guest_email: 'ayesha@example.com',
  address: 'House 12, Road 4, Dhanmondi, Dhaka',
  fulfillment_type: 'delivery',
  delivery_zone: 'inside_dhaka',
  delivery_fee: 70,
  subtotal: 450,
  total: 520,
}

const SAMPLE_ITEMS = [
  {
    variant_id: 'd1111111-1111-1111-1111-111111111111',
    product_id: 'f1111111-1111-1111-1111-111111111111',
    qty: 2,
    product_name: 'Brass Fountain Pen (Fine)',
    price_at_purchase: 225,
  },
]

describe('Resend email client & templates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    vi.unstubAllEnvs()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    mockSend.mockResolvedValue({ data: { id: 'email-msg-1' }, error: null })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('exports resend=null when RESEND_API_KEY is missing or dummy, and instantiates Resend for real keys', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    const missingMod = await import('@/lib/email/resend')
    expect(missingMod.resend).toBeNull()
    expect(mockResendCtor).not.toHaveBeenCalled()

    vi.resetModules()
    vi.stubEnv('RESEND_API_KEY', 're_dummy_api_key_for_testing')
    const dummyMod = await import('@/lib/email/resend')
    expect(dummyMod.resend).toBeNull()
    expect(mockResendCtor).not.toHaveBeenCalled()

    vi.resetModules()
    vi.stubEnv('RESEND_API_KEY', 're_test_live_12345')
    const liveMod = await import('@/lib/email/resend')
    expect(liveMod.resend).not.toBeNull()
    expect(mockResendCtor).toHaveBeenCalledWith('re_test_live_12345')
  })

  it('sendOrderEmails skips silently in non-production and throws in production when unconfigured', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    vi.stubEnv('NODE_ENV', 'test')
    const devMod = await import('@/lib/email/resend')
    await expect(devMod.sendOrderEmails(SAMPLE_ORDER, SAMPLE_ITEMS)).resolves.toBeUndefined()
    expect(mockSend).not.toHaveBeenCalled()

    vi.resetModules()
    vi.stubEnv('RESEND_API_KEY', '')
    vi.stubEnv('NODE_ENV', 'production')
    const prodMod = await import('@/lib/email/resend')
    await expect(prodMod.sendOrderEmails(SAMPLE_ORDER, SAMPLE_ITEMS)).rejects.toThrow()
  })

  it('sendOrderEmails sends both admin alert and customer confirmation, and skips customer email when guest_email is blank', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_real_key')
    vi.stubEnv('ADMIN_NOTIFICATION_EMAIL', 'ops@bashtoli.test')
    vi.stubEnv('RESEND_FROM_EMAIL', 'Bashtoli Store <orders@bashtoli.test>')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://shop.bashtoli.test')

    const mod = await import('@/lib/email/resend')

    await mod.sendOrderEmails(SAMPLE_ORDER, SAMPLE_ITEMS)
    expect(mockSend).toHaveBeenCalledTimes(2)

    const [adminPayload, customerPayload] = mockSend.mock.calls.map(
      (call) => call[0] as { from: string; to: string; subject: string; html: string }
    )
    expect(adminPayload.from).toBe('Bashtoli Store <orders@bashtoli.test>')
    expect(adminPayload.to).toBe('ops@bashtoli.test')
    expect(adminPayload.subject).toContain('ORD-20261202-0042')
    expect(adminPayload.html).toContain('Brass Fountain Pen (Fine)')
    expect(adminPayload.html).toContain('Ayesha Siddika')

    expect(customerPayload.to).toBe('ayesha@example.com')
    expect(customerPayload.subject).toContain('ORD-20261202-0042')
    expect(customerPayload.html).toContain('https://shop.bashtoli.test/order/ORD-20261202-0042')
    expect(customerPayload.html).toContain('tok-abc-123')

    mockSend.mockClear()
    await mod.sendOrderEmails({ ...SAMPLE_ORDER, guest_email: '   ' }, SAMPLE_ITEMS)
    expect(mockSend).toHaveBeenCalledTimes(1)
    expect((mockSend.mock.calls[0][0] as { to: string }).to).toBe('ops@bashtoli.test')
  })

  it('replaces webmail RESEND_FROM_EMAIL domains with onboarding@resend.dev and absorbs send rejections via Promise.allSettled', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_real_key')
    vi.stubEnv('RESEND_FROM_EMAIL', 'myshop@gmail.com')
    vi.stubEnv('ADMIN_NOTIFICATION_EMAIL', 'ops@bashtoli.test')

    mockSend.mockRejectedValueOnce(new Error('Resend transient failure'))
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'Customer bounce' } })

    const mod = await import('@/lib/email/resend')
    await expect(mod.sendOrderEmails(SAMPLE_ORDER, SAMPLE_ITEMS)).resolves.toBeUndefined()

    expect(mockSend).toHaveBeenCalledTimes(2)
    expect((mockSend.mock.calls[0][0] as { from: string }).from).toBe('onboarding@resend.dev')
  })

  it('sendSuggestionEmail resolves recipient precedence, sets replyTo only for valid emails, and handles unconfigured/error cases', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    vi.stubEnv('NODE_ENV', 'test')
    const devMod = await import('@/lib/email/resend')
    expect(
      await devMod.sendSuggestionEmail({ suggestion: 'Carry fountain pen nibs please.' })
    ).toEqual({ success: true })

    vi.resetModules()
    vi.stubEnv('RESEND_API_KEY', '')
    vi.stubEnv('NODE_ENV', 'production')
    const prodMod = await import('@/lib/email/resend')
    await expect(
      prodMod.sendSuggestionEmail({ suggestion: 'Carry fountain pen nibs please.' })
    ).rejects.toThrow()

    vi.resetModules()
    vi.stubEnv('RESEND_API_KEY', 're_test_real_key')
    vi.stubEnv('ADMIN_NOTIFICATION_EMAIL', 'admin-fallback@bashtoli.test')
    vi.stubEnv('SUGGESTION_RECIPIENT_EMAIL', 'curation@bashtoli.test')
    const liveMod = await import('@/lib/email/resend')

    const resEmail = await liveMod.sendSuggestionEmail({
      name: 'Nafis',
      contact: 'nafis@example.com',
      suggestion: 'Stock Rhodia pads',
    })
    expect(resEmail).toEqual({ success: true })
    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'curation@bashtoli.test',
        replyTo: 'nafis@example.com',
      })
    )

    mockSend.mockClear()
    await liveMod.sendSuggestionEmail({
      contact: '01712345678',
      suggestion: 'More sketchbook sizes',
    })
    expect((mockSend.mock.calls[0][0] as { replyTo?: string }).replyTo).toBeUndefined()

    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'rate limited' } })
    const resApiErr = await liveMod.sendSuggestionEmail({
      suggestion: 'More fountain pens',
    })
    expect(resApiErr).toEqual({ success: false, error: 'rate limited' })

    mockSend.mockRejectedValueOnce(new Error('socket hang up'))
    const resThrown = await liveMod.sendSuggestionEmail({
      suggestion: 'More brass clips',
    })
    expect(resThrown).toEqual({ success: false, error: 'socket hang up' })
  })
})

/**
 * lib/supabase/rate-limit.ts
 *
 * Production-grade rate limiting using Upstash Redis + @upstash/ratelimit.
 * Falls back gracefully (allow-through) when env vars are not configured,
 * so the app works in development without a Redis instance.
 *
 * Setup (production):
 *   1. Create a Redis database at https://console.upstash.com
 *   2. Add to your environment:
 *        UPSTASH_REDIS_REST_URL=https://...upstash.io
 *        UPSTASH_REDIS_REST_TOKEN=...
 *
 * Limits defined here:
 *   auth       — 20 requests / 60 s per IP (login, signup, otp, password reset)
 *   otp-verify — 5 attempts / 15 m per hashed email
 *   otp-send   — 5 sends / 15 m per hashed email
 *   order      — 5 requests / 60 s per IP  (guest order lookup)
 *   checkout   — 5 requests / 60 s per IP  (order placement)
 *   search     — 30 requests / 60 s per IP (catalog product search)
 *   catalog    — 60 requests / 60 s per IP (storefront catalog pagination batches)
 */

import { Ratelimit } from '@upstash/ratelimit'
import { Redis } from '@upstash/redis'
import type { NextRequest } from 'next/server'

// ── Helpers ───────────────────────────────────────────────────

export function getClientIp(request: Request | NextRequest): string {
  if (!request?.headers || typeof request.headers.get !== 'function') {
    return '127.0.0.1'
  }
  // On Vercel (and most CDN/proxy setups), x-real-ip is set by the edge
  // and cannot be spoofed by the client. Prefer it over x-forwarded-for.
  const realIp = request.headers.get('x-real-ip')
  if (realIp) return realIp

  // x-forwarded-for: <client>, <proxy1>, <proxy2>
  // The LAST entry is injected by the trusted edge — earlier entries are
  // client-controlled and can be spoofed. (M-NEW-3)
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) {
    const ips = forwarded.split(',').map((s) => s.trim()).filter(Boolean)
    const ip = ips[ips.length - 1]
    return ip === '::1' ? '127.0.0.1' : ip
  }

  return '127.0.0.1'
}

export function getClientIpFromHeaders(headersList: { get(name: string): string | null }): string {
  if (!headersList || typeof headersList.get !== 'function') {
    return '127.0.0.1'
  }
  const realIp = headersList.get('x-real-ip')
  if (realIp) return realIp

  const forwarded = headersList.get('x-forwarded-for')
  if (forwarded) {
    const ips = forwarded.split(',').map((s) => s.trim()).filter(Boolean)
    const ip = ips[ips.length - 1]
    return ip === '::1' ? '127.0.0.1' : ip
  }

  return '127.0.0.1'
}

export type RateLimitTarget =
  | NextRequest
  | Request
  | Headers
  | { headers: Headers }
  | { get(name: string): string | null }

function resolveIp(target?: RateLimitTarget): string {
  if (!target) return '127.0.0.1'
  if ('get' in target && typeof target.get === 'function') {
    return getClientIpFromHeaders(target)
  }
  if ('headers' in target && target.headers && typeof target.headers.get === 'function') {
    return getClientIp(target as Request)
  }
  return '127.0.0.1'
}

function isConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL &&
    process.env.UPSTASH_REDIS_REST_TOKEN
  )
}

function assertConfigured(): boolean {
  if (isConfigured()) return true
  if (process.env.NODE_ENV === 'production' && process.env.NEXT_PHASE !== 'phase-production-build') {
    throw new Error('Rate limiting is misconfigured in production: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set.')
  }
  return false
}

// ── Singleton limiters (created once, reused across requests) ─

let authLimiter: Ratelimit | null = null
let otpVerifyLimiter: Ratelimit | null = null
let otpSendLimiter: Ratelimit | null = null
let orderLimiter: Ratelimit | null = null
let checkoutLimiter: Ratelimit | null = null
let searchLimiter: Ratelimit | null = null
let catalogLimiter: Ratelimit | null = null

async function hashIdentifier(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase())
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

function getAuthLimiter(): Ratelimit {
  if (!authLimiter) {
    authLimiter = new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(20, '60 s'),
      prefix: 'rl:auth',
      analytics: false,
    })
  }
  return authLimiter
}

function getOtpVerifyLimiter(): Ratelimit {
  if (!otpVerifyLimiter) {
    otpVerifyLimiter = new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(5, '15 m'),
      prefix: 'rl:otp-verify',
      analytics: false,
    })
  }
  return otpVerifyLimiter
}

function getOtpSendLimiter(): Ratelimit {
  if (!otpSendLimiter) {
    otpSendLimiter = new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(5, '15 m'),
      prefix: 'rl:otp-send',
      analytics: false,
    })
  }
  return otpSendLimiter
}

function getOrderLimiter(): Ratelimit {
  if (!orderLimiter) {
    orderLimiter = new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(5, '60 s'),
      prefix: 'rl:order',
      analytics: false,
    })
  }
  return orderLimiter
}

function getCheckoutLimiter(): Ratelimit {
  if (!checkoutLimiter) {
    checkoutLimiter = new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(5, '60 s'),
      prefix: 'rl:checkout',
      analytics: false,
    })
  }
  return checkoutLimiter
}

function getSearchLimiter(): Ratelimit {
  if (!searchLimiter) {
    searchLimiter = new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(30, '60 s'),
      prefix: 'rl:search',
      analytics: false,
    })
  }
  return searchLimiter
}

function getCatalogLimiter(): Ratelimit {
  if (!catalogLimiter) {
    catalogLimiter = new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(60, '60 s'),
      prefix: 'rl:catalog',
      analytics: false,
    })
  }
  return catalogLimiter
}

// ── Public API ────────────────────────────────────────────────

export type RateLimitResult =
  | { limited: false }
  | { limited: true; retryAfter: number }

async function runLimiter(
  getLimiter: () => Ratelimit,
  key: string,
  tag: string
): Promise<RateLimitResult> {
  if (!assertConfigured()) return { limited: false }

  try {
    const { success, reset } = await getLimiter().limit(key)
    if (success) return { limited: false }
    const retryAfter = Math.ceil((reset - Date.now()) / 1000)
    return { limited: true, retryAfter }
  } catch (err) {
    // If Redis is unreachable, fail open so the site stays up
    console.error(`[rate-limit] ${tag} limiter error:`, err)
    return { limited: false }
  }
}

/**
 * Check the auth rate limit for the given request or headers.
 * Returns `{ limited: false }` when Upstash is not configured (fail-open).
 */
export async function checkAuthRateLimit(
  requestOrHeaders?: RateLimitTarget
): Promise<RateLimitResult> {
  return runLimiter(getAuthLimiter, resolveIp(requestOrHeaders), 'Auth')
}

/**
 * Check the per-email OTP verification rate limit (5 attempts / 15 minutes).
 * Hashes the email with SHA-256 so raw PII is never stored in Redis keys.
 */
export async function checkOtpVerifyRateLimit(email: string): Promise<RateLimitResult> {
  if (!assertConfigured()) return { limited: false }
  const hashedKey = await hashIdentifier(email)
  return runLimiter(getOtpVerifyLimiter, hashedKey, 'OTP verify')
}

/**
 * Check the per-email OTP send/resend rate limit (5 sends / 15 minutes).
 * Hashes the email with SHA-256 so raw PII is never stored in Redis keys.
 */
export async function checkOtpSendRateLimit(email: string): Promise<RateLimitResult> {
  if (!assertConfigured()) return { limited: false }
  const hashedKey = await hashIdentifier(email)
  return runLimiter(getOtpSendLimiter, hashedKey, 'OTP send')
}

/**
 * Check the order-lookup rate limit for the given request or headers.
 * Returns `{ limited: false }` when Upstash is not configured (fail-open).
 */
export async function checkOrderLookupRateLimit(
  requestOrHeaders?: RateLimitTarget
): Promise<RateLimitResult> {
  if (!assertConfigured()) return { limited: false }

  const ip = resolveIp(requestOrHeaders)

  try {
    const { success, reset } = await getOrderLimiter().limit(ip)
    if (success) return { limited: false }
    const retryAfter = Math.ceil((reset - Date.now()) / 1000)
    return { limited: true, retryAfter }
  } catch (err) {
    console.error('[rate-limit] Order limiter error:', err)
    return { limited: false }
  }
}

/**
 * Check the checkout rate limit for the given request or headers.
 * Limits to 5 checkout attempts / 60 s per IP to prevent automated COD flood.
 * Returns `{ limited: false }` when Upstash is not configured (fail-open).
 */
export async function checkCheckoutRateLimit(
  requestOrHeaders?: RateLimitTarget
): Promise<RateLimitResult> {
  if (!assertConfigured()) return { limited: false }

  const ip = resolveIp(requestOrHeaders)

  try {
    const { success, reset } = await getCheckoutLimiter().limit(ip)
    if (success) return { limited: false }
    const retryAfter = Math.ceil((reset - Date.now()) / 1000)
    return { limited: true, retryAfter }
  } catch (err) {
    console.error('[rate-limit] Checkout limiter error:', err)
    return { limited: false }
  }
}

/**
 * Check the search rate limit for the given request or headers.
 * Limits to 30 requests / 60 s per IP (prefix: rl:search) to prevent scraping.
 * Returns `{ limited: false }` when Upstash is not configured (fail-open).
 */
export async function checkSearchRateLimit(
  requestOrHeaders?: Request | NextRequest | { get(name: string): string | null }
): Promise<RateLimitResult> {
  if (!assertConfigured()) return { limited: false }

  let ip = '127.0.0.1'
  if (requestOrHeaders && 'headers' in requestOrHeaders) {
    ip = getClientIp(requestOrHeaders as Request)
  } else if (requestOrHeaders && 'get' in requestOrHeaders) {
    ip = getClientIpFromHeaders(requestOrHeaders)
  }

  try {
    const { success, reset } = await getSearchLimiter().limit(ip)
    if (success) return { limited: false }
    const retryAfter = Math.ceil((reset - Date.now()) / 1000)
    return { limited: true, retryAfter }
  } catch (err) {
    console.error('[rate-limit] Search limiter error:', err)
    return { limited: false }
  }
}

/**
 * Check the storefront catalog rate limit for the given request or headers.
 * Limits to 60 requests / 60 s per IP (prefix: rl:catalog).
 * Returns `{ limited: false }` when Upstash is not configured (fail-open).
 */
export async function checkCatalogRateLimit(
  requestOrHeaders?: RateLimitTarget
): Promise<RateLimitResult> {
  return runLimiter(getCatalogLimiter, resolveIp(requestOrHeaders), 'Catalog')
}

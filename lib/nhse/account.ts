/**
 * Account + entitlement client.
 *
 * Dual path:
 *   1. FastAPI /auth (existing workspace profiles) when a remote engine URL is set.
 *   2. Optional Supabase Auth REST (email/password) when NEXT_PUBLIC_SUPABASE_* is baked in.
 *
 * Billing:
 *   On-device NHSE is always free.
 *   Remote engine submit locks only when Stripe is configured AND tier is free.
 *   Unconfigured Stripe → engines_unlocked=true (zero-cost local / Capacitor testing).
 */

import { getRemoteEngineUrl } from "./remote-client"
import { publicApiBase, publicSupabaseAnonKey, publicSupabaseUrl } from "./public-env"

const SESSION_KEY = "nhse.account.session"

export type AccountUser = {
  id: string
  email: string
  display_name?: string
}

export type AccountSession = {
  provider: "engine" | "supabase"
  token: string
  user: AccountUser
}

export type Entitlement = {
  authenticated: boolean
  user: AccountUser | null
  status: string
  tier: "free" | "trial" | "pro"
  currentPeriodEnd: number | null
  enginesUnlocked: boolean
  billingConfigured: boolean
  onDeviceAlwaysFree: true
}

export type AccountResult<T> = { ok: true; data: T } | { ok: false; error: string }

function engineBase(): string | null {
  return publicApiBase() ?? getRemoteEngineUrl()
}

export function readSession(): AccountSession | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as AccountSession
    if (!parsed?.token || !parsed?.user?.id) return null
    return parsed
  } catch {
    return null
  }
}

export function writeSession(session: AccountSession | null): void {
  if (typeof window === "undefined") return
  if (!session) {
    window.localStorage.removeItem(SESSION_KEY)
    return
  }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

export function signOut(): void {
  writeSession(null)
}

async function requestJson<T>(
  url: string,
  init: RequestInit,
  timeoutMs = 12_000,
): Promise<AccountResult<T>> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    const text = await response.text()
    let body: unknown = null
    if (text) {
      try {
        body = JSON.parse(text) as unknown
      } catch {
        body = { raw: text }
      }
    }
    if (!response.ok) {
      const detail =
        body && typeof body === "object" && body !== null && "detail" in body
          ? String((body as { detail: unknown }).detail)
          : `${response.status} ${response.statusText}`
      return { ok: false, error: detail }
    }
    return { ok: true, data: body as T }
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") {
      return { ok: false, error: `Timed out after ${timeoutMs}ms` }
    }
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  } finally {
    clearTimeout(timer)
  }
}

export async function registerEngine(args: {
  email: string
  password: string
  displayName?: string
}): Promise<AccountResult<AccountSession>> {
  const base = engineBase()
  if (!base) return { ok: false, error: "Configure a remote engine URL first (Remote tab)." }
  const result = await requestJson<{ user: AccountUser; token: string }>(`${base}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: args.email,
      password: args.password,
      display_name: args.displayName ?? "",
    }),
  })
  if (!result.ok) return result
  const session: AccountSession = {
    provider: "engine",
    token: result.data.token,
    user: result.data.user,
  }
  writeSession(session)
  return { ok: true, data: session }
}

export async function loginEngine(args: {
  email: string
  password: string
}): Promise<AccountResult<AccountSession>> {
  const base = engineBase()
  if (!base) return { ok: false, error: "Configure a remote engine URL first (Remote tab)." }
  const result = await requestJson<{ user: AccountUser; token: string }>(`${base}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: args.email, password: args.password }),
  })
  if (!result.ok) return result
  const session: AccountSession = {
    provider: "engine",
    token: result.data.token,
    user: result.data.user,
  }
  writeSession(session)
  return { ok: true, data: session }
}

export async function loginSupabase(args: {
  email: string
  password: string
  mode: "sign-in" | "sign-up"
}): Promise<AccountResult<AccountSession>> {
  const url = publicSupabaseUrl()
  const anon = publicSupabaseAnonKey()
  if (!url || !anon) return { ok: false, error: "Supabase Auth is not baked into this build." }
  const path = args.mode === "sign-up" ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password"
  const result = await requestJson<{
    access_token?: string
    user?: { id: string; email?: string }
  }>(`${url}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: anon,
    },
    body: JSON.stringify({ email: args.email, password: args.password }),
  })
  if (!result.ok) return result
  const token = result.data.access_token
  const user = result.data.user
  if (!token || !user?.id) return { ok: false, error: "Supabase did not return a session." }
  const session: AccountSession = {
    provider: "supabase",
    token,
    user: { id: user.id, email: user.email ?? args.email },
  }
  writeSession(session)
  return { ok: true, data: session }
}

export async function fetchEntitlement(): Promise<Entitlement> {
  const session = readSession()
  const fallback: Entitlement = {
    authenticated: Boolean(session),
    user: session?.user ?? null,
    status: "free",
    tier: "free",
    currentPeriodEnd: null,
    enginesUnlocked: true,
    billingConfigured: false,
    onDeviceAlwaysFree: true,
  }
  const base = engineBase()
  if (!base || !session || session.provider !== "engine") return fallback
  const result = await requestJson<{
    status: string
    tier: "free" | "trial" | "pro"
    current_period_end: number | null
    engines_unlocked: boolean
    billing_configured: boolean
  }>(`${base}/billing/entitlement`, {
    headers: { Authorization: `Bearer ${session.token}` },
  })
  if (!result.ok) return fallback
  return {
    authenticated: true,
    user: session.user,
    status: result.data.status,
    tier: result.data.tier,
    currentPeriodEnd: result.data.current_period_end,
    enginesUnlocked: result.data.engines_unlocked,
    billingConfigured: result.data.billing_configured,
    onDeviceAlwaysFree: true,
  }
}

export async function startCheckout(): Promise<AccountResult<{ url: string }>> {
  const session = readSession()
  const base = engineBase()
  if (!base || !session) return { ok: false, error: "Sign in first." }
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const result = await requestJson<{ url: string }>(`${base}/billing/checkout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({
      success_url: `${origin}${window.location.pathname}?billing=success`,
      cancel_url: `${origin}${window.location.pathname}?billing=cancel`,
    }),
  })
  if (!result.ok) return result
  if (!result.data.url) return { ok: false, error: "Checkout URL missing." }
  return { ok: true, data: { url: result.data.url } }
}

export async function openPortal(): Promise<AccountResult<{ url: string }>> {
  const session = readSession()
  const base = engineBase()
  if (!base || !session) return { ok: false, error: "Sign in first." }
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const result = await requestJson<{ url: string }>(`${base}/billing/portal`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({
      success_url: `${origin}${window.location.pathname}`,
      cancel_url: `${origin}${window.location.pathname}`,
    }),
  })
  if (!result.ok) return result
  return { ok: true, data: { url: result.data.url } }
}

export function supabaseEnabled(): boolean {
  return Boolean(publicSupabaseUrl() && publicSupabaseAnonKey())
}

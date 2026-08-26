/**
 * Build-time public bindings (safe for the static export).
 * Never put service-role or Stripe secret keys here.
 */

export function publicSupabaseUrl(): string | null {
  const raw = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim()
  return raw.length > 0 ? raw.replace(/\/+$/, "") : null
}

export function publicSupabaseAnonKey(): string | null {
  const raw = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim()
  return raw.length > 0 ? raw : null
}

export function publicStripePublishableKey(): string | null {
  const raw = (process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "").trim()
  return raw.length > 0 ? raw : null
}

export function publicApiBase(): string | null {
  const raw = (process.env.NEXT_PUBLIC_API_URL ?? "").trim()
  return raw.length > 0 ? raw.replace(/\/+$/, "") : null
}

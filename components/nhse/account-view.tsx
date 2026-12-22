"use client"

import { useCallback, useEffect, useState } from "react"
import { ActionButton, EmptyState, Metric, Panel, Tag } from "./primitives"
import {
  fetchEntitlement,
  loginEngine,
  loginSupabase,
  openPortal,
  readSession,
  registerEngine,
  signOut,
  startCheckout,
  supabaseEnabled,
  type Entitlement,
} from "@/lib/nhse/account"
import { getRemoteEngineUrl } from "@/lib/nhse/remote-client"

export function AccountView() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null)
  const hasEngine = Boolean(getRemoteEngineUrl())
  const hasSupabase = supabaseEnabled()

  const refresh = useCallback(async () => {
    const next = await fetchEntitlement()
    setEntitlement(next)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (
        result &&
        typeof result === "object" &&
        "ok" in result &&
        result.ok === false &&
        "error" in result
      ) {
        setError(String(result.error))
      }
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const session = readSession()

  return (
    <div className="flex flex-col gap-3">
      <Panel
        title="VoltAegis account"
        hint="On-device habitats stay free. Remote engines follow trial / Pro."
        action={
          entitlement ? (
            <Tag tone={entitlement.enginesUnlocked ? "primary" : "neutral"}>{entitlement.tier}</Tag>
          ) : null
        }
      >
        <div className="grid grid-cols-2 gap-2">
          <Metric label="signed in" value={session ? session.user.email : "guest"} />
          <Metric
            label="remote engines"
            value={entitlement?.enginesUnlocked ? "unlocked" : "locked"}
            emphasis={entitlement?.enginesUnlocked}
          />
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Local run, files, graph, search, capacity, and the 31-case self-test never require a
          subscription. Stripe Test mode is zero-cost until live keys are set.
        </p>
      </Panel>

      {!session ? (
        <Panel title="Sign in" hint={hasEngine ? "Engine /auth" : hasSupabase ? "Supabase Auth" : "Connect Remote first"}>
          {!hasEngine && !hasSupabase ? (
            <EmptyState>
              Point the Remote tab at a running backend (or bake NEXT_PUBLIC_SUPABASE_* into the
              static export) to create an account. Local engines already work.
            </EmptyState>
          ) : (
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                void run(() =>
                  hasEngine
                    ? loginEngine({ email, password })
                    : loginSupabase({ email, password, mode: "sign-in" }),
                )
              }}
            >
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="min-h-[44px] rounded-md border border-border bg-background/40 px-2.5 py-2 font-mono text-[11px]"
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="current-password"
                placeholder="password (≥8)"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="min-h-[44px] rounded-md border border-border bg-background/40 px-2.5 py-2 font-mono text-[11px]"
              />
              <input
                placeholder="display name (register only)"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                className="min-h-[44px] rounded-md border border-border bg-background/40 px-2.5 py-2 font-mono text-[11px]"
              />
              <div className="flex flex-wrap gap-2">
                <ActionButton variant="solid" disabled={busy} type="submit">
                  {busy ? "working" : "sign in"}
                </ActionButton>
                <ActionButton
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      hasEngine
                        ? registerEngine({ email, password, displayName })
                        : loginSupabase({ email, password, mode: "sign-up" }),
                    )
                  }
                >
                  create account
                </ActionButton>
              </div>
            </form>
          )}
        </Panel>
      ) : (
        <Panel title="Session" hint={session.provider}>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              variant="solid"
              disabled={busy || !entitlement?.billingConfigured}
              onClick={() =>
                void run(async () => {
                  const result = await startCheckout()
                  if (result.ok) window.location.assign(result.data.url)
                  return result
                })
              }
            >
              start 14-day trial
            </ActionButton>
            <ActionButton
              disabled={busy || entitlement?.tier === "free"}
              onClick={() =>
                void run(async () => {
                  const result = await openPortal()
                  if (result.ok) window.location.assign(result.data.url)
                  return result
                })
              }
            >
              manage billing
            </ActionButton>
            <ActionButton
              variant="fault"
              onClick={() => {
                signOut()
                void refresh()
              }}
            >
              sign out
            </ActionButton>
          </div>
          {!entitlement?.billingConfigured ? (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Stripe is not configured on this backend. Remote engines stay unlocked for local and
              native testing.
            </p>
          ) : null}
        </Panel>
      )}

      {error ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 font-mono text-[11px] text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

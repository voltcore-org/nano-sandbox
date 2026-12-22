"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { RefreshCw, Settings2, Trash2 } from "lucide-react"
import { ActionButton, Metric, Panel, Tag } from "@/components/nhse/primitives"
import { getRemoteEngineUrl, setRemoteEngineUrl } from "@/lib/nhse/remote-client"
import { cn } from "@/lib/utils"
import {
  STUDIO_FETCH_TIMEOUT_MS,
  assertNever,
  fetchBackendJson,
  getStudioApiBase,
  isPlainRecord,
  type ModuleId,
} from "./types"

export const API_URL_CHANGED_EVENT = "voltaegis:api-url-changed"
export const FRESHNESS_WINDOW_SEC = 30
const FRESHNESS_POLL_MS = 30_000

export type BackendFreshnessState =
  | "unconfigured"
  | "checking"
  | "live"
  | "offline"

export type BackendFreshness = {
  readonly state: BackendFreshnessState
  readonly apiBase: string | null
  readonly lastOkAt: number | null
  readonly lastCheckedAt: number | null
  readonly ageSec: number | null
  readonly isFresh: boolean
  readonly service: string | null
  readonly version: string | null
  readonly error: string | null
  readonly probeNow: () => void
}

function parseHealthPayload(raw: unknown): {
  readonly status: string
  readonly service: string | null
  readonly version: string | null
} | null {
  if (!isPlainRecord(raw)) return null
  if (typeof raw.status !== "string" || raw.status.trim().length === 0) return null
  return {
    status: raw.status.trim(),
    service: typeof raw.service === "string" && raw.service.trim().length > 0 ? raw.service.trim() : null,
    version: typeof raw.version === "string" && raw.version.trim().length > 0 ? raw.version.trim() : null,
  }
}

export function notifyStudioApiUrlChanged(): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(API_URL_CHANGED_EVENT))
}

export function useBackendFreshness(): BackendFreshness {
  const [state, setState] = useState<BackendFreshnessState>("unconfigured")
  const [apiBase, setApiBase] = useState<string | null>(null)
  const [lastOkAt, setLastOkAt] = useState<number | null>(null)
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null)
  const [service, setService] = useState<string | null>(null)
  const [version, setVersion] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())

  const abortRef = useRef<AbortController | null>(null)

  const runProbe = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    const base = getStudioApiBase()
    setApiBase(base)
    if (!base) {
      setState("unconfigured")
      setLastOkAt(null)
      setLastCheckedAt(Date.now())
      setService(null)
      setVersion(null)
      setError(null)
      return
    }

    setState("checking")
    const outcome = await fetchBackendJson(base, "/health", {
      method: "GET",
      timeoutMs: STUDIO_FETCH_TIMEOUT_MS,
      signal: controller.signal,
    })

    if (controller.signal.aborted) return

    const finishedAt = Date.now()
    setNowMs(finishedAt)
    setLastCheckedAt(finishedAt)

    if (!outcome.ok || outcome.status !== 200) {
      setState("offline")
      setError(outcome.ok ? `HTTP ${outcome.status}` : outcome.error)
      return
    }

    const parsed = parseHealthPayload(outcome.data)
    if (!parsed || parsed.status.toLowerCase() !== "ok") {
      setState("offline")
      setError("Unexpected /health response payload.")
      return
    }

    setState("live")
    setLastOkAt(finishedAt)
    setService(parsed.service)
    setVersion(parsed.version)
    setError(null)
  }, [])

  useEffect(() => {
    void runProbe()
    const pollId = window.setInterval(() => {
      void runProbe()
    }, FRESHNESS_POLL_MS)

    const onUrlChange = () => {
      void runProbe()
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === "nhse.remoteEngineUrl") {
        void runProbe()
      }
    }

    window.addEventListener(API_URL_CHANGED_EVENT, onUrlChange)
    window.addEventListener("storage", onStorage)

    return () => {
      window.clearInterval(pollId)
      window.removeEventListener(API_URL_CHANGED_EVENT, onUrlChange)
      window.removeEventListener("storage", onStorage)
      abortRef.current?.abort()
    }
  }, [runProbe])

  useEffect(() => {
    if (lastOkAt === null) return
    const tickId = window.setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => window.clearInterval(tickId)
  }, [lastOkAt])

  const ageSec =
    state === "live" && lastOkAt !== null
      ? Math.max(0, Math.floor((nowMs - lastOkAt) / 1000))
      : null
  const isFresh = ageSec !== null && ageSec <= FRESHNESS_WINDOW_SEC

  const probeNow = useCallback(() => {
    void runProbe()
  }, [runProbe])

  return {
    state,
    apiBase,
    lastOkAt,
    lastCheckedAt,
    ageSec,
    isFresh,
    service,
    version,
    error,
    probeNow,
  }
}

export function BackendFreshnessPill({
  freshness,
  onClick,
  compact = false,
}: {
  readonly freshness: BackendFreshness
  readonly onClick?: () => void
  readonly compact?: boolean
}) {
  let label: string
  let dotClass: string
  let badgeClass: string
  let ariaText: string

  switch (freshness.state) {
    case "live":
      if (freshness.isFresh && freshness.ageSec !== null) {
        label = compact ? `Δt ${freshness.ageSec}s` : `Δt ${freshness.ageSec}s fresh (30s)`
        dotClass = "bg-primary"
        badgeClass = "border-primary/40 bg-primary/10 text-primary"
        ariaText = `Backend connected, last health check ${freshness.ageSec} seconds ago`
      } else {
        label = freshness.ageSec !== null ? `Δt ${freshness.ageSec}s` : "STALE"
        dotClass = "bg-muted-foreground"
        badgeClass = "border-border bg-card text-muted-foreground"
        ariaText = "Backend health check is stale; click to refresh"
      }
      break
    case "checking":
      label = compact ? "CHK" : "CHECKING"
      dotClass = "bg-muted-foreground animate-pulse motion-reduce:animate-none"
      badgeClass = "border-border bg-card text-muted-foreground"
      ariaText = "Checking backend health"
      break
    case "offline":
      label = "OFFLINE"
      dotClass = "bg-destructive"
      badgeClass = "border-destructive/40 bg-destructive/10 text-destructive"
      ariaText = `Backend offline${freshness.error ? `: ${freshness.error}` : ""}`
      break
    case "unconfigured":
      label = compact ? "LOCAL" : "DISCONNECTED"
      dotClass = "bg-muted-foreground/70"
      badgeClass = "border-border bg-card text-muted-foreground"
      ariaText = "Backend URL not configured; running local-only"
      break
    default:
      return assertNever(freshness.state)
  }

  return (
    <button
      type="button"
      onClick={onClick ?? freshness.probeNow}
      aria-label={ariaText}
      title={freshness.error ?? ariaText}
      className={cn(
        "inline-flex min-h-[44px] max-w-[160px] shrink-0 items-center gap-1.5 rounded-md border px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
        badgeClass,
      )}
    >
      <span className={cn("size-2 shrink-0 rounded-full", dotClass)} aria-hidden="true" />
      <span className="tabnum truncate">{label}</span>
    </button>
  )
}

export function SettingsPanel({
  freshness,
  onNavigate,
}: {
  readonly freshness: BackendFreshness
  readonly onNavigate: (id: ModuleId) => void
}) {
  const [urlInput, setUrlInput] = useState("")
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [urlError, setUrlError] = useState<string | null>(null)

  useEffect(() => {
    const existing = getRemoteEngineUrl()
    if (existing) setUrlInput(existing)
  }, [])

  const saveUrl = () => {
    const trimmed = urlInput.trim().replace(/\/+$/, "")
    setUrlError(null)
    setSavedNotice(null)

    if (trimmed.length === 0) {
      setRemoteEngineUrl(null)
      notifyStudioApiUrlChanged()
      setSavedNotice("Cleared remote API URL. Studio is now local-only.")
      return
    }

    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        setUrlError("API URL must start with https:// or http://")
        return
      }
      const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "")
      setRemoteEngineUrl(normalized)
      setUrlInput(normalized)
      notifyStudioApiUrlChanged()
      setSavedNotice("Saved API URL and triggered live /health probe.")
    } catch (err: unknown) {
      setUrlError(err instanceof Error ? err.message : "Invalid URL format.")
    }
  }

  const clearUrl = () => {
    setRemoteEngineUrl(null)
    setUrlInput("")
    setUrlError(null)
    notifyStudioApiUrlChanged()
    setSavedNotice("Remote API URL cleared.")
  }

  const statusTone =
    freshness.state === "live" && freshness.isFresh
      ? "primary"
      : freshness.state === "offline"
        ? "fault"
        : "neutral"

  const statusText =
    freshness.state === "live"
      ? freshness.isFresh && freshness.ageSec !== null
        ? `Δt ${freshness.ageSec}s fresh (30s)`
        : "stale"
      : freshness.state === "checking"
        ? "checking"
        : freshness.state === "offline"
          ? "offline"
          : "disconnected"

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Panel
        title="Backend Status & Settings"
        hint="Real GET /health freshness probe (30s window)"
        action={<Tag tone={statusTone}>{statusText}</Tag>}
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric
            label="Connection"
            value={freshness.state === "live" ? "live" : freshness.state === "checking" ? "checking" : freshness.state === "offline" ? "offline" : "DISCONNECTED"}
            emphasis={freshness.state === "live" && freshness.isFresh}
          />
          <Metric
            label="Freshness"
            value={freshness.ageSec !== null ? `Δt ${freshness.ageSec}s` : "—"}
            sub="window 30s"
          />
          <Metric
            label="Service"
            value={freshness.service ?? "—"}
          />
          <Metric
            label="Version"
            value={freshness.version ?? "—"}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ActionButton onClick={freshness.probeNow} disabled={freshness.state === "checking"}>
            <RefreshCw
              className={cn(
                "size-3.5",
                freshness.state === "checking" && "animate-spin motion-reduce:animate-none",
              )}
              aria-hidden="true"
            />
            Probe /health
          </ActionButton>
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {freshness.apiBase ?? "No backend URL configured"}
          </span>
        </div>

        {freshness.error ? (
          <p className="mt-2 break-words rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 font-mono text-[11px] text-destructive">
            {freshness.error}
          </p>
        ) : null}
      </Panel>

      <Panel
        title="Remote Engine API URL"
        hint="Stored locally in browser preferences; optional for on-device habitats"
      >
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            saveUrl()
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="font-mono text-[11px] text-muted-foreground">
              Backend origin (https:// or http://)
            </span>
            <input
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://your-backend.example.com"
              className="min-h-[44px] w-full rounded-md border border-input bg-background px-3 font-mono text-base text-foreground placeholder:text-muted-foreground/70 outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="solid" type="submit">
              <Settings2 className="size-3.5" aria-hidden="true" />
              Save &amp; Probe
            </ActionButton>
            <ActionButton onClick={clearUrl} disabled={!urlInput && !freshness.apiBase}>
              <Trash2 className="size-3.5" aria-hidden="true" />
              Clear URL
            </ActionButton>
          </div>
          {urlError ? (
            <p role="alert" className="break-words font-mono text-[11px] text-destructive">
              {urlError}
            </p>
          ) : null}
          {savedNotice ? (
            <p role="status" className="font-mono text-[11px] text-primary">
              {savedNotice}
            </p>
          ) : null}
        </form>
      </Panel>

      <Panel title="Studio Navigation" hint="Direct routes to connected tools">
        <div className="flex flex-wrap gap-2">
          <ActionButton onClick={() => onNavigate("account")}>Account</ActionButton>
          <ActionButton onClick={() => onNavigate("remote")}>Remote Jobs</ActionButton>
          <ActionButton onClick={() => onNavigate("creative-canvas")}>Creative Canvas</ActionButton>
          <ActionButton onClick={() => onNavigate("aegis-ops")}>AEGIS Ops</ActionButton>
        </div>
      </Panel>
    </div>
  )
}

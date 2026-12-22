"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, RefreshCw, Shield, ShieldCheck } from "lucide-react"
import { RemoteView } from "@/components/nhse/remote-view"
import { SecurityView } from "@/components/nhse/security-view"
import { ActionButton, Metric, Panel, Tag } from "@/components/nhse/primitives"
import { shortHash } from "@/lib/nhse/format"
import { cn } from "@/lib/utils"
import {
  DISCONNECTED_BANNER_TEXT,
  ENGINE_CATALOG_25,
  STUDIO_JOB_TIMEOUT_MS,
  assertNever,
  fetchBackendJson,
  formatCappedJson,
  getStudioApiBase,
  isFiniteNum,
  isPlainRecord,
  type ModuleId,
} from "./types"

type AegisOpsPanelProps = {
  readonly onNavigate: (id: ModuleId) => void
}

type AegisTabId = "ops" | "nase" | "remote"

type ProbeCheck = {
  readonly id: string
  readonly label: string
  readonly endpoint: string
  readonly ok: boolean
  readonly detail: string
}

type PhiVectorEntry = {
  readonly k: number
  readonly engineId: string
  readonly omega: number
  readonly phi: number
}

function parsePhiVectors(raw: unknown): {
  readonly vectors: PhiVectorEntry[]
  readonly weightedSum: number | null
  readonly teeProvider: string | null
  readonly hmacVersionId: string | null
} | null {
  if (!isPlainRecord(raw) || !Array.isArray(raw.vectors)) return null
  const vectors: PhiVectorEntry[] = []
  for (const item of raw.vectors) {
    if (!isPlainRecord(item)) continue
    if (
      !isFiniteNum(item.k) ||
      typeof item.engine_id !== "string" ||
      !isFiniteNum(item.omega) ||
      !isFiniteNum(item.phi)
    ) {
      continue
    }
    vectors.push({
      k: item.k,
      engineId: item.engine_id,
      omega: item.omega,
      phi: item.phi,
    })
  }
  return {
    vectors,
    weightedSum: isFiniteNum(raw.weighted_sum) ? raw.weighted_sum : null,
    teeProvider: typeof raw.tee_provider === "string" ? raw.tee_provider : null,
    hmacVersionId: typeof raw.hmac_version_id === "string" ? raw.hmac_version_id : null,
  }
}

export function AegisOpsPanel({ onNavigate }: AegisOpsPanelProps) {
  const [tab, setTab] = useState<AegisTabId>("ops")
  const [apiBase, setApiBase] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [checks, setChecks] = useState<readonly ProbeCheck[]>([])
  const [healthInfo, setHealthInfo] = useState<string | null>(null)
  const [vectors, setVectors] = useState<readonly PhiVectorEntry[]>([])
  const [vectorsError, setVectorsError] = useState<string | null>(null)
  const [weightedSum, setWeightedSum] = useState<number | null>(null)
  const [teeProvider, setTeeProvider] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionOutput, setActionOutput] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)

  const loadPosture = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    const base = getStudioApiBase()
    setApiBase(base)
    if (!base) {
      setChecks([])
      setHealthInfo(null)
      setVectors([])
      setVectorsError("No API URL configured.")
      setWeightedSum(null)
      setTeeProvider(null)
      return
    }

    setLoading(true)
    setVectorsError(null)

    const [
      healthRes,
      vecRes,
      vaultRes,
      ssRes,
      ppRes,
      idRes,
      khRes,
      valRes,
    ] = await Promise.allSettled([
      fetchBackendJson(base, "/health", { signal: controller.signal }),
      fetchBackendJson(base, "/nase/engine-vectors", { signal: controller.signal }),
      fetchBackendJson(base, "/nase/vault-sync-status", { signal: controller.signal }),
      fetchBackendJson(base, "/scopeshield/health", { signal: controller.signal }),
      fetchBackendJson(base, "/proofpatch/health", { signal: controller.signal }),
      fetchBackendJson(base, "/incidentdojo/health", { signal: controller.signal }),
      fetchBackendJson(base, "/keyharbor/health", { signal: controller.signal }),
      fetchBackendJson(base, "/validators", { signal: controller.signal }),
    ])

    if (controller.signal.aborted) return

    const toProbe = (
      id: string,
      label: string,
      endpoint: string,
      settled: PromiseSettledResult<Awaited<ReturnType<typeof fetchBackendJson>>>,
    ): ProbeCheck => {
      if (settled.status === "rejected") {
        return {
          id,
          label,
          endpoint,
          ok: false,
          detail: settled.reason instanceof Error ? settled.reason.message : "rejected",
        }
      }
      if (!settled.value.ok) {
        return { id, label, endpoint, ok: false, detail: settled.value.error }
      }
      return { id, label, endpoint, ok: true, detail: `HTTP ${settled.value.status}` }
    }

    setChecks([
      toProbe("health", "Core /health", "/health", healthRes),
      toProbe("vectors", "NASE Vectors", "/nase/engine-vectors", vecRes),
      toProbe("vault", "Vault Sync", "/nase/vault-sync-status", vaultRes),
      toProbe("scopeshield", "ScopeShield", "/scopeshield/health", ssRes),
      toProbe("proofpatch", "ProofPatch", "/proofpatch/health", ppRes),
      toProbe("incidentdojo", "IncidentDojo", "/incidentdojo/health", idRes),
      toProbe("keyharbor", "KeyHarbor", "/keyharbor/health", khRes),
      toProbe("validators", "Validators", "/validators", valRes),
    ])

    if (healthRes.status === "fulfilled" && healthRes.value.ok && isPlainRecord(healthRes.value.data)) {
      const svc = typeof healthRes.value.data.service === "string" ? healthRes.value.data.service : "backend"
      const ver = typeof healthRes.value.data.version === "string" ? healthRes.value.data.version : ""
      setHealthInfo(ver ? `${svc} v${ver}` : svc)
    } else {
      setHealthInfo(null)
    }

    if (vecRes.status === "fulfilled" && vecRes.value.ok) {
      const parsed = parsePhiVectors(vecRes.value.data)
      if (parsed) {
        setVectors(parsed.vectors)
        setWeightedSum(parsed.weightedSum)
        setTeeProvider(parsed.teeProvider)
      } else {
        setVectors([])
        setWeightedSum(null)
        setTeeProvider(null)
        setVectorsError("Unexpected response shape from /nase/engine-vectors.")
      }
    } else {
      setVectors([])
      setWeightedSum(null)
      setTeeProvider(null)
      setVectorsError(
        vecRes.status === "fulfilled" && !vecRes.value.ok
          ? vecRes.value.error
          : "Vector endpoint unavailable.",
      )
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    void loadPosture()
    return () => {
      abortRef.current?.abort()
    }
  }, [loadPosture])

  const passedChecks = checks.filter((c) => c.ok).length
  const totalChecks = checks.length
  const anyConnected = passedChecks > 0
  const hSysValue =
    !apiBase || totalChecks === 0 || !anyConnected
      ? "DISCONNECTED"
      : (passedChecks / totalChecks).toFixed(3)

  const vectorByK = useMemo(() => {
    const map = new Map<number, PhiVectorEntry>()
    for (const v of vectors) map.set(v.k, v)
    return map
  }, [vectors])

  const runOpsCheck = async (
    label: string,
    path: string,
    body?: Record<string, unknown>,
  ) => {
    if (!apiBase) {
      setActionError(DISCONNECTED_BANNER_TEXT)
      return
    }
    setActionBusy(true)
    setActionError(null)
    const outcome = await fetchBackendJson(apiBase, path, {
      method: "POST",
      body,
      timeoutMs: STUDIO_JOB_TIMEOUT_MS,
    })
    setActionBusy(false)
    if (!outcome.ok) {
      setActionError(`${label}: ${outcome.error}`)
      return
    }
    setActionOutput(`${label}\n${formatCappedJson(outcome.data)}`)
  }

  const renderTabContent = () => {
    switch (tab) {
      case "nase":
        return <SecurityView />

      case "remote":
        return <RemoteView />

      case "ops":
        return (
          <div className="flex flex-col gap-3">
            {!apiBase || (!loading && !anyConnected) ? (
              <div
                role="status"
                className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0 text-destructive"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="font-mono text-[12px] font-medium text-foreground">
                      {DISCONNECTED_BANNER_TEXT}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      H_sys(t) is reported strictly from live backend checks — no simulated score.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ActionButton onClick={() => void loadPosture()} disabled={loading}>
                    <RefreshCw
                      className={cn(
                        "size-3.5",
                        loading && "animate-spin motion-reduce:animate-none",
                      )}
                      aria-hidden="true"
                    />
                    Retry
                  </ActionButton>
                  <ActionButton onClick={() => setTab("remote")}>Configure URL</ActionButton>
                  <ActionButton onClick={() => onNavigate("account")}>Account</ActionButton>
                </div>
              </div>
            ) : null}

            <Panel
              title="AEGIS Security & Ops"
              hint={healthInfo ? `${healthInfo} · live probe ratio` : "Live /health & subsystem status"}
              action={
                <ActionButton onClick={() => void loadPosture()} disabled={loading}>
                  <RefreshCw
                    className={cn(
                      "size-3.5",
                      loading && "animate-spin motion-reduce:animate-none",
                    )}
                    aria-hidden="true"
                  />
                  Refresh
                </ActionButton>
              }
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Metric
                  label="H_sys(t)"
                  value={hSysValue}
                  sub={
                    anyConnected
                      ? `${passedChecks}/${totalChecks} live checks ok`
                      : "no live checks"
                  }
                  emphasis={anyConnected && passedChecks === totalChecks}
                />
                <Metric
                  label="Σ ω_k·φ_k(t)"
                  value={weightedSum !== null ? weightedSum.toFixed(4) : "—"}
                  sub={vectors.length > 0 ? `${vectors.length} vectors` : "unavailable"}
                />
                <Metric
                  label="TEE provider"
                  value={teeProvider ?? "—"}
                />
                <Metric
                  label="Status"
                  value={loading ? "checking" : anyConnected ? "online" : "DISCONNECTED"}
                />
              </div>

              {checks.length > 0 ? (
                <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {checks.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-col gap-0.5 rounded-md border border-border bg-background/50 p-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-mono text-[11px] font-medium text-foreground">
                          {c.label}
                        </span>
                        <Tag tone={c.ok ? "primary" : "fault"}>{c.ok ? "ok" : "off"}</Tag>
                      </div>
                      <span className="truncate font-mono text-[10px] text-muted-foreground">
                        {c.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </Panel>

            <Panel
              title="Φ₁–Φ₂₅ Engine Vector Grid"
              hint={
                vectors.length > 0
                  ? "Live values from GET /nase/engine-vectors"
                  : vectorsError ?? "DISCONNECTED — connect backend for live φ_k(t)"
              }
            >
              <div className="grid grid-cols-5 gap-1.5">
                {ENGINE_CATALOG_25.map((entry) => {
                  const vec = vectorByK.get(entry.engineId)
                  return (
                    <div
                      key={entry.engineId}
                      title={`${entry.phaseLabel} · ${vec?.engineId ?? entry.validatorId}`}
                      className={cn(
                        "flex min-w-0 flex-col justify-between rounded-md border p-1.5",
                        vec
                          ? "border-primary/40 bg-primary/8"
                          : "border-border bg-background/40",
                      )}
                    >
                      <span className="font-mono text-[10px] font-semibold text-foreground">
                        Φ{entry.engineId}
                      </span>
                      <span className="tabnum truncate font-mono text-[10px] text-muted-foreground">
                        {vec ? vec.phi.toFixed(3) : "—"}
                      </span>
                      <span className="truncate font-mono text-[9px] text-muted-foreground/80">
                        {shortHash(vec?.engineId ?? entry.validatorId, 6)}
                      </span>
                    </div>
                  )
                })}
              </div>
            </Panel>

            <Panel title="Quick attestation & health actions" hint="POST /nase/nonce · POST /jobs">
              <div className="flex flex-wrap gap-2">
                <ActionButton
                  variant="solid"
                  disabled={actionBusy || !anyConnected}
                  onClick={() => void runOpsCheck("POST /nase/nonce", "/nase/nonce")}
                >
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  Issue nonce
                </ActionButton>
                <ActionButton
                  disabled={actionBusy || !anyConnected}
                  onClick={() =>
                    void runOpsCheck("POST /jobs (nase-aegis)", "/jobs", {
                      validator_id: "nase-aegis",
                      payload: {
                        agent_id: "auditor",
                        action: "read",
                        attestation_timestamp: Math.floor(Date.now() / 1000),
                      },
                      label: "studio-aegis-check",
                    })
                  }
                >
                  <Shield className="size-3.5" aria-hidden="true" />
                  Run nase-aegis
                </ActionButton>
                <ActionButton
                  disabled={actionBusy || !anyConnected}
                  onClick={() =>
                    void runOpsCheck("POST /jobs (nadre-monitor)", "/jobs", {
                      validator_id: "nadre-monitor",
                      payload: {
                        memory_pressure: 0.42,
                        error_rate: 0.01,
                      },
                      label: "studio-nadre-check",
                    })
                  }
                >
                  Run nadre-monitor
                </ActionButton>
              </div>
              {actionError ? (
                <p className="mt-2 break-words rounded-md border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-[11px] text-destructive">
                  {actionError}
                </p>
              ) : null}
              {actionOutput ? (
                <pre className="scroll-panel mt-2 max-h-56 overflow-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px] text-muted-foreground">
                  {actionOutput}
                </pre>
              ) : null}
            </Panel>
          </div>
        )

      default:
        return assertNever(tab)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <nav aria-label="AEGIS workspace tabs" className="scroll-panel flex gap-1.5 overflow-x-auto pb-1">
        <ActionButton variant={tab === "ops" ? "solid" : "ghost"} onClick={() => setTab("ops")}>
          Posture &amp; Φ₁–Φ₂₅
        </ActionButton>
        <ActionButton variant={tab === "nase" ? "solid" : "ghost"} onClick={() => setTab("nase")}>
          NASE Core
        </ActionButton>
        <ActionButton variant={tab === "remote" ? "solid" : "ghost"} onClick={() => setTab("remote")}>
          Remote Jobs
        </ActionButton>
      </nav>
      {renderTabContent()}
    </div>
  )
}

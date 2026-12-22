"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  Cpu,
  FolderLock,
  HardDrive,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react"
import { useEngine, useEngineQuery } from "@/components/nhse/engine-context"
import { ActionButton, EmptyState, Metric, Panel, Tag } from "@/components/nhse/primitives"
import { formatBytes, formatMs, shortHash } from "@/lib/nhse/format"
import { cn } from "@/lib/utils"
import {
  DISCONNECTED_BANNER_TEXT,
  ENGINE_CATALOG_25,
  MACRO_GROUP_ORDER,
  STUDIO_JOB_TIMEOUT_MS,
  assertNever,
  fetchBackendJson,
  formatCappedJson,
  getStudioApiBase,
  isFiniteNum,
  isPlainRecord,
  safeParseJsonObject,
  type MacroGroupKey,
  type ModuleId,
} from "./types"

type EngineCoreModuleId = "usse-lab" | "oiav-vault" | "engine-registry" | "file-vault"

type EngineCorePanelProps = {
  readonly activeModule: EngineCoreModuleId
  readonly habitatId: string | null
  readonly onNavigate: (id: ModuleId) => void
}

type BackendValidator = {
  readonly id: string
  readonly description: string
  readonly payloadSchema: Record<string, unknown>
}

type BackendEngineState = {
  readonly engineId: number
  readonly engineRegistryId: string
  readonly macroGroup: string
  readonly status: string
  readonly phi: number
  readonly omega: number
  readonly lastExecutionMs: number
}

type VaultSyncStatus = {
  readonly durable: boolean
  readonly backend: string
  readonly table: string
  readonly count: number | null
  readonly initialized: boolean
  readonly readReplicaConfigured: boolean
}

type RemoteProject = {
  readonly id: string
  readonly name: string
}

type JobDisplayResult = {
  readonly id: string
  readonly validatorId: string
  readonly status: string
  readonly durationSeconds: number | null
  readonly score: number | null
  readonly passed: boolean | null
  readonly findings: readonly string[]
  readonly error: string | null
  readonly details: unknown
}

function parseValidators(raw: unknown): BackendValidator[] {
  if (!Array.isArray(raw)) return []
  const out: BackendValidator[] = []
  for (const item of raw) {
    if (!isPlainRecord(item)) continue
    if (typeof item.id !== "string" || typeof item.description !== "string") continue
    const payloadSchema = isPlainRecord(item.payload_schema) ? item.payload_schema : {}
    out.push({ id: item.id, description: item.description, payloadSchema })
  }
  return out
}

function parseEngineStates(raw: unknown): BackendEngineState[] {
  if (!isPlainRecord(raw) || !Array.isArray(raw.engines)) return []
  const out: BackendEngineState[] = []
  for (const item of raw.engines) {
    if (!isPlainRecord(item)) continue
    if (
      !isFiniteNum(item.engine_id) ||
      typeof item.engine_registry_id !== "string" ||
      typeof item.macro_group !== "string"
    ) {
      continue
    }
    out.push({
      engineId: item.engine_id,
      engineRegistryId: item.engine_registry_id,
      macroGroup: item.macro_group,
      status: typeof item.status === "string" ? item.status : "unknown",
      phi: isFiniteNum(item.phi) ? item.phi : 0,
      omega: isFiniteNum(item.omega) ? item.omega : 0,
      lastExecutionMs: isFiniteNum(item.last_execution_ms) ? item.last_execution_ms : 0,
    })
  }
  return out
}

function parseVaultStatus(raw: unknown): VaultSyncStatus | null {
  if (!isPlainRecord(raw)) return null
  const vaultObj = isPlainRecord(raw.vault) ? raw.vault : null
  return {
    durable: raw.durable === true,
    backend: typeof raw.backend === "string" ? raw.backend : "unknown",
    table: typeof raw.table === "string" ? raw.table : "nase_vault_blobs",
    count: isFiniteNum(raw.count) ? raw.count : vaultObj && isFiniteNum(vaultObj.count) ? vaultObj.count : null,
    initialized: vaultObj?.initialized === true,
    readReplicaConfigured: raw.read_replica_configured === true,
  }
}

function parseProjects(raw: unknown): RemoteProject[] {
  if (!isPlainRecord(raw) || !Array.isArray(raw.projects)) return []
  const out: RemoteProject[] = []
  for (const entry of raw.projects) {
    if (!isPlainRecord(entry)) continue
    if (typeof entry.id === "string" && typeof entry.name === "string") {
      out.push({ id: entry.id, name: entry.name })
    }
  }
  return out
}

function parseJobResult(raw: unknown): JobDisplayResult | null {
  if (!isPlainRecord(raw)) return null
  if (typeof raw.id !== "string" || typeof raw.validator_id !== "string") return null
  const report = isPlainRecord(raw.report) ? raw.report : null
  const findings =
    report && Array.isArray(report.findings)
      ? report.findings.filter((f): f is string => typeof f === "string")
      : []
  return {
    id: raw.id,
    validatorId: raw.validator_id,
    status: typeof raw.status === "string" ? raw.status : "unknown",
    durationSeconds: isFiniteNum(raw.duration_seconds) ? raw.duration_seconds : null,
    score: report && isFiniteNum(report.score) ? report.score : null,
    passed: report && typeof report.passed === "boolean" ? report.passed : null,
    findings,
    error:
      typeof raw.error === "string"
        ? raw.error
        : report && typeof report.error === "string"
          ? report.error
          : null,
    details: report ? report.details : null,
  }
}

function DisconnectedBanner({
  detail,
  loading,
  onRetry,
  onOpenAccount,
  onOpenRemote,
}: {
  readonly detail: string | null
  readonly loading: boolean
  readonly onRetry: () => void
  readonly onOpenAccount: () => void
  readonly onOpenRemote: () => void
}) {
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[12px] font-medium text-foreground">
            {DISCONNECTED_BANNER_TEXT}
          </p>
          {detail ? (
            <p className="mt-0.5 break-words font-mono text-[11px] text-muted-foreground">
              {detail}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <ActionButton onClick={onRetry} disabled={loading}>
          <RefreshCw className={cn("size-3.5", loading && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
          Retry
        </ActionButton>
        <ActionButton onClick={onOpenRemote}>Remote URL</ActionButton>
        <ActionButton onClick={onOpenAccount}>Account</ActionButton>
      </div>
    </div>
  )
}

function JobResultCard({ result }: { readonly result: JobDisplayResult }) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-background/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-[12px] font-medium text-foreground">
          {result.validatorId}
        </span>
        <Tag tone={result.status === "passed" ? "primary" : "fault"}>{result.status}</Tag>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Metric
          label="Score"
          value={result.score !== null ? result.score.toFixed(4) : "—"}
          emphasis={result.passed === true}
        />
        <Metric
          label="Duration"
          value={result.durationSeconds !== null ? formatMs(result.durationSeconds * 1000) : "—"}
        />
      </div>
      {result.error ? (
        <p className="break-words font-mono text-[11px] text-destructive">{result.error}</p>
      ) : null}
      {result.findings.length > 0 ? (
        <ul className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
          {result.findings.slice(0, 20).map((line, i) => (
            <li key={i} className="break-words font-mono">
              · {line}
            </li>
          ))}
        </ul>
      ) : null}
      {result.details !== null && result.details !== undefined ? (
        <pre className="scroll-panel max-h-56 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
          {formatCappedJson(result.details)}
        </pre>
      ) : null}
    </div>
  )
}

const DEFAULT_USSE_PAYLOAD = JSON.stringify(
  {
    mode: "unified",
    load_lb: 400,
    lever_arm_m: 0.45,
    theta_deg: 30,
    power_w: 120,
    duration_h: 2,
    agent_count: 12,
    requests_per_second: 85,
    p99_latency_ms: 140,
    error_rate: 0.01,
  },
  null,
  2,
)

const DEFAULT_OIAV_ASSETS = JSON.stringify(
  [
    {
      name: "manifest.json",
      kind: "app",
      content: "VoltAegis Studio sealed artifact descriptor",
    },
  ],
  null,
  2,
)

export function EngineCorePanel({ activeModule, habitatId, onNavigate }: EngineCorePanelProps) {
  const { engine } = useEngine()
  const [apiBase, setApiBase] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [connected, setConnected] = useState(false)
  const [connError, setConnError] = useState<string | null>(null)

  const [validators, setValidators] = useState<readonly BackendValidator[]>([])
  const [engineStates, setEngineStates] = useState<readonly BackendEngineState[]>([])
  const [vaultStatus, setVaultStatus] = useState<VaultSyncStatus | null>(null)
  const [projects, setProjects] = useState<readonly RemoteProject[]>([])
  const [projectsError, setProjectsError] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)

  // USSE state
  const [ussePayload, setUssePayload] = useState(DEFAULT_USSE_PAYLOAD)
  const [usseNonce, setUsseNonce] = useState<string | null>(null)
  const [usseBusy, setUsseBusy] = useState(false)
  const [usseError, setUsseError] = useState<string | null>(null)
  const [usseResult, setUsseResult] = useState<JobDisplayResult | null>(null)

  // OIAV state
  const [oiavTitle, setOiavTitle] = useState("VoltAegis Package")
  const [oiavType, setOiavType] = useState<"app" | "hardware" | "music" | "business" | "mixed">("app")
  const [oiavNotes, setOiavNotes] = useState("")
  const [oiavAssets, setOiavAssets] = useState(DEFAULT_OIAV_ASSETS)
  const [oiavBusy, setOiavBusy] = useState(false)
  const [oiavError, setOiavError] = useState<string | null>(null)
  const [oiavResult, setOiavResult] = useState<JobDisplayResult | null>(null)

  // Engine registry & NNACC dispatch state
  const [registrySearch, setRegistrySearch] = useState("")
  const [macroFilter, setMacroFilter] = useState<"all" | MacroGroupKey>("all")
  const [selectedValidatorId, setSelectedValidatorId] = useState<string>("nnacc-chat")
  const [dispatchPayload, setDispatchPayload] = useState(
    JSON.stringify({ message: "run USSE status check" }, null, 2),
  )
  const [dispatchBusy, setDispatchBusy] = useState(false)
  const [dispatchError, setDispatchError] = useState<string | null>(null)
  const [dispatchResult, setDispatchResult] = useState<JobDisplayResult | null>(null)

  // File vault filter
  const [vaultQuery, setVaultQuery] = useState("")

  const localFiles = useEngineQuery(
    (e) => (habitatId ? e.listFiles(habitatId) : Promise.resolve([])),
    [habitatId],
  )
  const capacity = useEngineQuery((e) => e.capacity(), [])

  const loadBackend = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    const base = getStudioApiBase()
    setApiBase(base)
    if (!base) {
      setConnected(false)
      setConnError("No API URL configured.")
      setValidators([])
      setEngineStates([])
      setVaultStatus(null)
      setProjects([])
      setProjectsError(null)
      return
    }

    setLoading(true)
    setConnError(null)
    setProjectsError(null)

    const [healthRes, validatorsRes, enginesRes, vaultRes, projRes] = await Promise.allSettled([
      fetchBackendJson(base, "/health", { signal: controller.signal }),
      fetchBackendJson(base, "/validators", { signal: controller.signal }),
      fetchBackendJson(base, "/nase/engines", { signal: controller.signal }),
      fetchBackendJson(base, "/nase/vault-sync-status", { signal: controller.signal }),
      fetchBackendJson(base, "/workspace/projects", { signal: controller.signal }),
    ])

    if (controller.signal.aborted) return

    const healthOk = healthRes.status === "fulfilled" && healthRes.value.ok
    setConnected(healthOk)
    if (!healthOk) {
      const reason =
        healthRes.status === "fulfilled"
          ? healthRes.value.ok
            ? null
            : healthRes.value.error
          : healthRes.reason instanceof Error
            ? healthRes.reason.message
            : "Health check failed"
      setConnError(reason)
    }

    if (validatorsRes.status === "fulfilled" && validatorsRes.value.ok) {
      setValidators(parseValidators(validatorsRes.value.data))
    } else {
      setValidators([])
    }

    if (enginesRes.status === "fulfilled" && enginesRes.value.ok) {
      setEngineStates(parseEngineStates(enginesRes.value.data))
    } else {
      setEngineStates([])
    }

    if (vaultRes.status === "fulfilled" && vaultRes.value.ok) {
      setVaultStatus(parseVaultStatus(vaultRes.value.data))
    } else {
      setVaultStatus(null)
    }

    if (projRes.status === "fulfilled" && projRes.value.ok) {
      setProjects(parseProjects(projRes.value.data))
    } else {
      setProjects([])
      if (projRes.status === "fulfilled" && !projRes.value.ok) {
        setProjectsError(projRes.value.error)
      }
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    void loadBackend()
    return () => {
      abortRef.current?.abort()
    }
  }, [loadBackend, activeModule])

  const requestNonce = async () => {
    if (!apiBase) return
    setUsseError(null)
    const outcome = await fetchBackendJson(apiBase, "/nase/nonce", { method: "POST" })
    if (!outcome.ok) {
      setUsseError(`Nonce request failed: ${outcome.error}`)
      return
    }
    if (isPlainRecord(outcome.data) && typeof outcome.data.nonce === "string") {
      setUsseNonce(outcome.data.nonce)
    }
  }

  const runUsse = async () => {
    if (!apiBase) {
      setUsseError(DISCONNECTED_BANNER_TEXT)
      return
    }
    const parsed = safeParseJsonObject(ussePayload)
    if (!parsed.ok) {
      setUsseError(parsed.error)
      return
    }
    setUsseBusy(true)
    setUsseError(null)
    const payload: Record<string, unknown> = {
      ...parsed.data,
      attestation_timestamp:
        isFiniteNum(parsed.data.attestation_timestamp)
          ? parsed.data.attestation_timestamp
          : Math.floor(Date.now() / 1000),
    }
    const outcome = await fetchBackendJson(apiBase, "/jobs", {
      method: "POST",
      body: {
        validator_id: "usse-stress",
        payload,
        label: "studio-usse-lab",
      },
      timeoutMs: STUDIO_JOB_TIMEOUT_MS,
    })
    setUsseBusy(false)
    if (!outcome.ok) {
      setUsseError(outcome.error)
      return
    }
    const job = parseJobResult(outcome.data)
    if (!job) {
      setUsseError("Unexpected response shape from POST /jobs.")
      return
    }
    setUsseResult(job)
  }

  const runOiavSeal = async () => {
    if (!apiBase) {
      setOiavError(DISCONNECTED_BANNER_TEXT)
      return
    }
    let parsedAssets: unknown
    try {
      parsedAssets = JSON.parse(oiavAssets) as unknown
    } catch (err: unknown) {
      setOiavError(`Assets JSON invalid: ${err instanceof Error ? err.message : "parse error"}`)
      return
    }
    if (!Array.isArray(parsedAssets) || parsedAssets.length === 0) {
      setOiavError("assets must be a non-empty JSON array.")
      return
    }
    setOiavBusy(true)
    setOiavError(null)
    const outcome = await fetchBackendJson(apiBase, "/jobs", {
      method: "POST",
      body: {
        validator_id: "oiav-vault",
        payload: {
          attestation_timestamp: Math.floor(Date.now() / 1000),
          title: oiavTitle.trim() || "VoltAegis Package",
          asset_type: oiavType,
          notes: oiavNotes.trim(),
          assets: parsedAssets,
        },
        label: "studio-oiav-seal",
      },
      timeoutMs: STUDIO_JOB_TIMEOUT_MS,
    })
    setOiavBusy(false)
    if (!outcome.ok) {
      setOiavError(outcome.error)
      return
    }
    const job = parseJobResult(outcome.data)
    if (!job) {
      setOiavError("Unexpected response shape from POST /jobs.")
      return
    }
    setOiavResult(job)
  }

  const dispatchValidator = async (validatorId: string, rawJson: string) => {
    if (!apiBase) {
      setDispatchError(DISCONNECTED_BANNER_TEXT)
      return
    }
    const parsed = safeParseJsonObject(rawJson)
    if (!parsed.ok) {
      setDispatchError(parsed.error)
      return
    }
    const payload: Record<string, unknown> = { ...parsed.data }
    if (
      (validatorId === "nnacc-chat" || validatorId === "nase-aegis" || validatorId === "usse-stress" || validatorId === "oiav-vault") &&
      !isFiniteNum(payload.attestation_timestamp)
    ) {
      payload.attestation_timestamp = Math.floor(Date.now() / 1000)
    }
    setDispatchBusy(true)
    setDispatchError(null)
    const outcome = await fetchBackendJson(apiBase, "/jobs", {
      method: "POST",
      body: {
        validator_id: validatorId,
        payload,
        label: `studio-registry-${validatorId}`,
      },
      timeoutMs: STUDIO_JOB_TIMEOUT_MS,
    })
    setDispatchBusy(false)
    if (!outcome.ok) {
      setDispatchError(outcome.error)
      return
    }
    const job = parseJobResult(outcome.data)
    if (!job) {
      setDispatchError("Unexpected response shape from POST /jobs.")
      return
    }
    setDispatchResult(job)
  }

  const validatorMap = useMemo(() => {
    const map = new Map<string, BackendValidator>()
    for (const v of validators) map.set(v.id, v)
    return map
  }, [validators])

  const engineStateMap = useMemo(() => {
    const map = new Map<string, BackendEngineState>()
    for (const s of engineStates) map.set(s.engineRegistryId, s)
    return map
  }, [engineStates])

  const filteredCatalog = useMemo(() => {
    const q = registrySearch.trim().toLowerCase()
    return ENGINE_CATALOG_25.filter((entry) => {
      if (macroFilter !== "all" && entry.macroGroup !== macroFilter) return false
      if (!q) return true
      const desc = validatorMap.get(entry.validatorId)?.description.toLowerCase() ?? ""
      return (
        entry.validatorId.toLowerCase().includes(q) ||
        entry.macroGroup.toLowerCase().includes(q) ||
        entry.phaseLabel.toLowerCase().includes(q) ||
        String(entry.engineId).includes(q) ||
        desc.includes(q)
      )
    })
  }, [registrySearch, macroFilter, validatorMap])

  const filteredLocalFiles = useMemo(() => {
    const list = localFiles.data ?? []
    const q = vaultQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter((f) => f.path.toLowerCase().includes(q) || f.hash.toLowerCase().includes(q))
  }, [localFiles.data, vaultQuery])

  const showDisconnected = !apiBase || (!loading && !connected)

  const renderHeaderNav = () => (
    <nav aria-label="Engine Core modules" className="scroll-panel flex gap-1.5 overflow-x-auto pb-1">
      <ActionButton onClick={() => onNavigate("chat")}>NNACC Chat</ActionButton>
      <ActionButton onClick={() => onNavigate("run")}>Local Run</ActionButton>
      <ActionButton
        variant={activeModule === "usse-lab" ? "solid" : "ghost"}
        onClick={() => onNavigate("usse-lab")}
      >
        USSE Lab
      </ActionButton>
      <ActionButton
        variant={activeModule === "oiav-vault" ? "solid" : "ghost"}
        onClick={() => onNavigate("oiav-vault")}
      >
        OIAV Vault
      </ActionButton>
      <ActionButton
        variant={activeModule === "engine-registry" ? "solid" : "ghost"}
        onClick={() => onNavigate("engine-registry")}
      >
        Registry 1–25
      </ActionButton>
      <ActionButton
        variant={activeModule === "file-vault" ? "solid" : "ghost"}
        onClick={() => onNavigate("file-vault")}
      >
        File Vault
      </ActionButton>
    </nav>
  )

  const renderContent = () => {
    switch (activeModule) {
      case "usse-lab":
        return (
          <div className="flex flex-col gap-3">
            <Panel
              title="USSE Lab (E23)"
              hint="POST /jobs · validator_id: usse-stress"
              action={
                <Tag tone={connected ? "primary" : "fault"}>
                  {connected ? "connected" : "disconnected"}
                </Tag>
              }
            >
              <div className="flex flex-col gap-3">
                <p className="text-[12px] leading-relaxed text-muted-foreground">
                  Universal Simulation &amp; Stress Engine. Evaluates physical torque proxies,
                  battery draw, digital pressure, and fused failure risk with a fresh attestation
                  timestamp.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <ActionButton onClick={() => void requestNonce()} disabled={!connected}>
                    <ShieldCheck className="size-3.5" aria-hidden="true" />
                    Fetch /nase/nonce
                  </ActionButton>
                  {usseNonce ? (
                    <span className="truncate font-mono text-[11px] text-primary">
                      nonce {shortHash(usseNonce, 10)}
                    </span>
                  ) : null}
                </div>
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Stress payload (JSON object)
                  </span>
                  <textarea
                    value={ussePayload}
                    onChange={(e) => setUssePayload(e.target.value)}
                    rows={10}
                    spellCheck={false}
                    className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-base leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    variant="solid"
                    disabled={usseBusy || !connected}
                    onClick={() => void runUsse()}
                  >
                    <Send className="size-3.5" aria-hidden="true" />
                    {usseBusy ? "Running…" : "Run USSE"}
                  </ActionButton>
                  <ActionButton onClick={() => setUssePayload(DEFAULT_USSE_PAYLOAD)}>
                    Reset sample
                  </ActionButton>
                </div>
                {usseError ? (
                  <p className="break-words rounded-md border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-[11px] text-destructive">
                    {usseError}
                  </p>
                ) : null}
                {usseResult ? <JobResultCard result={usseResult} /> : null}
              </div>
            </Panel>
          </div>
        )

      case "oiav-vault":
        return (
          <div className="flex flex-col gap-3">
            <Panel
              title="OIAV Vault (E24)"
              hint="GET /nase/vault-sync-status · POST /jobs (oiav-vault)"
              action={
                <Tag tone={vaultStatus?.initialized ? "primary" : "neutral"}>
                  {vaultStatus ? (vaultStatus.initialized ? "initialized" : "uninitialized") : "unavailable"}
                </Tag>
              }
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Metric label="Backend" value={vaultStatus ? vaultStatus.backend : "—"} />
                <Metric
                  label="Blobs"
                  value={vaultStatus && vaultStatus.count !== null ? String(vaultStatus.count) : "—"}
                  emphasis={vaultStatus !== null && vaultStatus.count !== null}
                />
                <Metric label="Table" value={vaultStatus ? vaultStatus.table : "—"} />
                <Metric
                  label="Replica"
                  value={vaultStatus ? (vaultStatus.readReplicaConfigured ? "configured" : "none") : "—"}
                />
              </div>
            </Panel>

            <Panel title="Seal IP package" hint="Compiles SHA-256 package hash and Merkle root">
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1">
                    <span className="font-mono text-[11px] text-muted-foreground">Title</span>
                    <input
                      value={oiavTitle}
                      onChange={(e) => setOiavTitle(e.target.value)}
                      className="min-h-[44px] rounded-md border border-input bg-background px-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-mono text-[11px] text-muted-foreground">Asset type</span>
                    <select
                      value={oiavType}
                      onChange={(e) => {
                        const v = e.target.value
                        if (
                          v === "app" ||
                          v === "hardware" ||
                          v === "music" ||
                          v === "business" ||
                          v === "mixed"
                        ) {
                          setOiavType(v)
                        }
                      }}
                      className="min-h-[44px] rounded-md border border-input bg-background px-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                    >
                      <option value="app">app</option>
                      <option value="hardware">hardware</option>
                      <option value="music">music</option>
                      <option value="business">business</option>
                      <option value="mixed">mixed</option>
                    </select>
                  </label>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[11px] text-muted-foreground">Notes</span>
                  <input
                    value={oiavNotes}
                    onChange={(e) => setOiavNotes(e.target.value)}
                    placeholder="Scope or filing reference"
                    className="min-h-[44px] rounded-md border border-input bg-background px-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Assets (JSON array of &#123;name, kind, content&#125;)
                  </span>
                  <textarea
                    value={oiavAssets}
                    onChange={(e) => setOiavAssets(e.target.value)}
                    rows={6}
                    spellCheck={false}
                    className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-base leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                  />
                </label>
                <ActionButton
                  variant="solid"
                  disabled={oiavBusy || !connected}
                  onClick={() => void runOiavSeal()}
                >
                  <FolderLock className="size-3.5" aria-hidden="true" />
                  {oiavBusy ? "Sealing…" : "Seal package"}
                </ActionButton>
                {oiavError ? (
                  <p className="break-words rounded-md border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-[11px] text-destructive">
                    {oiavError}
                  </p>
                ) : null}
                {oiavResult ? <JobResultCard result={oiavResult} /> : null}
              </div>
            </Panel>
          </div>
        )

      case "engine-registry":
        return (
          <div className="flex flex-col gap-3">
            <Panel
              title="NNACC Core (25) & Validator Dispatch"
              hint="POST /jobs · dispatches any verified validator id (1–25)"
            >
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1">
                    <span className="font-mono text-[11px] text-muted-foreground">Validator</span>
                    <select
                      value={selectedValidatorId}
                      onChange={(e) => setSelectedValidatorId(e.target.value)}
                      className="min-h-[44px] rounded-md border border-input bg-background px-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                    >
                      {ENGINE_CATALOG_25.map((entry) => (
                        <option key={entry.validatorId} value={entry.validatorId}>
                          E{entry.engineId} ({entry.phaseLabel}) — {entry.validatorId}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex items-end gap-2">
                    <ActionButton
                      variant="solid"
                      disabled={dispatchBusy || !connected}
                      onClick={() => void dispatchValidator(selectedValidatorId, dispatchPayload)}
                      className="w-full"
                    >
                      <Cpu className="size-3.5" aria-hidden="true" />
                      {dispatchBusy ? "Dispatching…" : "Dispatch validator"}
                    </ActionButton>
                  </div>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[11px] text-muted-foreground">Payload (JSON)</span>
                  <textarea
                    value={dispatchPayload}
                    onChange={(e) => setDispatchPayload(e.target.value)}
                    rows={4}
                    spellCheck={false}
                    className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-base leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                  />
                </label>
                {dispatchError ? (
                  <p className="break-words rounded-md border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-[11px] text-destructive">
                    {dispatchError}
                  </p>
                ) : null}
                {dispatchResult ? <JobResultCard result={dispatchResult} /> : null}
              </div>
            </Panel>

            <Panel
              title="Engine Registry (1–25)"
              hint={
                connected
                  ? `${validators.length} live validators · 5 macro groups`
                  : "Schema catalog only — connect backend for live φ / status"
              }
            >
              <div className="flex flex-col gap-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <input
                    value={registrySearch}
                    onChange={(e) => setRegistrySearch(e.target.value)}
                    placeholder="Filter by engine id, phase, macro, or description"
                    aria-label="Filter engine registry"
                    className="min-h-[44px] w-full rounded-md border border-input bg-background pl-9 pr-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                  />
                </div>

                <div className="scroll-panel flex gap-1 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setMacroFilter("all")}
                    className={cn(
                      "min-h-[44px] shrink-0 rounded-md border px-3 font-mono text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                      macroFilter === "all"
                        ? "border-primary/50 bg-primary/12 text-primary"
                        : "border-border text-muted-foreground hover:bg-accent",
                    )}
                  >
                    All (25)
                  </button>
                  {MACRO_GROUP_ORDER.map((group) => (
                    <button
                      key={group}
                      type="button"
                      onClick={() => setMacroFilter(group)}
                      className={cn(
                        "min-h-[44px] shrink-0 rounded-md border px-3 font-mono text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                        macroFilter === group
                          ? "border-primary/50 bg-primary/12 text-primary"
                          : "border-border text-muted-foreground hover:bg-accent",
                      )}
                    >
                      {group} (5)
                    </button>
                  ))}
                </div>

                <div className="space-y-4">
                  {MACRO_GROUP_ORDER.filter((g) => macroFilter === "all" || macroFilter === g).map(
                    (group) => {
                      const entries = filteredCatalog.filter((e) => e.macroGroup === group)
                      if (entries.length === 0) return null
                      return (
                        <div key={group} className="space-y-1.5">
                          <h3 className="font-mono text-[11px] font-semibold text-foreground">
                            {group} group · {entries[0]?.phaseLabel}–{entries[entries.length - 1]?.phaseLabel}
                          </h3>
                          <ul className="divide-y divide-border rounded-md border border-border bg-background/40">
                            {entries.map((entry) => {
                              const liveV = validatorMap.get(entry.validatorId)
                              const liveS = engineStateMap.get(entry.validatorId)
                              return (
                                <li key={entry.validatorId} className="flex flex-col gap-1.5 p-2.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedValidatorId(entry.validatorId)
                                        setDispatchError(null)
                                      }}
                                      className="min-h-[44px] min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <span className="block truncate font-mono text-[12px] font-medium text-foreground">
                                        {entry.phaseLabel} · {entry.validatorId}
                                      </span>
                                      <span className="block text-[11px] text-muted-foreground">
                                        E{entry.engineId} ·{" "}
                                        {liveS ? `φ ${liveS.phi.toFixed(4)} · ω ${liveS.omega.toFixed(2)}` : "offline"}
                                      </span>
                                    </button>
                                    <Tag tone={liveS ? "primary" : "neutral"}>
                                      {liveS ? liveS.status : "catalog"}
                                    </Tag>
                                  </div>
                                  {liveV?.description ? (
                                    <p className="text-[11px] leading-snug text-muted-foreground">
                                      {liveV.description}
                                    </p>
                                  ) : null}
                                </li>
                              )
                            })}
                          </ul>
                        </div>
                      )
                    },
                  )}
                  {filteredCatalog.length === 0 ? (
                    <EmptyState>No engines match that filter.</EmptyState>
                  ) : null}
                </div>
              </div>
            </Panel>
          </div>
        )

      case "file-vault":
        return (
          <div className="flex flex-col gap-3">
            <Panel
              title="File Vault — Local CAS"
              hint={
                habitatId
                  ? `${engine?.backend ?? "local"} · content-addressed habitat files`
                  : "Select a habitat to inspect local CAS files"
              }
              action={<ActionButton onClick={() => onNavigate("files")}>Open editor</ActionButton>}
            >
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <Metric
                    label="Stored bytes"
                    value={capacity.data ? formatBytes(capacity.data.physicalBytes) : "—"}
                    emphasis={Boolean(capacity.data)}
                  />
                  <Metric
                    label="Expansion"
                    value={capacity.data ? `${capacity.data.expansionFactor.toFixed(2)}×` : "—"}
                  />
                </div>

                <label className="relative block">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <input
                    value={vaultQuery}
                    onChange={(e) => setVaultQuery(e.target.value)}
                    placeholder="Search CAS paths or hashes"
                    aria-label="Search local CAS files"
                    className="min-h-[44px] w-full rounded-md border border-input bg-background pl-9 pr-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                  />
                </label>

                {!habitatId ? (
                  <EmptyState>Select a habitat under Habitats to inspect local CAS blobs.</EmptyState>
                ) : filteredLocalFiles.length === 0 ? (
                  <EmptyState>No local CAS files match.</EmptyState>
                ) : (
                  <ul className="divide-y divide-border rounded-md border border-border bg-background/40">
                    {filteredLocalFiles.map((file) => (
                      <li key={file.path} className="flex items-center justify-between gap-2 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono text-[12px] text-foreground">{file.path}</p>
                          <p className="tabnum font-mono text-[11px] text-muted-foreground">
                            {shortHash(file.hash, 10)} · {formatBytes(file.rawSize)} → {formatBytes(file.storedSize)}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                          {file.codec}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Panel>

            <Panel
              title="Remote workspace & vault sync"
              hint="GET /workspace/projects · GET /nase/vault-sync-status"
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                  <HardDrive className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    {vaultStatus
                      ? `${vaultStatus.table} · ${vaultStatus.count ?? "—"} blobs (${vaultStatus.initialized ? "initialized" : "uninitialized"})`
                      : "Remote vault sync status unavailable"}
                  </span>
                </div>
                {projectsError ? (
                  <p className="break-words font-mono text-[11px] text-muted-foreground">
                    Projects endpoint: {projectsError}
                  </p>
                ) : projects.length === 0 ? (
                  <EmptyState>
                    {connected
                      ? "No remote workspace projects returned."
                      : "Connect backend API URL to inspect remote workspace projects."}
                  </EmptyState>
                ) : (
                  <ul className="divide-y divide-border rounded-md border border-border bg-background/40">
                    {projects.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                        <span className="truncate font-mono text-[12px] text-foreground">{p.name}</span>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                          {shortHash(p.id, 8)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Panel>
          </div>
        )

      default:
        return assertNever(activeModule)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {renderHeaderNav()}
      {showDisconnected ? (
        <DisconnectedBanner
          detail={connError}
          loading={loading}
          onRetry={() => void loadBackend()}
          onOpenRemote={() => onNavigate("remote")}
          onOpenAccount={() => onNavigate("account")}
        />
      ) : null}
      {renderContent()}
    </div>
  )
}

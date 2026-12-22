"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Activity,
  AlertTriangle,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
} from "lucide-react"
import { VerifyView } from "@/components/nhse/verify-view"
import { ActionButton, EmptyState, Metric, Panel, Tag } from "@/components/nhse/primitives"
import { formatMs } from "@/lib/nhse/format"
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

type MacroStressModuleId =
  | "macro-engines"
  | "research-chat"
  | "inventor-chat"
  | "coder-chat"
  | "deploy-chat"
  | "sandbox-stress"
  | "virtual-stress-tester"

type MacroStressPanelProps = {
  readonly activeModule: MacroStressModuleId
  readonly onNavigate: (id: ModuleId) => void
}

type MacroSummary = {
  readonly macro: string
  readonly role: string
  readonly engineIds: readonly number[]
  readonly engineRegistryIds: readonly string[]
}

type MacroExecResult = {
  readonly macroEngine: string
  readonly status: string
  readonly executionMs: number | null
  readonly attestationSignature: string | null
  readonly weightedSum: number | null
  readonly findings: readonly string[]
  readonly result: unknown
}

type LlmModelEntry = {
  readonly id: string
  readonly label: string
  readonly category: string
  readonly contextMax: number
}

type SpecialistChatMsg = {
  readonly id: string
  readonly role: "user" | "assistant"
  readonly content: string
  readonly model?: string
  readonly tokensUsed?: number | null
  readonly finishReason?: string | null
  readonly via?: string | null
}

type ServiceCheckState = {
  readonly id: string
  readonly label: string
  readonly endpoint: string
  readonly ok: boolean
  readonly detail: string
}

type RemoteJobSummary = {
  readonly id: string
  readonly validatorId: string
  readonly status: string
  readonly durationSeconds: number | null
  readonly score: number | null
}

type LaneConfig = {
  readonly persona: Exclude<MacroGroupKey, "chat">
  readonly label: string
  readonly phaseRange: string
  readonly minEngine: number
  readonly maxEngine: number
}

function getLaneConfig(
  id: "research-chat" | "inventor-chat" | "coder-chat" | "deploy-chat",
): LaneConfig {
  switch (id) {
    case "research-chat":
      return { persona: "research", label: "Research Chat", phaseRange: "φ1–5", minEngine: 1, maxEngine: 5 }
    case "inventor-chat":
      return { persona: "inventor", label: "Inventor Chat", phaseRange: "φ6–10", minEngine: 6, maxEngine: 10 }
    case "coder-chat":
      return { persona: "coder", label: "Coder Chat", phaseRange: "φ11–15", minEngine: 11, maxEngine: 15 }
    case "deploy-chat":
      return { persona: "deploy", label: "Deploy Chat", phaseRange: "φ16–20", minEngine: 16, maxEngine: 20 }
    default:
      return assertNever(id)
  }
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

function parseMacros(raw: unknown): MacroSummary[] {
  if (!isPlainRecord(raw) || !Array.isArray(raw.macros)) return []
  const out: MacroSummary[] = []
  for (const item of raw.macros) {
    if (!isPlainRecord(item) || typeof item.macro !== "string") continue
    const engineIds = Array.isArray(item.engine_ids)
      ? item.engine_ids.filter((n): n is number => isFiniteNum(n))
      : []
    const engineRegistryIds = Array.isArray(item.engine_registry_ids)
      ? item.engine_registry_ids.filter((s): s is string => typeof s === "string")
      : []
    out.push({
      macro: item.macro,
      role: typeof item.role === "string" ? item.role : "",
      engineIds,
      engineRegistryIds,
    })
  }
  return out
}

function parseMacroExec(raw: unknown): MacroExecResult | null {
  if (!isPlainRecord(raw) || typeof raw.macro_engine !== "string") return null
  const att = isPlainRecord(raw.attestation) ? raw.attestation : null
  const resObj = isPlainRecord(raw.result) ? raw.result : null
  const findings =
    resObj && Array.isArray(resObj.findings)
      ? resObj.findings.filter((f): f is string => typeof f === "string")
      : []
  return {
    macroEngine: raw.macro_engine,
    status: typeof raw.status === "string" ? raw.status : "unknown",
    executionMs: isFiniteNum(raw.execution_ms) ? raw.execution_ms : null,
    attestationSignature: typeof raw.attestation_signature === "string" ? raw.attestation_signature : null,
    weightedSum: att && isFiniteNum(att.weighted_sum) ? att.weighted_sum : null,
    findings,
    result: raw.result ?? null,
  }
}

function parseLlmCatalog(raw: unknown): {
  readonly models: LlmModelEntry[]
  readonly defaultModel: string | null
  readonly deltaBuffer: number | null
} {
  if (!isPlainRecord(raw) || !Array.isArray(raw.models)) {
    return { models: [], defaultModel: null, deltaBuffer: null }
  }
  const models: LlmModelEntry[] = []
  for (const item of raw.models) {
    if (!isPlainRecord(item)) continue
    if (typeof item.id !== "string" || typeof item.label !== "string") continue
    models.push({
      id: item.id,
      label: item.label,
      category: typeof item.category === "string" ? item.category : "general",
      contextMax: isFiniteNum(item.context_max) ? item.context_max : 131072,
    })
  }
  return {
    models,
    defaultModel: typeof raw.default === "string" ? raw.default : null,
    deltaBuffer: isFiniteNum(raw.delta_buffer) ? raw.delta_buffer : null,
  }
}

function parseJobsList(raw: unknown): RemoteJobSummary[] {
  if (!Array.isArray(raw)) return []
  const out: RemoteJobSummary[] = []
  for (const item of raw) {
    if (!isPlainRecord(item)) continue
    if (typeof item.id !== "string" || typeof item.validator_id !== "string") continue
    const report = isPlainRecord(item.report) ? item.report : null
    out.push({
      id: item.id,
      validatorId: item.validator_id,
      status: typeof item.status === "string" ? item.status : "unknown",
      durationSeconds: isFiniteNum(item.duration_seconds) ? item.duration_seconds : null,
      score: report && isFiniteNum(report.score) ? report.score : null,
    })
  }
  return out
}

function DisconnectedBanner({
  detail,
  loading,
  onRetry,
  onOpenRemote,
  onOpenAccount,
}: {
  readonly detail: string | null
  readonly loading: boolean
  readonly onRetry: () => void
  readonly onOpenRemote: () => void
  readonly onOpenAccount: () => void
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

export function MacroStressPanel({ activeModule, onNavigate }: MacroStressPanelProps) {
  const [apiBase, setApiBase] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [connected, setConnected] = useState(false)
  const [connError, setConnError] = useState<string | null>(null)

  // Macro Engines state
  const [macros, setMacros] = useState<readonly MacroSummary[]>([])
  const [selectedMacro, setSelectedMacro] = useState<MacroGroupKey>("research")
  const [macroPayload, setMacroPayload] = useState(JSON.stringify({ utility_mass_lb: 380 }, null, 2))
  const [macroBusy, setMacroBusy] = useState(false)
  const [macroError, setMacroError] = useState<string | null>(null)
  const [macroResult, setMacroResult] = useState<MacroExecResult | null>(null)

  // Specialist chat state
  const [models, setModels] = useState<readonly LlmModelEntry[]>([])
  const [deltaBuffer, setDeltaBuffer] = useState<number | null>(null)
  const [selectedModel, setSelectedModel] = useState<string>("")
  const [selectedEngineId, setSelectedEngineId] = useState<number>(1)
  const [maxTokensCap, setMaxTokensCap] = useState<string>("2048")
  const [chatInput, setChatInput] = useState("")
  const [chatMessages, setChatMessages] = useState<Record<string, readonly SpecialistChatMsg[]>>({})
  const [chatBusy, setChatBusy] = useState(false)
  const [chatError, setChatError] = useState<string | null>(null)
  const chatAbortRef = useRef<AbortController | null>(null)

  // Stress / VSTE state
  const [serviceChecks, setServiceChecks] = useState<readonly ServiceCheckState[]>([])
  const [recentJobs, setRecentJobs] = useState<readonly RemoteJobSummary[]>([])
  const [stressValidator, setStressValidator] = useState<string>("usse-stress")
  const [stressPayload, setStressPayload] = useState(JSON.stringify({ mode: "unified", load_lb: 350 }, null, 2))
  const [stressBusy, setStressBusy] = useState(false)
  const [stressOutput, setStressOutput] = useState<string | null>(null)
  const [stressError, setStressError] = useState<string | null>(null)
  const [showSelfTest, setShowSelfTest] = useState(false)
  const [proofPatchRepo, setProofPatchRepo] = useState("dominiccalandro1991-byte/nano-sandbox")
  const [proofPatchBase, setProofPatchBase] = useState("main")
  const [incidentQuery, setIncidentQuery] = useState("")
  const stressAbortRef = useRef<AbortController | null>(null)
  const loadAbortRef = useRef<AbortController | null>(null)

  // Abort any in-flight specialist chat when switching lanes or unmounting
  useEffect(() => {
    chatAbortRef.current?.abort()
    setChatBusy(false)
    setChatError(null)
    if (
      activeModule === "research-chat" ||
      activeModule === "inventor-chat" ||
      activeModule === "coder-chat" ||
      activeModule === "deploy-chat"
    ) {
      const cfg = getLaneConfig(activeModule)
      setSelectedEngineId(cfg.minEngine)
    }
    return () => {
      chatAbortRef.current?.abort()
    }
  }, [activeModule])

  const loadBackend = useCallback(async () => {
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller

    const base = getStudioApiBase()
    setApiBase(base)
    if (!base) {
      setConnected(false)
      setConnError("No API URL configured.")
      setMacros([])
      setModels([])
      setServiceChecks([])
      setRecentJobs([])
      return
    }

    setLoading(true)
    setConnError(null)

    const [
      healthRes,
      macrosRes,
      modelsRes,
      validatorsRes,
      jobsRes,
      ppRes,
      idRes,
      ssRes,
      khRes,
    ] = await Promise.allSettled([
      fetchBackendJson(base, "/health", { signal: controller.signal }),
      fetchBackendJson(base, "/nase/macros", { signal: controller.signal }),
      fetchBackendJson(base, "/llm/models", { signal: controller.signal }),
      fetchBackendJson(base, "/validators", { signal: controller.signal }),
      fetchBackendJson(base, "/jobs?limit=20", { signal: controller.signal }),
      fetchBackendJson(base, "/proofpatch/health", { signal: controller.signal }),
      fetchBackendJson(base, "/incidentdojo/health", { signal: controller.signal }),
      fetchBackendJson(base, "/scopeshield/health", { signal: controller.signal }),
      fetchBackendJson(base, "/keyharbor/health", { signal: controller.signal }),
    ])

    if (controller.signal.aborted) return

    const healthOk = healthRes.status === "fulfilled" && healthRes.value.ok
    setConnected(healthOk)
    if (!healthOk) {
      const msg =
        healthRes.status === "fulfilled"
          ? healthRes.value.ok
            ? null
            : healthRes.value.error
          : healthRes.reason instanceof Error
            ? healthRes.reason.message
            : "Health check failed"
      setConnError(msg)
    }

    if (macrosRes.status === "fulfilled" && macrosRes.value.ok) {
      setMacros(parseMacros(macrosRes.value.data))
    } else {
      setMacros([])
    }

    if (modelsRes.status === "fulfilled" && modelsRes.value.ok) {
      const catalog = parseLlmCatalog(modelsRes.value.data)
      setModels(catalog.models)
      setDeltaBuffer(catalog.deltaBuffer)
      setSelectedModel((prev) => {
        if (prev && catalog.models.some((m) => m.id === prev)) return prev
        return catalog.defaultModel ?? catalog.models[0]?.id ?? ""
      })
    } else {
      setModels([])
      setDeltaBuffer(null)
    }

    if (jobsRes.status === "fulfilled" && jobsRes.value.ok) {
      setRecentJobs(parseJobsList(jobsRes.value.data))
    } else {
      setRecentJobs([])
    }

    const toCheck = (
      id: string,
      label: string,
      endpoint: string,
      settled: PromiseSettledResult<Awaited<ReturnType<typeof fetchBackendJson>>>,
    ): ServiceCheckState => {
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

    setServiceChecks([
      toCheck("validators", "Validators (25)", "/validators", validatorsRes),
      toCheck("jobs", "Jobs Queue", "/jobs?limit=20", jobsRes),
      toCheck("proofpatch", "ProofPatch", "/proofpatch/health", ppRes),
      toCheck("incidentdojo", "IncidentDojo", "/incidentdojo/health", idRes),
      toCheck("scopeshield", "ScopeShield", "/scopeshield/health", ssRes),
      toCheck("keyharbor", "KeyHarbor", "/keyharbor/health", khRes),
    ])

    setLoading(false)
  }, [])

  useEffect(() => {
    void loadBackend()
    return () => {
      loadAbortRef.current?.abort()
      stressAbortRef.current?.abort()
    }
  }, [loadBackend])

  const executeMacro = async (macro: MacroGroupKey) => {
    if (!apiBase) {
      setMacroError(DISCONNECTED_BANNER_TEXT)
      return
    }
    const parsed = safeParseJsonObject(macroPayload)
    if (!parsed.ok) {
      setMacroError(parsed.error)
      return
    }
    setMacroBusy(true)
    setMacroError(null)
    const outcome = await fetchBackendJson(apiBase, `/nase/macro/${macro}`, {
      method: "POST",
      body: { payload: parsed.data },
      timeoutMs: STUDIO_JOB_TIMEOUT_MS,
    })
    setMacroBusy(false)
    if (!outcome.ok) {
      setMacroError(outcome.error)
      return
    }
    const parsedExec = parseMacroExec(outcome.data)
    if (!parsedExec) {
      setMacroError("Unexpected response shape from POST /nase/macro.")
      return
    }
    setMacroResult(parsedExec)
  }

  const sendSpecialistTurn = async (lane: LaneConfig) => {
    const prompt = chatInput.trim()
    if (!prompt || chatBusy) return
    if (!apiBase) {
      setChatError(DISCONNECTED_BANNER_TEXT)
      return
    }
    if (!selectedModel) {
      setChatError("No LLM model available from /llm/models.")
      return
    }
    const parsedCap = Number(maxTokensCap)
    const safeCap = Number.isFinite(parsedCap) ? Math.max(256, Math.min(65536, Math.floor(parsedCap))) : 2048

    const prevMsgs = chatMessages[lane.persona] ?? []
    const userMsg: SpecialistChatMsg = {
      id: `u-${Date.now()}`,
      role: "user",
      content: prompt,
    }
    const nextHistory = [...prevMsgs, userMsg]
    setChatMessages((prev) => ({ ...prev, [lane.persona]: nextHistory }))
    setChatInput("")
    setChatError(null)
    setChatBusy(true)

    chatAbortRef.current?.abort()
    const controller = new AbortController()
    chatAbortRef.current = controller

    const outcome = await fetchBackendJson(apiBase, "/llm/chat", {
      method: "POST",
      body: {
        model: selectedModel,
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        persona: lane.persona,
        engine_id: selectedEngineId,
        max_tokens: safeCap,
        stream: false,
      },
      timeoutMs: STUDIO_JOB_TIMEOUT_MS,
      signal: controller.signal,
    })

    if (controller.signal.aborted) {
      setChatBusy(false)
      return
    }
    setChatBusy(false)

    if (!outcome.ok) {
      setChatError(outcome.error)
      return
    }

    if (!isPlainRecord(outcome.data) || typeof outcome.data.content !== "string") {
      setChatError("Unexpected response shape from POST /llm/chat.")
      return
    }

    const assistantMsg: SpecialistChatMsg = {
      id: `a-${Date.now()}`,
      role: "assistant",
      content: outcome.data.content,
      model: typeof outcome.data.model === "string" ? outcome.data.model : selectedModel,
      tokensUsed: isFiniteNum(outcome.data.max_tokens_used) ? outcome.data.max_tokens_used : null,
      finishReason: typeof outcome.data.finish_reason === "string" ? outcome.data.finish_reason : null,
      via: typeof outcome.data.via === "string" ? outcome.data.via : null,
    }
    setChatMessages((prev) => ({ ...prev, [lane.persona]: [...nextHistory, assistantMsg] }))
  }

  const runStressAction = async (
    label: string,
    path: string,
    method: "GET" | "POST" = "GET",
    body?: Record<string, unknown>,
  ) => {
    if (!apiBase) {
      setStressError(DISCONNECTED_BANNER_TEXT)
      return
    }
    stressAbortRef.current?.abort()
    const controller = new AbortController()
    stressAbortRef.current = controller

    setStressBusy(true)
    setStressError(null)
    const outcome = await fetchBackendJson(apiBase, path, {
      method,
      body,
      timeoutMs: STUDIO_JOB_TIMEOUT_MS,
      signal: controller.signal,
    })
    if (controller.signal.aborted) return
    setStressBusy(false)
    if (!outcome.ok) {
      setStressError(`${label}: ${outcome.error}`)
      return
    }
    setStressOutput(`${label} (HTTP ${outcome.status})\n${formatCappedJson(outcome.data)}`)
    if (path === "/jobs") {
      const jobsOutcome = await fetchBackendJson(apiBase, "/jobs?limit=20")
      if (jobsOutcome.ok) setRecentJobs(parseJobsList(jobsOutcome.data))
    }
  }

  const runValidatorStress = async () => {
    const parsed = safeParseJsonObject(stressPayload)
    if (!parsed.ok) {
      setStressError(parsed.error)
      return
    }
    const payload: Record<string, unknown> = {
      ...parsed.data,
      attestation_timestamp: isFiniteNum(parsed.data.attestation_timestamp)
        ? parsed.data.attestation_timestamp
        : Math.floor(Date.now() / 1000),
    }
    await runValidatorPost(stressValidator, payload)
  }

  const runValidatorPost = async (validatorId: string, payload: Record<string, unknown>) => {
    await runStressAction(`POST /jobs (${validatorId})`, "/jobs", "POST", {
      validator_id: validatorId,
      payload,
      label: `studio-stress-${validatorId}`,
    })
  }

  const selectedModelMeta = useMemo(
    () => models.find((m) => m.id === selectedModel) ?? null,
    [models, selectedModel],
  )

  const showDisconnected = !apiBase || (!loading && !connected)

  const renderSectionNav = () => (
    <nav aria-label="Macro and Stress modules" className="scroll-panel flex gap-1.5 overflow-x-auto pb-1">
      <ActionButton
        variant={activeModule === "macro-engines" ? "solid" : "ghost"}
        onClick={() => onNavigate("macro-engines")}
      >
        Macros
      </ActionButton>
      <ActionButton
        variant={activeModule === "research-chat" ? "solid" : "ghost"}
        onClick={() => onNavigate("research-chat")}
      >
        Research
      </ActionButton>
      <ActionButton
        variant={activeModule === "inventor-chat" ? "solid" : "ghost"}
        onClick={() => onNavigate("inventor-chat")}
      >
        Inventor
      </ActionButton>
      <ActionButton
        variant={activeModule === "coder-chat" ? "solid" : "ghost"}
        onClick={() => onNavigate("coder-chat")}
      >
        Coder
      </ActionButton>
      <ActionButton
        variant={activeModule === "deploy-chat" ? "solid" : "ghost"}
        onClick={() => onNavigate("deploy-chat")}
      >
        Deploy
      </ActionButton>
      <ActionButton
        variant={activeModule === "sandbox-stress" ? "solid" : "ghost"}
        onClick={() => onNavigate("sandbox-stress")}
      >
        Stress 25
      </ActionButton>
      <ActionButton
        variant={activeModule === "virtual-stress-tester" ? "solid" : "ghost"}
        onClick={() => onNavigate("virtual-stress-tester")}
      >
        VSTE
      </ActionButton>
      <ActionButton onClick={() => onNavigate("verify")}>Self-Test (31)</ActionButton>
    </nav>
  )

  const renderSpecialistChat = (lane: LaneConfig) => {
    const laneMessages = chatMessages[lane.persona] ?? []
    const estInputTokens =
      laneMessages.reduce((sum, m) => sum + estimateTokens(m.content), 0) +
      estimateTokens(chatInput)
    const phaseEngines = ENGINE_CATALOG_25.filter(
      (e) => e.engineId >= lane.minEngine && e.engineId <= lane.maxEngine,
    )

    return (
      <div className="flex flex-col gap-3">
        <Panel
          title={`${lane.label} (${lane.phaseRange})`}
          hint="POST /llm/chat · AbortController-scoped lane"
          action={<Tag tone={connected ? "primary" : "neutral"}>{lane.persona}</Tag>}
        >
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className="font-mono text-[11px] text-muted-foreground">Model</span>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="min-h-[44px] rounded-md border border-input bg-background px-2.5 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                >
                  {models.length === 0 ? (
                    <option value="">No models loaded</option>
                  ) : (
                    models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-mono text-[11px] text-muted-foreground">Engine slice</span>
                <select
                  value={selectedEngineId}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    if (Number.isFinite(n)) setSelectedEngineId(n)
                  }}
                  className="min-h-[44px] rounded-md border border-input bg-background px-2.5 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                >
                  {phaseEngines.map((eng) => (
                    <option key={eng.engineId} value={eng.engineId}>
                      {eng.phaseLabel} · {eng.validatorId}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-mono text-[11px] text-muted-foreground">
                  Max tokens cap
                </span>
                <input
                  value={maxTokensCap}
                  onChange={(e) => setMaxTokensCap(e.target.value)}
                  inputMode="numeric"
                  className="min-h-[44px] rounded-md border border-input bg-background px-2.5 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <Metric label="Est. input" value={`~${estInputTokens} tok`} />
              <Metric
                label="Context max"
                value={selectedModelMeta ? `${selectedModelMeta.contextMax.toLocaleString()}` : "—"}
              />
              <Metric
                label="Δ buffer"
                value={deltaBuffer !== null ? `${deltaBuffer} tok` : "—"}
              />
            </div>

            <div className="scroll-panel max-h-72 min-h-[160px] space-y-2 overflow-y-auto rounded-md border border-border bg-background/50 p-3">
              {laneMessages.length === 0 ? (
                <EmptyState>
                  Send a prompt scoped to {lane.label} ({lane.phaseRange}, E{selectedEngineId}).
                </EmptyState>
              ) : (
                laneMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn(
                      "rounded-md border px-3 py-2 text-[12px] leading-relaxed",
                      msg.role === "user"
                        ? "ml-auto max-w-[90%] border-primary/35 bg-primary/10 text-foreground"
                        : "max-w-[95%] border-border bg-card text-foreground",
                    )}
                  >
                    <p className="mb-1 font-mono text-[10px] text-muted-foreground">
                      {msg.role}
                      {msg.model ? ` · ${msg.model}` : ""}
                      {msg.tokensUsed !== null && msg.tokensUsed !== undefined ? ` · cap ${msg.tokensUsed}` : ""}
                      {msg.via ? ` · ${msg.via}` : ""}
                      {msg.finishReason ? ` · ${msg.finishReason}` : ""}
                    </p>
                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                  </div>
                ))
              )}
            </div>

            {chatError ? (
              <p className="break-words rounded-md border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-[11px] text-destructive">
                {chatError}
              </p>
            ) : null}

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void sendSpecialistTurn(lane)
              }}
            >
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Prompt ${lane.label}…`}
                aria-label={`${lane.label} prompt`}
                className="min-h-[44px] min-w-0 flex-1 rounded-md border border-input bg-background px-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
              />
              {chatBusy ? (
                <ActionButton
                  variant="fault"
                  onClick={() => {
                    chatAbortRef.current?.abort()
                    setChatBusy(false)
                  }}
                >
                  <Square className="size-3.5" aria-hidden="true" />
                  Stop
                </ActionButton>
              ) : (
                <ActionButton
                  type="submit"
                  variant="solid"
                  disabled={!chatInput.trim() || !connected}
                >
                  <Send className="size-3.5" aria-hidden="true" />
                  Send
                </ActionButton>
              )}
            </form>
          </div>
        </Panel>
      </div>
    )
  }

  const renderStressPanel = () => (
    <div className="flex flex-col gap-3">
      <Panel
        title={activeModule === "sandbox-stress" ? "Sandbox Stress Test (25)" : "Virtual Stress Tester (VSTE)"}
        hint="Live status across /validators, /jobs, /proofpatch, /incidentdojo, /scopeshield, /keyharbor"
        action={
          <ActionButton onClick={() => setShowSelfTest((prev) => !prev)}>
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            {showSelfTest ? "Hide 31-case" : "Self-Test (31)"}
          </ActionButton>
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {serviceChecks.length === 0 ? (
            <EmptyState>No backend probe results yet.</EmptyState>
          ) : (
            serviceChecks.map((check) => (
              <div
                key={check.id}
                className="flex flex-col gap-0.5 rounded-md border border-border bg-background/50 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-[11px] font-medium text-foreground">
                    {check.label}
                  </span>
                  <Tag tone={check.ok ? "primary" : "fault"}>{check.ok ? "ok" : "off"}</Tag>
                </div>
                <span className="truncate font-mono text-[10px] text-muted-foreground">
                  {check.endpoint}
                </span>
                <span className="truncate font-mono text-[10px] text-muted-foreground">
                  {check.detail}
                </span>
              </div>
            ))
          )}
        </div>
      </Panel>

      {showSelfTest ? (
        <div className="space-y-2">
          <VerifyView />
        </div>
      ) : null}

      <Panel title="Run validator stress job" hint="POST /jobs · single bounded execution">
        <div className="flex flex-col gap-2.5">
          <label className="flex flex-col gap-1">
            <span className="font-mono text-[11px] text-muted-foreground">Validator ID</span>
            <select
              value={stressValidator}
              onChange={(e) => setStressValidator(e.target.value)}
              className="min-h-[44px] rounded-md border border-input bg-background px-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
            >
              {ENGINE_CATALOG_25.map((e) => (
                <option key={e.validatorId} value={e.validatorId}>
                  E{e.engineId} ({e.phaseLabel}) — {e.validatorId}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-mono text-[11px] text-muted-foreground">Payload (JSON)</span>
            <textarea
              value={stressPayload}
              onChange={(e) => setStressPayload(e.target.value)}
              rows={4}
              spellCheck={false}
              className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              variant="solid"
              disabled={stressBusy || !connected}
              onClick={() => void runValidatorStress()}
            >
              <Play className="size-3.5" aria-hidden="true" />
              Run job
            </ActionButton>
            <ActionButton
              disabled={stressBusy || !connected}
              onClick={() =>
                void runStressAction(
                  "GET /scopeshield/preflight",
                  "/scopeshield/preflight?profile=nano-sandbox&liveness=false",
                )
              }
            >
              ScopeShield preflight
            </ActionButton>
            <ActionButton
              disabled={stressBusy || !connected}
              onClick={() => void runStressAction("GET /keyharbor/audit", "/keyharbor/audit?limit=10")}
            >
              KeyHarbor audit
            </ActionButton>
            <ActionButton
              disabled={stressBusy || !connected}
              onClick={() =>
                void runStressAction("GET /incidentdojo/incidents", "/incidentdojo/incidents?limit=10")
              }
            >
              IncidentDojo list
            </ActionButton>
            {stressBusy ? (
              <ActionButton
                variant="fault"
                onClick={() => {
                  stressAbortRef.current?.abort()
                  setStressBusy(false)
                }}
              >
                Cancel
              </ActionButton>
            ) : null}
          </div>
        </div>
      </Panel>

      <Panel title="ProofPatch & IncidentDojo checks" hint="POST /proofpatch/verify · POST /incidentdojo/query">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <input
              value={proofPatchRepo}
              onChange={(e) => setProofPatchRepo(e.target.value)}
              placeholder="owner/repo"
              aria-label="ProofPatch repository"
              className="min-h-[44px] rounded-md border border-input bg-background px-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
            />
            <input
              value={proofPatchBase}
              onChange={(e) => setProofPatchBase(e.target.value)}
              placeholder="base branch"
              aria-label="ProofPatch base branch"
              className="min-h-[44px] rounded-md border border-input bg-background px-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
            />
            <ActionButton
              disabled={stressBusy || !connected}
              onClick={() =>
                void runStressAction("POST /proofpatch/verify", "/proofpatch/verify", "POST", {
                  repo: proofPatchRepo.trim(),
                  base: proofPatchBase.trim() || "main",
                })
              }
            >
              Run ProofPatch verify
            </ActionButton>
          </div>
          <div className="flex flex-col gap-2">
            <textarea
              value={incidentQuery}
              onChange={(e) => setIncidentQuery(e.target.value)}
              rows={3}
              placeholder="Paste error stack to query IncidentDojo…"
              aria-label="IncidentDojo error stack query"
              className="w-full resize-y rounded-md border border-input bg-background p-2.5 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
            />
            <ActionButton
              disabled={stressBusy || !connected || !incidentQuery.trim()}
              onClick={() =>
                void runStressAction("POST /incidentdojo/query", "/incidentdojo/query", "POST", {
                  error_stack: incidentQuery.trim(),
                })
              }
            >
              Query IncidentDojo
            </ActionButton>
          </div>
        </div>
      </Panel>

      {stressError ? (
        <p className="break-words rounded-md border border-destructive/40 bg-destructive/10 p-3 font-mono text-[11px] text-destructive">
          {stressError}
        </p>
      ) : null}

      {stressOutput ? (
        <Panel title="Last live output" hint="Capped display">
          <pre className="scroll-panel max-h-72 overflow-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">
            {stressOutput}
          </pre>
        </Panel>
      ) : null}

      <Panel title="Recent jobs" hint={`${recentJobs.length} loaded from GET /jobs`}>
        {recentJobs.length === 0 ? (
          <EmptyState>
            {connected ? "No jobs returned by backend." : "Connect backend API URL to load jobs."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-background/40">
            {recentJobs.slice(0, 12).map((job) => (
              <li key={job.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-[12px] text-foreground">{job.validatorId}</p>
                  <p className="tabnum font-mono text-[11px] text-muted-foreground">
                    score {job.score !== null ? job.score.toFixed(3) : "—"} ·{" "}
                    {job.durationSeconds !== null ? formatMs(job.durationSeconds * 1000) : "—"}
                  </p>
                </div>
                <Tag tone={job.status === "passed" ? "primary" : "fault"}>{job.status}</Tag>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )

  const renderContent = () => {
    switch (activeModule) {
      case "macro-engines":
        return (
          <div className="flex flex-col gap-3">
            <Panel
              title="Macro Engines (5 groups)"
              hint="GET /nase/macros · POST /nase/macro/{name}"
              action={
                <Tag tone={connected ? "primary" : "fault"}>
                  {connected ? `${macros.length || 5} groups` : "disconnected"}
                </Tag>
              }
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {MACRO_GROUP_ORDER.map((group) => {
                  const live = macros.find((m) => m.macro === group)
                  const fallbackIds = ENGINE_CATALOG_25.filter((e) => e.macroGroup === group)
                  const isSelected = selectedMacro === group
                  return (
                    <button
                      key={group}
                      type="button"
                      onClick={() => setSelectedMacro(group)}
                      className={cn(
                        "flex min-h-[44px] flex-col gap-1.5 rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                        isSelected
                          ? "border-primary/55 bg-primary/10"
                          : "border-border bg-background/40 hover:bg-accent",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-semibold text-foreground">
                          {group}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          E{fallbackIds[0]?.engineId}–E{fallbackIds[fallbackIds.length - 1]?.engineId}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                        {live?.role || fallbackIds.map((f) => f.validatorId).join(", ")}
                      </p>
                    </button>
                  )
                })}
              </div>

              <div className="mt-3 flex flex-col gap-2">
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Payload for <span className="text-foreground">{selectedMacro}</span> (JSON; inventor checks utility_mass_lb in 300–500 lb)
                  </span>
                  <textarea
                    value={macroPayload}
                    onChange={(e) => setMacroPayload(e.target.value)}
                    rows={4}
                    spellCheck={false}
                    className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[12px]"
                  />
                </label>
                <ActionButton
                  variant="solid"
                  disabled={macroBusy || !connected}
                  onClick={() => void executeMacro(selectedMacro)}
                >
                  <Activity className="size-3.5" aria-hidden="true" />
                  {macroBusy ? "Executing…" : `Run ${selectedMacro} macro`}
                </ActionButton>
              </div>

              {macroError ? (
                <p className="mt-2 break-words rounded-md border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-[11px] text-destructive">
                  {macroError}
                </p>
              ) : null}

              {macroResult ? (
                <div className="mt-3 flex flex-col gap-2 rounded-md border border-border bg-background/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-medium text-foreground">
                      {macroResult.macroEngine}
                    </span>
                    <Tag tone={macroResult.status === "success" ? "primary" : "fault"}>
                      {macroResult.status}
                    </Tag>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Metric
                      label="Weighted sum"
                      value={macroResult.weightedSum !== null ? macroResult.weightedSum.toFixed(6) : "—"}
                    />
                    <Metric
                      label="Execution"
                      value={macroResult.executionMs !== null ? formatMs(macroResult.executionMs) : "—"}
                    />
                  </div>
                  {macroResult.attestationSignature ? (
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      S_attest: {macroResult.attestationSignature}
                    </p>
                  ) : null}
                  {macroResult.findings.length > 0 ? (
                    <ul className="space-y-1 font-mono text-[11px] text-muted-foreground">
                      {macroResult.findings.map((f, i) => (
                        <li key={i}>· {f}</li>
                      ))}
                    </ul>
                  ) : null}
                  <pre className="scroll-panel max-h-48 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-[11px] text-muted-foreground">
                    {formatCappedJson(macroResult.result)}
                  </pre>
                </div>
              ) : null}
            </Panel>
          </div>
        )

      case "research-chat":
      case "inventor-chat":
      case "coder-chat":
      case "deploy-chat":
        return renderSpecialistChat(getLaneConfig(activeModule))

      case "sandbox-stress":
      case "virtual-stress-tester":
        return renderStressPanel()

      default:
        return assertNever(activeModule)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {renderSectionNav()}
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

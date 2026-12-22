import { readSession } from "@/lib/nhse/account"
import { publicApiBase } from "@/lib/nhse/public-env"
import { getRemoteEngineUrl } from "@/lib/nhse/remote-client"

export type NavGroupId = "chats" | "labs" | "habitats" | "aegis" | "account"

export type LegacyTabId =
  | "overview"
  | "habitats"
  | "files"
  | "graph"
  | "run"
  | "search"
  | "capacity"
  | "verify"
  | "remote"
  | "security"
  | "chat"
  | "account"

export type LivePanelId =
  | "engine-core"
  | "creative-canvas"
  | "macro-stress"
  | "aegis-ops"
  | "settings"

export type LiveModuleId =
  | "usse-lab"
  | "oiav-vault"
  | "engine-registry"
  | "file-vault"
  | "creative-canvas"
  | "macro-engines"
  | "research-chat"
  | "inventor-chat"
  | "coder-chat"
  | "deploy-chat"
  | "sandbox-stress"
  | "virtual-stress-tester"
  | "aegis-ops"
  | "settings"

export type ModuleId = LegacyTabId | LiveModuleId

export type LabsSectionId = "engine-core" | "creative-studio" | "macro-stress"

export type ModuleTarget =
  | { readonly kind: "legacy"; readonly id: LegacyTabId }
  | { readonly kind: "live"; readonly id: LiveModuleId; readonly panel: LivePanelId }

export type ModuleDescriptor = {
  readonly id: ModuleId
  readonly label: string
  readonly shortLabel: string
  readonly description: string
  readonly group: Exclude<NavGroupId, "chats">
  readonly labsSection?: LabsSectionId
  readonly target: ModuleTarget
}

export type PrimaryGroupDescriptor = {
  readonly id: NavGroupId
  readonly label: string
  readonly ariaLabel: string
  readonly defaultModule?: ModuleId
}

export type LabsSectionDescriptor = {
  readonly id: LabsSectionId
  readonly code: string
  readonly label: string
  readonly description: string
}

export const PRIMARY_GROUPS: readonly PrimaryGroupDescriptor[] = [
  { id: "chats", label: "Chats", ariaLabel: "Open Chats drawer" },
  { id: "labs", label: "Labs", ariaLabel: "Open Labs drawer" },
  { id: "habitats", label: "Habitats", ariaLabel: "Habitats workspace", defaultModule: "overview" },
  { id: "aegis", label: "AEGIS", ariaLabel: "AEGIS Security and Ops", defaultModule: "aegis-ops" },
  { id: "account", label: "Account", ariaLabel: "Account and Settings", defaultModule: "account" },
] as const

export const LABS_SECTIONS: readonly LabsSectionDescriptor[] = [
  {
    id: "engine-core",
    code: "A",
    label: "Engine Core",
    description: "NNACC chat runtime, local execution, USSE, OIAV, registry, and vault",
  },
  {
    id: "creative-studio",
    code: "B",
    label: "Creative Studio",
    description: "Generative canvas workspace",
  },
  {
    id: "macro-stress",
    code: "C",
    label: "Macro & Stress",
    description: "Macro engine groups, specialist chats, stress harnesses, and self-tests",
  },
] as const

export const MODULES: readonly ModuleDescriptor[] = [
  // Habitats group (existing VoltAegis tabs)
  {
    id: "overview",
    label: "Overview",
    shortLabel: "Overview",
    description: "What VoltAegis is and how the pieces fit",
    group: "habitats",
    target: { kind: "legacy", id: "overview" },
  },
  {
    id: "habitats",
    label: "Habitats",
    shortLabel: "Habitats",
    description: "Create or select a project container",
    group: "habitats",
    target: { kind: "legacy", id: "habitats" },
  },
  {
    id: "files",
    label: "Files",
    shortLabel: "Files",
    description: "Browse content-addressed files in the habitat",
    group: "habitats",
    target: { kind: "legacy", id: "files" },
  },
  {
    id: "search",
    label: "Search",
    shortLabel: "Search",
    description: "Find habitats and content by text",
    group: "habitats",
    target: { kind: "legacy", id: "search" },
  },
  {
    id: "graph",
    label: "Graph",
    shortLabel: "Graph",
    description: "Architecture and dependency graph for the habitat",
    group: "habitats",
    target: { kind: "legacy", id: "graph" },
  },
  {
    id: "capacity",
    label: "Capacity",
    shortLabel: "Capacity",
    description: "Bytes used, expansion factor, and backend type",
    group: "habitats",
    target: { kind: "legacy", id: "capacity" },
  },

  // Labs — Section A: Engine Core
  {
    id: "chat",
    label: "NNACC Core (25)",
    shortLabel: "NNACC",
    description: "Native chat core with tool routing and habitat memory",
    group: "labs",
    labsSection: "engine-core",
    target: { kind: "legacy", id: "chat" },
  },
  {
    id: "run",
    label: "Local Run",
    shortLabel: "Run",
    description: "Execute NHSE diagnostic modules inside the selected habitat",
    group: "labs",
    labsSection: "engine-core",
    target: { kind: "legacy", id: "run" },
  },
  {
    id: "usse-lab",
    label: "USSE Lab (E23)",
    shortLabel: "USSE",
    description: "Universal Structural Stress Engine simulation lab",
    group: "labs",
    labsSection: "engine-core",
    target: { kind: "live", id: "usse-lab", panel: "engine-core" },
  },
  {
    id: "oiav-vault",
    label: "OIAV Vault (E24)",
    shortLabel: "OIAV",
    description: "Origin & IP Attestation Vault for sealing verified assets",
    group: "labs",
    labsSection: "engine-core",
    target: { kind: "live", id: "oiav-vault", panel: "engine-core" },
  },
  {
    id: "engine-registry",
    label: "Engine Registry (1-25)",
    shortLabel: "Registry",
    description: "Full catalog of engines 1 through 25 and capabilities",
    group: "labs",
    labsSection: "engine-core",
    target: { kind: "live", id: "engine-registry", panel: "engine-core" },
  },
  {
    id: "file-vault",
    label: "File Vault",
    shortLabel: "Vault",
    description: "Content-addressed studio vault artifacts and snapshots",
    group: "labs",
    labsSection: "engine-core",
    target: { kind: "live", id: "file-vault", panel: "engine-core" },
  },

  // Labs — Section B: Creative Studio (Creative Canvas ONLY)
  {
    id: "creative-canvas",
    label: "Creative Canvas (GEN)",
    shortLabel: "Canvas",
    description: "Generative visual studio workspace",
    group: "labs",
    labsSection: "creative-studio",
    target: { kind: "live", id: "creative-canvas", panel: "creative-canvas" },
  },

  // Labs — Section C: Macro & Stress
  {
    id: "macro-engines",
    label: "Macro Engines (5 grp)",
    shortLabel: "Macros",
    description: "Grouped macro engine orchestration across 5 clusters",
    group: "labs",
    labsSection: "macro-stress",
    target: { kind: "live", id: "macro-engines", panel: "macro-stress" },
  },
  {
    id: "research-chat",
    label: "Research Chat (φ1-5)",
    shortLabel: "Research",
    description: "Specialist reasoning lane covering phases φ1–5",
    group: "labs",
    labsSection: "macro-stress",
    target: { kind: "live", id: "research-chat", panel: "macro-stress" },
  },
  {
    id: "inventor-chat",
    label: "Inventor Chat (φ6-10)",
    shortLabel: "Inventor",
    description: "Concept synthesis lane covering phases φ6–10",
    group: "labs",
    labsSection: "macro-stress",
    target: { kind: "live", id: "inventor-chat", panel: "macro-stress" },
  },
  {
    id: "coder-chat",
    label: "Coder Chat (φ11-15)",
    shortLabel: "Coder",
    description: "Implementation engineering lane covering phases φ11–15",
    group: "labs",
    labsSection: "macro-stress",
    target: { kind: "live", id: "coder-chat", panel: "macro-stress" },
  },
  {
    id: "deploy-chat",
    label: "Deploy Chat (φ16-20)",
    shortLabel: "Deploy",
    description: "Verification and release lane covering phases φ16–20",
    group: "labs",
    labsSection: "macro-stress",
    target: { kind: "live", id: "deploy-chat", panel: "macro-stress" },
  },
  {
    id: "sandbox-stress",
    label: "Sandbox Stress Test (25)",
    shortLabel: "Stress 25",
    description: "25-engine sandbox stress and regression harness",
    group: "labs",
    labsSection: "macro-stress",
    target: { kind: "live", id: "sandbox-stress", panel: "macro-stress" },
  },
  {
    id: "virtual-stress-tester",
    label: "Virtual Stress Tester (VSTE)",
    shortLabel: "VSTE",
    description: "Virtual structural load and fault-injection tester",
    group: "labs",
    labsSection: "macro-stress",
    target: { kind: "live", id: "virtual-stress-tester", panel: "macro-stress" },
  },
  {
    id: "verify",
    label: "Self-Test (31-case)",
    shortLabel: "Self-Test",
    description: "Built-in 31-case NHSE verification suite",
    group: "labs",
    labsSection: "macro-stress",
    target: { kind: "legacy", id: "verify" },
  },

  // AEGIS group
  {
    id: "aegis-ops",
    label: "AEGIS Security & Ops",
    shortLabel: "AEGIS Ops",
    description: "Unified security posture, audit events, and operational gates",
    group: "aegis",
    target: { kind: "live", id: "aegis-ops", panel: "aegis-ops" },
  },
  {
    id: "security",
    label: "NASE",
    shortLabel: "NASE",
    description: "Security agents, attestation, and Tool-Gateway",
    group: "aegis",
    target: { kind: "legacy", id: "security" },
  },
  {
    id: "remote",
    label: "Remote Jobs",
    shortLabel: "Remote",
    description: "Submit JSON jobs to the backend engine API",
    group: "aegis",
    target: { kind: "legacy", id: "remote" },
  },

  // Account group
  {
    id: "account",
    label: "Account",
    shortLabel: "Account",
    description: "Sign in, 14-day trial, and subscription state",
    group: "account",
    target: { kind: "legacy", id: "account" },
  },
  {
    id: "settings",
    label: "Settings",
    shortLabel: "Settings",
    description: "Backend API URL, live freshness status, and studio preferences",
    group: "account",
    target: { kind: "live", id: "settings", panel: "settings" },
  },
] as const

export function getModuleById(id: ModuleId): ModuleDescriptor {
  const found = MODULES.find((m) => m.id === id)
  if (!found) {
    return MODULES[0]
  }
  return found
}

export function getModulesForGroup(group: Exclude<NavGroupId, "chats">): readonly ModuleDescriptor[] {
  return MODULES.filter((m) => m.group === group)
}

export function getModulesForLabsSection(section: LabsSectionId): readonly ModuleDescriptor[] {
  return MODULES.filter((m) => m.group === "labs" && m.labsSection === section)
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled discriminated union member: ${String(value)}`)
}

// --- Chats Drawer persistence contracts (strict unknown narrowing) ---

export type ChatFilterId = "all" | "pinned" | "files" | "engines" | "archived"

export type ThreadCategory = "files" | "engines" | "general"

export type StudioThread = {
  readonly id: string
  readonly title: string
  readonly folder: string | null
  readonly category: ThreadCategory
  readonly pinned: boolean
  readonly archived: boolean
  readonly updatedAt: number
  readonly preview: string
}

export type StudioFolder = {
  readonly id: string
  readonly name: string
  readonly createdAt: number
}

export const CHATS_THREADS_STORAGE_KEY = "voltaegis.studio.threads.v1"
export const CHATS_FOLDERS_STORAGE_KEY = "voltaegis.studio.folders.v1"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isThreadCategory(value: unknown): value is ThreadCategory {
  return value === "files" || value === "engines" || value === "general"
}

export function parseStudioThreads(raw: unknown): StudioThread[] {
  if (!Array.isArray(raw)) return []
  const result: StudioThread[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const id = entry.id
    const title = entry.title
    const folder = entry.folder
    const category = entry.category
    const pinned = entry.pinned
    const archived = entry.archived
    const updatedAt = entry.updatedAt
    const preview = entry.preview
    if (
      typeof id !== "string" ||
      id.length === 0 ||
      typeof title !== "string" ||
      (folder !== null && typeof folder !== "string") ||
      !isThreadCategory(category) ||
      typeof pinned !== "boolean" ||
      typeof archived !== "boolean" ||
      typeof updatedAt !== "number" ||
      !Number.isFinite(updatedAt) ||
      typeof preview !== "string"
    ) {
      continue
    }
    result.push({ id, title, folder, category, pinned, archived, updatedAt, preview })
  }
  return result
}

export function parseStudioFolders(raw: unknown): StudioFolder[] {
  if (!Array.isArray(raw)) return []
  const result: StudioFolder[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const id = entry.id
    const name = entry.name
    const createdAt = entry.createdAt
    if (
      typeof id !== "string" ||
      id.length === 0 ||
      typeof name !== "string" ||
      name.trim().length === 0 ||
      typeof createdAt !== "number" ||
      !Number.isFinite(createdAt)
    ) {
      continue
    }
    result.push({ id, name: name.trim(), createdAt })
  }
  return result
}

export function readStoredThreads(): StudioThread[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(CHATS_THREADS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return parseStudioThreads(parsed)
  } catch (err: unknown) {
    console.warn("[studio/chats] Failed to read stored threads:", err instanceof Error ? err.message : "unknown error")
    return []
  }
}

export function writeStoredThreads(threads: readonly StudioThread[]): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(CHATS_THREADS_STORAGE_KEY, JSON.stringify(threads))
  } catch (err: unknown) {
    console.warn("[studio/chats] Failed to persist threads:", err instanceof Error ? err.message : "unknown error")
  }
}

export function readStoredFolders(): StudioFolder[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(CHATS_FOLDERS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return parseStudioFolders(parsed)
  } catch (err: unknown) {
    console.warn("[studio/chats] Failed to read stored folders:", err instanceof Error ? err.message : "unknown error")
    return []
  }
}

export function writeStoredFolders(folders: readonly StudioFolder[]): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(CHATS_FOLDERS_STORAGE_KEY, JSON.stringify(folders))
  } catch (err: unknown) {
    console.warn("[studio/chats] Failed to persist folders:", err instanceof Error ? err.message : "unknown error")
  }
}

// --- Shared strict contracts, verified 25-validator catalog & backend client ---

export const STUDIO_FETCH_TIMEOUT_MS = 8_000
export const STUDIO_JOB_TIMEOUT_MS = 10_000
export const STUDIO_IMAGE_TIMEOUT_MS = 20_000
export const MAX_PAYLOAD_DISPLAY_CHARS = 12_000
export const DISCONNECTED_BANNER_TEXT =
  "Backend disconnected — connect API URL in Account/Settings"

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i

export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  // Reject control chars or script/HTML payloads early
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null
  const lower = trimmed.toLowerCase()
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:")) return null
  if (lower.startsWith("data:")) {
    if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
      return trimmed
    }
    return null
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

export type MacroGroupKey = "research" | "inventor" | "coder" | "deploy" | "chat"

export type EngineCatalogEntry = {
  readonly engineId: number
  readonly validatorId: string
  readonly macroGroup: MacroGroupKey
  readonly phaseLabel: string
}

/**
 * Exact 1..25 ordering mirrored from backend/app/validators/__init__.py
 * and macro slicing from backend/app/nase/engine_core.py.
 */
export const ENGINE_CATALOG_25: readonly EngineCatalogEntry[] = [
  { engineId: 1, validatorId: "soft-body-physics", macroGroup: "research", phaseLabel: "φ1" },
  { engineId: 2, validatorId: "multi-agent-interaction", macroGroup: "research", phaseLabel: "φ2" },
  { engineId: 3, validatorId: "tcc-anomaly", macroGroup: "research", phaseLabel: "φ3" },
  { engineId: 4, validatorId: "cdem-diagnosis", macroGroup: "research", phaseLabel: "φ4" },
  { engineId: 5, validatorId: "rte-repair-plan", macroGroup: "research", phaseLabel: "φ5" },
  { engineId: 6, validatorId: "tier-drift", macroGroup: "inventor", phaseLabel: "φ6" },
  { engineId: 7, validatorId: "physics-qc-matrix", macroGroup: "inventor", phaseLabel: "φ7" },
  { engineId: 8, validatorId: "dependency-collision", macroGroup: "inventor", phaseLabel: "φ8" },
  { engineId: 9, validatorId: "market-absence", macroGroup: "inventor", phaseLabel: "φ9" },
  { engineId: 10, validatorId: "thermal-dissipation", macroGroup: "inventor", phaseLabel: "φ10" },
  { engineId: 11, validatorId: "thermal-gradient", macroGroup: "coder", phaseLabel: "φ11" },
  { engineId: 12, validatorId: "thermo-mechanical-stress", macroGroup: "coder", phaseLabel: "φ12" },
  { engineId: 13, validatorId: "vision-surface-defects", macroGroup: "coder", phaseLabel: "φ13" },
  { engineId: 14, validatorId: "solder-bridge-inspection", macroGroup: "coder", phaseLabel: "φ14" },
  { engineId: 15, validatorId: "geometry-tolerance", macroGroup: "coder", phaseLabel: "φ15" },
  { engineId: 16, validatorId: "uv-luminescence", macroGroup: "deploy", phaseLabel: "φ16" },
  { engineId: 17, validatorId: "fluid-viscosity", macroGroup: "deploy", phaseLabel: "φ17" },
  { engineId: 18, validatorId: "corrosion-oxidation", macroGroup: "deploy", phaseLabel: "φ18" },
  { engineId: 19, validatorId: "barometric-pressure", macroGroup: "deploy", phaseLabel: "φ19" },
  { engineId: 20, validatorId: "causal-fusion", macroGroup: "deploy", phaseLabel: "φ20" },
  { engineId: 21, validatorId: "nase-aegis", macroGroup: "chat", phaseLabel: "φ21" },
  { engineId: 22, validatorId: "nadre-monitor", macroGroup: "chat", phaseLabel: "φ22" },
  { engineId: 23, validatorId: "usse-stress", macroGroup: "chat", phaseLabel: "φ23" },
  { engineId: 24, validatorId: "oiav-vault", macroGroup: "chat", phaseLabel: "φ24" },
  { engineId: 25, validatorId: "nnacc-chat", macroGroup: "chat", phaseLabel: "φ25" },
] as const

export const MACRO_GROUP_ORDER: readonly MacroGroupKey[] = [
  "research",
  "inventor",
  "coder",
  "deploy",
  "chat",
] as const

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function isFiniteNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

export function getStudioApiBase(): string | null {
  return publicApiBase() ?? getRemoteEngineUrl()
}

export function getStudioAuthHeaders(): Record<string, string> {
  const session = readSession()
  if (session && session.provider === "engine" && session.token.trim().length > 0) {
    return { Authorization: `Bearer ${session.token}` }
  }
  return {}
}

export function formatCappedJson(value: unknown, maxChars = MAX_PAYLOAD_DISPLAY_CHARS): string {
  try {
    const raw = JSON.stringify(value, null, 2)
    if (typeof raw !== "string") return String(value)
    if (raw.length <= maxChars) return raw
    return `${raw.slice(0, maxChars)}\n… [truncated ${raw.length - maxChars} chars]`
  } catch (err: unknown) {
    return `[unserializable: ${err instanceof Error ? err.message : "unknown"}]`
  }
}

export function safeParseJsonObject(
  raw: string,
): { readonly ok: true; readonly data: Record<string, unknown> } | { readonly ok: false; readonly error: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, data: {} }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (!isPlainRecord(parsed)) {
      return { ok: false, error: "JSON payload must be an object ({ ... })." }
    }
    return { ok: true, data: parsed }
  } catch (err: unknown) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : "parse error"}`,
    }
  }
}

export type FetchOutcome =
  | { readonly ok: true; readonly status: number; readonly data: unknown }
  | { readonly ok: false; readonly status: number | null; readonly error: string }

export async function fetchBackendJson(
  baseUrl: string,
  path: string,
  options: {
    readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
    readonly body?: Record<string, unknown>
    readonly timeoutMs?: number
    readonly signal?: AbortSignal
  } = {},
): Promise<FetchOutcome> {
  const controller = new AbortController()
  const timeoutMs = Math.min(options.timeoutMs ?? STUDIO_FETCH_TIMEOUT_MS, STUDIO_IMAGE_TIMEOUT_MS)
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)

  const onExternalAbort = () => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) {
      window.clearTimeout(timer)
      return { ok: false, status: null, error: "Request cancelled" }
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true })
  }

  try {
    const headers: Record<string, string> = {
      ...getStudioAuthHeaders(),
    }
    const init: RequestInit = {
      method: options.method ?? "GET",
      headers,
      signal: controller.signal,
    }
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json"
      init.body = JSON.stringify(options.body)
    }

    const response = await fetch(`${baseUrl}${path}`, init)
    const text = await response.text()
    let parsed: unknown = null
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text) as unknown
      } catch (parseErr: unknown) {
        parsed = { raw: text.slice(0, 400), parseError: parseErr instanceof Error ? parseErr.message : "invalid json" }
      }
    }

    if (!response.ok) {
      let detail = response.statusText || `HTTP ${response.status}`
      if (isPlainRecord(parsed) && parsed.detail !== undefined) {
        detail =
          typeof parsed.detail === "string"
            ? parsed.detail
            : formatCappedJson(parsed.detail, 400)
      }
      return { ok: false, status: response.status, error: `${response.status} ${detail}` }
    }

    return { ok: true, status: response.status, data: parsed }
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        ok: false,
        status: null,
        error: options.signal?.aborted ? "Request cancelled" : `Timed out after ${timeoutMs}ms`,
      }
    }
    return {
      ok: false,
      status: null,
      error: err instanceof Error ? err.message : "Network error",
    }
  } finally {
    window.clearTimeout(timer)
    options.signal?.removeEventListener("abort", onExternalAbort)
  }
}


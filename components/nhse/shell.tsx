"use client"

import { useCallback, useEffect, useState } from "react"
import dynamic from "next/dynamic"
import {
  Boxes,
  FlaskConical,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Shield,
  UserCircle,
} from "lucide-react"
import { EngineProvider, useEngine, useEngineQuery } from "./engine-context"
import { CapacityView } from "./capacity-view"
import { FilesView } from "./files-view"
import { GraphView } from "./graph-view"
import { HabitatsView } from "./habitats-view"
import { RemoteView } from "./remote-view"
import { RunView } from "./run-view"
import { SearchView } from "./search-view"
import { VerifyView } from "./verify-view"
import { SecurityView } from "./security-view"
import { ChatView } from "./chat-view"
import { AccountView } from "./account-view"
import {
  PRIMARY_GROUPS,
  assertNever,
  getModuleById,
  getModulesForGroup,
  type LegacyTabId,
  type LiveModuleId,
  type ModuleDescriptor,
  type ModuleId,
  type NavGroupId,
} from "@/components/studio/types"
import { formatBytes, shortHash } from "@/lib/nhse/format"
import { cn } from "@/lib/utils"

import {
  BackendFreshnessPill,
  useBackendFreshness,
  type BackendFreshness,
} from "@/components/studio/studio-status"

const ChatsDrawer = dynamic(
  () => import("@/components/studio/chats-drawer").then((m) => m.ChatsDrawer),
  { ssr: false },
)
const LabsDrawer = dynamic(
  () => import("@/components/studio/labs-drawer").then((m) => m.LabsDrawer),
  { ssr: false },
)
const ComposerDrawer = dynamic(
  () => import("@/components/studio/composer-drawer").then((m) => m.ComposerDrawer),
  { ssr: false },
)
const EngineCorePanel = dynamic(
  () => import("@/components/studio/engine-core-panel").then((m) => m.EngineCorePanel),
  { ssr: false },
)
const CreativeCanvasPanel = dynamic(
  () => import("@/components/studio/creative-canvas-panel").then((m) => m.CreativeCanvasPanel),
  { ssr: false },
)
const MacroStressPanel = dynamic(
  () => import("@/components/studio/macro-stress-panel").then((m) => m.MacroStressPanel),
  { ssr: false },
)
const AegisOpsPanel = dynamic(
  () => import("@/components/studio/aegis-ops-panel").then((m) => m.AegisOpsPanel),
  { ssr: false },
)
const SettingsPanel = dynamic(
  () => import("@/components/studio/studio-status").then((m) => m.SettingsPanel),
  { ssr: false },
)

function GroupIcon({ id }: { readonly id: NavGroupId }) {
  switch (id) {
    case "chats":
      return <MessageSquare className="size-4 shrink-0" aria-hidden="true" />
    case "labs":
      return <FlaskConical className="size-4 shrink-0" aria-hidden="true" />
    case "habitats":
      return <Boxes className="size-4 shrink-0" aria-hidden="true" />
    case "aegis":
      return <Shield className="size-4 shrink-0" aria-hidden="true" />
    case "account":
      return <UserCircle className="size-4 shrink-0" aria-hidden="true" />
    default:
      return assertNever(id)
  }
}

function renderLegacyTab(
  id: LegacyTabId,
  activeId: string | null,
  onSelectHabitat: (id: string) => void,
  onOpenFiles: (id: string) => void,
) {
  switch (id) {
    case "overview":
      return <OverviewPanel />
    case "account":
      return <AccountView />
    case "habitats":
      return <HabitatsView activeId={activeId} onSelect={onSelectHabitat} />
    case "search":
      return <SearchView onOpenHabitat={onOpenFiles} />
    case "verify":
      return <VerifyView />
    case "remote":
      return <RemoteView />
    case "security":
      return <SecurityView />
    case "chat":
      return activeId ? (
        <ChatView habitatId={activeId} />
      ) : (
        <p className="py-16 text-center font-mono text-xs text-muted-foreground">
          select a habitat first (Habitats → Habitats) to ground NNACC
        </p>
      )
    case "files":
      return activeId ? (
        <FilesView habitatId={activeId} />
      ) : (
        <p className="py-16 text-center font-mono text-xs text-muted-foreground">
          select a habitat first (Habitats → Habitats)
        </p>
      )
    case "graph":
      return activeId ? (
        <GraphView habitatId={activeId} />
      ) : (
        <p className="py-16 text-center font-mono text-xs text-muted-foreground">
          select a habitat first (Habitats → Habitats)
        </p>
      )
    case "run":
      return activeId ? (
        <RunView habitatId={activeId} />
      ) : (
        <p className="py-16 text-center font-mono text-xs text-muted-foreground">
          select a habitat first (Habitats → Habitats)
        </p>
      )
    case "capacity":
      return activeId ? (
        <CapacityView habitatId={activeId} />
      ) : (
        <p className="py-16 text-center font-mono text-xs text-muted-foreground">
          select a habitat first (Habitats → Habitats)
        </p>
      )
    default:
      return assertNever(id)
  }
}

function renderLiveModule(
  id: LiveModuleId,
  activeId: string | null,
  freshness: BackendFreshness,
  onNavigate: (next: ModuleId) => void,
) {
  switch (id) {
    case "usse-lab":
    case "oiav-vault":
    case "engine-registry":
    case "file-vault":
      return (
        <EngineCorePanel
          activeModule={id}
          habitatId={activeId}
          onNavigate={onNavigate}
        />
      )
    case "creative-canvas":
      return (
        <CreativeCanvasPanel
          habitatId={activeId}
          onNavigate={onNavigate}
        />
      )
    case "macro-engines":
    case "research-chat":
    case "inventor-chat":
    case "coder-chat":
    case "deploy-chat":
    case "sandbox-stress":
    case "virtual-stress-tester":
      return <MacroStressPanel activeModule={id} onNavigate={onNavigate} />
    case "aegis-ops":
      return <AegisOpsPanel onNavigate={onNavigate} />
    case "settings":
      return <SettingsPanel freshness={freshness} onNavigate={onNavigate} />
    default:
      return assertNever(id)
  }
}

function OverviewPanel() {
  return (
    <div className="flex flex-col gap-3 py-1">
      <section className="rounded-lg border border-border bg-card p-3">
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-mono text-[12px] font-semibold tracking-tight">VoltAegis / NHSE + NASE</h2>
          <span className="shrink-0 rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[9px] text-primary">
            BUILD VA-20260825
          </span>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
          A <span className="text-foreground">content-addressed sandbox</span> for project habitats,
          a suite of <span className="text-foreground">diagnostic engines</span>, and the{" "}
          <span className="text-foreground">NanoAegis (NASE)</span> security formal core. On-device
          storage uses IndexedDB for binaries and localStorage for small metadata. Remote engines
          are optional and follow trial / Pro when Stripe is configured.
        </p>
      </section>
      <section className="rounded-lg border border-border bg-card p-3">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          How to use it
        </h3>
        <ol className="mt-2 list-decimal space-y-2 pl-4 text-[12px] leading-snug text-muted-foreground">
          <li>
            <span className="text-foreground">Habitats</span> — pick or create the project container.
          </li>
          <li>
            <span className="text-foreground">Files / Search</span> — inspect stored content; hashes
            are the source of truth.
          </li>
          <li>
            <span className="text-foreground">Account</span> — optional sign-in. Local engines stay
            free; remote jobs honor trial / Pro.
          </li>
          <li>
            <span className="text-foreground">Remote jobs</span> — run any of the 25 engines by
            pasting a JSON payload.
          </li>
          <li>
            <span className="text-foreground">NASE</span> — security agents, then attestation via Remote.
          </li>
        </ol>
      </section>
      <section className="rounded-lg border border-border bg-card p-3">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          Engine map
        </h3>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Diagnostic engines live in the backend registry and appear under{" "}
          <span className="text-foreground">Remote</span>. Categories include physics soft-body,
          multi-agent, TCC/CDEM/RTE repair stack, thermal &amp; optical suites, chemical/fluid,
          geometry tolerance, causal fusion, and <span className="text-foreground">NASE</span>{" "}
          security formal core.
        </p>
      </section>
    </div>
  )
}

export function Shell() {
  return (
    <EngineProvider>
      <ShellBody />
    </EngineProvider>
  )
}

function isTextControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === "TEXTAREA" || tag === "SELECT") return true
  if (tag === "INPUT") {
    const type = ((target as HTMLInputElement).type || "text").toLowerCase()
    return !["checkbox", "radio", "button", "submit", "reset", "file", "range", "color"].includes(type)
  }
  return target.isContentEditable
}

function ShellBody() {
  const { engine, error, continueInMemory } = useEngine()
  const [activeModule, setActiveModule] = useState<ModuleId>("overview")
  const [activeId, setActiveId] = useState<string | null>(null)
  const [slowBoot, setSlowBoot] = useState(false)
  const [inputFocused, setInputFocused] = useState(false)
  const [railExpanded, setRailExpanded] = useState(true)
  const [chatsOpen, setChatsOpen] = useState(false)
  const [labsOpen, setLabsOpen] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const freshness = useBackendFreshness()

  useEffect(() => {
    if (engine) return setSlowBoot(false)
    const timer = window.setTimeout(() => setSlowBoot(true), 7000)
    return () => window.clearTimeout(timer)
  }, [engine])

  useEffect(() => {
    let blurTimer: number | undefined
    const checkViewportKeyboard = () =>
      Boolean(window.visualViewport && window.visualViewport.height < window.innerHeight * 0.82)

    const onFocusIn = (e: FocusEvent) => {
      if (blurTimer !== undefined) {
        window.clearTimeout(blurTimer)
        blurTimer = undefined
      }
      if (isTextControl(e.target) || checkViewportKeyboard()) {
        setInputFocused(true)
      }
    }

    const onFocusOut = () => {
      if (blurTimer !== undefined) window.clearTimeout(blurTimer)
      blurTimer = window.setTimeout(() => {
        if (!isTextControl(document.activeElement) && !checkViewportKeyboard()) {
          setInputFocused(false)
        }
      }, 120)
    }

    const onViewportResize = () => {
      if (checkViewportKeyboard()) {
        setInputFocused(true)
      } else if (!isTextControl(document.activeElement)) {
        setInputFocused(false)
      }
    }

    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("focusout", onFocusOut)
    window.visualViewport?.addEventListener("resize", onViewportResize)
    return () => {
      if (blurTimer !== undefined) window.clearTimeout(blurTimer)
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("focusout", onFocusOut)
      window.visualViewport?.removeEventListener("resize", onViewportResize)
    }
  }, [])

  const habitats = useEngineQuery((e) => e.listHabitats(), [])
  const capacity = useEngineQuery((e) => e.capacity(), [])

  useEffect(() => {
    const list = habitats.data
    if (!list || list.length === 0) return
    if (!activeId || !list.some((item) => item.id === activeId)) setActiveId(list[0].id)
  }, [habitats.data, activeId])

  const active = (habitats.data ?? []).find((item) => item.id === activeId) ?? null
  const activeMeta: ModuleDescriptor = getModuleById(activeModule)
  const activeGroup: NavGroupId = chatsOpen ? "chats" : labsOpen ? "labs" : activeMeta.group
  const subNavModules = activeMeta.group === "labs" ? [] : getModulesForGroup(activeMeta.group)

  const selectModule = useCallback((id: ModuleId) => {
    setActiveModule(id)
    setChatsOpen(false)
    setLabsOpen(false)
    setComposerOpen(false)
  }, [])

  const handlePrimaryGroupClick = useCallback(
    (groupId: NavGroupId) => {
      switch (groupId) {
        case "chats":
          setLabsOpen(false)
          setComposerOpen(false)
          setChatsOpen((prev) => !prev)
          return
        case "labs":
          setChatsOpen(false)
          setComposerOpen(false)
          setLabsOpen((prev) => !prev)
          return
        case "habitats":
          setChatsOpen(false)
          setLabsOpen(false)
          setComposerOpen(false)
          if (activeMeta.group !== "habitats") setActiveModule("overview")
          return
        case "aegis":
          setChatsOpen(false)
          setLabsOpen(false)
          setComposerOpen(false)
          if (activeMeta.group !== "aegis") setActiveModule("aegis-ops")
          return
        case "account":
          setChatsOpen(false)
          setLabsOpen(false)
          setComposerOpen(false)
          if (activeMeta.group !== "account") setActiveModule("account")
          return
        default:
          return assertNever(groupId)
      }
    },
    [activeMeta.group],
  )

  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="max-w-sm rounded-lg border border-destructive/40 bg-destructive/10 p-4">
          <h1 className="font-mono text-sm text-destructive">Engine failed to start</h1>
          <p className="mt-2 break-words text-[11px] leading-relaxed text-muted-foreground">{error}</p>
        </div>
      </main>
    )
  }

  return (
    <div className="flex min-h-[100dvh] w-full flex-col md:flex-row">
      {/* Desktop collapsible left icon rail */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          "hidden shrink-0 flex-col border-r border-border bg-card/90 transition-[width] duration-200 md:sticky md:top-0 md:flex md:h-[100dvh] motion-reduce:transition-none",
          railExpanded ? "w-56" : "w-16",
        )}
      >
        <div className="flex min-h-[56px] items-center justify-between gap-2 border-b border-border px-2">
          {railExpanded ? (
            <span className="truncate pl-1 font-mono text-[12px] font-semibold tracking-tight text-foreground">
              VoltAegis <span className="text-primary">Studio</span>
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setRailExpanded((prev) => !prev)}
            aria-label={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
            aria-expanded={railExpanded}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            {railExpanded ? (
              <PanelLeftClose className="size-4" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-2" aria-label="Studio groups">
          {PRIMARY_GROUPS.map((group) => {
            const selected = activeGroup === group.id
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => handlePrimaryGroupClick(group.id)}
                aria-label={group.ariaLabel}
                aria-current={selected ? "page" : undefined}
                aria-expanded={
                  group.id === "chats" ? chatsOpen : group.id === "labs" ? labsOpen : undefined
                }
                title={group.label}
                className={cn(
                  "flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-2.5 font-mono text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                  railExpanded ? "justify-start" : "justify-center px-0",
                  selected
                    ? "border border-primary/40 bg-primary/12 text-primary"
                    : "border border-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <GroupIcon id={group.id} />
                {railExpanded ? <span className="truncate">{group.label}</span> : null}
              </button>
            )
          })}
        </nav>

        <div className="border-t border-border p-2">
          <button
            type="button"
            onClick={() => {
              setChatsOpen(false)
              setLabsOpen(false)
              setComposerOpen(true)
            }}
            aria-label="Open Composer drawer"
            className={cn(
              "flex min-h-[44px] w-full items-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-2.5 font-mono text-[12px] text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
              railExpanded ? "justify-start" : "justify-center px-0",
            )}
          >
            <Plus className="size-4 shrink-0" aria-hidden="true" />
            {railExpanded ? <span className="truncate">Composer</span> : null}
          </button>
        </div>
      </aside>

      <div className="flex min-h-[100dvh] min-w-0 flex-1 flex-col">
        <header
          className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 px-3 py-2">
            <div className="flex min-w-0 flex-col">
              <h1 className="truncate font-mono text-[13px] font-semibold tracking-tight">
                VoltAegis<span className="text-primary"> / </span>
                <span className="text-muted-foreground">
                  {active ? active.name : engine ? "no habitat" : "booting"}
                </span>
              </h1>
              <p className="tabnum truncate font-mono text-[11px] text-muted-foreground">
                {engine ? engine.backend : "—"} · head {shortHash(active?.head, 7)}
                {capacity.data
                  ? ` · ${formatBytes(capacity.data.physicalBytes)} · ${capacity.data.expansionFactor.toFixed(1)}×`
                  : ""}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="hidden sm:block">
                <BackendFreshnessPill
                  freshness={freshness}
                  onClick={() => selectModule("settings")}
                />
              </div>
              <div className="sm:hidden">
                <BackendFreshnessPill
                  freshness={freshness}
                  compact
                  onClick={() => selectModule("settings")}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setChatsOpen(false)
                  setLabsOpen(false)
                  setComposerOpen(true)
                }}
                aria-label="Open Composer drawer"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-primary/40 bg-primary/10 text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none md:hidden"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 border-t border-border/60 px-3 py-1.5">
            <p className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">
              <span className="text-foreground">{activeMeta.label}</span>
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              {activeMeta.description}
            </p>
            {activeMeta.group === "labs" ? (
              <button
                type="button"
                onClick={() => setLabsOpen(true)}
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-md border border-border px-2.5 font-mono text-[11px] uppercase tracking-[0.06em] text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
              >
                Labs
              </button>
            ) : null}
          </div>

          {subNavModules.length > 1 ? (
            <nav
              aria-label={`${activeMeta.group} sections`}
              className="mx-auto w-full max-w-3xl border-t border-border/60 px-2 py-1"
            >
              <ul className="scroll-panel flex gap-1 overflow-x-auto">
                {subNavModules.map((mod) => {
                  const selected = activeModule === mod.id
                  return (
                    <li key={mod.id} className="shrink-0">
                      <button
                        type="button"
                        onClick={() => selectModule(mod.id)}
                        aria-current={selected ? "page" : undefined}
                        className={cn(
                          "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                          selected
                            ? "border border-primary/45 bg-primary/12 text-primary"
                            : "border border-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                      >
                        {mod.shortLabel}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </nav>
          ) : null}
        </header>

        <main className="mx-auto w-full max-w-3xl min-w-0 flex-1 px-3 py-3">
          {!engine ? (
            <div className="py-16 text-center font-mono text-xs text-muted-foreground">
              <p>opening container…</p>
              {slowBoot ? (
                <button
                  type="button"
                  onClick={continueInMemory}
                  className="mt-4 min-h-[44px] rounded border border-border px-3 text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Retry / Continue in Memory
                </button>
              ) : null}
            </div>
          ) : activeMeta.target.kind === "live" ? (
            renderLiveModule(activeMeta.target.id, activeId, freshness, selectModule)
          ) : (
            renderLegacyTab(
              activeMeta.target.id,
              activeId,
              setActiveId,
              (id) => {
                setActiveId(id)
                setActiveModule("files")
              },
            )
          )}
        </main>

        {/* Mobile single-row 5-icon bottom bar */}
        {!inputFocused ? (
          <nav
            className="sticky bottom-0 z-20 border-t border-border bg-background/95 backdrop-blur-md md:hidden"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            aria-label="App sections"
          >
            <ul className="mx-auto grid w-full max-w-3xl grid-cols-5 gap-1 px-1.5 py-1">
              {PRIMARY_GROUPS.map((group) => {
                const selected = activeGroup === group.id
                return (
                  <li key={group.id} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => handlePrimaryGroupClick(group.id)}
                      aria-label={group.ariaLabel}
                      aria-current={selected ? "page" : undefined}
                      aria-expanded={
                        group.id === "chats" ? chatsOpen : group.id === "labs" ? labsOpen : undefined
                      }
                      className={cn(
                        "flex min-h-[48px] w-full min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-md px-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                        selected
                          ? "bg-primary/12 text-primary"
                          : "text-muted-foreground active:bg-accent",
                      )}
                    >
                      <GroupIcon id={group.id} />
                      <span className="truncate font-mono text-[10px] tracking-[0.02em]">
                        {group.label}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>
        ) : null}
      </div>

      {chatsOpen ? (
        <ChatsDrawer
          open={chatsOpen}
          onClose={() => setChatsOpen(false)}
          onOpenNnaccChat={() => selectModule("chat")}
        />
      ) : null}

      {labsOpen ? (
        <LabsDrawer
          open={labsOpen}
          activeModule={activeModule}
          onSelectModule={selectModule}
          onClose={() => setLabsOpen(false)}
        />
      ) : null}

      {composerOpen ? (
        <ComposerDrawer
          open={composerOpen}
          onClose={() => setComposerOpen(false)}
          onSelectModule={selectModule}
        />
      ) : null}
    </div>
  )
}

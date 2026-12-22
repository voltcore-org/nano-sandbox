"use client"

import { useEffect } from "react"
import {
  Activity,
  ChevronRight,
  Cpu,
  FolderLock,
  Layers,
  MessageSquare,
  Palette,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import {
  LABS_SECTIONS,
  assertNever,
  getModulesForLabsSection,
  type LabsSectionId,
  type ModuleId,
} from "./types"

type LabsDrawerProps = {
  readonly open: boolean
  readonly activeModule: ModuleId
  readonly onSelectModule: (id: ModuleId) => void
  readonly onClose: () => void
}

function SectionIcon({ sectionId }: { readonly sectionId: LabsSectionId }) {
  switch (sectionId) {
    case "engine-core":
      return <Cpu className="size-4 text-primary" aria-hidden="true" />
    case "creative-studio":
      return <Palette className="size-4 text-primary" aria-hidden="true" />
    case "macro-stress":
      return <Activity className="size-4 text-primary" aria-hidden="true" />
    default:
      return assertNever(sectionId)
  }
}

function ModuleBadgeIcon({ id }: { readonly id: ModuleId }) {
  if (id === "chat" || id.endsWith("-chat")) {
    return <MessageSquare className="size-4 shrink-0" aria-hidden="true" />
  }
  if (id === "file-vault" || id === "oiav-vault") {
    return <FolderLock className="size-4 shrink-0" aria-hidden="true" />
  }
  if (id === "creative-canvas") {
    return <Sparkles className="size-4 shrink-0" aria-hidden="true" />
  }
  if (id === "verify") {
    return <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
  }
  if (id === "run") {
    return <Terminal className="size-4 shrink-0" aria-hidden="true" />
  }
  return <Layers className="size-4 shrink-0" aria-hidden="true" />
}

export function LabsDrawer({ open, activeModule, onSelectModule, onClose }: LabsDrawerProps) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-40 flex"
      role="dialog"
      aria-modal="true"
      aria-label="Labs drawer"
    >
      <button
        type="button"
        aria-label="Close Labs drawer backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-background/70 backdrop-blur-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <aside
        className="relative z-10 flex h-full w-full max-w-md flex-col border-r border-border bg-card shadow-xl"
        style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div className="min-w-0">
            <h2 className="font-mono text-sm font-semibold tracking-tight text-foreground">Labs</h2>
            <p className="text-[11px] text-muted-foreground">
              Engine Core, Creative Studio &amp; Macro / Stress
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Labs drawer"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3">
          {LABS_SECTIONS.map((section) => {
            const items = getModulesForLabsSection(section.id)
            return (
              <section key={section.id} aria-labelledby={`labs-sec-${section.id}`}>
                <div className="mb-2 flex items-start gap-2">
                  <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded border border-primary/30 bg-primary/10">
                    <SectionIcon sectionId={section.id} />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id={`labs-sec-${section.id}`}
                      className="font-mono text-[12px] font-semibold uppercase tracking-[0.1em] text-foreground"
                    >
                      Section {section.code} — {section.label}
                    </h3>
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {section.description}
                    </p>
                  </div>
                </div>

                <ul className="space-y-1.5">
                  {items.map((item) => {
                    const selected = activeModule === item.id
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectModule(item.id)
                            onClose()
                          }}
                          aria-current={selected ? "page" : undefined}
                          className={cn(
                            "flex min-h-[48px] w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                            selected
                              ? "border-primary/50 bg-primary/12 text-foreground"
                              : "border-border bg-background/60 text-foreground hover:bg-accent",
                          )}
                        >
                          <span className={cn(selected ? "text-primary" : "text-muted-foreground")}>
                            <ModuleBadgeIcon id={item.id} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-mono text-[12px] font-medium">
                              {item.label}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                              {item.description}
                            </span>
                          </span>
                          <ChevronRight
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>
      </aside>
    </div>
  )
}

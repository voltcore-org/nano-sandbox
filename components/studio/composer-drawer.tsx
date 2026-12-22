"use client"

import { useEffect, useState } from "react"
import {
  Camera,
  Clock,
  Globe,
  ImagePlus,
  Monitor,
  Paperclip,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
} from "lucide-react"
import { assertNever, type ModuleId } from "./types"

type ComposerDrawerProps = {
  readonly open: boolean
  readonly onClose: () => void
  readonly onSelectModule: (id: ModuleId) => void
}

type ComposerActionId =
  | "add-files"
  | "screenshot"
  | "camera"
  | "web-search"
  | "generate-image"
  | "recent-files"

type ComposerAction = {
  readonly id: ComposerActionId
  readonly label: string
  readonly detail: string
}

const COMPOSER_ACTIONS: readonly ComposerAction[] = [
  { id: "add-files", label: "Add files / photos", detail: "Attach local media or documents to context" },
  { id: "screenshot", label: "Screenshot", detail: "Capture current view for diagnostic inspection" },
  { id: "camera", label: "Camera", detail: "Use device camera input on supported devices" },
  { id: "web-search", label: "Web search", detail: "Attach live search query to NNACC turn" },
  { id: "generate-image", label: "Generate image", detail: "Route prompt to Creative Canvas generator" },
  { id: "recent-files", label: "Recent files", detail: "Pick from habitat content-addressed files" },
] as const

type SkillShortcut = {
  readonly id: string
  readonly label: string
  readonly moduleId: ModuleId
  readonly detail: string
}

const SKILL_SHORTCUTS: readonly SkillShortcut[] = [
  { id: "usse-stress", label: "USSE Stress", moduleId: "usse-lab", detail: "Open USSE Lab (E23)" },
  {
    id: "vste",
    label: "Virtual Stress Tester",
    moduleId: "virtual-stress-tester",
    detail: "Open VSTE harness",
  },
  {
    id: "creative-canvas",
    label: "Creative Canvas",
    moduleId: "creative-canvas",
    detail: "Open generative canvas",
  },
  { id: "oiav-seal", label: "OIAV Seal", moduleId: "oiav-vault", detail: "Open OIAV Vault (E24)" },
] as const

function ActionIcon({ id }: { readonly id: ComposerActionId }) {
  switch (id) {
    case "add-files":
      return <Paperclip className="size-4 text-primary" aria-hidden="true" />
    case "screenshot":
      return <Monitor className="size-4 text-primary" aria-hidden="true" />
    case "camera":
      return <Camera className="size-4 text-primary" aria-hidden="true" />
    case "web-search":
      return <Globe className="size-4 text-primary" aria-hidden="true" />
    case "generate-image":
      return <ImagePlus className="size-4 text-primary" aria-hidden="true" />
    case "recent-files":
      return <Clock className="size-4 text-primary" aria-hidden="true" />
    default:
      return assertNever(id)
  }
}

function SkillIcon({ moduleId }: { readonly moduleId: ModuleId }) {
  if (moduleId === "usse-lab") return <Zap className="size-4 text-primary" aria-hidden="true" />
  if (moduleId === "virtual-stress-tester") return <Wrench className="size-4 text-primary" aria-hidden="true" />
  if (moduleId === "creative-canvas") return <Sparkles className="size-4 text-primary" aria-hidden="true" />
  return <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
}

export function ComposerDrawer({ open, onClose, onSelectModule }: ComposerDrawerProps) {
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const handleActionClick = (action: ComposerAction) => {
    if (action.id === "recent-files") {
      onSelectModule("files")
      onClose()
      return
    }
    if (action.id === "generate-image") {
      onSelectModule("creative-canvas")
      onClose()
      return
    }
    if (action.id === "web-search") {
      onSelectModule("search")
      onClose()
      return
    }
    setNotice(`${action.label}: Use Habitats → Files to upload or attach local content directly.`)
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Composer drawer"
    >
      <button
        type="button"
        aria-label="Close Composer drawer backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-background/70 backdrop-blur-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div
        className="relative z-10 w-full max-w-lg rounded-t-xl border border-border bg-card shadow-xl md:rounded-xl"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <div className="min-w-0">
            <h2 className="font-mono text-sm font-semibold tracking-tight text-foreground">
              Composer
            </h2>
            <p className="text-[11px] text-muted-foreground">Quick actions &amp; skill shortcuts</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Composer drawer"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[75dvh] space-y-4 overflow-y-auto p-4">
          {notice ? (
            <div
              role="status"
              className="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 font-mono text-[12px] text-foreground"
            >
              {notice}
            </div>
          ) : null}

          <section aria-labelledby="composer-actions-heading">
            <h3
              id="composer-actions-heading"
              className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"
            >
              Actions
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {COMPOSER_ACTIONS.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => handleActionClick(action)}
                  className="flex min-h-[48px] w-full items-center gap-2.5 rounded-md border border-border bg-background/60 px-3 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded border border-primary/30 bg-primary/10">
                    <ActionIcon id={action.id} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[12px] font-medium text-foreground">
                      {action.label}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {action.detail}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section aria-labelledby="composer-skills-heading">
            <h3
              id="composer-skills-heading"
              className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"
            >
              Skills Shortcuts
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {SKILL_SHORTCUTS.map((skill) => (
                <button
                  key={skill.id}
                  type="button"
                  onClick={() => {
                    onSelectModule(skill.moduleId)
                    onClose()
                  }}
                  className="flex min-h-[48px] w-full items-center gap-2.5 rounded-md border border-border bg-background/60 px-3 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded border border-primary/30 bg-primary/10">
                    <SkillIcon moduleId={skill.moduleId} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[12px] font-medium text-foreground">
                      {skill.label}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {skill.detail}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

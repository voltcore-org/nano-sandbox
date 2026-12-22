"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  AlertTriangle,
  Download,
  ImageIcon,
  RefreshCw,
  Save,
  Sparkles,
  X,
} from "lucide-react"
import { useEngine } from "@/components/nhse/engine-context"
import { ActionButton, EmptyState, Metric, Panel, Tag } from "@/components/nhse/primitives"
import { cn } from "@/lib/utils"
import {
  DISCONNECTED_BANNER_TEXT,
  STUDIO_IMAGE_TIMEOUT_MS,
  fetchBackendJson,
  getStudioApiBase,
  isFiniteNum,
  isPlainRecord,
  sanitizeImageUrl,
  type ModuleId,
} from "./types"

const PROMPT_MAX_LEN = 800

type CreativeCanvasPanelProps = {
  readonly habitatId: string | null
  readonly onNavigate: (id: ModuleId) => void
}

type MediaImageResult = {
  readonly provider: string
  readonly url: string
  readonly prompt: string
  readonly fallback: string | null
  readonly cost: number
  readonly generatedAt: number
}

function parseMediaImageResponse(raw: unknown): MediaImageResult | null {
  if (!isPlainRecord(raw)) return null
  if (
    typeof raw.provider !== "string" ||
    raw.provider.trim().length === 0 ||
    typeof raw.prompt !== "string" ||
    !isFiniteNum(raw.cost)
  ) {
    return null
  }
  const safeUrl = sanitizeImageUrl(raw.url)
  if (!safeUrl) return null
  const fallback =
    raw.fallback === null || raw.fallback === undefined
      ? null
      : typeof raw.fallback === "string"
        ? raw.fallback
        : null
  return {
    provider: raw.provider.trim(),
    url: safeUrl,
    prompt: raw.prompt,
    fallback,
    cost: raw.cost,
    generatedAt: Date.now(),
  }
}

export function CreativeCanvasPanel({ habitatId, onNavigate }: CreativeCanvasPanelProps) {
  const { engine } = useEngine()
  const [apiBase, setApiBase] = useState<string | null>(null)
  const [prompt, setPrompt] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<MediaImageResult | null>(null)
  const [imgState, setImgState] = useState<"idle" | "loading" | "loaded" | "error">("idle")
  const [saveNotice, setSaveNotice] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const abortRef = useRef<AbortController | null>(null)

  const syncApiBase = useCallback(() => {
    setApiBase(getStudioApiBase())
  }, [])

  useEffect(() => {
    syncApiBase()
    return () => {
      abortRef.current?.abort()
    }
  }, [syncApiBase])

  const handleCancel = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setBusy(false)
  }

  const handleGenerate = async () => {
    const base = getStudioApiBase()
    setApiBase(base)
    setError(null)
    setSaveNotice(null)
    setSaveError(null)

    const trimmed = prompt.trim()
    if (trimmed.length === 0) {
      setError("Enter a prompt before generating an image.")
      return
    }
    if (trimmed.length > PROMPT_MAX_LEN) {
      setError(`Prompt must be ${PROMPT_MAX_LEN} characters or fewer.`)
      return
    }
    if (!base) {
      setError(DISCONNECTED_BANNER_TEXT)
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setBusy(true)
    const outcome = await fetchBackendJson(base, "/media/image", {
      method: "POST",
      body: { prompt: trimmed },
      timeoutMs: STUDIO_IMAGE_TIMEOUT_MS,
      signal: controller.signal,
    })

    if (controller.signal.aborted) {
      setBusy(false)
      return
    }

    setBusy(false)
    abortRef.current = null

    if (!outcome.ok) {
      setError(outcome.error)
      return
    }

    const parsed = parseMediaImageResponse(outcome.data)
    if (!parsed) {
      setError(
        "Backend returned an invalid or unsafe image payload. Only https://, http://, or base64 PNG/JPEG/WEBP data URLs are allowed.",
      )
      return
    }

    setResult(parsed)
    setImgState("loading")
  }

  const handleSaveToHabitat = async () => {
    if (!result) return
    setSaveNotice(null)
    setSaveError(null)

    if (!engine) {
      setSaveError("Local habitat engine is still booting.")
      return
    }
    if (!habitatId) {
      setSaveError("Select a habitat first (Habitats → Habitats) to save manifests to CAS.")
      return
    }

    setSaving(true)
    try {
      const slug = result.prompt
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32) || "canvas"
      const path = `creative-canvas/${result.generatedAt}-${slug}.json`
      const manifest = JSON.stringify(
        {
          kind: "creative-canvas-image",
          provider: result.provider,
          url: result.url,
          prompt: result.prompt,
          fallback: result.fallback,
          cost: result.cost,
          generatedAt: new Date(result.generatedAt).toISOString(),
        },
        null,
        2,
      )
      await engine.writeFile(habitatId, path, manifest, `save creative-canvas ${slug}`)
      setSaveNotice(`Saved manifest to CAS: ${path}`)
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : "Failed to save manifest to habitat.")
    } finally {
      setSaving(false)
    }
  }

  const handleDownload = async () => {
    if (!result) return
    setSaveError(null)
    try {
      const safeUrl = sanitizeImageUrl(result.url)
      if (!safeUrl) {
        setSaveError("Blocked unsafe image URL.")
        return
      }
      const link = document.createElement("a")
      link.href = safeUrl
      link.download = `voltaegis-canvas-${result.generatedAt}.png`
      link.rel = "noopener noreferrer"
      link.target = "_blank"
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : "Download failed.")
    }
  }

  const disconnected = !apiBase

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {disconnected ? (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[12px] font-medium text-foreground">
                {DISCONNECTED_BANNER_TEXT}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                Creative Canvas calls POST /media/image on your configured backend — no placeholder
                or synthetic images are shown while disconnected.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ActionButton onClick={syncApiBase}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Recheck URL
            </ActionButton>
            <ActionButton onClick={() => onNavigate("settings")}>Settings</ActionButton>
            <ActionButton onClick={() => onNavigate("remote")}>Remote Jobs</ActionButton>
          </div>
        </div>
      ) : null}

      <Panel
        title="Creative Canvas (GEN)"
        hint="POST /media/image · Pollinations 1024×1024 (prompt-only schema)"
        action={
          <Tag tone={disconnected ? "fault" : busy ? "neutral" : "primary"}>
            {disconnected ? "DISCONNECTED" : busy ? "generating" : "ready"}
          </Tag>
        }
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void handleGenerate()
          }}
        >
          <label className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-muted-foreground">Image prompt</span>
              <span className="tabnum font-mono text-[11px] text-muted-foreground">
                {prompt.length} / {PROMPT_MAX_LEN}
              </span>
            </div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={PROMPT_MAX_LEN}
              rows={4}
              placeholder="Describe the visual artifact to generate…"
              className="w-full resize-y rounded-md border border-input bg-background p-3 text-base leading-relaxed text-foreground placeholder:text-muted-foreground/70 outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[13px]"
            />
          </label>

          <p className="font-mono text-[11px] text-muted-foreground">
            Backend endpoint accepts <span className="text-foreground">prompt</span> (1–800 chars)
            and returns a fixed <span className="text-foreground">1024×1024</span> image URL.
          </p>

          <div className="flex flex-wrap gap-2">
            <ActionButton
              variant="solid"
              type="submit"
              disabled={busy || disconnected || prompt.trim().length === 0}
            >
              <Sparkles
                className={cn(
                  "size-3.5",
                  busy && "animate-pulse motion-reduce:animate-none",
                )}
                aria-hidden="true"
              />
              {busy ? "Generating…" : "Generate image"}
            </ActionButton>
            {busy ? (
              <ActionButton onClick={handleCancel}>
                <X className="size-3.5" aria-hidden="true" />
                Cancel
              </ActionButton>
            ) : null}
          </div>

          {error ? (
            <p
              role="alert"
              className="break-words rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 font-mono text-[11px] text-destructive"
            >
              {error}
            </p>
          ) : null}
        </form>
      </Panel>

      <Panel
        title="Output Preview"
        hint={
          result
            ? `${result.provider} · cost $${result.cost.toFixed(2)}`
            : "Awaiting live backend response"
        }
      >
        {!result ? (
          <EmptyState>
            <span className="inline-flex items-center gap-1.5">
              <ImageIcon className="size-4 shrink-0" aria-hidden="true" />
              {disconnected
                ? "Connect a backend URL in Settings or Remote Jobs to generate images."
                : "Submit a prompt above to call POST /media/image."}
            </span>
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="relative overflow-hidden rounded-md border border-border bg-background/60">
              {imgState === "loading" ? (
                <p className="p-4 text-center font-mono text-[11px] text-muted-foreground">
                  loading image from {result.provider}…
                </p>
              ) : null}
              {imgState === "error" ? (
                <p className="p-4 text-center font-mono text-[11px] text-destructive">
                  Image URL returned by backend failed to load in the browser.
                </p>
              ) : null}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={result.url}
                alt={`Generated image for: ${result.prompt}`}
                referrerPolicy="no-referrer"
                onLoad={() => setImgState("loaded")}
                onError={() => setImgState("error")}
                className={cn(
                  "block h-auto w-full object-contain",
                  imgState === "loaded" ? "opacity-100" : "max-h-0 opacity-0",
                )}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Metric label="Provider" value={result.provider} emphasis={imgState === "loaded"} />
              <Metric label="Cost" value={`$${result.cost.toFixed(2)}`} />
              <Metric label="Fallback" value={result.fallback ?? "none"} />
            </div>

            <div className="flex flex-wrap gap-2">
              <ActionButton variant="solid" onClick={() => void handleDownload()}>
                <Download className="size-3.5" aria-hidden="true" />
                Open / Download
              </ActionButton>
              <ActionButton
                onClick={() => void handleSaveToHabitat()}
                disabled={saving || !habitatId}
              >
                <Save className="size-3.5" aria-hidden="true" />
                {saving ? "Saving…" : "Save to Habitat"}
              </ActionButton>
            </div>

            {!habitatId ? (
              <p className="font-mono text-[11px] text-muted-foreground">
                Select a habitat (Habitats → Habitats) to save the image manifest into local CAS.
              </p>
            ) : null}

            {saveNotice ? (
              <p role="status" className="break-words font-mono text-[11px] text-primary">
                {saveNotice}
              </p>
            ) : null}
            {saveError ? (
              <p role="alert" className="break-words font-mono text-[11px] text-destructive">
                {saveError}
              </p>
            ) : null}
          </div>
        )}
      </Panel>
    </div>
  )
}

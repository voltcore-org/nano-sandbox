"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  Archive,
  FolderPlus,
  MessageSquare,
  Pin,
  Plus,
  Search,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import {
  assertNever,
  readStoredFolders,
  readStoredThreads,
  writeStoredFolders,
  writeStoredThreads,
  type ChatFilterId,
  type StudioFolder,
  type StudioThread,
} from "./types"

type ChatsDrawerProps = {
  readonly open: boolean
  readonly onClose: () => void
  readonly onOpenNnaccChat: () => void
}

const FILTER_PILLS: readonly { readonly id: ChatFilterId; readonly label: string }[] = [
  { id: "all", label: "All" },
  { id: "pinned", label: "Pinned" },
  { id: "files", label: "Files" },
  { id: "engines", label: "Engines" },
  { id: "archived", label: "Archived" },
] as const

function matchesFilter(thread: StudioThread, filter: ChatFilterId): boolean {
  switch (filter) {
    case "all":
      return !thread.archived
    case "pinned":
      return thread.pinned && !thread.archived
    case "files":
      return thread.category === "files" && !thread.archived
    case "engines":
      return thread.category === "engines" && !thread.archived
    case "archived":
      return thread.archived
    default:
      return assertNever(filter)
  }
}

export function ChatsDrawer({ open, onClose, onOpenNnaccChat }: ChatsDrawerProps) {
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<ChatFilterId>("all")
  const [threads, setThreads] = useState<StudioThread[]>([])
  const [folders, setFolders] = useState<StudioFolder[]>([])
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null)
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState("")
  const [hydrated, setHydrated] = useState(false)
  const searchRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setThreads(readStoredThreads())
    setFolders(readStoredFolders())
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    writeStoredThreads(threads)
  }, [threads, hydrated])

  useEffect(() => {
    if (!hydrated) return
    writeStoredFolders(folders)
  }, [folders, hydrated])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  const filteredThreads = useMemo(() => {
    const q = query.trim().toLowerCase()
    return threads.filter((t) => {
      if (!matchesFilter(t, filter)) return false
      if (selectedFolder !== null && t.folder !== selectedFolder) return false
      if (!q) return true
      return (
        t.title.toLowerCase().includes(q) ||
        t.preview.toLowerCase().includes(q)
      )
    })
  }, [threads, filter, selectedFolder, query])

  if (!open) return null

  const handleCreateFolder = () => {
    const trimmed = newFolderName.trim()
    if (!trimmed) return
    const folder: StudioFolder = {
      id: `fld-${Date.now()}-${folders.length}`,
      name: trimmed,
      createdAt: Date.now(),
    }
    setFolders((prev) => [folder, ...prev])
    setNewFolderName("")
    setCreatingFolder(false)
  }

  const handleNewThread = () => {
    const now = Date.now()
    const category = filter === "files" ? "files" : filter === "engines" ? "engines" : "general"
    const thread: StudioThread = {
      id: `thr-${now}-${threads.length}`,
      title: query.trim() ? query.trim() : `NNACC Session ${threads.length + 1}`,
      folder: selectedFolder,
      category,
      pinned: filter === "pinned",
      archived: false,
      updatedAt: now,
      preview: "Habitat-grounded NNACC conversation thread.",
    }
    setThreads((prev) => [thread, ...prev])
    onOpenNnaccChat()
    onClose()
  }

  const togglePin = (id: string) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned, updatedAt: Date.now() } : t)),
    )
  }

  const toggleArchive = (id: string) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === id ? { ...t, archived: !t.archived, updatedAt: Date.now() } : t)),
    )
  }

  return (
    <div
      className="fixed inset-0 z-40 flex"
      role="dialog"
      aria-modal="true"
      aria-label="Chats drawer"
    >
      <button
        type="button"
        aria-label="Close Chats drawer backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-background/70 backdrop-blur-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <aside
        className="relative z-10 flex h-full w-full max-w-sm flex-col border-r border-border bg-card shadow-xl"
        style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div className="min-w-0">
            <h2 className="font-mono text-sm font-semibold tracking-tight text-foreground">Chats</h2>
            <p className="text-[11px] text-muted-foreground">Threads, folders &amp; local history</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Chats drawer"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 border-b border-border p-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats…"
              aria-label="Search chats"
              className="min-h-[44px] w-full rounded-md border border-border bg-background pr-3 pl-9 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
            />
          </div>

          <div className="scroll-panel flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter chats">
            {FILTER_PILLS.map((pill) => {
              const active = filter === pill.id
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilter(pill.id)}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md border px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                    active
                      ? "border-primary/50 bg-primary/15 text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {pill.label}
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCreatingFolder((prev) => !prev)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 font-mono text-[11px] uppercase tracking-[0.06em] text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <FolderPlus className="size-4" aria-hidden="true" />
              New Folder
            </button>
            <button
              type="button"
              onClick={handleNewThread}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md bg-primary px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <Plus className="size-4" aria-hidden="true" />
              New Thread
            </button>
          </div>

          {creatingFolder ? (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                handleCreateFolder()
              }}
            >
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name"
                aria-label="New folder name"
                className="min-h-[44px] min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
              />
              <button
                type="submit"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md border border-primary/50 bg-primary/15 px-3 font-mono text-[11px] uppercase tracking-[0.06em] text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Save
              </button>
            </form>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {folders.length > 0 ? (
            <div className="mb-3">
              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                Folders
              </p>
              <div className="scroll-panel flex gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedFolder(null)}
                  className={cn(
                    "inline-flex min-h-[44px] shrink-0 items-center rounded-md border px-3 font-mono text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                    selectedFolder === null
                      ? "border-primary/50 bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  All folders
                </button>
                {folders.map((folder) => {
                  const active = selectedFolder === folder.id
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => setSelectedFolder(active ? null : folder.id)}
                      className={cn(
                        "inline-flex min-h-[44px] shrink-0 items-center rounded-md border px-3 font-mono text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                        active
                          ? "border-primary/50 bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {folder.name}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            Threads ({filteredThreads.length})
          </p>

          {filteredThreads.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-background/40 px-3 py-6 text-center">
              <MessageSquare className="mx-auto size-5 text-muted-foreground" aria-hidden="true" />
              <p className="mt-2 text-[13px] text-foreground">No matching threads yet</p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                Start a new thread to open NNACC Core and store history locally on this device.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {filteredThreads.map((thread) => (
                <li
                  key={thread.id}
                  className="rounded-md border border-border bg-background/60 p-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenNnaccChat()
                        onClose()
                      }}
                      className="min-h-[44px] min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <p className="truncate font-mono text-[12px] font-medium text-foreground">
                        {thread.title}
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                        {thread.preview}
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => togglePin(thread.id)}
                        aria-label={thread.pinned ? `Unpin ${thread.title}` : `Pin ${thread.title}`}
                        aria-pressed={thread.pinned}
                        className={cn(
                          "inline-flex size-11 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                          thread.pinned
                            ? "border-primary/50 bg-primary/15 text-primary"
                            : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                      >
                        <Pin className="size-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleArchive(thread.id)}
                        aria-label={
                          thread.archived ? `Unarchive ${thread.title}` : `Archive ${thread.title}`
                        }
                        aria-pressed={thread.archived}
                        className={cn(
                          "inline-flex size-11 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                          thread.archived
                            ? "border-primary/50 bg-primary/15 text-primary"
                            : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                      >
                        <Archive className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  )
}

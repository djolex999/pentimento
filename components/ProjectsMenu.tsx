"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type SubmitEvent as ReactSubmitEvent,
} from "react";
import { ChevronDownIcon, TrashIcon } from "@/components/icons";
import { checkerboardStyle } from "@/components/checkerboard";
import type { ProjectMeta } from "@/lib/project-model";
import type { ProjectStatus } from "@/lib/use-projects";

type ProjectsMenuProps = {
  projects: ProjectMeta[];
  currentId: string | null;
  currentName: string | null;
  status: ProjectStatus;
  storageAvailable: boolean;
  notice: string | null;
  actionError: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  onCreateNew: () => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  onDismissNotice: () => void;
  onDismissActionError: () => void;
};

const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-ui font-semibold text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-raised";
const menuItemClass =
  "flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-ui font-medium text-dim transition-colors hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-dim";
const actionButtonClass =
  "shrink-0 rounded px-1 py-0.5 text-micro font-medium text-faint transition-colors hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink disabled:cursor-not-allowed disabled:opacity-40";
const deleteButtonClass =
  "grid h-7 w-7 shrink-0 place-items-center rounded-md text-faint transition-colors hover:bg-hover hover:text-danger focus-visible:bg-hover focus-visible:text-danger disabled:cursor-not-allowed disabled:opacity-40";
const inputClass =
  "min-w-0 flex-1 rounded-md border border-line-strong bg-app px-2 py-1 text-ui text-ink placeholder:text-faint focus:border-accent focus-visible:outline-none";
const smallButtonClass =
  "shrink-0 rounded-md bg-accent px-2 py-1 text-micro font-semibold text-accent-ink transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

const THUMB_CHECKER: CSSProperties = checkerboardStyle(8);

function formatRelativeTime(updatedAt: number): string {
  const elapsed = Math.max(0, Date.now() - updatedAt);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (elapsed < minute) return "just now";
  if (elapsed < hour) return `${Math.floor(elapsed / minute)}m ago`;
  if (elapsed < day) return `${Math.floor(elapsed / hour)}h ago`;
  if (elapsed < 7 * day) return `${Math.floor(elapsed / day)}d ago`;
  return new Date(updatedAt).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function layerCountLabel(count: number): string {
  return `${count} ${count === 1 ? "layer" : "layers"}`;
}

function ProjectThumbnail({ thumbnail }: { thumbnail: Blob | null }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!thumbnail) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(thumbnail);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [thumbnail]);

  return (
    <span
      aria-hidden="true"
      className="block h-10 w-10 shrink-0 overflow-hidden rounded-md border border-line-strong"
      style={THUMB_CHECKER}
    >
      {url ? (
        <span
          className="block h-full w-full bg-contain bg-center bg-no-repeat"
          style={{ backgroundImage: `url("${url}")` }}
        />
      ) : null}
    </span>
  );
}

export function ProjectsMenu({
  projects,
  currentId,
  currentName,
  status,
  storageAvailable,
  notice,
  actionError,
  busy,
  onOpen,
  onCreateNew,
  onRename,
  onDuplicate,
  onRemove,
  onDismissNotice,
  onDismissActionError,
}: ProjectsMenuProps) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const restoreRenameFocusRef = useRef<string | null>(null);

  const displayName = currentName ?? "Untitled";
  const warning = status === "failed" || !storageAvailable;
  const showDot = warning || notice !== null;

  function resetRowState() {
    setEditingId(null);
    setDraft("");
    setConfirmingId(null);
  }

  function closeMenu() {
    setOpen(false);
    resetRowState();
  }

  useEffect(() => {
    if (!open) return;

    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      ?.focus();

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node) || !rootRef.current?.contains(target)) {
        setOpen(false);
        setEditingId(null);
        setDraft("");
        setConfirmingId(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      setEditingId(null);
      setDraft("");
      setConfirmingId(null);
      triggerRef.current?.focus();
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!editingId) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [editingId]);

  useEffect(() => {
    if (editingId !== null) return;
    const id = restoreRenameFocusRef.current;
    if (id === null) return;
    restoreRenameFocusRef.current = null;

    const buttons =
      menuRef.current?.querySelectorAll<HTMLButtonElement>("[data-rename-id]");
    const button = buttons
      ? Array.from(buttons).find((item) => item.dataset.renameId === id)
      : undefined;
    button?.focus();
  }, [editingId]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)
    ) {
      return;
    }

    const menu = menuRef.current;
    if (!menu) return;

    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ),
    );
    if (items.length === 0) return;

    const currentIndex = items.findIndex(
      (item) => item === document.activeElement,
    );
    let nextIndex: number;
    switch (event.key) {
      case "ArrowDown":
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
        break;
      case "ArrowUp":
        nextIndex =
          currentIndex < 0
            ? items.length - 1
            : (currentIndex - 1 + items.length) % items.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = items.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    items[nextIndex]?.focus();
  }

  function startRename(project: ProjectMeta) {
    restoreRenameFocusRef.current = null;
    setConfirmingId(null);
    setEditingId(project.id);
    setDraft(project.name);
  }

  function cancelRename() {
    restoreRenameFocusRef.current = editingId;
    setEditingId(null);
    setDraft("");
  }

  function handleRenameSubmit(event: ReactSubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingId) return;
    const nextName = draft.trim();
    if (nextName.length < 1 || nextName.length > 60) return;
    restoreRenameFocusRef.current = editingId;
    onRename(editingId, nextName);
    setEditingId(null);
    setDraft("");
  }

  function handleOpen(id: string) {
    closeMenu();
    triggerRef.current?.focus();
    onOpen(id);
  }

  function handleCreateNew() {
    closeMenu();
    triggerRef.current?.focus();
    onCreateNew();
  }

  function handleDuplicate(id: string) {
    setConfirmingId(null);
    onDuplicate(id);
  }

  function handleDelete(id: string) {
    if (confirmingId !== id) {
      setConfirmingId(id);
      return;
    }
    setConfirmingId(null);
    onRemove(id);
  }

  const canRename =
    draft.trim().length >= 1 && draft.trim().length <= 60 && !busy;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        ref={triggerRef}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="projects-menu"
        title="Projects"
        onClick={() => {
          if (open) closeMenu();
          else setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || open) return;
          event.preventDefault();
          setOpen(true);
        }}
        className={buttonClass}
      >
        <span className="sr-only">Projects: </span>
        <span className="max-w-[12rem] truncate">{displayName}</span>
        {showDot ? (
          <>
            <span className="sr-only">
              {warning
                ? "Warning: changes are not being saved."
                : "Notice: a project limit notice is waiting."}
            </span>
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger"
            />
          </>
        ) : null}
        <ChevronDownIcon className="h-4 w-4 shrink-0 text-dim" />
      </button>

      {open ? (
        <div
          id="projects-menu"
          ref={menuRef}
          role="menu"
          aria-label="Projects"
          onKeyDown={handleMenuKeyDown}
          className="scroll-thin absolute right-0 top-full z-50 mt-2 max-h-[min(36rem,calc(100dvh-7rem))] w-[23rem] overflow-y-auto rounded-lg border border-line-strong bg-panel p-1 shadow-2xl"
        >
          {notice ? (
            <div className="mb-1 flex items-start gap-2 rounded-md bg-raised px-2.5 py-1.5">
              <p className="min-w-0 flex-1 text-meta leading-snug text-dim">
                {notice}
              </p>
              <button
                type="button"
                onClick={onDismissNotice}
                className={actionButtonClass}
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {actionError ? (
            <div
              role="alert"
              className="mb-1 flex items-start gap-2 rounded-md border border-danger/40 bg-app px-2.5 py-1.5"
            >
              <p className="min-w-0 flex-1 text-meta leading-snug text-danger">
                {actionError}
              </p>
              <button
                type="button"
                onClick={onDismissActionError}
                className={actionButtonClass}
              >
                Dismiss
              </button>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
            <span className="min-w-0 truncate text-ui font-semibold text-ink">
              {displayName}
            </span>
            {status === "saving" ? (
              <span aria-live="polite" className="shrink-0 text-meta text-dim">
                Saving…
              </span>
            ) : status === "saved" ? (
              <span aria-live="polite" className="shrink-0 text-meta text-faint">
                Saved
              </span>
            ) : null}
          </div>

          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={handleCreateNew}
            className={`${menuItemClass} w-full`}
          >
            New project
          </button>

          <div className="my-1 h-px bg-line" />

          <div role="group" aria-labelledby="projects-saved-heading">
            <p
              id="projects-saved-heading"
              className="px-2.5 py-1 text-meta font-semibold text-faint"
            >
              Saved projects
            </p>

            {projects.length === 0 ? (
              <p className="px-2.5 py-1 text-meta text-faint">
                No saved projects yet.
              </p>
            ) : (
              <ul>
                {projects.map((project) => {
                  const isCurrent = project.id === currentId;
                  const isEditing = editingId === project.id;
                  const isConfirming = confirmingId === project.id;

                  return (
                    <li
                      key={project.id}
                      className={`rounded-md ${isCurrent ? "bg-raised" : ""}`}
                    >
                      {isEditing ? (
                        <form
                          onSubmit={handleRenameSubmit}
                          className="flex items-center gap-1 px-1.5 py-1"
                        >
                          <label
                            htmlFor={`project-rename-${project.id}`}
                            className="sr-only"
                          >
                            Project name
                          </label>
                          <input
                            id={`project-rename-${project.id}`}
                            ref={renameInputRef}
                            type="text"
                            value={draft}
                            maxLength={60}
                            onChange={(event) => setDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key !== "Escape") return;
                              event.preventDefault();
                              event.stopPropagation();
                              cancelRename();
                            }}
                            className={inputClass}
                          />
                          <button
                            type="submit"
                            disabled={!canRename}
                            className={smallButtonClass}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={cancelRename}
                            className={actionButtonClass}
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            role="menuitem"
                            disabled={busy}
                            aria-current={isCurrent ? "true" : undefined}
                            onClick={() => handleOpen(project.id)}
                            className={menuItemClass}
                          >
                            <ProjectThumbnail thumbnail={project.thumbnail} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-ui font-medium text-ink">
                                {project.name}
                              </span>
                              <span className="block truncate text-meta text-faint">
                                {layerCountLabel(project.layerTotal)} · Edited{" "}
                                {formatRelativeTime(project.updatedAt)}
                              </span>
                            </span>
                          </button>

                          <div className="flex shrink-0 items-center pr-0.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => startRename(project)}
                              aria-label={`Rename ${project.name}`}
                              title="Rename project"
                              data-rename-id={project.id}
                              className={actionButtonClass}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDuplicate(project.id)}
                              aria-label={`Duplicate ${project.name}`}
                              title="Duplicate project"
                              className={actionButtonClass}
                            >
                              Duplicate
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDelete(project.id)}
                              aria-label={
                                isConfirming
                                  ? `Confirm delete ${project.name}`
                                  : `Delete ${project.name}`
                              }
                              title={
                                isConfirming
                                  ? "Click again to delete"
                                  : "Delete project"
                              }
                              className={
                                isConfirming
                                  ? "shrink-0 rounded-md px-1.5 py-1 text-micro font-semibold text-danger transition-colors hover:bg-hover focus-visible:bg-hover disabled:cursor-not-allowed disabled:opacity-40"
                                  : deleteButtonClass
                              }
                            >
                              {isConfirming ? (
                                "Confirm delete"
                              ) : (
                                <TrashIcon className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <p className="mt-1 border-t border-line px-2.5 py-1.5 text-micro text-faint">
            Saved projects stay in this browser.
          </p>
        </div>
      ) : null}
    </div>
  );
}

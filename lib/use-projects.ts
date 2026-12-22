import { useCallback, useEffect, useRef, useState } from "react";
import type { LayerItem } from "@/components/LayerPanel";
import {
  changedLayerIds,
  copyProjectName,
  defaultProjectName,
  MAX_PROJECTS,
  sanitizeProjectName,
  type ProjectMeta,
  type ProjectSettings,
} from "@/lib/project-model";
import {
  ProjectConflictError,
  deleteProject,
  duplicateProject,
  isStorageAvailable,
  listProjects,
  loadProject,
  pruneProjects,
  renameProject,
  saveProject,
} from "@/lib/projects-db";
import { makeThumbnail } from "@/lib/thumbnail";

const LAST_PROJECT_KEY = "pentimento.lastProject";
const AUTOSAVE_DELAY_MS = 1000;

export type ProjectStatus = "idle" | "saving" | "saved" | "failed";

export type OpenProjectPayload = {
  layers: LayerItem[];
  settings: ProjectSettings;
};

export type UseProjectsOptions = {
  layers: LayerItem[];
  settings: ProjectSettings;
  busy: boolean;
  onOpen: (project: OpenProjectPayload) => void;
  onReset: () => void;
};

export type UseProjectsResult = {
  projects: ProjectMeta[];
  currentId: string | null;
  currentName: string | null;
  status: ProjectStatus;
  saveError: string | null;
  actionError: string | null;
  notice: string | null;
  storageAvailable: boolean;
  open: (id: string) => Promise<void>;
  createNew: () => Promise<void>;
  rename: (id: string, name: string) => Promise<void>;
  duplicate: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  dismissActionError: () => void;
  dismissNotice: () => void;
};

function projectErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  return "The browser storage operation failed.";
}

function pruneNotice(count: number): string {
  const projects = count === 1 ? "project" : "projects";
  return `Removed the ${count} oldest ${projects} to stay under the limit of ${MAX_PROJECTS}.`;
}

function layerDataMap(
  layers: { id: string; data: string }[],
): Map<string, string> {
  return new Map(layers.map((layer) => [layer.id, layer.data]));
}

function structureSignature(
  layers: { id: string; visible: boolean }[],
): string {
  return layers
    .map((layer) => `${layer.id}:${layer.visible ? "1" : "0"}`)
    .join("|");
}

function settingsSignature(settings: ProjectSettings): string {
  return JSON.stringify([
    settings.prompt,
    settings.imageSize,
    settings.thinking,
    settings.splitParts,
    settings.selectedId,
  ]);
}

function readLastProjectId(): string | null {
  try {
    return window.localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

function rememberLastProject(id: string): void {
  try {
    window.localStorage.setItem(LAST_PROJECT_KEY, id);
  } catch {
    // localStorage can be blocked; reopening the last project is a convenience.
  }
}

function forgetLastProject(): void {
  try {
    window.localStorage.removeItem(LAST_PROJECT_KEY);
  } catch {
    // localStorage can be blocked; nothing to clean up in that case.
  }
}

export function useProjects({
  layers,
  settings,
  busy,
  onOpen,
  onReset,
}: UseProjectsOptions): UseProjectsResult {
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [currentName, setCurrentName] = useState<string | null>(null);
  const [status, setStatusState] = useState<ProjectStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [storageAvailable, setStorageAvailable] = useState(true);

  // Latest values for async work queued on the promise chain.
  const latestRef = useRef({ layers, settings, busy, onOpen, onReset });
  useEffect(() => {
    latestRef.current = { layers, settings, busy, onOpen, onReset };
  }, [layers, settings, busy, onOpen, onReset]);

  const currentIdRef = useRef<string | null>(null);
  const currentNameRef = useRef<string | null>(null);
  // updatedAt of the stored version this tab last loaded or saved.
  const versionRef = useRef<number | null>(null);
  const lastSavedRef = useRef<Map<string, string>>(new Map());
  const lastStructureRef = useRef<string | null>(null);
  const lastSettingsRef = useRef<string | null>(null);
  const statusRef = useRef<ProjectStatus>("idle");
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Every save, open, rename, duplicate and delete runs here, one at a time.
  const chainRef = useRef<Promise<void>>(Promise.resolve());

  const setStatus = useCallback((next: ProjectStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const dismissActionError = useCallback(() => setActionError(null), []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  // Same comparison the autosave effect uses, but against the latest editor
  // values queued on the promise chain.
  const hasUnsavedChanges = useCallback((): boolean => {
    const { layers: currentLayers, settings: currentSettings } =
      latestRef.current;
    if (currentIdRef.current === null && currentLayers.length === 0) {
      return false;
    }

    return (
      changedLayerIds(lastSavedRef.current, currentLayers).size > 0 ||
      lastStructureRef.current !== structureSignature(currentLayers) ||
      lastSettingsRef.current !== settingsSignature(currentSettings)
    );
  }, []);

  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = chainRef.current.then(task);
    chainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, []);

  const performSave = useCallback(async (): Promise<void> => {
    const {
      layers: currentLayers,
      settings: currentSettings,
    } = latestRef.current;
    const existingId = currentIdRef.current;

    if (existingId === null && currentLayers.length === 0) {
      dirtyRef.current = false;
      return;
    }

    const dirtyLayerIds = changedLayerIds(lastSavedRef.current, currentLayers);
    const structure = structureSignature(currentLayers);
    const settingsKey = settingsSignature(currentSettings);
    const structureChanged = lastStructureRef.current !== structure;
    const settingsChanged = lastSettingsRef.current !== settingsKey;

    if (
      existingId !== null &&
      dirtyLayerIds.size === 0 &&
      !structureChanged &&
      !settingsChanged
    ) {
      dirtyRef.current = false;
      return;
    }

    let id = existingId ?? crypto.randomUUID();
    let conflictNotice: string | null = null;
    const name =
      currentNameRef.current ??
      defaultProjectName(currentLayers[0]?.name ?? "");

    dirtyRef.current = false;
    savingRef.current = true;
    if (statusRef.current !== "failed") setStatus("saving");

    try {
      // Rebuild the thumbnail only when pixels, visibility or order changed;
      // undefined keeps the stored thumbnail for settings-only saves.
      const thumbnail =
        dirtyLayerIds.size > 0 || structureChanged
          ? await makeThumbnail(currentLayers)
          : undefined;

      let meta: ProjectMeta;
      try {
        meta = await saveProject({
          id,
          name,
          settings: currentSettings,
          layers: currentLayers,
          thumbnail,
          dirtyLayerIds,
          expectedUpdatedAt: versionRef.current,
        });
      } catch (error) {
        if (!(error instanceof ProjectConflictError)) throw error;
        // Another tab changed or deleted this project. Keep both versions:
        // this tab continues in a copy that holds all of its own layers.
        id = crypto.randomUUID();
        meta = await saveProject({
          id,
          name: copyProjectName(name),
          settings: currentSettings,
          layers: currentLayers,
          thumbnail: thumbnail ?? (await makeThumbnail(currentLayers)),
          expectedUpdatedAt: null,
        });
        conflictNotice = `"${name}" was changed or deleted in another tab, so this tab's version was saved as "${meta.name}".`;
      }

      // Refs move only on success, so a failed save leaves the editor dirty.
      lastSavedRef.current = layerDataMap(currentLayers);
      lastStructureRef.current = structure;
      lastSettingsRef.current = settingsKey;
      currentIdRef.current = id;
      currentNameRef.current = meta.name;
      versionRef.current = meta.updatedAt;
      setCurrentId(id);
      setCurrentName(meta.name);
      rememberLastProject(id);
      setSaveError(null);
      setStatus("saved");
      setStorageAvailable(isStorageAvailable());
    } catch (error) {
      setStatus("failed");
      setSaveError(projectErrorMessage(error));
      setStorageAvailable(isStorageAvailable());
      return;
    } finally {
      savingRef.current = false;
    }

    // Pruning and listing run after the save succeeded: their failure is an
    // action error, not a save failure.
    if (conflictNotice) setNotice(conflictNotice);
    try {
      const pruned = await pruneProjects(id);
      if (pruned > 0) {
        setNotice([conflictNotice, pruneNotice(pruned)].filter(Boolean).join(" "));
      }
      const list = await listProjects();
      setProjects(list);
    } catch (error) {
      setActionError(projectErrorMessage(error));
      setStorageAvailable(isStorageAvailable());
    }
  }, [setStatus]);

  const flushPendingSaveNow = useCallback(async (): Promise<void> => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) await performSave();
  }, [performSave]);

  const clearEditorState = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    dirtyRef.current = false;
    currentIdRef.current = null;
    currentNameRef.current = null;
    versionRef.current = null;
    lastSavedRef.current = new Map();
    lastStructureRef.current = null;
    lastSettingsRef.current = null;
    setCurrentId(null);
    setCurrentName(null);
    // A failed save stays failed until a later save succeeds.
    if (statusRef.current !== "failed") setStatus("idle");
    forgetLastProject();
    latestRef.current.onReset();
  }, [setStatus]);

  const loadAndOpen = useCallback(
    async (id: string): Promise<void> => {
      try {
        const loaded = await loadProject(id);
        if (!loaded) {
          setActionError("The saved project could not be found.");
          return;
        }

        const nextLayers: LayerItem[] = loaded.layers;
        const nextSettings = loaded.record.settings;

        lastSavedRef.current = layerDataMap(nextLayers);
        lastStructureRef.current = structureSignature(nextLayers);
        lastSettingsRef.current = settingsSignature(nextSettings);
        currentIdRef.current = id;
        currentNameRef.current = loaded.record.name;
        versionRef.current = loaded.record.updatedAt;
        setCurrentId(id);
        setCurrentName(loaded.record.name);
        rememberLastProject(id);
        setStorageAvailable(isStorageAvailable());

        latestRef.current.onOpen({ layers: nextLayers, settings: nextSettings });
      } catch (error) {
        setActionError(projectErrorMessage(error));
        setStorageAvailable(isStorageAvailable());
      }
    },
    [],
  );

  const open = useCallback(
    (id: string): Promise<void> => {
      if (latestRef.current.busy) return Promise.resolve();
      return enqueue(async () => {
        setActionError(null);
        await flushPendingSaveNow();
        if (
          hasUnsavedChanges() &&
          !window.confirm(
            "Your latest changes could not be saved. Discard them and continue?",
          )
        ) {
          return;
        }
        await loadAndOpen(id);
      });
    },
    [enqueue, flushPendingSaveNow, hasUnsavedChanges, loadAndOpen],
  );

  const createNew = useCallback((): Promise<void> => {
    if (latestRef.current.busy) return Promise.resolve();
    return enqueue(async () => {
      setActionError(null);
      await flushPendingSaveNow();
      if (
        hasUnsavedChanges() &&
        !window.confirm(
          "Your latest changes could not be saved. Discard them and continue?",
        )
      ) {
        return;
      }
      clearEditorState();
    });
  }, [enqueue, flushPendingSaveNow, hasUnsavedChanges, clearEditorState]);

  const rename = useCallback(
    (id: string, name: string): Promise<void> => {
      if (latestRef.current.busy) return Promise.resolve();
      return enqueue(async () => {
        setActionError(null);
        try {
          const safeName = sanitizeProjectName(name);
          if (!safeName) {
            throw new Error(
              "A project name must be between 1 and 60 characters.",
            );
          }
          const renamed = await renameProject(id, safeName);
          if (currentIdRef.current === id) {
            // Adopt the new version only if this tab had the previous one, so a
            // rename cannot hide changes made in another tab.
            if (versionRef.current === renamed.previousUpdatedAt) {
              versionRef.current = renamed.updatedAt;
            }
            currentNameRef.current = safeName;
            setCurrentName(safeName);
          }
          const list = await listProjects();
          setProjects(list);
          setStorageAvailable(isStorageAvailable());
        } catch (error) {
          setActionError(projectErrorMessage(error));
          setStorageAvailable(isStorageAvailable());
        }
      });
    },
    [enqueue],
  );

  const duplicate = useCallback(
    (id: string): Promise<void> => {
      if (latestRef.current.busy) return Promise.resolve();
      return enqueue(async () => {
        setActionError(null);
        await flushPendingSaveNow();
        try {
          const copy = await duplicateProject(id, crypto.randomUUID());
          // A copy can push the total past the limit, so prune like a save does.
          const pruned = await pruneProjects(copy.id);
          if (pruned > 0) setNotice(pruneNotice(pruned));
          const list = await listProjects();
          setProjects(list);
          setStorageAvailable(isStorageAvailable());
        } catch (error) {
          setActionError(projectErrorMessage(error));
          setStorageAvailable(isStorageAvailable());
        }
      });
    },
    [enqueue, flushPendingSaveNow],
  );

  const remove = useCallback(
    (id: string): Promise<void> => {
      if (latestRef.current.busy) return Promise.resolve();
      return enqueue(async () => {
        setActionError(null);
        await flushPendingSaveNow();
        const deletingCurrent = currentIdRef.current === id;
        if (
          deletingCurrent &&
          hasUnsavedChanges() &&
          !window.confirm(
            "Your latest changes could not be saved. Discard them and continue?",
          )
        ) {
          return;
        }
        try {
          await deleteProject(id);
          const list = await listProjects();
          setProjects(list);
          setStorageAvailable(isStorageAvailable());
          if (deletingCurrent) clearEditorState();
        } catch (error) {
          setActionError(projectErrorMessage(error));
          setStorageAvailable(isStorageAvailable());
        }
      });
    },
    [enqueue, flushPendingSaveNow, hasUnsavedChanges, clearEditorState],
  );

  // Load the list once, then reopen the project remembered in localStorage.
  useEffect(() => {
    let cancelled = false;
    void enqueue(async () => {
      setActionError(null);
      setStorageAvailable(isStorageAvailable());
      try {
        const list = await listProjects();
        if (cancelled) return;
        setProjects(list);

        // Do not overwrite work the user started while the list was loading.
        const lastId = readLastProjectId();
        if (
          lastId &&
          list.some((project) => project.id === lastId) &&
          latestRef.current.layers.length === 0 &&
          !dirtyRef.current
        ) {
          await loadAndOpen(lastId);
        }
      } catch (error) {
        if (cancelled) return;
        setActionError(projectErrorMessage(error));
        setStorageAvailable(isStorageAvailable());
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enqueue, loadAndOpen]);

  // Autosave: debounce editor changes, then enqueue a save.
  useEffect(() => {
    if (layers.length === 0 && currentIdRef.current === null) return;

    const dirtyLayerIds = changedLayerIds(lastSavedRef.current, layers);
    const structure = structureSignature(layers);
    const settingsKey = settingsSignature(settings);
    const changed =
      dirtyLayerIds.size > 0 ||
      lastStructureRef.current !== structure ||
      lastSettingsRef.current !== settingsKey;
    if (!changed) {
      // The editor went back to the last saved state before the debounce ran.
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      dirtyRef.current = false;
      return;
    }

    dirtyRef.current = true;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void enqueue(performSave);
    }, AUTOSAVE_DELAY_MS);
  }, [layers, settings, enqueue, performSave]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (
        statusRef.current === "failed" ||
        dirtyRef.current ||
        timerRef.current !== null ||
        savingRef.current
      ) {
        event.preventDefault();
      }
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  return {
    projects,
    currentId,
    currentName,
    status,
    saveError,
    actionError,
    notice,
    storageAvailable,
    open,
    createNew,
    rename,
    duplicate,
    remove,
    dismissActionError,
    dismissNotice,
  };
}

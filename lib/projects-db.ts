import {
  MAX_PROJECTS,
  copyProjectName,
  imageKey,
  isSaveConflict,
  nextUpdatedAt,
  parseProjectRecord,
  projectsToPrune,
  sanitizeProjectName,
  type ProjectMeta,
  type ProjectRecord,
  type ProjectSettings,
  type StoredLayer,
} from "./project-model";

const DB_NAME = "pentimento";
const DB_VERSION = 1;
const PROJECTS_STORE = "projects";
const IMAGES_STORE = "images";

const QUOTA_MESSAGE =
  "Not enough browser storage space to save this project.";
const UNAVAILABLE_MESSAGE = "Browser storage is not available.";

let storageUnavailable = false;
let databasePromise: Promise<IDBDatabase> | null = null;

export class ProjectsDbError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "ProjectsDbError";
  }
}

// The stored project is not the version this tab last loaded or saved.
export class ProjectConflictError extends ProjectsDbError {
  constructor() {
    super("The project was changed in another tab.");
    this.name = "ProjectConflictError";
  }
}

function errorName(error: unknown): string {
  if (typeof error !== "object" || error === null) return "";
  const name = (error as { name?: unknown }).name;
  return typeof name === "string" ? name : "";
}

function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return "Unknown browser storage error.";
}

function isQuotaError(error: unknown): boolean {
  const name = errorName(error);
  return (
    name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED"
  );
}

function isUnavailableError(error: unknown): boolean {
  const name = errorName(error);
  return (
    name === "SecurityError" ||
    name === "NotSupportedError" ||
    name === "InvalidStateError" ||
    name === "VersionError"
  );
}

function toProjectsDbError(error: unknown, action: string): ProjectsDbError {
  if (error instanceof ProjectsDbError) return error;
  if (isQuotaError(error)) {
    return new ProjectsDbError(QUOTA_MESSAGE, error);
  }
  if (isUnavailableError(error)) {
    storageUnavailable = true;
    return new ProjectsDbError(UNAVAILABLE_MESSAGE, error);
  }
  return new ProjectsDbError(
    `Could not ${action}: ${errorMessage(error)}`,
    error,
  );
}

function isBlob(value: unknown): value is Blob {
  return typeof Blob !== "undefined" && value instanceof Blob;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function toStoredLayer(layer: StoredLayer & { data: string }): StoredLayer {
  return {
    id: layer.id,
    name: layer.name,
    mime: layer.mime,
    width: layer.width,
    height: layer.height,
    visible: layer.visible,
  };
}

function toProjectMeta(record: ProjectRecord): ProjectMeta {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    layerTotal: record.layers.length,
    thumbnail: record.thumbnail,
  };
}

function projectImageKeys(keys: IDBValidKey[], projectId: string): string[] {
  const prefix = `${projectId}:`;
  return keys.filter(
    (key): key is string => typeof key === "string" && key.startsWith(prefix),
  );
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    storageUnavailable = true;
    return Promise.reject(new ProjectsDbError(UNAVAILABLE_MESSAGE));
  }
  if (databasePromise) return databasePromise;

  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      databasePromise = null;
      reject(toProjectsDbError(error, "open browser storage"));
    };

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      fail(error);
      return;
    }

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PROJECTS_STORE)) {
        database.createObjectStore(PROJECTS_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(IMAGES_STORE)) {
        database.createObjectStore(IMAGES_STORE);
      }
    };

    request.onblocked = () => {
      storageUnavailable = true;
      fail(new ProjectsDbError(UNAVAILABLE_MESSAGE));
    };

    request.onerror = () => fail(request.error);

    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      resolve(database);
    };
  });

  return databasePromise;
}

export function isStorageAvailable(): boolean {
  return !storageUnavailable && typeof indexedDB !== "undefined";
}

export function base64ToBlob(data: string, mime: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new ProjectsDbError("The stored image could not be read."));
        return;
      }
      const comma = reader.result.indexOf(",");
      if (comma < 0) {
        reject(
          new ProjectsDbError("The stored image did not contain image data."),
        );
        return;
      }
      resolve(reader.result.slice(comma + 1));
    };
    reader.onerror = () =>
      reject(
        new ProjectsDbError("The stored image could not be read.", reader.error),
      );
    reader.onabort = () =>
      reject(new ProjectsDbError("Reading the stored image was cancelled."));
    reader.readAsDataURL(blob);
  });
}

export async function listProjects(): Promise<ProjectMeta[]> {
  try {
    const database = await openDatabase();
    const transaction = database.transaction(PROJECTS_STORE, "readonly");
    const records = await requestToPromise(
      transaction.objectStore(PROJECTS_STORE).getAll(),
    );

    const projects: ProjectMeta[] = [];
    for (const value of records) {
      const record = parseProjectRecord(value);
      if (record) projects.push(toProjectMeta(record));
    }

    projects.sort((a, b) => {
      if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt;
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });
    return projects;
  } catch (error) {
    throw toProjectsDbError(error, "list the saved projects");
  }
}

export async function loadProject(id: string): Promise<{
  record: ProjectRecord;
  layers: (StoredLayer & { data: string })[];
} | null> {
  try {
    const database = await openDatabase();
    const transaction = database.transaction(
      [PROJECTS_STORE, IMAGES_STORE],
      "readonly",
    );

    return await new Promise<{
      record: ProjectRecord;
      layers: (StoredLayer & { data: string })[];
    } | null>((resolve, reject) => {
      let settled = false;

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try {
          transaction.abort();
        } catch {
          // The transaction may already be finished.
        }
        reject(error);
      };

      transaction.onerror = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction failed."),
        );
      transaction.onabort = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction was aborted."),
        );

      const projectRequest = transaction
        .objectStore(PROJECTS_STORE)
        .get(id);
      projectRequest.onerror = () => fail(projectRequest.error);
      projectRequest.onsuccess = () => {
        if (projectRequest.result === undefined) {
          settled = true;
          resolve(null);
          return;
        }

        const record = parseProjectRecord(projectRequest.result);
        if (!record) {
          fail(
            new ProjectsDbError(
              "The saved project data is damaged and could not be loaded.",
            ),
          );
          return;
        }

        if (record.layers.length === 0) {
          settled = true;
          resolve({ record, layers: [] });
          return;
        }

        const imageStore = transaction.objectStore(IMAGES_STORE);
        const blobs = new Map<string, Blob>();
        let remaining = record.layers.length;

        const finish = async () => {
          try {
            const layers = await Promise.all(
              record.layers.map(async (layer) => {
                const blob = blobs.get(layer.id);
                if (!blob) {
                  throw new ProjectsDbError(
                    `The saved image for layer "${layer.name || layer.id}" is missing.`,
                  );
                }
                return { ...layer, data: await blobToBase64(blob) };
              }),
            );
            if (settled) return;
            settled = true;
            resolve({ record, layers });
          } catch (error) {
            fail(error);
          }
        };

        for (const layer of record.layers) {
          const imageRequest = imageStore.get(imageKey(id, layer.id));
          imageRequest.onerror = () => fail(imageRequest.error);
          imageRequest.onsuccess = () => {
            if (!isBlob(imageRequest.result)) {
              fail(
                new ProjectsDbError(
                  `The saved image for layer "${layer.name || layer.id}" is missing.`,
                ),
              );
              return;
            }
            blobs.set(layer.id, imageRequest.result);
            remaining -= 1;
            if (remaining === 0) {
              void finish();
            }
          };
        }
      };
    });
  } catch (error) {
    throw toProjectsDbError(error, "load the project");
  }
}

export type SaveProjectInput = {
  id: string;
  name: string;
  createdAt?: number;
  settings: ProjectSettings;
  layers: (StoredLayer & { data: string })[];
  thumbnail?: Blob | null;
  dirtyLayerIds?: ReadonlySet<string>;
  // updatedAt of the version being replaced; null for a new project.
  expectedUpdatedAt: number | null;
};

export async function saveProject(
  input: SaveProjectInput,
): Promise<ProjectMeta> {
  const name = sanitizeProjectName(input.name);
  if (!name) {
    throw new ProjectsDbError(
      "A project name must be between 1 and 60 characters.",
    );
  }

  const now = Date.now();
  const requestedCreatedAt =
    typeof input.createdAt === "number" &&
    Number.isFinite(input.createdAt)
      ? input.createdAt
      : undefined;
  const layersToWrite =
    input.dirtyLayerIds === undefined
      ? input.layers
      : input.layers.filter((layer) => input.dirtyLayerIds?.has(layer.id));

  let pendingImages: Map<string, Blob>;
  try {
    pendingImages = new Map<string, Blob>();
    for (const layer of layersToWrite) {
      pendingImages.set(
        imageKey(input.id, layer.id),
        base64ToBlob(layer.data, layer.mime),
      );
    }
  } catch (error) {
    throw toProjectsDbError(error, "save the project");
  }

  try {
    const database = await openDatabase();
    return await new Promise<ProjectMeta>((resolve, reject) => {
      let transaction: IDBTransaction;
      try {
        transaction = database.transaction(
          [PROJECTS_STORE, IMAGES_STORE],
          "readwrite",
        );
      } catch (error) {
        reject(toProjectsDbError(error, "save the project"));
        return;
      }

      let settled = false;
      let record: ProjectRecord | null = null;
      let rawExisting: unknown;
      let existingImageKeys: string[] = [];
      let readsRemaining = 2;

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try {
          transaction.abort();
        } catch {
          // The transaction may already be finished.
        }
        reject(toProjectsDbError(error, "save the project"));
      };

      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        if (!record) {
          reject(
            new ProjectsDbError(
              "Could not save the project because its record was not built.",
            ),
          );
          return;
        }
        resolve(toProjectMeta(record));
      };
      transaction.onerror = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction failed."),
        );
      transaction.onabort = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction was aborted."),
        );

      const projectsStore = transaction.objectStore(PROJECTS_STORE);
      const imagesStore = transaction.objectStore(IMAGES_STORE);

      const write = () => {
        const existing = parseProjectRecord(rawExisting);
        // Checked inside the write transaction, so two tabs cannot both pass.
        if (isSaveConflict(existing?.updatedAt ?? null, input.expectedUpdatedAt)) {
          fail(new ProjectConflictError());
          return;
        }

        for (const layer of input.layers) {
          const key = imageKey(input.id, layer.id);
          if (pendingImages.has(key)) continue;
          if (!existingImageKeys.includes(key)) {
            fail(
              new ProjectsDbError(
                `Layer "${layer.name || layer.id}" has no saved image, so the project was not saved.`,
              ),
            );
            return;
          }
        }

        const thumbnail =
          input.thumbnail === undefined
            ? (existing?.thumbnail ?? null)
            : input.thumbnail;

        const candidate: ProjectRecord = {
          id: input.id,
          name,
          createdAt: requestedCreatedAt ?? existing?.createdAt ?? now,
          updatedAt: nextUpdatedAt(now, existing?.updatedAt ?? null),
          settings: input.settings,
          layers: input.layers.map(toStoredLayer),
          thumbnail,
        };
        const parsed = parseProjectRecord(candidate);
        if (!parsed) {
          fail(
            new ProjectsDbError(
              "The project data is invalid and was not saved.",
            ),
          );
          return;
        }
        record = parsed;

        const putProject = projectsStore.put(parsed);
        putProject.onerror = () => fail(putProject.error);

        for (const [key, blob] of pendingImages) {
          const putImage = imagesStore.put(blob, key);
          putImage.onerror = () => fail(putImage.error);
        }

        const desiredKeys = new Set(
          input.layers.map((layer) => imageKey(input.id, layer.id)),
        );
        for (const key of existingImageKeys) {
          if (desiredKeys.has(key)) continue;
          const deleteImage = imagesStore.delete(key);
          deleteImage.onerror = () => fail(deleteImage.error);
        }
      };

      const readFinished = () => {
        readsRemaining -= 1;
        if (readsRemaining === 0) write();
      };

      const projectRequest = projectsStore.get(input.id);
      projectRequest.onerror = () => fail(projectRequest.error);
      projectRequest.onsuccess = () => {
        rawExisting = projectRequest.result;
        readFinished();
      };

      const keysRequest = imagesStore.getAllKeys();
      keysRequest.onerror = () => fail(keysRequest.error);
      keysRequest.onsuccess = () => {
        existingImageKeys = projectImageKeys(keysRequest.result, input.id);
        readFinished();
      };
    });
  } catch (error) {
    throw toProjectsDbError(error, "save the project");
  }
}

// Returns the project's new updatedAt and the one it replaced.
export async function renameProject(
  id: string,
  name: string,
): Promise<{ updatedAt: number; previousUpdatedAt: number }> {
  const safeName = sanitizeProjectName(name);
  if (!safeName) {
    throw new ProjectsDbError(
      "A project name must be between 1 and 60 characters.",
    );
  }

  try {
    const database = await openDatabase();
    const transaction = database.transaction(PROJECTS_STORE, "readwrite");
    const store = transaction.objectStore(PROJECTS_STORE);

    return await new Promise<{ updatedAt: number; previousUpdatedAt: number }>((resolve, reject) => {
      let settled = false;
      let versions = { updatedAt: 0, previousUpdatedAt: 0 };

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try {
          transaction.abort();
        } catch {
          // The transaction may already be finished.
        }
        reject(error);
      };

      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(versions);
      };
      transaction.onerror = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction failed."),
        );
      transaction.onabort = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction was aborted."),
        );

      const getRequest = store.get(id);
      getRequest.onerror = () => fail(getRequest.error);
      getRequest.onsuccess = () => {
        const existing = parseProjectRecord(getRequest.result);
        if (!existing) {
          fail(
            new ProjectsDbError(
              "The saved project could not be found or is damaged.",
            ),
          );
          return;
        }

        const next: ProjectRecord = {
          ...existing,
          name: safeName,
          updatedAt: nextUpdatedAt(Date.now(), existing.updatedAt),
        };
        versions = {
          updatedAt: next.updatedAt,
          previousUpdatedAt: existing.updatedAt,
        };
        const putRequest = store.put(next);
        putRequest.onerror = () => fail(putRequest.error);
      };
    });
  } catch (error) {
    throw toProjectsDbError(error, "rename the project");
  }
}

export async function duplicateProject(
  id: string,
  newId: string,
): Promise<ProjectMeta> {
  try {
    const database = await openDatabase();
    const transaction = database.transaction(
      [PROJECTS_STORE, IMAGES_STORE],
      "readwrite",
    );

    return await new Promise<ProjectMeta>((resolve, reject) => {
      let settled = false;
      let duplicate: ProjectRecord | null = null;
      let sourceValue: unknown;
      let targetValue: unknown;
      let readsRemaining = 2;

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try {
          transaction.abort();
        } catch {
          // The transaction may already be finished.
        }
        reject(error);
      };

      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        if (!duplicate) {
          reject(
            new ProjectsDbError(
              "Could not duplicate the project because its record was not built.",
            ),
          );
          return;
        }
        resolve(toProjectMeta(duplicate));
      };
      transaction.onerror = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction failed."),
        );
      transaction.onabort = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction was aborted."),
        );

      const projectsStore = transaction.objectStore(PROJECTS_STORE);
      const imagesStore = transaction.objectStore(IMAGES_STORE);

      const prepare = () => {
        const existing = parseProjectRecord(sourceValue);
        if (!existing) {
          fail(
            new ProjectsDbError(
              "The saved project could not be found or is damaged.",
            ),
          );
          return;
        }
        if (targetValue !== undefined) {
          fail(
            new ProjectsDbError(
              "A project with that id already exists, so nothing was duplicated.",
            ),
          );
          return;
        }

        const now = Date.now();
        const next: ProjectRecord = {
          id: newId,
          name: copyProjectName(existing.name),
          createdAt: now,
          updatedAt: now,
          settings: { ...existing.settings },
          layers: existing.layers.map((layer) => ({ ...layer })),
          thumbnail: existing.thumbnail,
        };
        duplicate = next;

        if (existing.layers.length === 0) {
          const putProject = projectsStore.put(next);
          putProject.onerror = () => fail(putProject.error);
          return;
        }

        const blobs = new Map<string, Blob>();
        let imagesRemaining = existing.layers.length;

        const write = () => {
          const putProject = projectsStore.put(next);
          putProject.onerror = () => fail(putProject.error);

          for (const layer of next.layers) {
            const blob = blobs.get(layer.id);
            if (!blob) {
              fail(
                new ProjectsDbError(
                  `The saved image for layer "${layer.name || layer.id}" is missing.`,
                ),
              );
              return;
            }
            const putImage = imagesStore.put(
              blob,
              imageKey(newId, layer.id),
            );
            putImage.onerror = () => fail(putImage.error);
          }
        };

        for (const layer of existing.layers) {
          const imageRequest = imagesStore.get(imageKey(id, layer.id));
          imageRequest.onerror = () => fail(imageRequest.error);
          imageRequest.onsuccess = () => {
            if (!isBlob(imageRequest.result)) {
              fail(
                new ProjectsDbError(
                  `The saved image for layer "${layer.name || layer.id}" is missing.`,
                ),
              );
              return;
            }
            blobs.set(layer.id, imageRequest.result);
            imagesRemaining -= 1;
            if (imagesRemaining === 0) write();
          };
        }
      };

      const readFinished = () => {
        readsRemaining -= 1;
        if (readsRemaining === 0) prepare();
      };

      const sourceRequest = projectsStore.get(id);
      sourceRequest.onerror = () => fail(sourceRequest.error);
      sourceRequest.onsuccess = () => {
        sourceValue = sourceRequest.result;
        readFinished();
      };

      const targetRequest = projectsStore.get(newId);
      targetRequest.onerror = () => fail(targetRequest.error);
      targetRequest.onsuccess = () => {
        targetValue = targetRequest.result;
        readFinished();
      };
    });
  } catch (error) {
    throw toProjectsDbError(error, "duplicate the project");
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    const database = await openDatabase();
    const transaction = database.transaction(
      [PROJECTS_STORE, IMAGES_STORE],
      "readwrite",
    );

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try {
          transaction.abort();
        } catch {
          // The transaction may already be finished.
        }
        reject(error);
      };

      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      transaction.onerror = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction failed."),
        );
      transaction.onabort = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction was aborted."),
        );

      const deleteRequest = transaction
        .objectStore(PROJECTS_STORE)
        .delete(id);
      deleteRequest.onerror = () => fail(deleteRequest.error);

      const keysRequest = transaction
        .objectStore(IMAGES_STORE)
        .getAllKeys();
      keysRequest.onerror = () => fail(keysRequest.error);
      keysRequest.onsuccess = () => {
        const imageStore = transaction.objectStore(IMAGES_STORE);
        for (const key of projectImageKeys(keysRequest.result, id)) {
          const imageRequest = imageStore.delete(key);
          imageRequest.onerror = () => fail(imageRequest.error);
        }
      };
    });
  } catch (error) {
    throw toProjectsDbError(error, "delete the project");
  }
}

export async function pruneProjects(keepId: string): Promise<number> {
  try {
    const database = await openDatabase();
    const transaction = database.transaction(
      [PROJECTS_STORE, IMAGES_STORE],
      "readwrite",
    );

    return await new Promise<number>((resolve, reject) => {
      let settled = false;
      let pruneIds: string[] = [];
      let projectValues: unknown[] | null = null;
      let imageKeys: IDBValidKey[] | null = null;

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try {
          transaction.abort();
        } catch {
          // The transaction may already be finished.
        }
        reject(error);
      };

      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(pruneIds.length);
      };
      transaction.onerror = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction failed."),
        );
      transaction.onabort = () =>
        fail(
          transaction.error ??
            new Error("The browser storage transaction was aborted."),
        );

      const projectsStore = transaction.objectStore(PROJECTS_STORE);
      const imagesStore = transaction.objectStore(IMAGES_STORE);

      const prepare = () => {
        if (!projectValues || !imageKeys) return;

        const candidates: { id: string; updatedAt: number }[] = [];
        for (const value of projectValues) {
          const record = parseProjectRecord(value);
          if (!record) continue;
          candidates.push({
            id: record.id,
            updatedAt: record.updatedAt,
          });
        }

        pruneIds = projectsToPrune(candidates, MAX_PROJECTS, keepId);
        for (const projectId of pruneIds) {
          const deleteRequest = projectsStore.delete(projectId);
          deleteRequest.onerror = () => fail(deleteRequest.error);
          for (const key of projectImageKeys(imageKeys, projectId)) {
            const imageRequest = imagesStore.delete(key);
            imageRequest.onerror = () => fail(imageRequest.error);
          }
        }
      };

      const projectsRequest = projectsStore.getAll();
      projectsRequest.onerror = () => fail(projectsRequest.error);
      projectsRequest.onsuccess = () => {
        projectValues = projectsRequest.result;
        if (imageKeys) prepare();
      };

      const keysRequest = imagesStore.getAllKeys();
      keysRequest.onerror = () => fail(keysRequest.error);
      keysRequest.onsuccess = () => {
        imageKeys = keysRequest.result;
        if (projectValues) prepare();
      };
    });
  } catch (error) {
    throw toProjectsDbError(error, "prune old projects");
  }
}

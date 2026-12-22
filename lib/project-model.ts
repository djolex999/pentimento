export const MAX_PROJECTS = 20;

export type StoredLayer = {
  id: string;
  name: string;
  mime: string;
  width: number;
  height: number;
  visible: boolean;
};

export type ProjectSettings = {
  prompt: string;
  imageSize: "1K" | "2K" | "4K" | "8K";
  thinking: "minimal" | "medium" | "high";
  splitParts: number;
  selectedId: string | null;
};

export type ProjectRecord = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: ProjectSettings;
  layers: StoredLayer[];
  thumbnail: Blob | null;
};

export type ProjectMeta = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  layerTotal: number;
  thumbnail: Blob | null;
};

export function imageKey(projectId: string, layerId: string): string {
  return `${projectId}:${layerId}`;
}

// A tab may only overwrite the version it last loaded or saved. Anything else
// (another tab saved, renamed, deleted or pruned the project) is a conflict.
export function isSaveConflict(
  storedUpdatedAt: number | null,
  expectedUpdatedAt: number | null,
): boolean {
  return storedUpdatedAt !== expectedUpdatedAt;
}

// updatedAt doubles as the version, so it must grow even within one millisecond.
export function nextUpdatedAt(now: number, previous: number | null): number {
  return previous === null ? now : Math.max(now, previous + 1);
}

export function copyProjectName(name: string): string {
  const suffix = " copy";
  const base = name.slice(0, 60 - suffix.length).trimEnd();
  return sanitizeProjectName(`${base || "Untitled"}${suffix}`) ?? "Untitled copy";
}

export function projectsToPrune(
  list: { id: string; updatedAt: number }[],
  max: number,
  keepId?: string,
): string[] {
  const limit = Math.max(0, Math.floor(max));
  const excess = list.length - limit;
  if (excess <= 0) return [];

  const oldestFirst = [...list].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt - b.updatedAt;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });

  const prune: string[] = [];
  for (const project of oldestFirst) {
    if (prune.length >= excess) break;
    if (project.id === keepId) continue;
    prune.push(project.id);
  }
  return prune;
}

export function defaultProjectName(firstLayerName: string): string {
  const trimmed = firstLayerName.trim();
  const dot = trimmed.lastIndexOf(".");
  const withoutExtension = dot > 0 ? trimmed.slice(0, dot) : trimmed;
  const name = withoutExtension.trim().slice(0, 60);
  return name || "Untitled";
}

export function sanitizeProjectName(name: string): string | null {
  const normalized = name.replace(/\s+/g, " ").trim();
  if (normalized.length < 1 || normalized.length > 60) return null;
  return normalized;
}

export function changedLayerIds(
  prev: ReadonlyMap<string, string>,
  layers: { id: string; data: string }[],
): Set<string> {
  const changed = new Set<string>();
  for (const layer of layers) {
    if (prev.get(layer.id) !== layer.data) changed.add(layer.id);
  }
  return changed;
}

function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseImageSize(value: unknown): ProjectSettings["imageSize"] | null {
  if (value === "1K" || value === "2K" || value === "4K" || value === "8K") {
    return value;
  }
  return null;
}

function parseThinking(value: unknown): ProjectSettings["thinking"] | null {
  if (value === "minimal" || value === "medium" || value === "high") {
    return value;
  }
  return null;
}

function parseSettings(value: unknown): ProjectSettings | null {
  if (!isPlainObject(value)) return null;

  const { prompt, imageSize, thinking, splitParts, selectedId } = value;
  if (typeof prompt !== "string") return null;
  const parsedImageSize = parseImageSize(imageSize);
  if (!parsedImageSize) return null;
  const parsedThinking = parseThinking(thinking);
  if (!parsedThinking) return null;
  if (!isFiniteNumber(splitParts)) return null;
  if (selectedId !== null && typeof selectedId !== "string") return null;

  return {
    prompt,
    imageSize: parsedImageSize,
    thinking: parsedThinking,
    splitParts,
    selectedId,
  };
}

function parseLayer(value: unknown): StoredLayer | null {
  if (!isPlainObject(value)) return null;

  const { id, name, mime, width, height, visible } = value;
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof name !== "string") return null;
  if (typeof mime !== "string" || mime.length === 0) return null;
  if (!isFiniteNumber(width) || width <= 0) return null;
  if (!isFiniteNumber(height) || height <= 0) return null;
  if (typeof visible !== "boolean") return null;

  return { id, name, mime, width, height, visible };
}

function isBlobOrNull(value: unknown): value is Blob | null {
  return value === null || (typeof Blob !== "undefined" && value instanceof Blob);
}

export function parseProjectRecord(value: unknown): ProjectRecord | null {
  if (!isPlainObject(value)) return null;

  const { id, name, createdAt, updatedAt, settings, layers, thumbnail } = value;
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof name !== "string" || name.length === 0 || name.length > 60) {
    return null;
  }
  if (!isFiniteNumber(createdAt) || !isFiniteNumber(updatedAt)) return null;
  const parsedSettings = parseSettings(settings);
  if (!parsedSettings) return null;
  if (!Array.isArray(layers)) return null;
  if (!isBlobOrNull(thumbnail)) return null;

  const parsedLayers: StoredLayer[] = [];
  const layerIds = new Set<string>();
  for (const layer of layers) {
    const parsedLayer = parseLayer(layer);
    if (!parsedLayer) return null;
    if (layerIds.has(parsedLayer.id)) return null;
    layerIds.add(parsedLayer.id);
    parsedLayers.push(parsedLayer);
  }

  return {
    id,
    name,
    createdAt,
    updatedAt,
    settings: parsedSettings,
    layers: parsedLayers,
    thumbnail,
  };
}

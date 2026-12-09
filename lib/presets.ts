export type PresetOp = "layers" | "transparent" | "svg" | "mask" | "edit";

export type Preset = {
  id: string;
  label: string;
  op: PresetOp;
  prompt: string;
  layerCount?: 3 | 4 | 5 | 6;
  imageSize?: "1K" | "2K" | "4K";
};

export const BUILT_IN_PRESETS: Preset[] = [
  {
    id: "builtin-product-clean",
    label: "Product on clean background",
    op: "transparent",
    prompt:
      "Cut out the product exactly as it appears and place it on a transparent background. Keep its edges, shadows and reflections natural. Do not change its shape, color or text.",
  },
  {
    id: "builtin-text-layers",
    label: "Separate text from photo",
    op: "layers",
    prompt:
      "Layer 1 is the photo with all text removed and the background rebuilt. Layer 2 is all the text, exactly as written, in its original place.",
  },
  {
    id: "builtin-subject-background",
    label: "Subject and background",
    op: "layers",
    prompt:
      "Layer 1 is the clean background with the main subject removed. Layer 2 is the main subject only, exactly as it appears. Do not redraw or complete anything hidden behind other objects.",
  },
  {
    id: "builtin-foreground-occluder",
    label: "Foreground occluder",
    op: "layers",
    prompt:
      "Put anything in front of the subject (grass, fences, railings, hair) in its own top layer. Keep the subject exactly as visible and do not invent the hidden parts.",
  },
  {
    id: "builtin-remove-object",
    label: "Remove an object",
    op: "mask",
    prompt:
      "Remove the painted object and rebuild what is behind it so it matches the surroundings.",
  },
  {
    id: "builtin-logo-svg",
    label: "Logo to SVG",
    op: "svg",
    prompt: "Recreate this logo as clean layered vector shapes with named layers.",
  },
  {
    id: "builtin-edit-relight-left",
    label: "Relight from the left",
    op: "edit",
    prompt:
      "Relight the scene as if the main light comes from the left. Keep the subject, colours and details exactly as they are; only the lighting and shadows change.",
  },
  {
    id: "builtin-edit-shadows",
    label: "Add realistic shadows",
    op: "edit",
    prompt:
      "Add realistic shadows that match the existing light direction, including soft contact shadows where objects meet surfaces. Do not move or redraw anything else.",
  },
  {
    id: "builtin-edit-change-text",
    label: "Change the text",
    op: "edit",
    prompt:
      'Change the text on the sign to "NEW TEXT", keep the same lettering style and size.',
  },
  {
    id: "builtin-edit-wrap-graphic",
    label: "Wrap a graphic onto the surface",
    op: "edit",
    prompt:
      "Print the graphic from Image 2 onto the main surface in Image 1 so it follows the folds, creases and lighting.",
  },
];

const STORAGE_KEY = "pentimento.presets.v1";
export const MAX_USER_PRESETS = 50;
const MAX_LABEL_LENGTH = 40;
const MAX_PROMPT_LENGTH = 4000;

function isPresetOp(value: unknown): value is PresetOp {
  return (
    value === "layers" ||
    value === "transparent" ||
    value === "svg" ||
    value === "mask" ||
    value === "edit"
  );
}

function isLayerCount(value: unknown): value is Preset["layerCount"] {
  return value === 3 || value === 4 || value === 5 || value === 6;
}

function isImageSize(value: unknown): value is Preset["imageSize"] {
  return value === "1K" || value === "2K" || value === "4K";
}

function parsePreset(value: unknown): Preset | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const { id, label, op, prompt, layerCount, imageSize } = record;
  if (typeof id !== "string") return null;
  if (
    typeof label !== "string" ||
    label.length < 1 ||
    label.length > MAX_LABEL_LENGTH
  ) {
    return null;
  }
  if (
    typeof prompt !== "string" ||
    prompt.length < 1 ||
    prompt.length > MAX_PROMPT_LENGTH
  ) {
    return null;
  }
  if (!isPresetOp(op)) return null;
  if (layerCount !== undefined && !isLayerCount(layerCount)) return null;
  if (imageSize !== undefined && !isImageSize(imageSize)) return null;

  const preset: Preset = { id, label, op, prompt };
  if (layerCount !== undefined) preset.layerCount = layerCount;
  if (imageSize !== undefined) preset.imageSize = imageSize;
  return preset;
}

export function parseUserPresets(raw: string | null): Preset[] {
  if (raw === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const presets: Preset[] = [];
  for (const entry of parsed) {
    const preset = parsePreset(entry);
    if (preset) presets.push(preset);
    if (presets.length >= MAX_USER_PRESETS) break;
  }
  return presets;
}

export function serializeUserPresets(list: Preset[]): string {
  return JSON.stringify(list);
}

export function loadUserPresets(): Preset[] {
  try {
    if (typeof window === "undefined") return [];
    return parseUserPresets(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveUserPresets(list: Preset[]): boolean {
  try {
    if (typeof window === "undefined") return false;
    window.localStorage.setItem(STORAGE_KEY, serializeUserPresets(list));
    return true;
  } catch {
    return false;
  }
}

export type Nb3Op =
  | "layers"
  | "transparent"
  | "svg"
  | "mask"
  | "edit"
  | "cutout"
  | "depth"
  | "normals"
  | "upscale";

export type Nb3Image = { mime: string; data: string };

export type Nb3Usage = {
  input: number;
  output: number;
  thoughts: number;
  total: number;
};

export type Nb3Response = {
  images: Nb3Image[];
  usage: Nb3Usage | null;
  costUsd: number | null;
  warning: string | null;
};

export type Nb3ImageSize = "1K" | "2K" | "4K" | "8K";

export type Nb3Thinking = "minimal" | "medium" | "high";

export type Nb3Request = {
  op: Nb3Op;
  prompt?: string; // not used by depth, normals and upscale
  image?: Nb3Image;
  mask?: Nb3Image;
  references?: Nb3Image[];
  images?: Nb3Image[];
  layerCount?: number;
  aspectRatio?: string;
  imageSize?: Nb3ImageSize;
  thinking?: Nb3Thinking;
};

export class Nb3ClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Nb3ClientError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function stripDataUrl(data: string): string {
  if (!data.startsWith("data:")) return data;
  const comma = data.indexOf(",");
  return comma >= 0 ? data.slice(comma + 1) : data;
}

function toImage(value: unknown): Nb3Image | null {
  if (!isRecord(value)) return null;
  const { mime, data } = value;
  if (typeof mime !== "string" || !mime) return null;
  if (typeof data !== "string" || !data) return null;
  return { mime, data: stripDataUrl(data) };
}

function toUsage(value: unknown): Nb3Usage | null {
  if (!isRecord(value)) return null;
  const { input, output, thoughts, total } = value;
  if (
    typeof input !== "number" ||
    typeof output !== "number" ||
    typeof thoughts !== "number" ||
    typeof total !== "number"
  ) {
    return null;
  }
  return { input, output, thoughts, total };
}

function toCost(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function errorText(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  const message = payload.error;
  return typeof message === "string" && message.trim() ? message : null;
}

export async function requestNb3(body: Nb3Request): Promise<Nb3Response> {
  let response: Response;
  try {
    response = await fetch("/api/nb3", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Nb3ClientError(
      "Could not reach the server. Check your connection and try again.",
    );
  }

  let raw: string;
  try {
    raw = await response.text();
  } catch {
    throw new Nb3ClientError(
      "The server response could not be read. Please try again.",
    );
  }

  let payload: unknown = null;
  let parsed = true;
  if (raw.trim()) {
    try {
      payload = JSON.parse(raw) as unknown;
    } catch {
      parsed = false;
    }
  }

  if (!response.ok) {
    const apiMessage = errorText(payload);
    if (apiMessage) throw new Nb3ClientError(apiMessage);
    const fallback = raw.trim().slice(0, 300);
    throw new Nb3ClientError(
      fallback
        ? `Request failed (HTTP ${response.status}): ${fallback}`
        : `Request failed (HTTP ${response.status}).`,
    );
  }

  if (!parsed) {
    throw new Nb3ClientError("The server returned a non-JSON response.");
  }

  if (!isRecord(payload) || !Array.isArray(payload.images) || payload.images.length === 0) {
    throw new Nb3ClientError(
      errorText(payload) ?? "The server returned no images.",
    );
  }

  const images: Nb3Image[] = [];
  for (const entry of payload.images) {
    const image = toImage(entry);
    if (!image) {
      throw new Nb3ClientError("The server returned an invalid image payload.");
    }
    images.push(image);
  }
  return {
    images,
    usage: toUsage(payload.usage),
    costUsd: toCost(payload.costUsd),
    warning: typeof payload.warning === "string" ? payload.warning : null,
  };
}

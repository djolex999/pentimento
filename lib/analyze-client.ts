import type { Analysis, AnalyzeUsage } from "@/lib/analyze";

export type AnalyzeResponse = {
  analysis: Analysis;
  usage: AnalyzeUsage | null;
  costUsd: number | null;
};

export class AnalyzeClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnalyzeClientError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function toElements(value: unknown): Analysis["elements"] | null {
  if (!Array.isArray(value)) return null;
  const elements: Analysis["elements"] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const { name, note } = item;
    if (typeof name !== "string" || typeof note !== "string") return null;
    elements.push({ name, note });
  }
  return elements;
}

function toAnalysis(value: unknown): Analysis | null {
  if (!isRecord(value)) return null;
  const {
    summary,
    elements,
    risks,
    suggestedLayerCount,
    suggestedPrompt,
    enhancedPrompt,
  } = value;

  const parsedElements = toElements(elements);
  if (
    typeof summary !== "string" ||
    parsedElements === null ||
    !isStringArray(risks) ||
    typeof suggestedLayerCount !== "number" ||
    typeof suggestedPrompt !== "string" ||
    (enhancedPrompt !== null && typeof enhancedPrompt !== "string")
  ) {
    return null;
  }

  return {
    summary,
    elements: parsedElements,
    risks,
    suggestedLayerCount,
    suggestedPrompt,
    enhancedPrompt,
  };
}

function toUsage(value: unknown): AnalyzeUsage | null {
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

function errorText(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  const message = payload.error;
  return typeof message === "string" && message.trim() ? message : null;
}

export async function requestAnalysis(
  image: { mime: string; data: string },
  prompt?: string,
): Promise<AnalyzeResponse> {
  let response: Response;
  try {
    response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, prompt }),
    });
  } catch {
    throw new AnalyzeClientError(
      "Could not reach the server. Check your connection and try again.",
    );
  }

  let raw: string;
  try {
    raw = await response.text();
  } catch {
    throw new AnalyzeClientError(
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
    if (apiMessage) throw new AnalyzeClientError(apiMessage);
    const fallback = raw.trim().slice(0, 300);
    throw new AnalyzeClientError(
      fallback
        ? `Request failed (HTTP ${response.status}): ${fallback}`
        : `Request failed (HTTP ${response.status}).`,
    );
  }

  if (!parsed) {
    throw new AnalyzeClientError("The server returned a non-JSON response.");
  }

  if (!isRecord(payload) || !("analysis" in payload)) {
    throw new AnalyzeClientError(
      errorText(payload) ?? "The server returned no analysis.",
    );
  }

  const analysis = toAnalysis(payload.analysis);
  if (!analysis) {
    throw new AnalyzeClientError(
      "The server returned an invalid analysis payload.",
    );
  }

  const { costUsd } = payload;
  return {
    analysis,
    usage: toUsage(payload.usage),
    costUsd:
      typeof costUsd === "number" && Number.isFinite(costUsd) ? costUsd : null,
  };
}

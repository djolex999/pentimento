import { GoogleGenAI, Type } from "@google/genai";
import { estimateAnalysisCostUsd } from "./cost";
import type { ImageInput } from "./image-input";

// Any current Gemini text model with vision works; override with ANALYZER_MODEL.
const DEFAULT_MODEL = "gemini-3.5-flash";

export type Analysis = {
  summary: string;
  elements: { name: string; note: string }[];
  risks: string[];
  suggestedLayerCount: number;
  suggestedPrompt: string;
  enhancedPrompt: string | null;
};

export type AnalyzeUsage = {
  input: number;
  output: number;
  thoughts: number;
  total: number;
};

export type AnalyzeResult = {
  analysis: Analysis;
  usage: AnalyzeUsage | null;
  costUsd: number | null; // null when the model's price is not known
};

export class AnalyzeError extends Error {
  constructor(
    message: string,
    public status = 500,
  ) {
    super(message);
  }
}

const SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    elements: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          note: { type: Type.STRING },
        },
        required: ["name", "note"],
      },
    },
    risks: { type: Type.ARRAY, items: { type: Type.STRING } },
    suggestedLayerCount: { type: Type.INTEGER },
    suggestedPrompt: { type: Type.STRING },
    enhancedPrompt: { type: Type.STRING, nullable: true },
  },
  required: [
    "summary",
    "elements",
    "risks",
    "suggestedLayerCount",
    "suggestedPrompt",
  ],
};

const INSTRUCTIONS = `You prepare an image for an AI tool that splits one image into separate full-canvas layers: a clean background layer plus isolated elements on transparent backgrounds. The tool redraws every element, so anything hidden behind another object has to be invented unless the prompt says otherwise.

Look at the image and answer in JSON:
- summary: one or two plain sentences on what the image shows.
- elements: the 2 to 5 main separable things (name, plus a short note on where they are).
- risks: plain sentences naming what is likely to go wrong in a split. Look specifically for: a foreground object overlapping or hiding part of a subject (grass, fences, railings, hair, glass, smoke); semi-transparent or reflective things; fine detail such as fur, hair or foliage; text; very small or crowded objects. Say which element is affected. Return an empty list if nothing stands out.
- suggestedLayerCount: an integer from 3 to 6 that fits the elements, including any foreground occluder layer.
- suggestedPrompt: a ready-to-use layer plan in this style: "Layer 1 is the clean inpainted background with <elements> removed. Layer 2 is <element>. ..." Name every layer. Where something in front hides part of a subject, give that front object its own layer, and tell the tool to keep the subject exactly as it appears and not to redraw or complete the hidden parts.
- enhancedPrompt: if the user supplied a prompt, rewrite it in the same layer-plan style, keeping what they asked for and adding the occlusion rules the image needs. If no user prompt was supplied, return null.

Write plainly. No marketing language.`;

type Raw = Partial<Record<keyof Analysis, unknown>>;

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function toAnalysis(raw: Raw, hasUserPrompt: boolean): Analysis {
  const elements = Array.isArray(raw.elements)
    ? raw.elements
        .map((item) => {
          const record = (item ?? {}) as Record<string, unknown>;
          return { name: asString(record.name), note: asString(record.note) };
        })
        .filter((item) => item.name)
        .slice(0, 6)
    : [];
  const risks = Array.isArray(raw.risks)
    ? raw.risks.map(asString).filter(Boolean).slice(0, 6)
    : [];
  const count = Number(raw.suggestedLayerCount);
  const enhanced = asString(raw.enhancedPrompt);

  return {
    summary: asString(raw.summary),
    elements,
    risks,
    suggestedLayerCount: Number.isFinite(count)
      ? Math.min(6, Math.max(3, Math.round(count)))
      : 4,
    suggestedPrompt: asString(raw.suggestedPrompt),
    enhancedPrompt: hasUserPrompt && enhanced ? enhanced : null,
  };
}

export async function analyzeImage(
  image: ImageInput,
  userPrompt?: string,
): Promise<AnalyzeResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AnalyzeError("GEMINI_API_KEY is not set", 500);

  const prompt = userPrompt?.trim() ?? "";
  const model = process.env.ANALYZER_MODEL || DEFAULT_MODEL;
  const ai = new GoogleGenAI({ apiKey });

  let response;
  try {
    response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: image.mime, data: image.data } },
            {
              text: prompt
                ? `User prompt to enhance:\n"""${prompt}"""`
                : "No user prompt was supplied.",
            },
          ],
        },
      ],
      config: {
        systemInstruction: INSTRUCTIONS,
        responseMimeType: "application/json",
        responseSchema: SCHEMA,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    throw new AnalyzeError(`Image analysis failed: ${message}`, 502);
  }

  let raw: Raw;
  try {
    raw = JSON.parse(response.text ?? "") as Raw;
  } catch {
    throw new AnalyzeError("The analyzer returned an unreadable answer.", 502);
  }

  const meta = response.usageMetadata;
  const usage: AnalyzeUsage | null =
    meta && typeof meta.totalTokenCount === "number"
      ? {
          input: meta.promptTokenCount ?? 0,
          output: meta.candidatesTokenCount ?? 0,
          thoughts: meta.thoughtsTokenCount ?? 0,
          total: meta.totalTokenCount,
        }
      : null;

  return {
    analysis: toAnalysis(raw, prompt.length > 0),
    usage,
    costUsd: usage && estimateAnalysisCostUsd(model, usage),
  };
}

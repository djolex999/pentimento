// shortcut: rates are Picsart's published rates for this model, not Google's own
// price list. Image output $30/M, thinking (text) $7.50/M, input $1.50/M.
// Verify against Google's pricing page before relying on it.
export const USD_PER_TOKEN = { input: 1.5e-6, imageOutput: 30e-6, thoughts: 7.5e-6 };

export function estimateCostUsd(usage: {
  input: number;
  output: number;
  thoughts: number;
}): number {
  return (
    usage.input * USD_PER_TOKEN.input +
    usage.output * USD_PER_TOKEN.imageOutput +
    usage.thoughts * USD_PER_TOKEN.thoughts
  );
}

// Text models the image check can run on, with one shared price: input $1.50/M,
// output including thinking $7.50/M (Google's list price from 2027-01-01, half
// of that before). Google routes gemini-3.5-flash to gemini-3.6-flash.
// shortcut: other ANALYZER_MODEL values have no known price; add them here.
const ANALYSIS_MODELS = ["gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.8-flash"];

export function estimateAnalysisCostUsd(
  model: string,
  usage: { input: number; output: number; thoughts: number },
): number | null {
  if (!ANALYSIS_MODELS.includes(model)) return null;
  return usage.input * 1.5e-6 + (usage.output + usage.thoughts) * 7.5e-6;
}

// shortcut: upper bound; Google bills the output tier actually decoded, e.g. a
// 512x512 input at 4K yields 2048x2048 and bills as 2K; verify against Google's pricing.
const UPSCALE_OUTPUT_TOKENS = { "2K": 1680, "4K": 3780 };

export function estimateUpscaleCostUsd(
  count: number,
  size: "2K" | "4K",
): number {
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError("count must be a positive integer");
  }
  return (
    count *
    (1120 * USD_PER_TOKEN.input +
      UPSCALE_OUTPUT_TOKENS[size] * USD_PER_TOKEN.imageOutput)
  );
}

export function formatUsd(value: number): string {
  return value < 0.1 ? `$${value.toFixed(3)}` : `$${value.toFixed(2)}`;
}

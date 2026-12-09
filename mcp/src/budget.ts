import { estimateUpscaleCostUsd, USD_PER_TOKEN } from "../../lib/cost";

const DEFAULT_MAX_USD = 1.0;

const OUT_TOKENS: Record<"1K" | "2K" | "4K", number> = {
  "1K": 1120,
  "2K": 1680,
  "4K": 3780,
};

// shortcut: rough upper bound from Google's token notes and the 2026-12-09 runs, not a price list
const THINKING_MARGIN_USD = 0.02;

function assertCount(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${value}`);
  }
}

export function readCapFromEnv(
  env: Record<string, string | undefined>,
): number {
  const raw = env.PENTIMENTO_MAX_USD;
  if (raw === undefined) return DEFAULT_MAX_USD;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(
      `PENTIMENTO_MAX_USD must be a number greater than 0, got ${JSON.stringify(raw)}`,
    );
  }
  return value;
}

export function estimateOpCostUsd(input: {
  op:
    | "layers"
    | "transparent"
    | "edit"
    | "mask"
    | "cutout"
    | "depth"
    | "normals"
    | "upscale";
  size: "1K" | "2K" | "4K";
  inputImages: number;
  outputImages: number;
}): number {
  assertCount("inputImages", input.inputImages);
  assertCount("outputImages", input.outputImages);

  if (input.op === "upscale") {
    if (input.size !== "2K" && input.size !== "4K") {
      throw new RangeError(`upscale supports 2K or 4K only, got ${input.size}`);
    }
    return estimateUpscaleCostUsd(input.outputImages, input.size);
  }

  return (
    input.inputImages * 1120 * USD_PER_TOKEN.input +
    input.outputImages * OUT_TOKENS[input.size] * USD_PER_TOKEN.imageOutput +
    THINKING_MARGIN_USD
  );
}

export type Budget = {
  cap(): number;
  spent(): number;
  remaining(): number;
  check(estimateUsd: number): { ok: true } | { ok: false; message: string };
  record(actualUsd: number): void;
};

export function createBudget(capUsd: number): Budget {
  let spentUsd = 0;

  return {
    cap: () => capUsd,
    spent: () => spentUsd,
    remaining: () => capUsd - spentUsd,
    check(estimateUsd) {
      if (spentUsd + estimateUsd <= capUsd) return { ok: true };
      return {
        ok: false,
        message:
          `Refused: this call is estimated at ${formatUsd3(estimateUsd)}, ` +
          `${formatUsd3(spentUsd)} is already spent, and the session cap is ` +
          `${formatUsd3(capUsd)}. Raise PENTIMENTO_MAX_USD and restart the server to allow it.`,
      };
    },
    record(actualUsd) {
      if (!Number.isFinite(actualUsd) || actualUsd < 0) {
        throw new RangeError(
          `recorded cost must be a finite non-negative number, got ${actualUsd}`,
        );
      }
      spentUsd += actualUsd;
    },
  };
}

function formatUsd3(value: number): string {
  return `$${value.toFixed(3)}`;
}

export function formatBudget(budget: {
  spent(): number;
  cap(): number;
}): string {
  return `session ≈ $${budget.spent().toFixed(2)} of $${budget.cap().toFixed(2)}`;
}

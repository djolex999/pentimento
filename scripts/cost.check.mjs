import assert from "node:assert/strict";
import {
  estimateCostUsd,
  estimateUpscaleCostUsd,
  formatUsd,
} from "../lib/cost.ts";

// Measured 1K, medium-thinking Transparent run: 8 in, 1120 image out, 306 thoughts.
const cost = estimateCostUsd({ input: 8, output: 1120, thoughts: 306 });
assert.ok(Math.abs(cost - 0.0359) < 0.0005, `unexpected cost ${cost}`);
assert.equal(estimateCostUsd({ input: 0, output: 0, thoughts: 0 }), 0);
assert.equal(formatUsd(0.0359), "$0.036");
assert.equal(formatUsd(1.234), "$1.23");

// Upscale: 1120 input tokens plus the output tokens for the target tier.
const INPUT_TOKENS = 1120;
const OUTPUT_TOKENS = { "2K": 1680, "4K": 3780 };
const oneAt2K = estimateUpscaleCostUsd(1, "2K");
const oneAt4K = estimateUpscaleCostUsd(1, "4K");
const expected2K = INPUT_TOKENS * 1.5e-6 + OUTPUT_TOKENS["2K"] * 30e-6;
const expected4K = INPUT_TOKENS * 1.5e-6 + OUTPUT_TOKENS["4K"] * 30e-6;
assert.ok(Math.abs(oneAt2K - expected2K) < 1e-12, `unexpected 2K cost ${oneAt2K}`);
assert.ok(Math.abs(oneAt4K - expected4K) < 1e-12, `unexpected 4K cost ${oneAt4K}`);
assert.equal(estimateUpscaleCostUsd(3, "2K"), 3 * oneAt2K);
assert.equal(estimateUpscaleCostUsd(3, "4K"), 3 * oneAt4K);
assert.throws(() => estimateUpscaleCostUsd(0, "2K"), RangeError);
assert.throws(() => estimateUpscaleCostUsd(1.5, "2K"), RangeError);

console.log("cost checks passed");

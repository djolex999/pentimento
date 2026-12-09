import assert from "node:assert/strict";
import { estimateCostUsd, formatUsd } from "../lib/cost.ts";

// Measured 1K, medium-thinking Transparent run: 8 in, 1120 image out, 306 thoughts.
const cost = estimateCostUsd({ input: 8, output: 1120, thoughts: 306 });
assert.ok(Math.abs(cost - 0.0359) < 0.0005, `unexpected cost ${cost}`);
assert.equal(estimateCostUsd({ input: 0, output: 0, thoughts: 0 }), 0);
assert.equal(formatUsd(0.0359), "$0.036");
assert.equal(formatUsd(1.234), "$1.23");
console.log("cost checks passed");

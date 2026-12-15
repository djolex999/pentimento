import assert from "node:assert/strict";
import {
  createBudget,
  estimateOpCostUsd,
  formatBudget,
  readCapFromEnv,
} from "../dist/mcp/src/budget.js";
import {
  estimateUpscaleCostUsd,
  USD_PER_TOKEN,
} from "../dist/lib/cost.js";

// Environment cap: unset defaults to 1.00, valid values are used, everything
// else (including 0 and an empty string) is refused.
assert.equal(readCapFromEnv({}), 1.0);
assert.equal(readCapFromEnv({ PENTIMENTO_MAX_USD: "2.5" }), 2.5);
for (const raw of ["0", "-1", "abc", ""]) {
  assert.throws(
    () => readCapFromEnv({ PENTIMENTO_MAX_USD: raw }),
    /PENTIMENTO_MAX_USD must be a number greater than 0/,
  );
}

const OUT_TOKENS = { "1K": 1120, "2K": 1680, "4K": 3780 };
const THINKING_MARGIN_USD = 0.02;

function expected(size, inputImages, outputImages) {
  return (
    inputImages * 1120 * USD_PER_TOKEN.input +
    outputImages * OUT_TOKENS[size] * USD_PER_TOKEN.imageOutput +
    THINKING_MARGIN_USD
  );
}

// Every non-upscale op uses the same table.
for (const op of [
  "layers",
  "transparent",
  "edit",
  "mask",
  "cutout",
  "svg",
]) {
  assert.equal(
    estimateOpCostUsd({ op, size: "1K", inputImages: 1, outputImages: 1 }),
    expected("1K", 1, 1),
    `${op} 1K estimate`,
  );
}

// SVG returns an SVG plus a possible raster preview and uses the default
// thinking margin.
assert.equal(
  estimateOpCostUsd({
    op: "svg",
    size: "2K",
    inputImages: 0,
    outputImages: 2,
  }),
  expected("2K", 0, 2),
  "svg 2K estimate",
);

// Depth and normals use high thinking: a larger margin, and the 1K estimate
// must cover the real 2026-12-13 costs ($0.18 depth, $0.12 normals).
for (const op of ["depth", "normals"]) {
  const est = estimateOpCostUsd({ op, size: "1K", inputImages: 1, outputImages: 1 });
  assert.ok(est > expected("1K", 1, 1), `${op} margin is larger`);
  assert.ok(est >= 0.18, `${op} 1K estimate covers the live cost, got ${est}`);
}

// Named cases from the spec: edit with 2 input images, layers with 5 outputs.
assert.equal(
  estimateOpCostUsd({
    op: "edit",
    size: "1K",
    inputImages: 2,
    outputImages: 1,
  }),
  expected("1K", 2, 1),
);
assert.equal(
  estimateOpCostUsd({
    op: "layers",
    size: "2K",
    inputImages: 1,
    outputImages: 5,
  }),
  expected("2K", 1, 5),
);

// Upscale delegates to estimateUpscaleCostUsd and adds no thinking margin.
for (const size of ["2K", "4K"]) {
  assert.equal(
    estimateOpCostUsd({
      op: "upscale",
      size,
      inputImages: 1,
      outputImages: 3,
    }),
    estimateUpscaleCostUsd(3, size),
    `upscale ${size} estimate`,
  );
}

// Counts must be non-negative integers; upscale is 2K or 4K only.
assert.throws(
  () =>
    estimateOpCostUsd({
      op: "layers",
      size: "1K",
      inputImages: -1,
      outputImages: 1,
    }),
  RangeError,
);
assert.throws(
  () =>
    estimateOpCostUsd({
      op: "layers",
      size: "1K",
      inputImages: 1.5,
      outputImages: 1,
    }),
  RangeError,
);
assert.throws(
  () =>
    estimateOpCostUsd({
      op: "layers",
      size: "1K",
      inputImages: 1,
      outputImages: -1,
    }),
  RangeError,
);
assert.throws(
  () =>
    estimateOpCostUsd({
      op: "layers",
      size: "1K",
      inputImages: 1,
      outputImages: 0.5,
    }),
  RangeError,
);
assert.throws(
  () =>
    estimateOpCostUsd({
      op: "upscale",
      size: "1K",
      inputImages: 1,
      outputImages: 1,
    }),
  RangeError,
);
assert.throws(
  () =>
    estimateOpCostUsd({
      op: "upscale",
      size: "2K",
      inputImages: 1,
      outputImages: 0,
    }),
  RangeError,
);

// Under, exactly at, and over the cap.
const under = createBudget(1.0);
assert.equal(under.cap(), 1.0);
assert.equal(under.spent(), 0);
assert.equal(under.remaining(), 1.0);
assert.deepEqual(under.check(0.4), { ok: true });
assert.deepEqual(under.check(1.0), { ok: true });

const over = under.check(1.0001);
assert.equal(over.ok, false);
assert.match(over.message, /estimated at/);
assert.match(over.message, /spent/);
assert.match(over.message, /PENTIMENTO_MAX_USD/);

// Recording spends the cap; the next check sees it.
const recorded = createBudget(1.0);
recorded.record(0.5);
assert.equal(recorded.spent(), 0.5);
assert.equal(recorded.remaining(), 0.5);
assert.deepEqual(recorded.check(0.5), { ok: true });
const refused = recorded.check(0.500001);
assert.equal(refused.ok, false);
assert.match(refused.message, /0\.500/);
assert.match(refused.message, /0\.50/);
assert.match(refused.message, /1\.00/);

assert.throws(() => recorded.record(Number.NaN), RangeError);
assert.throws(() => recorded.record(-1), RangeError);

const formatted = createBudget(1.0);
formatted.record(0.12);
assert.equal(formatBudget(formatted), "session ≈ $0.12 of $1.00");

{
  const b = createBudget(1.0);
  const r1 = b.reserve(0.6);
  assert.equal(r1.ok, true);
  const r2 = b.reserve(0.6);
  assert.equal(r2.ok, false, "a second reservation must see the first");
  assert.match(r2.message, /spent or reserved/);
  assert.equal(b.check(0.5).ok, false, "check must count reservations");
  assert.ok(Math.abs(b.remaining() - 0.4) < 1e-12);
  r1.settle(0.2);
  r1.settle(0.2); // idempotent
  assert.ok(Math.abs(b.spent() - 0.2) < 1e-12);
  assert.ok(Math.abs(b.remaining() - 0.8) < 1e-12);
  assert.equal(b.reserve(0.8).ok, true);
  const r3 = createBudget(1.0).reserve(0.5);
  assert.throws(() => r3.settle(Number.NaN), RangeError);
}

console.log("budget checks passed");

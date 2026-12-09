import assert from "node:assert/strict";
import {
  nearestAspectRatio,
  SUPPORTED_ASPECT_RATIOS,
} from "../lib/aspect.ts";

assert.equal(SUPPORTED_ASPECT_RATIOS.length, 14);

const landscape = nearestAspectRatio(1440, 900);
assert.equal(landscape.ratio, "3:2");
assert.ok(
  Math.abs(landscape.stretch - 0.0667) < 1e-3,
  `unexpected stretch ${landscape.stretch}`,
);

const square = nearestAspectRatio(1024, 1024);
assert.equal(square.ratio, "1:1");
assert.equal(square.stretch, 0);

const wide = nearestAspectRatio(1920, 1080);
assert.equal(wide.ratio, "16:9");
assert.equal(wide.stretch, 0);

const portrait = nearestAspectRatio(800, 1000);
assert.equal(portrait.ratio, "4:5");
assert.equal(portrait.stretch, 0);

const banner = nearestAspectRatio(2000, 500);
assert.equal(banner.ratio, "4:1");
assert.equal(banner.stretch, 0);

assert.throws(() => nearestAspectRatio(0, 100), RangeError);
assert.throws(() => nearestAspectRatio(100, 0), RangeError);
assert.throws(() => nearestAspectRatio(Number.NaN, 100), RangeError);
assert.throws(() => nearestAspectRatio(100, Number.NaN), RangeError);

console.log("aspect checks passed");

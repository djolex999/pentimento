import assert from "node:assert/strict";
import {
  BUILT_IN_PRESETS,
  MAX_USER_PRESETS,
  parseUserPresets,
  serializeUserPresets,
} from "../lib/presets.ts";

assert.equal(MAX_USER_PRESETS, 50);
assert.equal(BUILT_IN_PRESETS.length, 10);
assert.equal(
  new Set(BUILT_IN_PRESETS.map((preset) => preset.id)).size,
  BUILT_IN_PRESETS.length,
);
for (const preset of BUILT_IN_PRESETS) {
  assert.ok(preset.prompt.length >= 1 && preset.prompt.length <= 4000);
  if (preset.layerCount !== undefined) {
    assert.ok([3, 4, 5, 6].includes(preset.layerCount));
  }
}

for (const raw of [null, "{bad", "{}", "[1,2]"]) {
  assert.deepEqual(parseUserPresets(raw), []);
}

const valid = [
  {
    id: "user-layers",
    label: "My layers",
    op: "layers",
    prompt: "Split this into parts.",
    layerCount: 4,
    imageSize: "2K",
  },
  {
    id: "user-transparent",
    label: "Clean cutout",
    op: "transparent",
    prompt: "Cut this out.",
  },
  {
    id: "user-edit",
    label: "My edit",
    op: "edit",
    prompt: "Relight the scene from the left.",
  },
];
assert.deepEqual(parseUserPresets(serializeUserPresets(valid)), valid);

const invalidOp = [
  {
    id: "user-bad-op",
    label: "Bad op",
    op: "warp",
    prompt: "Do something else.",
  },
];
assert.deepEqual(parseUserPresets(JSON.stringify(invalidOp)), []);

const longLabel = [
  {
    id: "user-long-label",
    label: "x".repeat(80),
    op: "svg",
    prompt: "Recreate this logo.",
  },
];
assert.deepEqual(parseUserPresets(JSON.stringify(longLabel)), []);

const many = Array.from({ length: 60 }, (_, index) => ({
  id: `user-${index}`,
  label: `Preset ${index}`,
  op: "mask",
  prompt: "Remove the object.",
}));
assert.equal(parseUserPresets(JSON.stringify(many)).length, MAX_USER_PRESETS);

console.log("presets checks passed");

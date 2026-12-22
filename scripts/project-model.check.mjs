import assert from "node:assert/strict";
import {
  MAX_PROJECTS,
  changedLayerIds,
  copyProjectName,
  defaultProjectName,
  imageKey,
  isSaveConflict,
  nextUpdatedAt,
  parseProjectRecord,
  projectsToPrune,
  sanitizeProjectName,
} from "../lib/project-model.ts";

assert.equal(MAX_PROJECTS, 20);

assert.deepEqual(projectsToPrune([], MAX_PROJECTS), []);
assert.deepEqual(
  projectsToPrune(
    [
      { id: "one", updatedAt: 1 },
      { id: "two", updatedAt: 2 },
      { id: "three", updatedAt: 3 },
    ],
    5,
  ),
  [],
);

assert.deepEqual(
  projectsToPrune(
    [
      { id: "oldest", updatedAt: 1 },
      { id: "second", updatedAt: 2 },
      { id: "third", updatedAt: 3 },
      { id: "fourth", updatedAt: 4 },
      { id: "fifth", updatedAt: 5 },
    ],
    3,
    "oldest",
  ),
  ["second", "third"],
);

assert.deepEqual(
  projectsToPrune(
    [
      { id: "third", updatedAt: 7 },
      { id: "first", updatedAt: 7 },
      { id: "second", updatedAt: 7 },
    ],
    2,
  ),
  ["first"],
);

assert.equal(imageKey("project-1", "layer-2"), "project-1:layer-2");

assert.equal(defaultProjectName("Portrait.png"), "Portrait");
assert.equal(defaultProjectName("  scene.final.JPG  "), "scene.final");
assert.equal(defaultProjectName(`${"x".repeat(80)}.png`), "x".repeat(60));
assert.equal(defaultProjectName("   "), "Untitled");

assert.equal(sanitizeProjectName("  My   Project\n "), "My Project");
assert.equal(sanitizeProjectName("x".repeat(60)), "x".repeat(60));
assert.equal(sanitizeProjectName("x".repeat(61)), null);
assert.equal(sanitizeProjectName(" \n\t "), null);

const previous = new Map([
  ["unchanged", "same"],
  ["changed", "before"],
  ["removed", "gone"],
]);
const changed = changedLayerIds(previous, [
  { id: "unchanged", data: "same" },
  { id: "changed", data: "after" },
  { id: "new", data: "fresh" },
]);
assert.deepEqual([...changed].sort(), ["changed", "new"]);

const thumbnail = new Blob(["thumbnail"], { type: "image/png" });
const validRecord = {
  id: "project-1",
  name: "Portrait",
  createdAt: 1000,
  updatedAt: 2000,
  settings: {
    prompt: "Keep the face.",
    imageSize: "2K",
    thinking: "medium",
    splitParts: 4,
    selectedId: "layer-1",
  },
  layers: [
    {
      id: "layer-1",
      name: "Face",
      mime: "image/png",
      width: 1024,
      height: 1024,
      visible: true,
    },
  ],
  thumbnail,
};

const parsed = parseProjectRecord(validRecord);
assert.ok(parsed);
assert.deepEqual(parsed.settings, validRecord.settings);
assert.deepEqual(parsed.layers, validRecord.layers);
assert.equal(parsed.thumbnail, thumbnail);

assert.equal(
  parseProjectRecord({
    ...validRecord,
    layers: [validRecord.layers[0], { ...validRecord.layers[0] }],
  }),
  null,
);
assert.ok(
  parseProjectRecord({
    ...validRecord,
    layers: [
      validRecord.layers[0],
      { ...validRecord.layers[0], id: "layer-2", name: "Background" },
    ],
  }),
);

assert.equal(parseProjectRecord({ ...validRecord, id: undefined }), null);
assert.equal(parseProjectRecord({ ...validRecord, createdAt: "1000" }), null);
assert.equal(parseProjectRecord({ ...validRecord, thumbnail: "thumbnail" }), null);
assert.equal(
  parseProjectRecord({
    ...validRecord,
    settings: { ...validRecord.settings, imageSize: "16K" },
  }),
  null,
);
assert.equal(
  parseProjectRecord({
    ...validRecord,
    layers: [{ ...validRecord.layers[0], visible: "yes" }],
  }),
  null,
);
assert.equal(parseProjectRecord(null), null);

// Only the version this tab last saw may be overwritten.
assert.equal(isSaveConflict(null, null), false, "a new project");
assert.equal(isSaveConflict(5, 5), false, "the same version");
assert.equal(isSaveConflict(6, 5), true, "another tab saved");
assert.equal(isSaveConflict(null, 5), true, "another tab deleted it");
assert.equal(isSaveConflict(5, null), true, "a new project may not replace one");
assert.equal(nextUpdatedAt(100, null), 100);
assert.equal(nextUpdatedAt(100, 90), 100);
assert.equal(nextUpdatedAt(100, 100), 101, "two saves in one millisecond");
assert.equal(copyProjectName("Shop"), "Shop copy");
assert.equal(copyProjectName("x".repeat(60)).length, 60);

console.log("project-model checks passed");

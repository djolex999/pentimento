import assert from "node:assert/strict";
import { compareGrids, summarizeDiff } from "../lib/grid-diff.ts";

function assertClose(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${label}: expected ${expected}, got ${actual}`,
  );
}

// Identical buffers: everything matches.
{
  const width = 16;
  const height = 16;
  const a = new Uint8ClampedArray(width * height * 4).fill(128);
  const b = a.slice();

  const diff = compareGrids(a, b, width, height, 8);
  assert.equal(diff.overall, 0);
  assert.equal(diff.cols, 8);
  assert.equal(diff.rows, 8);
  assert.equal(diff.cells.length, 64);

  const summary = summarizeDiff(diff);
  assert.equal(summary.level, "close");
  assert.equal(summary.overall, 0);
  assert.equal(summary.regions.length, 0);
}

// A 64x64 image with one 8x8 cell black instead of white.
{
  const width = 64;
  const height = 64;
  const grid = 8;
  const cellCol = 3;
  const cellRow = 2;
  const white = new Uint8ClampedArray(width * height * 4).fill(255);
  const hole = white.slice();

  for (let y = cellRow * 8; y < (cellRow + 1) * 8; y += 1) {
    for (let x = cellCol * 8; x < (cellCol + 1) * 8; x += 1) {
      const offset = (y * width + x) * 4;
      hole[offset] = 0;
      hole[offset + 1] = 0;
      hole[offset + 2] = 0;
    }
  }

  const diff = compareGrids(white, hole, width, height, grid);
  const changed = diff.cells.filter((cell) => cell.diff > 0);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].col, cellCol);
  assert.equal(changed[0].row, cellRow);
  assertClose(changed[0].diff, 255, "changed cell diff");

  const summary = summarizeDiff(diff);
  assert.equal(summary.level, "notable");
  assert.equal(summary.regions.length, 1);

  const [region] = summary.regions;
  assertClose(region.x, cellCol / grid, "region x");
  assertClose(region.y, cellRow / grid, "region y");
  assertClose(region.width, 1 / grid, "region width");
  assertClose(region.height, 1 / grid, "region height");
  assertClose(region.diff, 255, "region diff");
}

// 65x65 is not divisible by 8: the last row and column absorb the remainder,
// so every pixel (including the 65th row/column) must be counted.
{
  const width = 65;
  const height = 65;
  const grid = 8;
  const base = new Uint8ClampedArray(width * height * 4);
  const varied = new Uint8ClampedArray(width * height * 4);
  const valueAt = (x, y) => (x * 7 + y * 13) % 256;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const value = valueAt(x, y);
      varied[offset] = value;
      varied[offset + 1] = value;
      varied[offset + 2] = value;
      varied[offset + 3] = 255;
    }
  }

  const diff = compareGrids(base, varied, width, height, grid);
  assert.equal(diff.cells.length, grid * grid);

  let expectedTotal = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) expectedTotal += valueAt(x, y);
  }
  assertClose(diff.overall, expectedTotal / (width * height), "overall mean");

  for (const cell of diff.cells) {
    const x0 = Math.floor((cell.col * width) / grid);
    const x1 = Math.floor(((cell.col + 1) * width) / grid);
    const y0 = Math.floor((cell.row * height) / grid);
    const y1 = Math.floor(((cell.row + 1) * height) / grid);

    let total = 0;
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) total += valueAt(x, y);
    }

    const pixels = (x1 - x0) * (y1 - y0);
    assertClose(cell.diff, total / pixels, `cell ${cell.col},${cell.row}`);
  }
}

console.log("grid-diff checks passed");

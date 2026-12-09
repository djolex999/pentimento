export type GridCell = { col: number; row: number; diff: number };

export type GridDiff = {
  overall: number;
  cols: number;
  rows: number;
  cells: GridCell[];
};

export type Region = {
  x: number;
  y: number;
  width: number;
  height: number;
  diff: number;
};

export type Level = "close" | "minor" | "notable";

export const THRESHOLDS = {
  closeOverall: 5,
  notableOverall: 12,
  regionCell: 30,
  notableCell: 45,
  maxRegions: 6,
};

// Mean absolute RGB difference between two RGBA buffers, split into a
// grid x grid. Alpha is ignored. The last row/column absorbs remainder pixels.
export function compareGrids(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
  grid: number,
): GridDiff {
  const expected = width * height * 4;
  if (a.length !== expected || b.length !== expected) {
    throw new Error(
      `Expected ${expected} RGBA bytes for ${width}x${height}, got ${a.length} and ${b.length}`,
    );
  }

  const cells: GridCell[] = [];
  let totalDiff = 0;
  let totalChannels = 0;

  for (let row = 0; row < grid; row += 1) {
    const y0 = Math.floor((row * height) / grid);
    const y1 = Math.floor(((row + 1) * height) / grid);

    for (let col = 0; col < grid; col += 1) {
      const x0 = Math.floor((col * width) / grid);
      const x1 = Math.floor(((col + 1) * width) / grid);

      let cellDiff = 0;
      let cellChannels = 0;

      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const offset = (y * width + x) * 4;
          cellDiff +=
            Math.abs(a[offset] - b[offset]) +
            Math.abs(a[offset + 1] - b[offset + 1]) +
            Math.abs(a[offset + 2] - b[offset + 2]);
          cellChannels += 3;
        }
      }

      cells.push({
        col,
        row,
        diff: cellChannels === 0 ? 0 : cellDiff / cellChannels,
      });
      totalDiff += cellDiff;
      totalChannels += cellChannels;
    }
  }

  return {
    overall: totalChannels === 0 ? 0 : totalDiff / totalChannels,
    cols: grid,
    rows: grid,
    cells,
  };
}

export function summarizeDiff(d: GridDiff): {
  level: Level;
  overall: number;
  regions: Region[];
} {
  const anyCellAtLeast = (threshold: number) =>
    d.cells.some((cell) => cell.diff >= threshold);

  let level: Level;
  if (d.overall > THRESHOLDS.notableOverall || anyCellAtLeast(THRESHOLDS.notableCell)) {
    level = "notable";
  } else if (d.overall < THRESHOLDS.closeOverall && !anyCellAtLeast(THRESHOLDS.regionCell)) {
    level = "close";
  } else {
    level = "minor";
  }

  const regions = d.cells
    .filter((cell) => cell.diff >= THRESHOLDS.regionCell)
    .sort((left, right) => right.diff - left.diff)
    .slice(0, THRESHOLDS.maxRegions)
    .map((cell) => ({
      x: cell.col / d.cols,
      y: cell.row / d.rows,
      width: 1 / d.cols,
      height: 1 / d.rows,
      diff: cell.diff,
    }));

  return { level, overall: d.overall, regions };
}

export const SUPPORTED_ASPECT_RATIOS: readonly string[] = [
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "5:4",
  "9:16",
  "16:9",
  "21:9",
  "1:4",
  "4:1",
  "1:8",
  "8:1",
];

function ratioValue(ratio: string): number {
  const [width, height] = ratio.split(":").map(Number);
  return width / height;
}

export function nearestAspectRatio(
  width: number,
  height: number,
): { ratio: string; stretch: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError("width and height must be finite numbers greater than 0");
  }

  const actual = width / height;
  const target = Math.log(actual);
  let best = SUPPORTED_ASPECT_RATIOS[0];
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const ratio of SUPPORTED_ASPECT_RATIOS) {
    const distance = Math.abs(target - Math.log(ratioValue(ratio)));
    if (distance < bestDistance) {
      best = ratio;
      bestDistance = distance;
    }
  }

  const chosen = ratioValue(best);
  const stretch = Math.max(actual, chosen) / Math.min(actual, chosen) - 1;
  return { ratio: best, stretch };
}

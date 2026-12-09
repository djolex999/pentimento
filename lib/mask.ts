export type MaskStroke = {
  /** Flat [x0, y0, x1, y1, ...] coordinates in the source image's pixel space. */
  points: number[];
  /** Stroke width in source image pixels. */
  size: number;
};

const WHITE_THRESHOLD = 127;

/**
 * Rasterises brush strokes into a binary black/white PNG at the source image's
 * original dimensions. White means painted. Returns base64 without a `data:`
 * prefix, or null when nothing was painted.
 */
export function renderMaskPng(
  width: number,
  height: number,
  strokes: MaskStroke[],
): string | null {
  if (width < 1 || height < 1) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) return null;

  context.fillStyle = "#000000";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#ffffff";
  context.strokeStyle = "#ffffff";
  context.lineCap = "round";
  context.lineJoin = "round";

  for (const stroke of strokes) {
    const [firstX, firstY, ...rest] = stroke.points;
    if (firstX === undefined || firstY === undefined) continue;

    const lineWidth = Math.max(1, stroke.size);
    if (rest.length === 0) {
      context.beginPath();
      context.arc(firstX, firstY, lineWidth / 2, 0, Math.PI * 2);
      context.fill();
      continue;
    }

    context.lineWidth = lineWidth;
    context.beginPath();
    context.moveTo(firstX, firstY);
    for (let index = 0; index < rest.length; index += 2) {
      const x = rest[index];
      const y = rest[index + 1];
      if (x === undefined || y === undefined) break;
      context.lineTo(x, y);
    }
    context.stroke();
  }

  const imageData = context.getImageData(0, 0, width, height);
  const pixels = imageData.data;
  let paintedPixels = 0;

  // Collapse antialiased greys to a strict black/white mask.
  for (let index = 0; index < pixels.length; index += 4) {
    const isPainted = (pixels[index] ?? 0) >= WHITE_THRESHOLD;
    const value = isPainted ? 255 : 0;
    pixels[index] = value;
    pixels[index + 1] = value;
    pixels[index + 2] = value;
    pixels[index + 3] = 255;
    if (isPainted) paintedPixels += 1;
  }

  if (paintedPixels === 0) return null;

  context.putImageData(imageData, 0, 0);
  const dataUrl = canvas.toDataURL("image/png");
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : null;
}

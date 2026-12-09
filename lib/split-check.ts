import { compareGrids, summarizeDiff } from "./grid-diff";
import type { Level, Region } from "./grid-diff";

// Browser-only: rasterizes the source and the split layers before diffing.
export type SplitCheck = {
  level: Level;
  overall: number;
  regions: Region[];
  shapeMismatch: {
    sourceWidth: number;
    sourceHeight: number;
    layerWidth: number;
    layerHeight: number;
  } | null;
};

const CANVAS_LONGEST_SIDE = 256;
const GRID = 8;
const ASPECT_TOLERANCE = 0.02;

type EncodedImage = { mime: string; data: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

async function decodeImage(
  image: EncodedImage,
  label: string,
): Promise<ImageBitmap> {
  let blob: Blob;
  try {
    const binary = atob(image.data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    blob = new Blob([bytes], { type: image.mime });
  } catch (error) {
    throw new Error(`${label} is not valid base64: ${errorMessage(error)}`);
  }

  try {
    return await createImageBitmap(blob);
  } catch (error) {
    throw new Error(`${label} could not be loaded: ${errorMessage(error)}`);
  }
}

function getContext(
  canvas: HTMLCanvasElement,
  label: string,
): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (!context) throw new Error(`${label} canvas 2D context is unavailable`);
  return context;
}

function canvasSize(
  width: number,
  height: number,
): { width: number; height: number } {
  const scale = CANVAS_LONGEST_SIDE / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export async function checkSplit(
  source: { mime: string; data: string; width: number; height: number },
  layers: { mime: string; data: string }[],
): Promise<SplitCheck> {
  const sourceBitmap = await decodeImage(source, "Source image");
  const layerBitmaps = await Promise.all(
    layers.map((layer, index) => decodeImage(layer, `Layer ${index + 1}`)),
  );

  const { width, height } = canvasSize(source.width, source.height);

  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = width;
  sourceCanvas.height = height;
  const sourceContext = getContext(sourceCanvas, "Source");
  sourceContext.drawImage(sourceBitmap, 0, 0, width, height);

  const layersCanvas = document.createElement("canvas");
  layersCanvas.width = width;
  layersCanvas.height = height;
  const layersContext = getContext(layersCanvas, "Layers");
  for (const bitmap of layerBitmaps) {
    layersContext.drawImage(bitmap, 0, 0, width, height);
  }

  const summary = summarizeDiff(
    compareGrids(
      sourceContext.getImageData(0, 0, width, height).data,
      layersContext.getImageData(0, 0, width, height).data,
      width,
      height,
      GRID,
    ),
  );

  const firstLayer = layerBitmaps[0];
  let shapeMismatch: SplitCheck["shapeMismatch"] = null;
  if (firstLayer && source.width > 0 && source.height > 0) {
    const sourceAspect = source.width / source.height;
    const layerAspect = firstLayer.width / firstLayer.height;
    if (Math.abs(layerAspect - sourceAspect) / sourceAspect > ASPECT_TOLERANCE) {
      shapeMismatch = {
        sourceWidth: source.width,
        sourceHeight: source.height,
        layerWidth: firstLayer.width,
        layerHeight: firstLayer.height,
      };
    }
  }

  return {
    level: summary.level,
    overall: summary.overall,
    regions: summary.regions,
    shapeMismatch,
  };
}

// Pure bytes-to-bytes image operations for the local MCP tools.
// No file paths, no filesystem access, no metadata preserved.

import { compareGrids, summarizeDiff } from "../../lib/grid-diff";
import type { Level, Region } from "../../lib/grid-diff";

export type ImageFormat = "png" | "jpeg";
export type OutputExtension = "png" | "jpg";

export type ImageInfo = {
  type: ImageFormat;
  width: number;
  height: number;
  hasAlpha: boolean;
};

export type ResizeFit = "inside" | "fill" | "cover" | "contain";

export type ResizeOptions = {
  width?: number;
  height?: number;
  fit: ResizeFit;
  format?: ImageFormat;
  quality?: number;
  background?: string;
};

export type ResizeResult = {
  bytes: Buffer;
  width: number;
  height: number;
  ext: OutputExtension;
};

export type CropOptions = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type CropResult = {
  bytes: Buffer;
  width: number;
  height: number;
  ext: OutputExtension;
};

export type TrimOptions = {
  alphaThreshold?: number;
  padding?: number;
};

export type TrimResult = {
  bytes: Buffer;
  width: number;
  height: number;
  left: number;
  top: number;
  originalWidth: number;
  originalHeight: number;
};

export type CompositeLayer = {
  bytes: Buffer;
  left: number;
  top: number;
  opacity: number;
  visible: boolean;
};

export type CompositeFit = "stretch" | "none";

export type CompositeOptions = {
  width?: number;
  height?: number;
  fit: CompositeFit;
};

export type CompositeResult = {
  bytes: Buffer;
  width: number;
  height: number;
  ext: "png";
  composited: number;
  hidden: number;
  outside: number;
};

export type ContactSheetBackground = "white" | "black" | "transparent";

export type ContactSheetOptions = {
  columns?: number;
  cell: number;
  gap: number;
  background: ContactSheetBackground;
};

export type ContactSheetResult = {
  bytes: Buffer;
  width: number;
  height: number;
  ext: "png";
  columns: number;
  rows: number;
};

export type SplitCheckResult = {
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

export const IMAGE_LIMITS = {
  maxPixels: 40_000_000,
  maxSide: 12_000,
  maxTotalPixels: 64_000_000,
};

type SharpImport = typeof import("sharp");
type SharpFactory = SharpImport extends { default: infer T } ? T : SharpImport;
type SharpImportWithDefault = SharpImport & { default?: SharpFactory };

type DecodeOptions = {
  limitInputPixels: number;
  failOn: "warning";
  animated: false;
};

const RESIZE_FITS: readonly ResizeFit[] = ["inside", "fill", "cover", "contain"];

// shortcut: fixed limit of 2, in-process only; make it configurable if real users hit it
const MAX_CONCURRENT_IMAGE_JOBS = 2;
let activeImageJobs = 0;
const imageJobQueue: Array<() => void> = [];

// Limits peak memory by allowing at most two image jobs at a time. Queue
// waiters are woken FIFO and inherit the released slot (activeImageJobs is not
// decremented while a waiter takes over), so a new caller cannot jump the queue.
async function runLimited<T>(job: () => Promise<T>): Promise<T> {
  if (activeImageJobs >= MAX_CONCURRENT_IMAGE_JOBS || imageJobQueue.length > 0) {
    await new Promise<void>((resolve) => {
      imageJobQueue.push(resolve);
    });
  } else {
    activeImageJobs += 1;
  }
  try {
    return await job();
  } finally {
    const next = imageJobQueue.shift();
    if (next) {
      next();
    } else {
      activeImageJobs -= 1;
    }
  }
}

let sharpPromise: Promise<SharpFactory> | null = null;

async function loadSharp(): Promise<SharpFactory> {
  if (!sharpPromise) {
    sharpPromise = (async () => {
      const imported = (await import("sharp")) as unknown as SharpImportWithDefault;
      const sharp = imported.default ?? (imported as unknown as SharpFactory);
      // Only PNG and JPEG can ever be loaded from a Buffer. SVG, GIF, TIFF,
      // HEIF and WebP decoders stay blocked.
      sharp.block({ operation: ["VipsForeignLoad"] });
      sharp.unblock({
        operation: [
          "VipsForeignLoadPngBuffer",
          "VipsForeignLoadJpegBuffer",
        ],
      });
      sharp.cache(false);
      return sharp;
    })();
  }
  return sharpPromise;
}

function decodeOptions(): DecodeOptions {
  return {
    limitInputPixels: IMAGE_LIMITS.maxPixels,
    failOn: "warning",
    animated: false,
  };
}

function formatOf(format: string): ImageFormat {
  if (format === "png") return "png";
  if (format === "jpeg") return "jpeg";
  throw new Error(
    `Unsupported image format: ${format} (expected PNG or JPEG)`,
  );
}

function extensionOf(format: ImageFormat): OutputExtension {
  return format === "jpeg" ? "jpg" : "png";
}

async function readInfo(
  sharp: SharpFactory,
  bytes: Buffer,
): Promise<ImageInfo> {
  const metadata = await sharp(bytes, decodeOptions()).metadata();
  const type = formatOf(metadata.format);
  if (metadata.width < 1 || metadata.height < 1) {
    throw new Error("Image has invalid dimensions");
  }
  return {
    type,
    width: metadata.width,
    height: metadata.height,
    hasAlpha: metadata.hasAlpha,
  };
}

async function inspectImageImpl(bytes: Buffer): Promise<ImageInfo> {
  const sharp = await loadSharp();
  return readInfo(sharp, bytes);
}

export function inspectImage(bytes: Buffer): Promise<ImageInfo> {
  return runLimited(() => inspectImageImpl(bytes));
}

function validateDimension(
  value: number | undefined,
  name: string,
): void {
  if (value === undefined) return;
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
}

function validateResizeFit(fit: ResizeFit): void {
  if (!RESIZE_FITS.includes(fit)) {
    throw new Error(`Unsupported resize fit: ${String(fit)}`);
  }
}

function validateQuality(quality: number): void {
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) {
    throw new Error("Resize quality must be an integer between 1 and 100");
  }
}

// Mirrors sharp/libvips ResolveShrink and the output width/height libvips
// computes, so the output can be checked before any pixels are allocated.
function resizeDimensions(
  inputWidth: number,
  inputHeight: number,
  width: number | undefined,
  height: number | undefined,
  fit: ResizeFit,
): { width: number; height: number } {
  const hasWidth = width !== undefined;
  const hasHeight = height !== undefined;
  if (!hasWidth && !hasHeight) {
    throw new Error("At least one of width or height is required");
  }

  let hshrink = 1;
  let vshrink = 1;

  if (hasWidth && hasHeight) {
    hshrink = inputWidth / (width as number);
    vshrink = inputHeight / (height as number);
    if (fit === "inside" || fit === "contain") {
      const shrink = Math.max(hshrink, vshrink);
      hshrink = shrink;
      vshrink = shrink;
    } else if (fit === "cover") {
      const shrink = Math.min(hshrink, vshrink);
      hshrink = shrink;
      vshrink = shrink;
    }
  } else if (hasWidth) {
    hshrink = inputWidth / (width as number);
    if (fit !== "fill") vshrink = hshrink;
  } else {
    vshrink = inputHeight / (height as number);
    if (fit !== "fill") hshrink = vshrink;
  }

  // ResolveShrink clamps the shrink so an axis never collapses to zero.
  hshrink = Math.min(hshrink, inputWidth);
  vshrink = Math.min(vshrink, inputHeight);

  let outWidth = Math.max(1, Math.round(inputWidth / hshrink));
  let outHeight = Math.max(1, Math.round(inputHeight / vshrink));

  if (hasWidth && hasHeight) {
    if (fit !== "inside") {
      outWidth = width as number;
      outHeight = height as number;
    }
  } else if (fit === "fill") {
    if (hasWidth) {
      outWidth = width as number;
      outHeight = inputHeight;
    } else {
      outWidth = inputWidth;
      outHeight = height as number;
    }
  } else if (hasWidth) {
    outWidth = width as number;
  } else {
    outHeight = height as number;
  }

  return { width: outWidth, height: outHeight };
}

function assertOutputLimits(width: number, height: number): void {
  const { maxSide, maxPixels } = IMAGE_LIMITS;
  if (width > maxSide || height > maxSide) {
    throw new Error(
      `Resize output ${width}x${height} exceeds the maximum side of ${maxSide} px`,
    );
  }
  if (width * height > maxPixels) {
    throw new Error(
      `Resize output ${width}x${height} exceeds the maximum of ${maxPixels} pixels`,
    );
  }
}

async function resizeImageImpl(
  bytes: Buffer,
  options: ResizeOptions,
): Promise<ResizeResult> {
  validateDimension(options.width, "Resize width");
  validateDimension(options.height, "Resize height");
  validateResizeFit(options.fit);
  if (options.width === undefined && options.height === undefined) {
    throw new Error("At least one of width or height is required");
  }
  const quality = options.quality ?? 90;
  validateQuality(quality);
  const background = options.background ?? "#ffffff";
  if (typeof background !== "string" || background.length === 0) {
    throw new Error("Resize background must be a color string");
  }
  if (
    options.format !== undefined &&
    options.format !== "png" &&
    options.format !== "jpeg"
  ) {
    throw new Error(`Unsupported output format: ${String(options.format)}`);
  }

  const sharp = await loadSharp();
  const info = await readInfo(sharp, bytes);
  const outputDimensions = resizeDimensions(
    info.width,
    info.height,
    options.width,
    options.height,
    options.fit,
  );
  // Check before the resize pipeline allocates the output canvas.
  assertOutputLimits(outputDimensions.width, outputDimensions.height);

  const outputFormat = options.format ?? info.type;
  let pipeline = sharp(bytes, decodeOptions()).resize({
    width: options.width,
    height: options.height,
    fit: options.fit,
    background,
  });

  if (outputFormat === "jpeg") {
    // JPEG has no alpha channel: flatten transparency onto the background.
    pipeline = pipeline.flatten({ background }).jpeg({ quality });
  } else {
    pipeline = pipeline.png();
  }

  const { data, info: outputInfo } = await pipeline.toBuffer({
    resolveWithObject: true,
  });
  return {
    bytes: data,
    width: outputInfo.width,
    height: outputInfo.height,
    ext: extensionOf(outputFormat),
  };
}

export function resizeImage(
  bytes: Buffer,
  options: ResizeOptions,
): Promise<ResizeResult> {
  return runLimited(() => resizeImageImpl(bytes, options));
}

async function cropImageImpl(
  bytes: Buffer,
  options: CropOptions,
): Promise<CropResult> {
  const { left, top, width, height } = options;
  for (const [name, value] of Object.entries({ left, top, width, height })) {
    if (!Number.isInteger(value)) {
      throw new Error(`Crop ${name} must be an integer`);
    }
  }

  const sharp = await loadSharp();
  const info = await readInfo(sharp, bytes);
  if (
    left < 0 ||
    top < 0 ||
    width < 1 ||
    height < 1 ||
    left + width > info.width ||
    top + height > info.height
  ) {
    throw new Error(
      `Crop box ${left},${top} ${width}x${height} is outside the ${info.width}x${info.height} image`,
    );
  }

  let pipeline = sharp(bytes, decodeOptions()).extract({
    left,
    top,
    width,
    height,
  });
  // shortcut: a JPEG crop is re-encoded (lossy) at quality 95; sharp's default of 80
  // visibly degrades a high-quality input. Upgrade only if lossless extraction is needed.
  pipeline =
    info.type === "jpeg" ? pipeline.jpeg({ quality: 95 }) : pipeline.png();

  const { data, info: outputInfo } = await pipeline.toBuffer({
    resolveWithObject: true,
  });
  return {
    bytes: data,
    width: outputInfo.width,
    height: outputInfo.height,
    ext: extensionOf(info.type),
  };
}

export function cropImage(
  bytes: Buffer,
  options: CropOptions,
): Promise<CropResult> {
  return runLimited(() => cropImageImpl(bytes, options));
}

async function trimAlphaImpl(
  bytes: Buffer,
  options: TrimOptions = {},
): Promise<TrimResult> {
  const alphaThreshold = options.alphaThreshold ?? 0;
  if (
    !Number.isInteger(alphaThreshold) ||
    alphaThreshold < 0 ||
    alphaThreshold > 254
  ) {
    throw new Error(
      "alphaThreshold must be an integer between 0 and 254",
    );
  }
  const padding = options.padding ?? 0;
  if (!Number.isInteger(padding) || padding < 0) {
    throw new Error("padding must be a non-negative integer");
  }

  const sharp = await loadSharp();
  const info = await readInfo(sharp, bytes);
  if (!info.hasAlpha) {
    throw new Error("Image has no alpha channel");
  }

  const raw = await sharp(bytes, decodeOptions())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = raw.info.channels;
  if (channels < 2) {
    throw new Error("Image has no alpha channel");
  }
  const width = raw.info.width;
  const height = raw.info.height;
  const alphaIndex = channels - 1;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = raw.data[(y * width + x) * channels + alphaIndex];
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) {
    throw new Error("Image is fully transparent");
  }

  const left = Math.max(0, minX - padding);
  const top = Math.max(0, minY - padding);
  const right = Math.min(width - 1, maxX + padding);
  const bottom = Math.min(height - 1, maxY + padding);
  const cropWidth = right - left + 1;
  const cropHeight = bottom - top + 1;

  const { data, info: outputInfo } = await sharp(bytes, decodeOptions())
    .extract({ left, top, width: cropWidth, height: cropHeight })
    .png()
    .toBuffer({ resolveWithObject: true });

  return {
    bytes: data,
    width: outputInfo.width,
    height: outputInfo.height,
    left,
    top,
    originalWidth: info.width,
    originalHeight: info.height,
  };
}

type SharpOverlay = Parameters<
  ReturnType<SharpFactory>["composite"]
>[0][number];

function validateCanvasLimits(
  label: string,
  width: number,
  height: number,
): void {
  const { maxSide, maxPixels } = IMAGE_LIMITS;
  if (width > maxSide || height > maxSide) {
    throw new Error(
      `${label} canvas ${width}x${height} exceeds the maximum side of ${maxSide} px`,
    );
  }
  if (width * height > maxPixels) {
    throw new Error(
      `${label} canvas ${width}x${height} exceeds the maximum of ${maxPixels} pixels`,
    );
  }
}

function validateTotalPixels(total: number): void {
  const { maxTotalPixels } = IMAGE_LIMITS;
  if (total > maxTotalPixels) {
    throw new Error(
      `Total decoded pixels ${total} exceeds the maximum of ${maxTotalPixels} pixels`,
    );
  }
}

function validateCompositeLayer(layer: CompositeLayer, index: number): void {
  const n = index + 1;
  if (typeof layer !== "object" || layer === null) {
    throw new Error(`Layer ${n} must be an object`);
  }
  if (!Buffer.isBuffer(layer.bytes)) {
    throw new Error(`Layer ${n} bytes must be a Buffer`);
  }
  if (!Number.isInteger(layer.left)) {
    throw new Error(`Layer ${n} left must be an integer`);
  }
  if (!Number.isInteger(layer.top)) {
    throw new Error(`Layer ${n} top must be an integer`);
  }
  if (
    typeof layer.opacity !== "number" ||
    !Number.isFinite(layer.opacity) ||
    layer.opacity < 0 ||
    layer.opacity > 1
  ) {
    throw new Error(`Layer ${n} opacity must be between 0 and 1`);
  }
  if (typeof layer.visible !== "boolean") {
    throw new Error(`Layer ${n} visible must be a boolean`);
  }
}

function multiplyAlpha(data: Buffer, opacity: number): void {
  if (opacity >= 1) return;
  for (let offset = 3; offset < data.length; offset += 4) {
    data[offset] = Math.round(data[offset] * opacity);
  }
}

async function rawOverlay(
  pipeline: ReturnType<SharpFactory>,
  expectedWidth: number,
  expectedHeight: number,
  left: number,
  top: number,
  opacity: number,
): Promise<SharpOverlay> {
  const { data, info } = await pipeline.raw().toBuffer({
    resolveWithObject: true,
  });
  if (info.width !== expectedWidth || info.height !== expectedHeight) {
    throw new Error(
      `Layer pipeline produced ${info.width}x${info.height}, expected ${expectedWidth}x${expectedHeight}`,
    );
  }
  if (info.channels !== 4) {
    throw new Error(
      `Layer pipeline produced ${info.channels} channels, expected 4`,
    );
  }
  multiplyAlpha(data, opacity);
  return {
    input: data,
    raw: { width: info.width, height: info.height, channels: 4 },
    left,
    top,
  };
}

export function trimAlpha(
  bytes: Buffer,
  options: TrimOptions = {},
): Promise<TrimResult> {
  return runLimited(() => trimAlphaImpl(bytes, options));
}

async function compositeLayersImpl(
  layers: CompositeLayer[],
  options: CompositeOptions,
): Promise<CompositeResult> {
  if (!Array.isArray(layers)) {
    throw new Error("Composite layers must be an array");
  }
  if (layers.length < 1 || layers.length > 16) {
    throw new Error("Composite requires between 1 and 16 layers");
  }
  if (options.fit !== "stretch" && options.fit !== "none") {
    throw new Error(`Unsupported composite fit: ${String(options.fit)}`);
  }
  validateDimension(options.width, "Composite width");
  validateDimension(options.height, "Composite height");

  let hidden = 0;
  const visibleIndices: number[] = [];
  for (let index = 0; index < layers.length; index += 1) {
    const layer = layers[index];
    validateCompositeLayer(layer, index);
    if (layer.visible) {
      visibleIndices.push(index);
    } else {
      hidden += 1;
    }
  }
  if (visibleIndices.length === 0) {
    throw new Error("No visible layers to composite");
  }
  if (options.fit === "stretch") {
    for (const index of visibleIndices) {
      const layer = layers[index];
      if (layer.left !== 0 || layer.top !== 0) {
        throw new Error(
          `Layer ${index + 1} has an offset; offsets need fit "none"`,
        );
      }
    }
  }

  const sharp = await loadSharp();
  const infoCache = new Map<number, ImageInfo>();
  async function infoFor(index: number): Promise<ImageInfo> {
    const cached = infoCache.get(index);
    if (cached) return cached;
    const info = await readInfo(sharp, layers[index].bytes);
    infoCache.set(index, info);
    return info;
  }

  let canvasWidth = options.width;
  let canvasHeight = options.height;
  if (canvasWidth === undefined || canvasHeight === undefined) {
    const baseInfo = await infoFor(0);
    if (canvasWidth === undefined) canvasWidth = baseInfo.width;
    if (canvasHeight === undefined) canvasHeight = baseInfo.height;
  }
  validateCanvasLimits("Composite", canvasWidth, canvasHeight);

  let totalPixels = 0;
  const visibleInfo = new Map<number, ImageInfo>();
  for (const index of visibleIndices) {
    const info = await infoFor(index);
    visibleInfo.set(index, info);
    totalPixels += info.width * info.height;
    // Stretch mode expands every visible layer to a full-canvas raw buffer and
    // holds them all at once, so each one also counts at canvas size.
    if (options.fit === "stretch") totalPixels += canvasWidth * canvasHeight;
  }
  validateTotalPixels(totalPixels);

  const overlays: SharpOverlay[] = [];
  let outside = 0;
  for (const index of visibleIndices) {
    const layer = layers[index];
    const info = visibleInfo.get(index);
    if (!info) throw new Error(`Layer ${index + 1} size is unknown`);

    if (options.fit === "stretch") {
      const pipeline = sharp(layer.bytes, decodeOptions())
        .resize({
          width: canvasWidth,
          height: canvasHeight,
          fit: "fill",
        })
        .toColourspace("srgb")
        .ensureAlpha();
      overlays.push(
        await rawOverlay(
          pipeline,
          canvasWidth,
          canvasHeight,
          0,
          0,
          layer.opacity,
        ),
      );
      continue;
    }

    const x0 = Math.max(0, layer.left);
    const y0 = Math.max(0, layer.top);
    const x1 = Math.min(canvasWidth, layer.left + info.width);
    const y1 = Math.min(canvasHeight, layer.top + info.height);
    if (x1 <= x0 || y1 <= y0) {
      outside += 1;
      continue;
    }
    const cropWidth = x1 - x0;
    const cropHeight = y1 - y0;
    const pipeline = sharp(layer.bytes, decodeOptions())
      .extract({
        left: x0 - layer.left,
        top: y0 - layer.top,
        width: cropWidth,
        height: cropHeight,
      })
      .toColourspace("srgb")
      .ensureAlpha();
    overlays.push(
      await rawOverlay(
        pipeline,
        cropWidth,
        cropHeight,
        x0,
        y0,
        layer.opacity,
      ),
    );
  }

  let base = sharp({
    create: {
      width: canvasWidth,
      height: canvasHeight,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  });
  if (overlays.length > 0) {
    base = base.composite(overlays);
  }
  const { data } = await base.png().toBuffer({ resolveWithObject: true });

  return {
    bytes: data,
    width: canvasWidth,
    height: canvasHeight,
    ext: "png",
    composited: overlays.length,
    hidden,
    outside,
  };
}

export function compositeLayers(
  layers: CompositeLayer[],
  options: CompositeOptions,
): Promise<CompositeResult> {
  return runLimited(() => compositeLayersImpl(layers, options));
}

async function contactSheetImpl(
  images: Buffer[],
  options: ContactSheetOptions,
): Promise<ContactSheetResult> {
  if (!Array.isArray(images)) {
    throw new Error("Contact sheet images must be an array");
  }
  if (images.length < 1 || images.length > 24) {
    throw new Error("Contact sheet requires between 1 and 24 images");
  }
  for (let index = 0; index < images.length; index += 1) {
    if (!Buffer.isBuffer(images[index])) {
      throw new Error(`Image ${index + 1} must be a Buffer`);
    }
  }
  const columns = options.columns ?? Math.ceil(Math.sqrt(images.length));
  if (!Number.isInteger(columns) || columns < 1 || columns > 8) {
    throw new Error("Contact sheet columns must be an integer between 1 and 8");
  }
  if (
    !Number.isInteger(options.cell) ||
    options.cell < 64 ||
    options.cell > 1024
  ) {
    throw new Error(
      "Contact sheet cell size must be an integer between 64 and 1024 px",
    );
  }
  if (!Number.isInteger(options.gap) || options.gap < 0 || options.gap > 64) {
    throw new Error(
      "Contact sheet gap must be an integer between 0 and 64 px",
    );
  }
  const background = options.background;
  if (
    background !== "white" &&
    background !== "black" &&
    background !== "transparent"
  ) {
    throw new Error(
      `Unsupported contact sheet background: ${String(background)}`,
    );
  }

  const rows = Math.ceil(images.length / columns);
  const sheetWidth = columns * options.cell + (columns - 1) * options.gap;
  const sheetHeight = rows * options.cell + (rows - 1) * options.gap;
  validateCanvasLimits("Contact sheet", sheetWidth, sheetHeight);

  const sharp = await loadSharp();
  let totalPixels = 0;
  for (const image of images) {
    const info = await readInfo(sharp, image);
    totalPixels += info.width * info.height;
  }
  validateTotalPixels(totalPixels);

  const overlays: SharpOverlay[] = [];
  for (let index = 0; index < images.length; index += 1) {
    const image = images[index];
    const { data, info } = await sharp(image, decodeOptions())
      .resize({
        width: options.cell,
        height: options.cell,
        fit: "inside",
        withoutEnlargement: true,
      })
      .toColourspace("srgb")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.channels !== 4) {
      throw new Error(
        `Contact sheet image ${index + 1} produced ${info.channels} channels, expected 4`,
      );
    }
    const column = index % columns;
    const row = Math.floor(index / columns);
    const left =
      column * (options.cell + options.gap) +
      Math.floor((options.cell - info.width) / 2);
    const top =
      row * (options.cell + options.gap) +
      Math.floor((options.cell - info.height) / 2);
    overlays.push({
      input: data,
      raw: { width: info.width, height: info.height, channels: 4 },
      left,
      top,
    });
  }

  const backgroundColor =
    background === "white"
      ? { r: 255, g: 255, b: 255, alpha: 1 }
      : background === "black"
        ? { r: 0, g: 0, b: 0, alpha: 1 }
        : { r: 0, g: 0, b: 0, alpha: 0 };
  const { data } = await sharp({
    create: {
      width: sheetWidth,
      height: sheetHeight,
      channels: 4,
      background: backgroundColor,
    },
  })
    .composite(overlays)
    .png()
    .toBuffer({ resolveWithObject: true });

  return {
    bytes: data,
    width: sheetWidth,
    height: sheetHeight,
    ext: "png",
    columns,
    rows,
  };
}

const SPLIT_CANVAS_LONGEST_SIDE = 256;
const SPLIT_GRID = 8;
const SPLIT_ASPECT_TOLERANCE = 0.02;

function splitCanvasSize(
  width: number,
  height: number,
): { width: number; height: number } {
  const scale = SPLIT_CANVAS_LONGEST_SIDE / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// Mirrors a 2D canvas store: fully transparent pixels are RGB 0,0,0, while
// the compareGrids diff ignores alpha and compares RGB only.
function canvasRgba(
  data: Buffer,
  info: { width: number; height: number; channels: number },
  expectedWidth: number,
  expectedHeight: number,
  label: string,
): Uint8ClampedArray {
  if (info.width !== expectedWidth || info.height !== expectedHeight) {
    throw new Error(
      `${label} produced ${info.width}x${info.height}, expected ${expectedWidth}x${expectedHeight}`,
    );
  }
  if (info.channels !== 4) {
    throw new Error(
      `${label} produced ${info.channels} channels, expected 4`,
    );
  }
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 0) {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
    }
  }
  return new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
}

export function contactSheet(
  images: Buffer[],
  options: ContactSheetOptions,
): Promise<ContactSheetResult> {
  return runLimited(() => contactSheetImpl(images, options));
}

async function splitCheckPixelsImpl(
  source: Buffer,
  layers: Buffer[],
): Promise<SplitCheckResult> {
  if (!Array.isArray(layers)) {
    throw new Error("Split check layers must be an array");
  }
  if (layers.length < 1 || layers.length > 16) {
    throw new Error("Split check requires between 1 and 16 layers");
  }
  if (!Buffer.isBuffer(source)) {
    throw new Error("Source image must be a Buffer");
  }
  for (let index = 0; index < layers.length; index += 1) {
    if (!Buffer.isBuffer(layers[index])) {
      throw new Error(`Layer ${index + 1} must be a Buffer`);
    }
  }

  const sharp = await loadSharp();
  const sourceInfo = await readInfo(sharp, source);
  const layerInfos: ImageInfo[] = [];
  let totalPixels = sourceInfo.width * sourceInfo.height;
  for (const layer of layers) {
    const info = await readInfo(sharp, layer);
    layerInfos.push(info);
    totalPixels += info.width * info.height;
  }
  validateTotalPixels(totalPixels);

  const { width, height } = splitCanvasSize(
    sourceInfo.width,
    sourceInfo.height,
  );

  const sourceRaw = await sharp(source, decodeOptions())
    .resize({ width, height, fit: "fill" })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const sourceRgba = canvasRgba(
    sourceRaw.data,
    sourceRaw.info,
    width,
    height,
    "Source",
  );

  const composited = await compositeLayersImpl(
    layers.map((bytes) => ({
      bytes,
      left: 0,
      top: 0,
      opacity: 1,
      visible: true,
    })),
    { width, height, fit: "stretch" },
  );
  const layersRaw = await sharp(composited.bytes, decodeOptions())
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const layersRgba = canvasRgba(
    layersRaw.data,
    layersRaw.info,
    width,
    height,
    "Layers",
  );

  const summary = summarizeDiff(
    compareGrids(sourceRgba, layersRgba, width, height, SPLIT_GRID),
  );

  let shapeMismatch: SplitCheckResult["shapeMismatch"] = null;
  const firstLayer = layerInfos[0];
  if (sourceInfo.width > 0 && sourceInfo.height > 0) {
    const sourceAspect = sourceInfo.width / sourceInfo.height;
    const layerAspect = firstLayer.width / firstLayer.height;
    if (
      Math.abs(layerAspect - sourceAspect) / sourceAspect >
      SPLIT_ASPECT_TOLERANCE
    ) {
      shapeMismatch = {
        sourceWidth: sourceInfo.width,
        sourceHeight: sourceInfo.height,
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

export function splitCheckPixels(
  source: Buffer,
  layers: Buffer[],
): Promise<SplitCheckResult> {
  return runLimited(() => splitCheckPixelsImpl(source, layers));
}

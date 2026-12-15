// Pure bytes-to-bytes image operations for the local MCP tools.
// No file paths, no filesystem access, no metadata preserved.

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

export const IMAGE_LIMITS = {
  maxPixels: 40_000_000,
  maxSide: 12_000,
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

export async function inspectImage(bytes: Buffer): Promise<ImageInfo> {
  const sharp = await loadSharp();
  return readInfo(sharp, bytes);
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

export async function resizeImage(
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

export async function cropImage(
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

export async function trimAlpha(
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
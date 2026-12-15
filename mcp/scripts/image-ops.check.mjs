import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import sharp from "sharp";
import {
  IMAGE_LIMITS,
  compositeLayers,
  contactSheet,
  cropImage,
  inspectImage,
  resizeImage,
  splitCheckPixels,
  trimAlpha,
} from "../dist/mcp/src/image-ops.js";
import { compareGrids, summarizeDiff } from "../dist/lib/grid-diff.js";

async function createPng(width, height, channels, background) {
  return sharp({ create: { width, height, channels, background } })
    .png()
    .toBuffer();
}

async function rawPixels(bytes) {
  const { data, info } = await sharp(bytes)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

function pixelAt(raw, x, y) {
  const offset = (y * raw.width + x) * raw.channels;
  return [raw.data[offset], raw.data[offset + 1], raw.data[offset + 2]];
}

function rgbaAt(raw, x, y) {
  const offset = (y * raw.width + x) * raw.channels;
  return [
    raw.data[offset],
    raw.data[offset + 1],
    raw.data[offset + 2],
    raw.channels >= 4 ? raw.data[offset + 3] : 255,
  ];
}

function assertPixelNear(actual, expected, tolerance = 8) {
  for (let i = 0; i < 3; i += 1) {
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= tolerance,
      `pixel channel ${i}: expected ${expected[i]}, got ${actual[i]}`,
    );
  }
}

function assertRgbaNear(actual, expected, tolerance = 8) {
  for (let i = 0; i < 4; i += 1) {
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= tolerance,
      `pixel channel ${i}: expected ${expected[i]}, got ${actual[i]}`,
    );
  }
}

async function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Timed out after ${ms} ms: ${label}`)),
      ms,
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (~crc) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([
    Buffer.from(type, "ascii"),
    data,
  ]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

// A valid 1x1 PNG whose IHDR claims a huge size.
function pngClaimingSize(width, height) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const pixel = Buffer.from([0, 255, 0, 0, 255]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(pixel)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// inspectImage.
{
  const opaquePng = await createPng(8, 6, 3, { r: 10, g: 20, b: 30 });
  assert.deepEqual(await inspectImage(opaquePng), {
    type: "png",
    width: 8,
    height: 6,
    hasAlpha: false,
  });

  const alphaPng = await createPng(4, 2, 4, {
    r: 255,
    g: 0,
    b: 0,
    alpha: 0.5,
  });
  assert.deepEqual(await inspectImage(alphaPng), {
    type: "png",
    width: 4,
    height: 2,
    hasAlpha: true,
  });

  const jpeg = await sharp({
    create: {
      width: 5,
      height: 3,
      channels: 3,
      background: { r: 0, g: 255, b: 0 },
    },
  })
    .jpeg()
    .toBuffer();
  assert.deepEqual(await inspectImage(jpeg), {
    type: "jpeg",
    width: 5,
    height: 3,
    hasAlpha: false,
  });
}

// resizeImage sizes for every fit option.
{
  const input = await createPng(8, 6, 3, { r: 10, g: 20, b: 30 });
  const cases = [
    [{ width: 4, height: 4, fit: "inside" }, 4, 3],
    [{ width: 4, height: 4, fit: "cover" }, 4, 4],
    [{ width: 4, height: 4, fit: "contain" }, 4, 4],
    [{ width: 4, height: 4, fit: "fill" }, 4, 4],
    [{ width: 4, fit: "inside" }, 4, 3],
    [{ width: 4, fit: "cover" }, 4, 3],
    [{ width: 4, fit: "contain" }, 4, 3],
    [{ width: 4, fit: "fill" }, 4, 6],
    [{ height: 3, fit: "inside" }, 4, 3],
    [{ height: 3, fit: "fill" }, 8, 3],
  ];
  for (const [options, expectedWidth, expectedHeight] of cases) {
    const result = await resizeImage(input, options);
    assert.equal(result.width, expectedWidth, JSON.stringify(options));
    assert.equal(result.height, expectedHeight, JSON.stringify(options));
    assert.equal(result.ext, "png");
    const info = await inspectImage(result.bytes);
    assert.equal(info.type, "png");
    assert.equal(info.width, expectedWidth);
    assert.equal(info.height, expectedHeight);
  }

  // Half-pixel rounding matches sharp/libvips.
  const half = await resizeImage(
    await createPng(4, 3, 3, { r: 1, g: 2, b: 3 }),
    { width: 6, fit: "inside" },
  );
  assert.equal(half.width, 6);
  assert.equal(half.height, 5);

  await assert.rejects(
    resizeImage(input, { fit: "inside" }),
    /At least one of width or height is required/,
  );
}

// JPEG output has no alpha and flattens onto the background.
{
  const transparent = await createPng(2, 2, 4, {
    r: 0,
    g: 0,
    b: 0,
    alpha: 0,
  });
  const result = await resizeImage(transparent, {
    width: 2,
    height: 2,
    fit: "fill",
    format: "jpeg",
    quality: 95,
    background: "#00ff00",
  });
  assert.equal(result.ext, "jpg");
  const info = await inspectImage(result.bytes);
  assert.equal(info.type, "jpeg");
  assert.equal(info.hasAlpha, false);
  const raw = await rawPixels(result.bytes);
  assert.equal(raw.channels, 3);
  assertPixelNear(pixelAt(raw, 0, 0), [0, 255, 0], 12);
  assertPixelNear(pixelAt(raw, 1, 1), [0, 255, 0], 12);
}

// cropImage pixels, format preservation and out-of-bounds errors.
{
  const overlay = await createPng(2, 2, 3, { r: 0, g: 255, b: 0 });
  const fixture = await sharp({
    create: {
      width: 6,
      height: 5,
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  })
    .composite([{ input: overlay, left: 2, top: 1 }])
    .png()
    .toBuffer();

  const green = await cropImage(fixture, {
    left: 2,
    top: 1,
    width: 2,
    height: 2,
  });
  assert.equal(green.width, 2);
  assert.equal(green.height, 2);
  assert.equal(green.ext, "png");
  const greenInfo = await inspectImage(green.bytes);
  assert.equal(greenInfo.type, "png");
  const greenRaw = await rawPixels(green.bytes);
  for (let y = 0; y < 2; y += 1) {
    for (let x = 0; x < 2; x += 1) {
      assertPixelNear(pixelAt(greenRaw, x, y), [0, 255, 0], 2);
    }
  }

  const red = await cropImage(fixture, {
    left: 0,
    top: 0,
    width: 1,
    height: 1,
  });
  const redRaw = await rawPixels(red.bytes);
  assertPixelNear(pixelAt(redRaw, 0, 0), [255, 0, 0], 2);

  await assert.rejects(
    cropImage(fixture, { left: 4, top: 4, width: 3, height: 2 }),
    (error) =>
      error instanceof Error &&
      error.message === "Crop box 4,4 3x2 is outside the 6x5 image",
  );
  await assert.rejects(
    cropImage(fixture, { left: -1, top: 0, width: 2, height: 2 }),
    /Crop box -1,0 2x2 is outside the 6x5 image/,
  );

  const jpeg = await sharp({
    create: {
      width: 4,
      height: 4,
      channels: 3,
      background: { r: 0, g: 0, b: 255 },
    },
  })
    .jpeg()
    .toBuffer();
  const jpegCrop = await cropImage(jpeg, {
    left: 1,
    top: 1,
    width: 2,
    height: 2,
  });
  assert.equal(jpegCrop.ext, "jpg");
  assert.equal((await inspectImage(jpegCrop.bytes)).type, "jpeg");
}

// trimAlpha exact bounding box, offsets, padding and threshold.
{
  const magenta = await createPng(3, 4, 4, {
    r: 255,
    g: 0,
    b: 255,
    alpha: 1,
  });
  const fixture = await sharp({
    create: {
      width: 10,
      height: 8,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: magenta, left: 2, top: 3 }])
    .png()
    .toBuffer();

  const trimmed = await trimAlpha(fixture, { alphaThreshold: 0, padding: 0 });
  assert.equal(trimmed.width, 3);
  assert.equal(trimmed.height, 4);
  assert.equal(trimmed.left, 2);
  assert.equal(trimmed.top, 3);
  assert.equal(trimmed.originalWidth, 10);
  assert.equal(trimmed.originalHeight, 8);
  const trimmedInfo = await inspectImage(trimmed.bytes);
  assert.equal(trimmedInfo.type, "png");
  assert.equal(trimmedInfo.width, 3);
  assert.equal(trimmedInfo.height, 4);
  const trimmedRaw = await rawPixels(trimmed.bytes);
  assertPixelNear(pixelAt(trimmedRaw, 1, 1), [255, 0, 255], 2);

  const padded = await trimAlpha(fixture, { alphaThreshold: 0, padding: 1 });
  assert.equal(padded.width, 5);
  assert.equal(padded.height, 6);
  assert.equal(padded.left, 1);
  assert.equal(padded.top, 2);
  assert.equal(padded.originalWidth, 10);
  assert.equal(padded.originalHeight, 8);
  const paddedRaw = await rawPixels(padded.bytes);
  assert.equal(paddedRaw.data[3], 0);
  assertPixelNear(pixelAt(paddedRaw, 1, 1), [255, 0, 255], 2);

  // Low alpha on the left, higher alpha on the right.
  const low = await sharp({
    create: {
      width: 2,
      height: 4,
      channels: 4,
      background: { r: 255, g: 0, b: 0, alpha: 50 / 255 },
    },
  })
    .png()
    .toBuffer();
  const high = await sharp({
    create: {
      width: 2,
      height: 4,
      channels: 4,
      background: { r: 0, g: 255, b: 0, alpha: 200 / 255 },
    },
  })
    .png()
    .toBuffer();
  const thresholdFixture = await sharp({
    create: {
      width: 8,
      height: 4,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      { input: low, left: 0, top: 0 },
      { input: high, left: 5, top: 0 },
    ])
    .png()
    .toBuffer();
  const thresholded = await trimAlpha(thresholdFixture, {
    alphaThreshold: 100,
    padding: 0,
  });
  assert.equal(thresholded.left, 5);
  assert.equal(thresholded.top, 0);
  assert.equal(thresholded.width, 2);
  assert.equal(thresholded.height, 4);

  const allTransparent = await createPng(4, 4, 4, {
    r: 0,
    g: 0,
    b: 0,
    alpha: 0,
  });
  assert.equal((await inspectImage(allTransparent)).hasAlpha, true);
  await assert.rejects(trimAlpha(allTransparent), /fully transparent/);

  const opaque = await createPng(4, 4, 3, { r: 1, g: 2, b: 3 });
  await assert.rejects(trimAlpha(opaque), /no alpha channel/);
}

// EXIF metadata is stripped from output.
{
  const exifInput = await sharp({
    create: {
      width: 4,
      height: 4,
      channels: 3,
      background: { r: 10, g: 20, b: 30 },
    },
  })
    .jpeg()
    .withExif({
      IFD0: {
        Copyright: "secret-copyright",
        ImageDescription: "secret-description",
      },
    })
    .toBuffer();
  const inputMeta = await sharp(exifInput).metadata();
  assert.ok(inputMeta.exif && inputMeta.exif.length > 0);

  const asJpeg = await resizeImage(exifInput, {
    width: 2,
    fit: "inside",
    format: "jpeg",
  });
  const jpegMeta = await sharp(asJpeg.bytes).metadata();
  assert.equal(jpegMeta.exif, undefined);
  assert.equal(jpegMeta.hasProfile, false);
  assert.equal(asJpeg.bytes.includes(Buffer.from("secret-copyright")), false);

  const asPng = await resizeImage(exifInput, {
    width: 2,
    fit: "inside",
    format: "png",
  });
  const pngMeta = await sharp(asPng.bytes).metadata();
  assert.equal(pngMeta.exif, undefined);
  assert.equal(pngMeta.hasProfile, false);
}

// EXIF orientation is not applied.
{
  const oriented = await sharp({
    create: {
      width: 4,
      height: 2,
      channels: 3,
      background: { r: 100, g: 100, b: 100 },
    },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const info = await inspectImage(oriented);
  assert.equal(info.width, 4);
  assert.equal(info.height, 2);
  const resized = await resizeImage(oriented, { width: 2, fit: "inside" });
  assert.equal(resized.width, 2);
  assert.equal(resized.height, 1);
}

// A hand-made PNG header claiming 100000x100000 is rejected by the pixel limit.
{
  const huge = pngClaimingSize(100000, 100000);
  await assert.rejects(inspectImage(huge), /pixel limit/i);
  await assert.rejects(
    resizeImage(huge, { width: 100, fit: "inside" }),
    /pixel limit/i,
  );
}

// SVG text and GIF bytes are rejected: only PNG and JPEG loaders are unblocked.
{
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
      '<rect width="10" height="10" fill="red"/></svg>',
  );
  const gif = Buffer.from(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    "base64",
  );
  for (const bad of [svg, gif]) {
    await assert.rejects(inspectImage(bad), /unsupported image format/i);
    await assert.rejects(
      resizeImage(bad, { width: 2, fit: "inside" }),
      /unsupported image format/i,
    );
  }
}

// Lowering the limits rejects over-limit resize output before allocation.
{
  const original = {
    maxPixels: IMAGE_LIMITS.maxPixels,
    maxSide: IMAGE_LIMITS.maxSide,
  };
  const input = await createPng(4, 4, 3, { r: 10, g: 20, b: 30 });
  try {
    IMAGE_LIMITS.maxPixels = 20;
    await assert.rejects(
      resizeImage(input, { width: 5, height: 5, fit: "fill" }),
      /exceeds the maximum of 20 pixels/,
    );

    IMAGE_LIMITS.maxPixels = original.maxPixels;
    IMAGE_LIMITS.maxSide = 5;
    await assert.rejects(
      resizeImage(input, { width: 6, height: 6, fit: "fill" }),
      /exceeds the maximum side of 5 px/,
    );
  } finally {
    IMAGE_LIMITS.maxPixels = original.maxPixels;
    IMAGE_LIMITS.maxSide = original.maxSide;
  }
  const afterRestore = await resizeImage(input, {
    width: 6,
    height: 6,
    fit: "fill",
  });
  assert.equal(afterRestore.width, 6);
  assert.equal(afterRestore.height, 6);
}

// Cropping a high-quality JPEG must not re-encode it at sharp's default quality 80.
{
  const noise = Buffer.alloc(400 * 400 * 3);
  for (let i = 0; i < noise.length; i += 1) noise[i] = (i * 7919 + ((i * 31) % 97) * 13) & 255;
  const jpg = await sharp(noise, { raw: { width: 400, height: 400, channels: 3 } })
    .jpeg({ quality: 98 })
    .toBuffer();
  const cropped = await cropImage(jpg, { left: 0, top: 0, width: 400, height: 400 });
  assert.ok(
    cropped.bytes.length > jpg.length * 0.7,
    `JPEG crop lost too much quality: ${jpg.length} -> ${cropped.bytes.length} bytes`,
  );
}

// compositeLayers: stretch resizes every visible layer to the canvas.
{
  const red = await createPng(4, 4, 3, { r: 255, g: 0, b: 0 });
  const blue = await createPng(2, 1, 3, { r: 0, g: 0, b: 255 });
  const single = await compositeLayers(
    [{ bytes: red, left: 0, top: 0, opacity: 1, visible: true }],
    { fit: "stretch" },
  );
  assert.equal(single.width, 4);
  assert.equal(single.height, 4);
  assert.equal(single.ext, "png");
  assert.equal(single.composited, 1);
  assert.equal(single.hidden, 0);
  assert.equal(single.outside, 0);
  assert.equal((await inspectImage(single.bytes)).type, "png");
  const singleRaw = await rawPixels(single.bytes);
  assert.equal(singleRaw.channels, 4);
  assertRgbaNear(rgbaAt(singleRaw, 0, 0), [255, 0, 0, 255], 2);
  assertRgbaNear(rgbaAt(singleRaw, 3, 3), [255, 0, 0, 255], 2);

  const both = await compositeLayers(
    [
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: blue, left: 0, top: 0, opacity: 1, visible: true },
    ],
    { fit: "stretch" },
  );
  assert.equal(both.composited, 2);
  const bothRaw = await rawPixels(both.bytes);
  assertRgbaNear(rgbaAt(bothRaw, 0, 0), [0, 0, 255, 255], 2);
  assertRgbaNear(rgbaAt(bothRaw, 3, 3), [0, 0, 255, 255], 2);

  const custom = await compositeLayers(
    [
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: blue, left: 0, top: 0, opacity: 1, visible: true },
    ],
    { width: 6, height: 2, fit: "stretch" },
  );
  assert.equal(custom.width, 6);
  assert.equal(custom.height, 2);
  const customRaw = await rawPixels(custom.bytes);
  assertRgbaNear(rgbaAt(customRaw, 5, 1), [0, 0, 255, 255], 2);

  await assert.rejects(
    compositeLayers(
      [
        { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
        { bytes: blue, left: 1, top: 0, opacity: 1, visible: true },
      ],
      { fit: "stretch" },
    ),
    (error) =>
      error instanceof Error &&
      error.message === 'Layer 2 has an offset; offsets need fit "none"',
  );
  await assert.rejects(
    compositeLayers(
      [
        { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
        { bytes: blue, left: 0, top: -2, opacity: 1, visible: true },
      ],
      { fit: "stretch" },
    ),
    /Layer 2 has an offset/,
  );
}

// compositeLayers: fit none places layers at exact offsets and clips them.
{
  const red = await createPng(6, 5, 3, { r: 255, g: 0, b: 0 });
  const green = await createPng(2, 2, 3, { r: 0, g: 255, b: 0 });
  const placed = await compositeLayers(
    [
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: green, left: 2, top: 1, opacity: 1, visible: true },
    ],
    { fit: "none" },
  );
  assert.equal(placed.width, 6);
  assert.equal(placed.height, 5);
  assert.equal(placed.composited, 2);
  assert.equal(placed.hidden, 0);
  assert.equal(placed.outside, 0);
  const placedRaw = await rawPixels(placed.bytes);
  assertRgbaNear(rgbaAt(placedRaw, 0, 0), [255, 0, 0, 255], 2);
  assertRgbaNear(rgbaAt(placedRaw, 2, 1), [0, 255, 0, 255], 2);
  assertRgbaNear(rgbaAt(placedRaw, 3, 2), [0, 255, 0, 255], 2);
  assertRgbaNear(rgbaAt(placedRaw, 4, 3), [255, 0, 0, 255], 2);
  assertRgbaNear(rgbaAt(placedRaw, 1, 1), [255, 0, 0, 255], 2);

  const blue = await createPng(2, 2, 3, { r: 0, g: 0, b: 255 });
  const clipped = await compositeLayers(
    [
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: green, left: -1, top: -1, opacity: 1, visible: true },
      { bytes: blue, left: -5, top: 0, opacity: 1, visible: true },
    ],
    { fit: "none" },
  );
  assert.equal(clipped.composited, 2);
  assert.equal(clipped.outside, 1);
  const clippedRaw = await rawPixels(clipped.bytes);
  assertRgbaNear(rgbaAt(clippedRaw, 0, 0), [0, 255, 0, 255], 2);
  assertRgbaNear(rgbaAt(clippedRaw, 1, 1), [255, 0, 0, 255], 2);

  const rightClipped = await compositeLayers(
    [
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: green, left: 4, top: 3, opacity: 1, visible: true },
    ],
    { fit: "none" },
  );
  assert.equal(rightClipped.composited, 2);
  assert.equal(rightClipped.outside, 0);
  const rightRaw = await rawPixels(rightClipped.bytes);
  assertRgbaNear(rgbaAt(rightRaw, 5, 4), [0, 255, 0, 255], 2);
  assertRgbaNear(rgbaAt(rightRaw, 4, 3), [0, 255, 0, 255], 2);
  assertRgbaNear(rgbaAt(rightRaw, 3, 3), [255, 0, 0, 255], 2);
}

// compositeLayers: opacity scales alpha and leaves colours unchanged.
{
  const transparent = await createPng(4, 4, 4, {
    r: 0,
    g: 0,
    b: 0,
    alpha: 0,
  });
  const red = await createPng(4, 4, 4, { r: 255, g: 0, b: 0, alpha: 1 });
  const half = await compositeLayers(
    [
      { bytes: transparent, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: red, left: 0, top: 0, opacity: 0.5, visible: true },
    ],
    { fit: "none" },
  );
  const halfRaw = await rawPixels(half.bytes);
  assertRgbaNear(rgbaAt(halfRaw, 1, 1), [255, 0, 0, 128], 2);
  assertRgbaNear(rgbaAt(halfRaw, 3, 3), [255, 0, 0, 128], 2);

  const zero = await compositeLayers(
    [
      { bytes: transparent, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: red, left: 0, top: 0, opacity: 0, visible: true },
    ],
    { fit: "none" },
  );
  const zeroRaw = await rawPixels(zero.bytes);
  assert.ok(rgbaAt(zeroRaw, 1, 1)[3] <= 1, "opacity 0 should be transparent");

  const one = await compositeLayers(
    [
      { bytes: transparent, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
    ],
    { fit: "none" },
  );
  const oneRaw = await rawPixels(one.bytes);
  assertRgbaNear(rgbaAt(oneRaw, 1, 1), [255, 0, 0, 255], 2);
}

// compositeLayers: hidden layers are skipped and counted.
{
  const red = await createPng(4, 4, 3, { r: 255, g: 0, b: 0 });
  const green = await createPng(2, 2, 3, { r: 0, g: 255, b: 0 });
  const blue = await createPng(2, 2, 3, { r: 0, g: 0, b: 255 });
  const result = await compositeLayers(
    [
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: green, left: 0, top: 0, opacity: 1, visible: false },
      { bytes: blue, left: 2, top: 2, opacity: 1, visible: true },
    ],
    { fit: "none" },
  );
  assert.equal(result.hidden, 1);
  assert.equal(result.composited, 2);
  assert.equal(result.outside, 0);
  const raw = await rawPixels(result.bytes);
  assertRgbaNear(rgbaAt(raw, 0, 0), [255, 0, 0, 255], 2);
  assertRgbaNear(rgbaAt(raw, 2, 2), [0, 0, 255, 255], 2);

  // The first layer sets the canvas size even when it is hidden.
  const hiddenBase = await compositeLayers(
    [
      { bytes: green, left: 0, top: 0, opacity: 1, visible: false },
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
    ],
    { fit: "none" },
  );
  assert.equal(hiddenBase.width, 2);
  assert.equal(hiddenBase.height, 2);
  assert.equal(hiddenBase.hidden, 1);
  assert.equal(hiddenBase.composited, 1);

  await assert.rejects(
    compositeLayers(
      [{ bytes: red, left: 0, top: 0, opacity: 1, visible: false }],
      { fit: "stretch" },
    ),
    /No visible layers to composite/,
  );
}

// compositeLayers: canvas and total pixel limits are checked before decoding.
{
  const original = { ...IMAGE_LIMITS };
  const red = await createPng(4, 4, 3, { r: 255, g: 0, b: 0 });
  try {
    IMAGE_LIMITS.maxPixels = 20;
    await assert.rejects(
      compositeLayers(
        [{ bytes: red, left: 0, top: 0, opacity: 1, visible: true }],
        { width: 5, height: 5, fit: "stretch" },
      ),
      /exceeds the maximum of 20 pixels/,
    );

    IMAGE_LIMITS.maxPixels = original.maxPixels;
    IMAGE_LIMITS.maxSide = 5;
    await assert.rejects(
      compositeLayers(
        [{ bytes: red, left: 0, top: 0, opacity: 1, visible: true }],
        { width: 6, height: 4, fit: "stretch" },
      ),
      /exceeds the maximum side of 5 px/,
    );

    IMAGE_LIMITS.maxSide = original.maxSide;
    IMAGE_LIMITS.maxTotalPixels = 20;
    await assert.rejects(
      compositeLayers(
        [
          { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
          { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
        ],
        { fit: "stretch" },
      ),
      /Total decoded pixels 64 exceeds the maximum of 20 pixels/,
    );
    await assert.rejects(
      contactSheet([red, red], {
        columns: 2,
        cell: 64,
        gap: 0,
        background: "white",
      }),
      /Total decoded pixels 32 exceeds the maximum of 20 pixels/,
    );
    // Hidden layers do not count towards the total.
    // One visible 4x4 layer stretched to 4x4 counts 16 + 16 = 32; a hidden one would add 32 more.
    IMAGE_LIMITS.maxTotalPixels = 32;
    const hiddenAllowed = await compositeLayers(
      [
        { bytes: red, left: 0, top: 0, opacity: 1, visible: false },
        { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
      ],
      { fit: "stretch" },
    );
    assert.equal(hiddenAllowed.composited, 1);
    assert.equal(hiddenAllowed.hidden, 1);
  } finally {
    Object.assign(IMAGE_LIMITS, original);
  }
  const restored = await compositeLayers(
    [{ bytes: red, left: 0, top: 0, opacity: 1, visible: true }],
    { fit: "stretch" },
  );
  assert.equal(restored.width, 4);
}

// compositeLayers: JPEG layers work, SVG text layers are rejected.
{
  const red = await createPng(4, 4, 3, { r: 255, g: 0, b: 0 });
  const jpeg = await sharp({
    create: {
      width: 2,
      height: 2,
      channels: 3,
      background: { r: 0, g: 0, b: 255 },
    },
  })
    .jpeg()
    .toBuffer();
  const result = await compositeLayers(
    [
      { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
      { bytes: jpeg, left: 1, top: 1, opacity: 1, visible: true },
    ],
    { fit: "none" },
  );
  const raw = await rawPixels(result.bytes);
  assertRgbaNear(rgbaAt(raw, 1, 1), [0, 0, 255, 255], 20);
  assertRgbaNear(rgbaAt(raw, 0, 0), [255, 0, 0, 255], 2);

  const svgText = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
      '<text x="0" y="8">hello</text></svg>',
  );
  await assert.rejects(
    compositeLayers(
      [
        { bytes: red, left: 0, top: 0, opacity: 1, visible: true },
        { bytes: svgText, left: 0, top: 0, opacity: 1, visible: true },
      ],
      { fit: "none" },
    ),
    /unsupported image format/i,
  );
}

// contactSheet: sheet dimensions follow the formula for several layouts.
{
  const image = await createPng(8, 8, 3, { r: 255, g: 0, b: 0 });
  const cases = [
    { n: 1, cell: 64, gap: 0, columns: 1, rows: 1, width: 64, height: 64 },
    { n: 4, cell: 100, gap: 10, columns: 2, rows: 2, width: 210, height: 210 },
    { n: 5, cell: 64, gap: 4, columns: 3, rows: 2, width: 200, height: 132 },
    { n: 3, cell: 64, gap: 0, columns: 2, rows: 2, width: 128, height: 128 },
    { n: 7, cell: 64, gap: 2, columns: 1, rows: 7, width: 64, height: 460 },
  ];
  for (const item of cases) {
    const images = Array.from({ length: item.n }, () => image);
    const options = {
      cell: item.cell,
      gap: item.gap,
      background: "white",
    };
    if (item.n !== 4 && item.n !== 5) options.columns = item.columns;
    const result = await contactSheet(images, options);
    assert.equal(result.ext, "png");
    assert.equal(result.columns, item.columns, `n=${item.n}`);
    assert.equal(result.rows, item.rows, `n=${item.n}`);
    assert.equal(result.width, item.width, `n=${item.n}`);
    assert.equal(result.height, item.height, `n=${item.n}`);
    const info = await inspectImage(result.bytes);
    assert.equal(info.type, "png");
    assert.equal(info.width, item.width);
    assert.equal(info.height, item.height);
  }

  // Explicit columns match the default when they are the same.
  const explicit = await contactSheet(
    Array.from({ length: 5 }, () => image),
    { columns: 3, cell: 64, gap: 4, background: "white" },
  );
  assert.equal(explicit.columns, 3);
  assert.equal(explicit.rows, 2);

  await assert.rejects(
    contactSheet(
      Array.from({ length: 25 }, () => image),
      { cell: 64, gap: 0, background: "white" },
    ),
    /between 1 and 24 images/,
  );
  await assert.rejects(
    contactSheet([image], { cell: 63, gap: 0, background: "white" }),
    /between 64 and 1024/,
  );
  await assert.rejects(
    contactSheet(Array.from({ length: 24 }, () => image), {
      columns: 1,
      cell: 1024,
      gap: 64,
      background: "white",
    }),
    /exceeds the maximum side/,
  );
}

// contactSheet: background, transparent gaps, centring and no enlargement.
{
  const small = await createPng(8, 8, 3, { r: 255, g: 0, b: 0 });
  const transparent = await contactSheet(
    [small, small, small],
    { columns: 2, cell: 64, gap: 8, background: "transparent" },
  );
  assert.equal(transparent.width, 136);
  assert.equal(transparent.height, 136);
  const transparentRaw = await rawPixels(transparent.bytes);
  assert.equal(transparentRaw.channels, 4);
  assert.equal(rgbaAt(transparentRaw, 68, 10)[3], 0);
  assert.equal(rgbaAt(transparentRaw, 10, 68)[3], 0);
  assertRgbaNear(rgbaAt(transparentRaw, 32, 32), [255, 0, 0, 255], 2);

  const white = await contactSheet(
    [small, small],
    { columns: 2, cell: 64, gap: 8, background: "white" },
  );
  assert.equal(white.width, 136);
  assert.equal(white.height, 64);
  const whiteRaw = await rawPixels(white.bytes);
  assertRgbaNear(rgbaAt(whiteRaw, 68, 10), [255, 255, 255, 255], 2);
  assertRgbaNear(rgbaAt(whiteRaw, 0, 0), [255, 255, 255, 255], 2);

  // An 8x8 image stays 8x8 inside a 64x64 cell, centred at 28,28.
  const centred = await contactSheet(
    [small],
    { columns: 1, cell: 64, gap: 0, background: "white" },
  );
  const centredRaw = await rawPixels(centred.bytes);
  assertRgbaNear(rgbaAt(centredRaw, 27, 27), [255, 255, 255, 255], 2);
  assertRgbaNear(rgbaAt(centredRaw, 28, 28), [255, 0, 0, 255], 2);
  assertRgbaNear(rgbaAt(centredRaw, 35, 35), [255, 0, 0, 255], 2);
  assertRgbaNear(rgbaAt(centredRaw, 36, 36), [255, 255, 255, 255], 2);

  const black = await contactSheet([small], {
    columns: 1,
    cell: 64,
    gap: 0,
    background: "black",
  });
  const blackRaw = await rawPixels(black.bytes);
  assertRgbaNear(rgbaAt(blackRaw, 0, 0), [0, 0, 0, 255], 2);
}

// The PNG/JPEG-only loader block still holds after composite and sheet ops.
{
  const red = await createPng(4, 4, 3, { r: 255, g: 0, b: 0 });
  await contactSheet([red], {
    columns: 1,
    cell: 64,
    gap: 0,
    background: "white",
  });
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
      '<text x="0" y="8">blocked</text></svg>',
  );
  await assert.rejects(inspectImage(svg), /unsupported image format/i);
  await assert.rejects(
    compositeLayers(
      [{ bytes: svg, left: 0, top: 0, opacity: 1, visible: true }],
      { fit: "stretch" },
    ),
    /unsupported image format/i,
  );
  await assert.rejects(
    resizeImage(svg, { width: 2, fit: "inside" }),
    /unsupported image format/i,
  );
}

// Stretch mode counts each layer's full-canvas overlay against the total-pixel cap.
{
  const saved = IMAGE_LIMITS.maxTotalPixels;
  try {
    IMAGE_LIMITS.maxTotalPixels = 1_000_000;
    const tiny = await createPng(10, 10, 4, { r: 1, g: 2, b: 3, alpha: 1 });
    const four = Array.from({ length: 4 }, () => ({ bytes: tiny, left: 0, top: 0, opacity: 1, visible: true }));
    await assert.rejects(
      compositeLayers(four, { fit: "stretch", width: 1000, height: 1000 }),
      /Total decoded pixels/,
    );
    // The same four layers fit when the canvas is small enough.
    const ok = await compositeLayers(four, { fit: "stretch", width: 400, height: 400 });
    assert.equal(ok.composited, 4);
  } finally {
    IMAGE_LIMITS.maxTotalPixels = saved;
  }
}

// splitCheckPixels fixtures: a 64x64 image with four coloured quadrants.
function quadrantPng(width, height, quadrants) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const quadrant = (y < height / 2 ? 0 : 2) + (x < width / 2 ? 0 : 1);
      const [r, g, b, a = 255] = quadrants[quadrant];
      const offset = (y * width + x) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = a;
    }
  }
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

function rawRgbaPng(width, height, rgba) {
  const data = Buffer.alloc(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) {
    data[offset] = rgba[0];
    data[offset + 1] = rgba[1];
    data[offset + 2] = rgba[2];
    data[offset + 3] = rgba[3];
  }
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

// Canvas semantics: a 2D canvas stores fully transparent pixels as 0,0,0, so
// clear RGB wherever alpha is 0 on a raw RGBA buffer.
function zeroTransparentRgb(data) {
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 0) {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
    }
  }
}

async function rawRgba(bytes, width, height) {
  const result = await sharp(bytes)
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(result.info.width, width);
  assert.equal(result.info.height, height);
  assert.equal(result.info.channels, 4);
  return new Uint8ClampedArray(
    result.data.buffer,
    result.data.byteOffset,
    result.data.length,
  );
}

// splitCheckPixels: identical single layer is close with overall near zero.
{
  const quadrants = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
  ];
  const source = await quadrantPng(64, 64, quadrants);
  const identical = await splitCheckPixels(source, [source]);
  assert.equal(identical.level, "close");
  assert.ok(identical.overall < 0.5, `overall ${identical.overall}`);
  assert.deepEqual(identical.regions, []);
  assert.equal(identical.shapeMismatch, null);
}

// splitCheckPixels: opaque left and right halves recombine to the source.
{
  const quadrants = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
  ];
  const source = await quadrantPng(64, 64, quadrants);
  const transparent = [0, 0, 0, 0];
  const leftHalf = await quadrantPng(64, 64, [
    quadrants[0],
    transparent,
    quadrants[2],
    transparent,
  ]);
  const rightHalf = await quadrantPng(64, 64, [
    transparent,
    quadrants[1],
    transparent,
    quadrants[3],
  ]);
  const recombined = await splitCheckPixels(source, [leftHalf, rightHalf]);
  assert.equal(recombined.level, "close");
  assert.ok(recombined.overall < 5, `overall ${recombined.overall}`);
  assert.equal(recombined.shapeMismatch, null);
}

// splitCheckPixels: changing one quadrant flags regions inside that quadrant.
{
  const quadrants = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
  ];
  const source = await quadrantPng(64, 64, quadrants);
  const changed = await quadrantPng(64, 64, [
    [255, 255, 255],
    quadrants[1],
    quadrants[2],
    quadrants[3],
  ]);
  const diff = await splitCheckPixels(source, [changed]);
  assert.notEqual(diff.level, "close");
  assert.ok(diff.regions.length > 0, "expected at least one region");
  for (const region of diff.regions) {
    assert.ok(
      region.x >= 0 && region.x + region.width <= 0.5 + 1e-9,
      `region outside left half: ${JSON.stringify(region)}`,
    );
    assert.ok(
      region.y >= 0 && region.y + region.height <= 0.5 + 1e-9,
      `region outside top half: ${JSON.stringify(region)}`,
    );
  }
}

// splitCheckPixels: shape mismatch uses the first layer's aspect ratio.
{
  const source = await createPng(64, 48, 3, { r: 10, g: 20, b: 30 });
  const square = await createPng(64, 64, 3, { r: 10, g: 20, b: 30 });
  const sameAspect = await createPng(32, 24, 3, { r: 10, g: 20, b: 30 });

  const mismatch = await splitCheckPixels(source, [square]);
  assert.deepEqual(mismatch.shapeMismatch, {
    sourceWidth: 64,
    sourceHeight: 48,
    layerWidth: 64,
    layerHeight: 64,
  });

  const noMismatch = await splitCheckPixels(source, [sameAspect]);
  assert.equal(noMismatch.shapeMismatch, null);

  // Only the first layer is checked.
  const firstMatches = await splitCheckPixels(source, [sameAspect, square]);
  assert.equal(firstMatches.shapeMismatch, null);
}

// Canvas semantics: transparent pixels compare as RGB 0,0,0. A fully
// transparent layer over an opaque black source is therefore a close match.
{
  const black = await createPng(32, 32, 3, { r: 0, g: 0, b: 0 });
  const transparent = await rawRgbaPng(32, 32, [255, 255, 255, 0]);
  const transparentOverBlack = await splitCheckPixels(black, [transparent]);
  assert.equal(transparentOverBlack.level, "close");
  assert.ok(transparentOverBlack.overall < 0.5);

  // The same zeroing applies to the source side: transparent white pixels are
  // stored as RGB 0 by a canvas and match a transparent layer.
  const transparentWhite = await rawRgbaPng(16, 16, [255, 255, 255, 0]);
  const transparentBlack = await rawRgbaPng(16, 16, [0, 0, 0, 0]);
  const bothTransparent = await splitCheckPixels(transparentWhite, [
    transparentBlack,
  ]);
  assert.equal(bothTransparent.level, "close");
  assert.ok(bothTransparent.overall < 0.5);
}

// splitCheckPixels: result equals a direct compareGrids/summarizeDiff call on
// independently computed 256-side RGBA buffers.
{
  const quadrants = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
  ];
  const source = await quadrantPng(64, 64, quadrants);
  const changed = await quadrantPng(64, 64, [
    [255, 255, 255],
    quadrants[1],
    quadrants[2],
    quadrants[3],
  ]);
  const layers = [changed];

  const result = await splitCheckPixels(source, layers);

  const canvasSize = 256;
  const sourceRaw = await sharp(source)
    .resize({ width: canvasSize, height: canvasSize, fit: "fill" })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  zeroTransparentRgb(sourceRaw.data);
  const sourceRgba = new Uint8ClampedArray(
    sourceRaw.data.buffer,
    sourceRaw.data.byteOffset,
    sourceRaw.data.length,
  );

  const overlays = [];
  for (const layer of layers) {
    const raw = await sharp(layer)
      .resize({ width: canvasSize, height: canvasSize, fit: "fill" })
      .toColourspace("srgb")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    overlays.push({
      input: raw.data,
      raw: { width: canvasSize, height: canvasSize, channels: 4 },
      left: 0,
      top: 0,
    });
  }
  const layersPng = await sharp({
    create: {
      width: canvasSize,
      height: canvasSize,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(overlays)
    .png()
    .toBuffer();
  const layersRaw = await sharp(layersPng)
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  zeroTransparentRgb(layersRaw.data);
  const layersRgba = new Uint8ClampedArray(
    layersRaw.data.buffer,
    layersRaw.data.byteOffset,
    layersRaw.data.length,
  );

  const expected = summarizeDiff(
    compareGrids(sourceRgba, layersRgba, canvasSize, canvasSize, 8),
  );
  assert.deepEqual(result, {
    level: expected.level,
    overall: expected.overall,
    regions: expected.regions,
    shapeMismatch: null,
  });

  // Sanity check the raw helper against the implementation's own decode path.
  const rawCheck = await rawRgba(
    await createPng(1, 1, 4, { r: 255, g: 0, b: 0, alpha: 0 }),
    1,
    1,
  );
  assert.deepEqual(Array.from(rawCheck), [255, 0, 0, 0]);
}

// splitCheckPixels: layer count bounds and rejected SVG layers.
{
  const source = await createPng(16, 16, 3, { r: 1, g: 2, b: 3 });
  await assert.rejects(
    splitCheckPixels(source, []),
    /between 1 and 16 layers/,
  );
  await assert.rejects(
    splitCheckPixels(source, Array.from({ length: 17 }, () => source)),
    /between 1 and 16 layers/,
  );

  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
      '<rect width="10" height="10" fill="red"/></svg>',
  );
  await assert.rejects(
    splitCheckPixels(source, [svg]),
    /unsupported image format/i,
  );

  const saved = IMAGE_LIMITS.maxTotalPixels;
  try {
    IMAGE_LIMITS.maxTotalPixels = 500;
    await assert.rejects(
      splitCheckPixels(source, [source]),
      /Total decoded pixels 512 exceeds the maximum of 500 pixels/,
    );
  } finally {
    IMAGE_LIMITS.maxTotalPixels = saved;
  }
}

// Concurrency limiter: parallel calls complete correctly, a failure releases
// its slot, and splitCheckPixels never deadlocks on its internal composite.
{
  const magenta = await createPng(3, 4, 4, {
    r: 255,
    g: 0,
    b: 255,
    alpha: 1,
  });
  const fixture = await sharp({
    create: {
      width: 10,
      height: 8,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: magenta, left: 2, top: 3 }])
    .png()
    .toBuffer();

  // Six operations launched at once all produce correct results.
  const [trim0, trim1, resizeW, resizeH, trim2, resizeFill] =
    await withTimeout(
      Promise.all([
        trimAlpha(fixture, { alphaThreshold: 0, padding: 0 }),
        trimAlpha(fixture, { alphaThreshold: 0, padding: 1 }),
        resizeImage(fixture, { width: 5, fit: "inside" }),
        resizeImage(fixture, { height: 4, fit: "inside" }),
        trimAlpha(fixture, { alphaThreshold: 0, padding: 2 }),
        resizeImage(fixture, { width: 5, height: 4, fit: "fill" }),
      ]),
      30_000,
      "six parallel operations",
    );
  assert.equal(trim0.width, 3);
  assert.equal(trim0.height, 4);
  assert.equal(trim0.left, 2);
  assert.equal(trim0.top, 3);
  assert.equal(trim1.width, 5);
  assert.equal(trim1.height, 6);
  assert.equal(trim2.width, 7);
  assert.equal(trim2.height, 7);
  assert.equal(resizeW.width, 5);
  assert.equal(resizeW.height, 4);
  assert.equal(resizeH.width, 5);
  assert.equal(resizeH.height, 4);
  assert.equal(resizeFill.width, 5);
  assert.equal(resizeFill.height, 4);

  // A failing call (bad bytes) among parallel calls rejects without blocking
  // the queue: the surrounding calls still succeed and later calls proceed.
  const settled = await withTimeout(
    Promise.allSettled([
      resizeImage(Buffer.from("not an image"), { width: 2, fit: "inside" }),
      trimAlpha(fixture, { alphaThreshold: 0, padding: 0 }),
      inspectImage(Buffer.from("also not an image")),
      resizeImage(fixture, { width: 4, fit: "inside" }),
    ]),
    30_000,
    "failing call in the queue",
  );
  assert.equal(settled[0].status, "rejected");
  assert.equal(settled[1].status, "fulfilled");
  assert.equal(settled[1].value.width, 3);
  assert.equal(settled[2].status, "rejected");
  assert.equal(settled[3].status, "fulfilled");
  assert.equal(settled[3].value.width, 4);
  const afterFailure = await withTimeout(
    trimAlpha(fixture, { alphaThreshold: 0, padding: 0 }),
    30_000,
    "call after failure",
  );
  assert.equal(afterFailure.width, 3);

  // splitCheckPixels takes one slot and calls the unexported composite impl,
  // so it completes while other operations hold slots (no deadlock). Two
  // concurrent splitCheckPixels calls also prove the inner call takes no slot.
  const quadrants = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
  ];
  const source = await quadrantPng(64, 64, quadrants);
  const layers = Array.from({ length: 16 }, () => source);
  const [otherA, otherB, split, split2] = await withTimeout(
    Promise.all([
      resizeImage(source, { width: 32, fit: "inside" }),
      trimAlpha(fixture, { alphaThreshold: 0, padding: 0 }),
      splitCheckPixels(source, layers),
      splitCheckPixels(source, layers),
    ]),
    30_000,
    "splitCheckPixels with 16 layers beside two ops",
  );
  assert.equal(otherA.width, 32);
  assert.equal(otherB.width, 3);
  for (const result of [split, split2]) {
    assert.equal(result.level, "close");
    assert.ok(result.overall < 0.5, `overall ${result.overall}`);
    assert.equal(result.shapeMismatch, null);
  }
}

console.log("image-ops checks passed");
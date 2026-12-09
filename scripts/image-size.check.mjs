import assert from "node:assert/strict";

const { imageSize } = await import("../lib/image-size.ts");

function png(width, height) {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length (13), type, width, height, bit depth, colour type, compression, filter, interlace.
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([0x08, 0x06, 0x00, 0x00, 0x00], 24);
  // The CRC is not read, so leave it as zero.
  return bytes;
}

function jpeg({ width, height, sof = 0xc0, app = false, fill = false }) {
  const parts = [[0xff, 0xd8]];
  if (app) {
    // APP0 marker, length 6, four payload bytes.
    parts.push([0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46]);
  }
  // SOF marker (fill bytes optional), length 8, precision, height, width, one component.
  parts.push([
    0xff,
    ...(fill ? [0xff, 0xff] : []),
    sof,
    0x00,
    0x08,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x01,
  ]);
  parts.push([0xff, 0xd9]);
  return Uint8Array.from(parts.flat());
}

// PNG: dimensions are big-endian in the IHDR chunk.
assert.deepEqual(imageSize(png(800, 600)), { width: 800, height: 600, type: "png" });
assert.deepEqual(imageSize(png(3840, 2160)), {
  width: 3840,
  height: 2160,
  type: "png",
});

// JPEG: SOF0 and SOF2 are both frame headers.
assert.deepEqual(imageSize(jpeg({ width: 1920, height: 1080 })), {
  width: 1920,
  height: 1080,
  type: "jpeg",
});
assert.deepEqual(
  imageSize(jpeg({ width: 640, height: 480, sof: 0xc2, app: true })),
  { width: 640, height: 480, type: "jpeg" },
);

// JPEG: fill bytes before a marker are skipped.
assert.deepEqual(imageSize(jpeg({ width: 320, height: 200, fill: true })), {
  width: 320,
  height: 200,
  type: "jpeg",
});

// Truncated data.
assert.throws(() => imageSize(png(10, 10).slice(0, 20)), /Truncated PNG data/);
assert.throws(
  () => imageSize(jpeg({ width: 10, height: 10 }).slice(0, 8)),
  /Truncated JPEG data/,
);

// Zero dimensions.
assert.throws(() => imageSize(png(0, 10)), /zero width or height/);
assert.throws(
  () => imageSize(jpeg({ width: 10, height: 0 })),
  /zero width or height/,
);

// Anything else.
assert.throws(
  () => imageSize(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9])),
  /Unknown image format/,
);

console.log("image-size checks passed");

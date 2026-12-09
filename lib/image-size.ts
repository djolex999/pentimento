const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type ImageSize = {
  width: number;
  height: number;
  type: "png" | "jpeg";
};

function readUint16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  return PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

function pngSize(bytes: Uint8Array): ImageSize {
  if (bytes.length < 24) throw new Error("Truncated PNG data");
  const chunkType = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunkType !== "IHDR") throw new Error("PNG is missing the IHDR chunk");
  const width = readUint32(bytes, 16);
  const height = readUint32(bytes, 20);
  if (width === 0 || height === 0) {
    throw new Error("PNG has zero width or height");
  }
  return { width, height, type: "png" };
}

// SOF0-SOF15 except DHT (C4), JPG (C8) and DAC (CC).
function isStartOfFrame(marker: number): boolean {
  return (
    marker >= 0xc0 &&
    marker <= 0xcf &&
    marker !== 0xc4 &&
    marker !== 0xc8 &&
    marker !== 0xcc
  );
}

function jpegSize(bytes: Uint8Array): ImageSize {
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) throw new Error("Truncated JPEG data");
    // Markers may be preceded by any number of 0xFF fill bytes.
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) throw new Error("Truncated JPEG data");

    const marker = bytes[offset];
    offset++;

    // Standalone markers carry no length field.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd8) continue;
    if (marker === 0xd9) throw new Error("JPEG has no frame header");

    if (offset + 1 >= bytes.length) throw new Error("Truncated JPEG data");
    const length = readUint16(bytes, offset);
    if (length < 2) throw new Error("Invalid JPEG segment length");
    if (offset + length > bytes.length) throw new Error("Truncated JPEG data");

    if (isStartOfFrame(marker)) {
      // Length bytes, precision, height, width and component count are 8 bytes.
      if (length < 7) throw new Error("Invalid JPEG frame header");
      const height = readUint16(bytes, offset + 3);
      const width = readUint16(bytes, offset + 5);
      if (width === 0 || height === 0) {
        throw new Error("JPEG has zero width or height");
      }
      return { width, height, type: "jpeg" };
    }

    offset += length;
  }
  throw new Error("JPEG has no frame header");
}

export function imageSize(bytes: Uint8Array): ImageSize {
  if (isPng(bytes)) return pngSize(bytes);
  if (isJpeg(bytes)) return jpegSize(bytes);
  throw new Error("Unknown image format: expected PNG or JPEG");
}

// Browser-only: decodes with createImageBitmap and redraws with a canvas.
export type ResizedImage = { mime: "image/png"; data: string };

const PNG_PREFIX = "data:image/png;base64,";

function base64ToBlob(mime: string, data: string): Blob {
  let binary: string;
  try {
    binary = atob(data);
  } catch {
    throw new Error("The image data is not valid base64.");
  }

  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
}

export async function resizeImageTo(
  image: { mime: string; data: string },
  width: number,
  height: number,
): Promise<ResizedImage> {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    throw new RangeError("width and height must be positive integers.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(base64ToBlob(image.mime, image.data));
  } catch {
    throw new Error("The image could not be decoded.");
  }

  try {
    const alreadySized = bitmap.width === width && bitmap.height === height;

    // The return type promises PNG, so only a PNG can pass through untouched.
    if (alreadySized && image.mime === "image/png") {
      return { mime: "image/png", data: image.data };
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("The image could not be resized: canvas is unavailable.");
    }

    context.drawImage(bitmap, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/png");
    if (!dataUrl.startsWith(PNG_PREFIX)) {
      throw new Error("The resized image could not be encoded as PNG.");
    }
    return { mime: "image/png", data: dataUrl.slice(PNG_PREFIX.length) };
  } finally {
    bitmap.close();
  }
}

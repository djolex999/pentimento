import { flattenLayers } from "./flatten";

export async function makeThumbnail(
  layers: { mime: string; data: string; visible: boolean }[],
  width = 128,
): Promise<Blob | null> {
  try {
    if (layers.length === 0) return null;
    if (!layers.some((layer) => layer.visible)) return null;
    if (!(width > 0)) return null;

    const flattened = await flattenLayers(layers);
    const bitmap = await createImageBitmap(flattened);

    try {
      const targetWidth = Math.min(Math.floor(width), bitmap.width);
      if (targetWidth < 1 || bitmap.height < 1) return null;
      const targetHeight = Math.max(
        1,
        Math.round(bitmap.height * (targetWidth / bitmap.width)),
      );

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const context = canvas.getContext("2d");
      if (!context) return null;

      context.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

      return await new Promise<Blob | null>((resolve) => {
        try {
          canvas.toBlob((blob) => resolve(blob), "image/png");
        } catch {
          resolve(null);
        }
      });
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

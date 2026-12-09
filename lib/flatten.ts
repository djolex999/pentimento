type FlattenLayer = { mime: string; data: string; visible: boolean };

function decodeLayer(layer: FlattenLayer): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        resolve(image);
      } else {
        reject(new Error("A layer image could not be decoded."));
      }
    };
    image.onerror = () => reject(new Error("A layer image could not be decoded."));
    image.src = `data:${layer.mime};base64,${layer.data}`;
  });
}

export async function flattenLayers(
  layers: FlattenLayer[],
): Promise<Blob> {
  const first = layers[0];
  if (!first) {
    throw new Error("There are no layers to export.");
  }
  if (!layers.some((layer) => layer.visible)) {
    throw new Error("There are no visible layers to export.");
  }

  const base = await decodeLayer(first).catch(() => {
    throw new Error("The first layer could not be decoded, so its size is unknown.");
  });

  const canvas = document.createElement("canvas");
  canvas.width = base.naturalWidth;
  canvas.height = base.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("The browser could not create a canvas for the export.");
  }

  for (let index = 0; index < layers.length; index += 1) {
    const layer = layers[index];
    if (!layer.visible) continue;
    const image = index === 0 ? base : await decodeLayer(layer);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  }

  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("The flattened image could not be encoded as PNG."));
        }
      }, "image/png");
    } catch {
      reject(new Error("The flattened image could not be encoded as PNG."));
    }
  });
}

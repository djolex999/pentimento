"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
} from "react";
import type Konva from "konva";
import {
  Circle,
  Image as KonvaImage,
  Layer as KonvaLayer,
  Line,
  Stage,
} from "react-konva";
import { LayerPanel, type LayerItem } from "@/components/LayerPanel";
import {
  requestNb3,
  type Nb3Image,
  type Nb3ImageSize,
  type Nb3Thinking,
} from "@/lib/nb3-client";
import { renderMaskPng, type MaskStroke } from "@/lib/mask";

const MAX_STAGE_WIDTH = 900;
const MAX_STAGE_HEIGHT = 560;
const MIN_BRUSH_SIZE = 4;
const MAX_BRUSH_SIZE = 120;
const DEFAULT_BRUSH_SIZE = 28;

const LAYER_COUNTS = [3, 4, 5, 6] as const;
const IMAGE_SIZES = ["1K", "2K", "4K", "8K"] as const;
const THINKING_LEVELS = ["minimal", "medium", "high"] as const;

const CHECKERBOARD_STYLE: CSSProperties = {
  backgroundColor: "#ffffff",
  backgroundImage:
    "linear-gradient(45deg, #e4e4e7 25%, transparent 25%), linear-gradient(-45deg, #e4e4e7 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e4e4e7 75%), linear-gradient(-45deg, transparent 75%, #e4e4e7 75%)",
  backgroundSize: "20px 20px",
  backgroundPosition: "0 0, 0 10px, 10px -10px, -10px 0",
};

type BusyAction = "upload" | "layers" | "transparent" | "svg" | "mask";

const PENDING_LABELS: Record<BusyAction, string> = {
  upload: "Loading image…",
  layers: "Splitting into layers…",
  transparent: "Creating a transparent image…",
  svg: "Creating an SVG…",
  mask: "Applying the mask edit…",
};

type Placement = {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
};

let layerSequence = 0;

function createLayerId(): string {
  layerSequence += 1;
  return `layer-${Date.now()}-${layerSequence}`;
}

function stripDataUrl(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

function toApiImage(layer: LayerItem): Nb3Image {
  return { mime: layer.mime, data: layer.data };
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}

function fitPlacement(
  layer: LayerItem,
  stageWidth: number,
  stageHeight: number,
): Placement {
  const scale = Math.min(stageWidth / layer.width, stageHeight / layer.height);
  const width = layer.width * scale;
  const height = layer.height * scale;
  return {
    x: (stageWidth - width) / 2,
    y: (stageHeight - height) / 2,
    width,
    height,
    scale,
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("The selected file could not be read."));
    };
    reader.onerror = () => reject(new Error("The selected file could not be read."));
    reader.readAsDataURL(file);
  });
}

function loadImageDimensions(
  src: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () =>
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("The image could not be decoded."));
    image.src = src;
  });
}

function useLayerImage(mime: string, data: string): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    const next = new window.Image();
    next.onload = () => {
      if (active) setImage(next);
    };
    next.onerror = () => {
      if (active) setImage(null);
    };
    next.src = `data:${mime};base64,${data}`;
    return () => {
      active = false;
      next.onload = null;
      next.onerror = null;
    };
  }, [mime, data]);

  return image;
}

type LayerImageProps = {
  layer: LayerItem;
  placement: Placement;
};

function LayerImage({ layer, placement }: LayerImageProps) {
  const image = useLayerImage(layer.mime, layer.data);
  if (!image) return null;
  return (
    <KonvaImage
      image={image}
      x={placement.x}
      y={placement.y}
      width={placement.width}
      height={placement.height}
      listening={false}
    />
  );
}

type UploadControlProps = {
  busy: boolean;
  uploading: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
};

function UploadControl({ busy, uploading, onChange }: UploadControlProps) {
  return (
    <label
      className={`inline-flex cursor-pointer items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-white focus-within:ring-2 focus-within:ring-zinc-900 focus-within:ring-offset-2 ${
        busy ? "cursor-not-allowed bg-zinc-400" : "bg-zinc-900 hover:bg-zinc-700"
      }`}
    >
      {uploading ? "Loading…" : "Upload image"}
      <input
        type="file"
        accept="image/png,image/jpeg"
        className="sr-only"
        onChange={onChange}
        disabled={busy}
      />
    </label>
  );
}

export function Editor() {
  const [layers, setLayers] = useState<LayerItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [layerCount, setLayerCount] = useState(4);
  const [imageSize, setImageSize] = useState<Nb3ImageSize>("2K");
  const [thinking, setThinking] = useState<Nb3Thinking>("medium");
  const [maskMode, setMaskMode] = useState(false);
  const [strokes, setStrokes] = useState<MaskStroke[]>([]);
  const [brushSize, setBrushSize] = useState(DEFAULT_BRUSH_SIZE);
  const [pending, setPending] = useState<BusyAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [svgDownload, setSvgDownload] = useState<Nb3Image | null>(null);

  const stageRef = useRef<Konva.Stage | null>(null);
  const drawingRef = useRef(false);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(MAX_STAGE_WIDTH);

  useEffect(() => {
    const element = canvasContainerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number" && width > 0) setContainerWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const busy = pending !== null;
  const selectedLayer =
    layers.find((layer) => layer.id === selectedId) ?? null;
  const visibleLayers = layers.filter((layer) => layer.visible);
  const stageBase = maskMode && selectedLayer ? selectedLayer : (layers[0] ?? null);

  let stageWidth = 0;
  let stageHeight = 0;
  if (stageBase) {
    const maxWidth = Math.max(1, Math.min(containerWidth, MAX_STAGE_WIDTH));
    const scale = Math.min(
      maxWidth / stageBase.width,
      MAX_STAGE_HEIGHT / stageBase.height,
      1,
    );
    stageWidth = Math.max(1, Math.round(stageBase.width * scale));
    stageHeight = Math.max(1, Math.round(stageBase.height * scale));
  }

  const maskPlacement =
    maskMode && selectedLayer
      ? fitPlacement(selectedLayer, stageWidth, stageHeight)
      : null;
  const renderedLayers = maskMode && selectedLayer ? [selectedLayer] : visibleLayers;

  function pointerToImage(clamp: boolean): { x: number; y: number } | null {
    if (!selectedLayer || !maskPlacement) return null;
    const pointer = stageRef.current?.getPointerPosition();
    if (!pointer) return null;

    let x = (pointer.x - maskPlacement.x) / maskPlacement.scale;
    let y = (pointer.y - maskPlacement.y) / maskPlacement.scale;

    if (clamp) {
      x = Math.max(0, Math.min(selectedLayer.width, x));
      y = Math.max(0, Math.min(selectedLayer.height, y));
    } else if (
      x < 0 ||
      y < 0 ||
      x > selectedLayer.width ||
      y > selectedLayer.height
    ) {
      return null;
    }

    return { x, y };
  }

  function handlePointerDown(event: Konva.KonvaEventObject<PointerEvent>) {
    if (!maskMode || busy || !maskPlacement) return;
    event.evt.preventDefault();
    const point = pointerToImage(false);
    if (!point) return;

    drawingRef.current = true;
    const size = Math.max(1, brushSize / maskPlacement.scale);
    setStrokes((current) => [...current, { points: [point.x, point.y], size }]);
  }

  function handlePointerMove(event: Konva.KonvaEventObject<PointerEvent>) {
    if (!drawingRef.current || busy) return;
    event.evt.preventDefault();
    const point = pointerToImage(true);
    if (!point) return;

    setStrokes((current) => {
      if (current.length === 0) return current;
      const last = current[current.length - 1];
      if (!last) return current;

      const previousX = last.points[last.points.length - 2];
      const previousY = last.points[last.points.length - 1];
      if (previousX !== undefined && previousY !== undefined) {
        const dx = point.x - previousX;
        const dy = point.y - previousY;
        if (dx * dx + dy * dy < 1) return current;
      }

      const updated: MaskStroke = {
        ...last,
        points: [...last.points, point.x, point.y],
      };
      return [...current.slice(0, -1), updated];
    });
  }

  function endStroke() {
    drawingRef.current = false;
  }

  async function addImagesAsLayers(images: Nb3Image[], baseName: string) {
    const created: LayerItem[] = [];
    const offset = layers.length;

    for (let index = 0; index < images.length; index += 1) {
      const image = images[index];
      if (!image) continue;
      const dimensions = await loadImageDimensions(
        `data:${image.mime};base64,${image.data}`,
      );
      if (dimensions.width < 1 || dimensions.height < 1) {
        throw new Error("The server returned an image with no dimensions.");
      }
      created.push({
        id: createLayerId(),
        name: `${baseName} ${offset + index + 1}`,
        mime: image.mime,
        data: image.data,
        width: dimensions.width,
        height: dimensions.height,
        visible: true,
      });
    }

    setLayers((current) => [...current, ...created]);
    const last = created[created.length - 1];
    if (last) setSelectedId(last.id);
  }

  async function handleUpload(file: File) {
    if (busy) return;
    if (file.type !== "image/png" && file.type !== "image/jpeg") {
      setError("Upload a PNG or JPEG image.");
      return;
    }

    setError(null);
    setSvgDownload(null);
    setPending("upload");

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const dimensions = await loadImageDimensions(dataUrl);
      if (dimensions.width < 1 || dimensions.height < 1) {
        throw new Error("The image has no readable dimensions.");
      }

      const layer: LayerItem = {
        id: createLayerId(),
        name: file.name || "Uploaded image",
        mime: file.type,
        data: stripDataUrl(dataUrl),
        width: dimensions.width,
        height: dimensions.height,
        visible: true,
      };
      setLayers((current) => [...current, layer]);
      setSelectedId(layer.id);
      setMaskMode(false);
      setStrokes([]);
    } catch (uploadError) {
      setError(errorMessage(uploadError));
    } finally {
      setPending(null);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void handleUpload(file);
  }

  function selectLayer(id: string) {
    if (id === selectedId) return;
    setSelectedId(id);
    setStrokes([]);
  }

  function toggleVisibility(id: string) {
    const layer = layers.find((item) => item.id === id);
    if (!layer) return;
    if (maskMode && selectedId === id && layer.visible) {
      setMaskMode(false);
      setStrokes([]);
    }
    setLayers((current) =>
      current.map((item) =>
        item.id === id ? { ...item, visible: !item.visible } : item,
      ),
    );
  }

  function moveLayer(index: number, direction: 1 | -1) {
    setLayers((current) => {
      const target = index + direction;
      if (index < 0 || index >= current.length) return current;
      if (target < 0 || target >= current.length) return current;
      const next = current.slice();
      const currentLayer = next[index];
      const targetLayer = next[target];
      if (!currentLayer || !targetLayer) return current;
      next[index] = targetLayer;
      next[target] = currentLayer;
      return next;
    });
  }

  function deleteLayer(id: string) {
    const index = layers.findIndex((layer) => layer.id === id);
    if (index < 0) return;
    const next = layers.filter((layer) => layer.id !== id);
    setLayers(next);
    if (maskMode && selectedId === id) {
      setMaskMode(false);
      setStrokes([]);
    }
    if (selectedId === id) {
      const replacement = next[Math.min(index, next.length - 1)];
      setSelectedId(replacement?.id ?? null);
    }
  }

  function openMaskTool() {
    if (busy) return;
    if (!selectedLayer) {
      setError("Select a layer to mask.");
      return;
    }
    if (!selectedLayer.visible) {
      setError("Show the selected layer before masking it.");
      return;
    }
    setError(null);
    setMaskMode(true);
    setStrokes([]);
  }

  function closeMaskTool() {
    setMaskMode(false);
    setStrokes([]);
  }

  async function handleGenerateLayers() {
    if (busy) return;
    if (!selectedLayer) {
      setError("Select a layer to split into parts.");
      return;
    }
    const text = prompt.trim();
    if (!text) {
      setError("Enter a prompt before generating.");
      return;
    }

    setError(null);
    setSvgDownload(null);
    setPending("layers");

    try {
      const images = await requestNb3({
        op: "layers",
        prompt: text,
        image: toApiImage(selectedLayer),
        layerCount,
        imageSize,
        thinking,
      });
      await addImagesAsLayers(images, "Split layer");
    } catch (generateError) {
      setError(errorMessage(generateError));
    } finally {
      setPending(null);
    }
  }

  async function handleTransparent() {
    if (busy) return;
    const text = prompt.trim();
    if (!text) {
      setError("Enter a prompt before generating.");
      return;
    }

    setError(null);
    setSvgDownload(null);
    setPending("transparent");

    try {
      const images = await requestNb3({
        op: "transparent",
        prompt: text,
        imageSize,
        thinking,
      });
      await addImagesAsLayers(images.slice(0, 1), "Transparent layer");
    } catch (generateError) {
      setError(errorMessage(generateError));
    } finally {
      setPending(null);
    }
  }

  async function handleSvg() {
    if (busy) return;
    const text = prompt.trim();
    if (!text) {
      setError("Enter a prompt before generating.");
      return;
    }

    setError(null);
    setSvgDownload(null);
    setPending("svg");

    try {
      const images = await requestNb3({
        op: "svg",
        prompt: text,
        imageSize,
        thinking,
      });

      const svgImage = images.find((image) =>
        image.mime.toLowerCase().includes("svg"),
      );
      const rasterImages = images.filter(
        (image) => !image.mime.toLowerCase().includes("svg"),
      );

      if (svgImage) setSvgDownload(svgImage);
      if (rasterImages.length > 0) {
        await addImagesAsLayers(rasterImages.slice(0, 1), "SVG layer");
      }
      if (!svgImage && rasterImages.length === 0) {
        setError("The server returned no usable image.");
      }
    } catch (generateError) {
      setError(errorMessage(generateError));
    } finally {
      setPending(null);
    }
  }

  async function handleMaskEdit() {
    if (busy) return;
    if (!selectedLayer) {
      setError("Select a layer to mask.");
      return;
    }
    if (strokes.length === 0) {
      setError("Paint at least one area to edit.");
      return;
    }
    const text = prompt.trim();
    if (!text) {
      setError("Enter a prompt before generating.");
      return;
    }

    setError(null);
    setSvgDownload(null);
    setPending("mask");

    try {
      const maskData = renderMaskPng(
        selectedLayer.width,
        selectedLayer.height,
        strokes,
      );
      if (!maskData) {
        setError("Paint at least one area to edit.");
        return;
      }

      const images = await requestNb3({
        op: "mask",
        prompt: text,
        image: toApiImage(selectedLayer),
        mask: { mime: "image/png", data: maskData },
        imageSize,
        thinking,
      });
      await addImagesAsLayers(images.slice(0, 1), "Mask edit");
      setMaskMode(false);
      setStrokes([]);
    } catch (maskError) {
      setError(errorMessage(maskError));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-zinc-100 text-zinc-900">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              NB3 Layer Editor
            </h1>
            <p className="text-sm text-zinc-500">
              Split, isolate, and edit images as registered layers.
            </p>
          </div>
          <UploadControl
            busy={busy}
            uploading={pending === "upload"}
            onChange={handleFileChange}
          />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-start">
        <section className="min-w-0 flex-1 space-y-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Canvas</h2>
                <p className="text-xs text-zinc-500">
                  {maskMode && selectedLayer
                    ? `Masking ${selectedLayer.name}`
                    : `${visibleLayers.length} of ${layers.length} layers visible`}
                </p>
              </div>
              {maskMode ? (
                <span className="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700">
                  Mask mode
                </span>
              ) : null}
            </div>

            <div
              ref={canvasContainerRef}
              className="flex w-full justify-center overflow-auto"
            >
              {layers.length === 0 ? (
                <div className="flex min-h-[360px] w-full flex-col items-center justify-center rounded-lg border-2 border-dashed border-zinc-300 bg-zinc-50 px-6 py-16 text-center">
                  <p className="text-base font-semibold text-zinc-800">
                    Start with an image
                  </p>
                  <p className="mt-1 max-w-sm text-sm text-zinc-500">
                    Upload a PNG or JPEG. It becomes the first layer, then you
                    can split it, create transparent art, or paint a mask.
                  </p>
                  <div className="mt-4">
                    <UploadControl
                      busy={busy}
                      uploading={pending === "upload"}
                      onChange={handleFileChange}
                    />
                  </div>
                  {pending === "upload" ? (
                    <p
                      role="status"
                      className="mt-3 text-sm font-medium text-zinc-600"
                    >
                      {PENDING_LABELS.upload}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div
                  className="relative rounded-lg ring-1 ring-zinc-200 shadow-inner"
                  style={CHECKERBOARD_STYLE}
                >
                  <Stage
                    ref={stageRef}
                    width={stageWidth}
                    height={stageHeight}
                    style={{
                      touchAction: "none",
                      cursor: maskMode ? "crosshair" : "default",
                    }}
                    onPointerDown={maskMode ? handlePointerDown : undefined}
                    onPointerMove={maskMode ? handlePointerMove : undefined}
                    onPointerUp={endStroke}
                    onPointerLeave={endStroke}
                    onPointerCancel={endStroke}
                  >
                    <KonvaLayer listening={false}>
                      {renderedLayers.map((layer) => (
                        <LayerImage
                          key={layer.id}
                          layer={layer}
                          placement={fitPlacement(
                            layer,
                            stageWidth,
                            stageHeight,
                          )}
                        />
                      ))}
                    </KonvaLayer>

                    {maskMode && maskPlacement ? (
                      <KonvaLayer listening={false}>
                        {strokes.map((stroke, strokeIndex) => {
                          const points = stroke.points.map((value, index) =>
                            index % 2 === 0
                              ? maskPlacement.x + value * maskPlacement.scale
                              : maskPlacement.y + value * maskPlacement.scale,
                          );
                          const strokeWidth = Math.max(
                            1,
                            stroke.size * maskPlacement.scale,
                          );

                          if (points.length <= 2) {
                            return (
                              <Circle
                                key={strokeIndex}
                                x={points[0]}
                                y={points[1]}
                                radius={strokeWidth / 2}
                                fill="rgba(244, 63, 94, 0.6)"
                                listening={false}
                              />
                            );
                          }

                          return (
                            <Line
                              key={strokeIndex}
                              points={points}
                              stroke="rgba(244, 63, 94, 0.6)"
                              strokeWidth={strokeWidth}
                              lineCap="round"
                              lineJoin="round"
                              listening={false}
                            />
                          );
                        })}
                      </KonvaLayer>
                    ) : null}
                  </Stage>

                  {pending ? (
                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-lg bg-white/75 backdrop-blur-sm">
                      <span
                        aria-hidden="true"
                        className="h-7 w-7 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-900"
                      />
                      <span
                        role="status"
                        className="text-sm font-medium text-zinc-700"
                      >
                        {PENDING_LABELS[pending]}
                      </span>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <label
                  htmlFor="nb3-prompt"
                  className="text-sm font-semibold"
                >
                  Prompt
                </label>
                <p className="text-xs text-zinc-500">
                  Describe the change. Mask edits only affect painted areas.
                </p>
              </div>
              {pending ? (
                <span
                  role="status"
                  className="flex items-center gap-2 rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-600"
                >
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700"
                  />
                  {PENDING_LABELS[pending]}
                </span>
              ) : null}
            </div>

            <textarea
              id="nb3-prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={3}
              placeholder="e.g. Remove the lamp and rebuild the wall behind it."
              className="w-full resize-y rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none placeholder:text-zinc-400 focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900"
            />

            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
              >
                {error}
              </p>
            ) : null}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <label className="text-xs font-medium text-zinc-600">
                Image size
                <select
                  value={imageSize}
                  onChange={(event) =>
                    setImageSize(event.target.value as Nb3ImageSize)
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900"
                >
                  {IMAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-medium text-zinc-600">
                Thinking
                <select
                  value={thinking}
                  onChange={(event) =>
                    setThinking(event.target.value as Nb3Thinking)
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900"
                >
                  {THINKING_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-medium text-zinc-600">
                Split parts
                <select
                  value={layerCount}
                  onChange={(event) =>
                    setLayerCount(Number(event.target.value))
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900"
                >
                  {LAYER_COUNTS.map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || maskMode}
                onClick={() => void handleGenerateLayers()}
                className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-semibold text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Split into layers
              </button>
              <button
                type="button"
                disabled={busy || maskMode}
                onClick={() => void handleTransparent()}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Make transparent
              </button>
              <button
                type="button"
                disabled={busy || maskMode}
                onClick={() => void handleSvg()}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Create SVG
              </button>
              <button
                type="button"
                disabled={busy || (!maskMode && !selectedLayer)}
                onClick={maskMode ? closeMaskTool : openMaskTool}
                className={
                  maskMode
                    ? "rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                    : "rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                }
              >
                {maskMode ? "Exit mask" : "Mask edit"}
              </button>
            </div>

            {maskMode && selectedLayer ? (
              <div className="space-y-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="brush-size"
                    className="text-xs font-semibold text-rose-900"
                  >
                    Brush size
                  </label>
                  <span className="text-xs font-medium text-rose-800">
                    {brushSize}px
                  </span>
                </div>
                <input
                  id="brush-size"
                  type="range"
                  min={MIN_BRUSH_SIZE}
                  max={MAX_BRUSH_SIZE}
                  step={1}
                  value={brushSize}
                  disabled={busy}
                  onChange={(event) => setBrushSize(Number(event.target.value))}
                  className="w-full accent-rose-600"
                />
                <p className="text-xs text-rose-800">
                  Paint on the canvas to choose the area to change in{" "}
                  {selectedLayer.name}.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || strokes.length === 0}
                    onClick={() => void handleMaskEdit()}
                    className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Apply mask edit
                  </button>
                  <button
                    type="button"
                    disabled={busy || strokes.length === 0}
                    onClick={() => setStrokes([])}
                    className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Clear mask
                  </button>
                </div>
              </div>
            ) : null}

            {svgDownload ? (
              <a
                href={`data:${svgDownload.mime};base64,${svgDownload.data}`}
                download="nb3-result.svg"
                className="inline-flex items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Download SVG
              </a>
            ) : null}
          </div>
        </section>

        <div className="w-full lg:w-80 lg:shrink-0">
          <LayerPanel
            layers={layers}
            selectedId={selectedId}
            disabled={busy}
            onSelect={selectLayer}
            onToggleVisibility={toggleVisibility}
            onMoveUp={(index) => moveLayer(index, 1)}
            onMoveDown={(index) => moveLayer(index, -1)}
            onDelete={deleteLayer}
          />
        </div>
      </main>
    </div>
  );
}

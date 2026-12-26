"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type DragEvent,
} from "react";
import Image from "next/image";
import type Konva from "konva";
import {
  Circle,
  Image as KonvaImage,
  Layer as KonvaLayer,
  Line,
  Stage,
} from "react-konva";
import { AnalysisPanel } from "@/components/AnalysisPanel";
import { BusyOverlay } from "@/components/BusyOverlay";
import { ExportMenu } from "@/components/ExportMenu";
import {
  AlertIcon,
  CloseIcon,
  DownloadIcon,
  PanelIcon,
  UploadIcon,
} from "@/components/icons";
import { checkerboardStyle } from "@/components/checkerboard";
import { LayerPanel, type LayerItem } from "@/components/LayerPanel";
import { MapsPanel } from "@/components/MapsPanel";
import { PresetMenu } from "@/components/PresetMenu";
import { ProjectsMenu } from "@/components/ProjectsMenu";
import {
  ReferencePanel,
  type ReferenceImage,
} from "@/components/ReferencePanel";
import { Segmented } from "@/components/Segmented";
import type { Analysis } from "@/lib/analyze";
import { nearestAspectRatio } from "@/lib/aspect";
import { estimateCostUsd, formatUsd } from "@/lib/cost";
import { requestAnalysis } from "@/lib/analyze-client";
import type { ProjectSettings } from "@/lib/project-model";
import { resizeImageTo } from "@/lib/resize-image";
import { checkSplit, type SplitCheck } from "@/lib/split-check";
import { useProjects } from "@/lib/use-projects";
import { ToolRail } from "@/components/ToolRail";
import {
  MAX_UPSCALE_LAYERS,
  UpscalePanel,
  type UpscaleScope,
  type UpscaleSize,
} from "@/components/UpscalePanel";
import {
  requestNb3,
  type Nb3Image,
  type Nb3Request,
  type Nb3Usage,
  type Nb3ImageSize,
  type Nb3Thinking,
} from "@/lib/nb3-client";
import { renderMaskPng, type MaskStroke } from "@/lib/mask";

const STAGE_PADDING = 40;
const MIN_BRUSH_SIZE = 4;
const MAX_BRUSH_SIZE = 120;
const DEFAULT_BRUSH_SIZE = 28;

const LAYER_COUNT_OPTIONS = [3, 4, 5, 6].map((count) => ({
  value: count,
  label: String(count),
}));
const IMAGE_SIZE_OPTIONS: { value: Nb3ImageSize; label: string }[] = [
  { value: "1K", label: "1K" },
  { value: "2K", label: "2K" },
  { value: "4K", label: "4K" },
];
const THINKING_OPTIONS: { value: Nb3Thinking; label: string }[] = [
  { value: "minimal", label: "Minimal" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

const CHECKERBOARD_STYLE: CSSProperties = checkerboardStyle(16);

// Konva cannot read CSS variables; keep in sync with "mask-paint" in DESIGN.md.
const MASK_COLOR = "rgba(244, 63, 94, 0.6)";

type BusyAction =
  | "upload"
  | "layers"
  | "transparent"
  | "svg"
  | "mask"
  | "edit"
  | "cutout"
  | "depth"
  | "normals"
  | "upscale";

const PENDING_LABELS: Record<BusyAction, string> = {
  upload: "Loading image…",
  layers: "Splitting into layers…",
  transparent: "Creating a transparent image…",
  svg: "Creating an SVG…",
  mask: "Applying the mask edit…",
  edit: "Editing the layer…",
  cutout: "Cutting out the objects…",
  depth: "Building the depth map…",
  normals: "Building the normals map…",
  upscale: "Upscaling… 4K can take a few minutes.",
};

// A deleted layer, kept in memory so the deletion can be undone.
type DeletedLayer = { layer: LayerItem; index: number };
// shortcut: 20 undo steps, layer deletes only; build a real history if other actions need undo
const MAX_UNDO = 20;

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

async function measureStretch(
  layer: LayerItem,
  image: Nb3Image,
): Promise<number | null> {
  try {
    const returned = await loadImageDimensions(
      `data:${image.mime};base64,${image.data}`,
    );
    if (returned.width < 1 || returned.height < 1) return null;
    const layerRatio = layer.width / layer.height;
    const returnedRatio = returned.width / returned.height;
    return (
      Math.max(layerRatio, returnedRatio) /
        Math.min(layerRatio, returnedRatio) -
      1
    );
  } catch {
    return null;
  }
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
  variant: "bar" | "primary";
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
};

function UploadControl({ busy, uploading, variant, onChange }: UploadControlProps) {
  const look =
    variant === "primary"
      ? "bg-accent px-4 py-2 text-accent-ink hover:brightness-110"
      : "border border-line-strong bg-raised px-3 py-1.5 text-ink hover:bg-hover";
  return (
    <label
      className={`inline-flex items-center justify-center gap-2 rounded-lg text-ui font-semibold transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${look} ${
        busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"
      }`}
    >
      <UploadIcon className="h-4 w-4" />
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
  const [deleted, setDeleted] = useState<DeletedLayer[]>([]);
  const [prompt, setPrompt] = useState("");
  const [layerCount, setLayerCount] = useState(4);
  const [imageSize, setImageSize] = useState<Nb3ImageSize>("2K");
  const [upscaleSize, setUpscaleSize] = useState<UpscaleSize>("2K");
  const [upscaleScope, setUpscaleScope] =
    useState<UpscaleScope>("selected");
  const [thinking, setThinking] = useState<Nb3Thinking>("medium");
  const [maskMode, setMaskMode] = useState(false);
  const [strokes, setStrokes] = useState<MaskStroke[]>([]);
  const [brushSize, setBrushSize] = useState(DEFAULT_BRUSH_SIZE);
  const [pending, setPending] = useState<BusyAction | null>(null);
  const [lastUsage, setLastUsage] = useState<Nb3Usage | null>(null);
  const [lastCostUsd, setLastCostUsd] = useState<number | null>(null);
  const [sessionCostUsd, setSessionCostUsd] = useState(0);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [splitCheck, setSplitCheck] = useState<SplitCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [svgDownload, setSvgDownload] = useState<Nb3Image | null>(null);
  const [references, setReferences] = useState<ReferenceImage[]>([]);
  const [editNote, setEditNote] = useState<string | null>(null);
  const [cutoutNote, setCutoutNote] = useState<string | null>(null);
  const [mapNote, setMapNote] = useState<string | null>(null);
  const [upscaleNote, setUpscaleNote] = useState<string | null>(null);

  const stageRef = useRef<Konva.Stage | null>(null);
  const drawingRef = useRef(false);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 900, height: 560 });
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const element = canvasContainerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const busy = pending !== null;

  const resetTransientState = useCallback(() => {
    setDeleted([]);
    setAnalysis(null);
    setAnalysisError(null);
    setSplitCheck(null);
    setSvgDownload(null);
    setReferences([]);
    setEditNote(null);
    setCutoutNote(null);
    setMapNote(null);
    setUpscaleNote(null);
    setStrokes([]);
    setMaskMode(false);
    setError(null);
    setLastUsage(null);
    setLastCostUsd(null);
  }, []);

  const handleProjectOpen = useCallback(
    (project: { layers: LayerItem[]; settings: ProjectSettings }) => {
      const nextSelectedId =
        project.settings.selectedId &&
        project.layers.some((layer) => layer.id === project.settings.selectedId)
          ? project.settings.selectedId
          : (project.layers[0]?.id ?? null);

      setLayers(project.layers);
      setPrompt(project.settings.prompt);
      setImageSize(project.settings.imageSize);
      setThinking(project.settings.thinking);
      setLayerCount(project.settings.splitParts);
      setSelectedId(nextSelectedId);
      resetTransientState();
    },
    [resetTransientState],
  );

  const handleProjectReset = useCallback(() => {
    setLayers([]);
    setSelectedId(null);
    setPrompt("");
    setLayerCount(4);
    setImageSize("2K");
    setThinking("medium");
    resetTransientState();
  }, [resetTransientState]);

  const projectSettings = useMemo<ProjectSettings>(
    () => ({
      prompt,
      imageSize,
      thinking,
      splitParts: layerCount,
      selectedId,
    }),
    [prompt, imageSize, thinking, layerCount, selectedId],
  );

  const {
    projects,
    currentId,
    currentName,
    status: projectStatus,
    saveError,
    actionError,
    notice,
    storageAvailable,
    open: openProject,
    createNew: createNewProject,
    rename: renameProject,
    duplicate: duplicateProject,
    remove: removeProject,
    dismissActionError,
    dismissNotice,
  } = useProjects({
    layers,
    settings: projectSettings,
    busy,
    onOpen: handleProjectOpen,
    onReset: handleProjectReset,
  });

  const selectedLayer =
    layers.find((layer) => layer.id === selectedId) ?? null;
  const visibleLayers = layers.filter((layer) => layer.visible);
  const stageBase = maskMode && selectedLayer ? selectedLayer : (layers[0] ?? null);

  let stageWidth = 0;
  let stageHeight = 0;
  if (stageBase) {
    const maxWidth = Math.max(1, containerSize.width - STAGE_PADDING * 2);
    const maxHeight = Math.max(1, containerSize.height - STAGE_PADDING * 2);
    const scale = Math.min(
      maxWidth / stageBase.width,
      maxHeight / stageBase.height,
      1,
    );
    stageWidth = Math.max(1, Math.round(stageBase.width * scale));
    stageHeight = Math.max(1, Math.round(stageBase.height * scale));
  }

  const maskPlacement =
    maskMode && selectedLayer
      ? fitPlacement(selectedLayer, stageWidth, stageHeight)
      : null;
  const zoomPercent = stageBase
    ? Math.round((stageWidth / stageBase.width) * 100)
    : null;
  const statusLayer = selectedLayer ?? layers[0] ?? null;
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

  async function requestWithUsage(body: Nb3Request): Promise<Nb3Image[]> {
    const response = await requestNb3(body);
    setLastUsage(response.usage);
    const cost =
      response.costUsd ??
      (response.usage ? estimateCostUsd(response.usage) : null);
    setLastCostUsd(cost);
    if (cost !== null) {
      setSessionCostUsd((total) => total + cost);
    }
    if (response.warning) setError(response.warning);
    return response.images;
  }

  async function handleAnalyze() {
    const target = selectedLayer ?? layers[0];
    if (!target || analyzing) return;
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const response = await requestAnalysis(
        toApiImage(target),
        prompt.trim() || undefined,
      );
      setAnalysis(response.analysis);
      const { costUsd } = response;
      if (costUsd !== null) setSessionCostUsd((total) => total + costUsd);
    } catch (analyzeError) {
      setAnalysisError(errorMessage(analyzeError));
    } finally {
      setAnalyzing(false);
    }
  }

  async function addImagesAsLayers(
    images: Nb3Image[],
    baseName: string,
    names?: string[],
    keepSelection = false,
    hideIds?: string[],
  ) {
    const created: LayerItem[] = [];
    const offset = layers.length;
    const layerNames = names ?? [];
    const useNames = layerNames.length === images.length;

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
        name: useNames
          ? (layerNames[index] ?? `${baseName} ${offset + index + 1}`)
          : `${baseName} ${offset + index + 1}`,
        mime: image.mime,
        data: image.data,
        width: dimensions.width,
        height: dimensions.height,
        visible: true,
      });
    }

    const hide = hideIds && hideIds.length > 0 ? new Set(hideIds) : null;
    setLayers((current) => [
      ...(hide
        ? current.map((layer) =>
            hide.has(layer.id) ? { ...layer, visible: false } : layer,
          )
        : current),
      ...created,
    ]);
    if (!keepSelection) {
      const last = created[created.length - 1];
      if (last) setSelectedId(last.id);
    }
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
    const removed = layers[index];
    const next = layers.filter((layer) => layer.id !== id);
    setLayers(next);
    if (removed) {
      setDeleted((current) => [
        ...current.slice(1 - MAX_UNDO),
        { layer: removed, index },
      ]);
    }
    if (maskMode && selectedId === id) {
      setMaskMode(false);
      setStrokes([]);
    }
    if (selectedId === id) {
      const replacement = next[Math.min(index, next.length - 1)];
      setSelectedId(replacement?.id ?? null);
    }
  }

  function undoDelete() {
    const last = deleted[deleted.length - 1];
    if (busy || !last) return;
    setDeleted((current) => current.slice(0, -1));
    setLayers((current) => [
      ...current.slice(0, last.index),
      last.layer,
      ...current.slice(last.index),
    ]);
    selectLayer(last.layer.id);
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

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
    ) {
      return;
    }
    if (busy) return;
    const key = event.key.toLowerCase();
    if (
      key === "z" &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey
    ) {
      if (deleted.length === 0) return;
      event.preventDefault();
      undoDelete();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (key === "v" && maskMode) closeMaskTool();
    if (key === "b" && !maskMode && selectedLayer) openMaskTool();
  });

  // On the window: after a click on Delete the focused button is gone, so a
  // handler on the editor element would never see the shortcut.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // On the whole editor: a file dropped outside a handler makes the browser
  // open it in place of the app. Dragged text keeps its normal behaviour.
  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (!busy) setDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void handleUpload(file);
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
    setSplitCheck(null);
    setPending("layers");

    try {
      const images = await requestWithUsage({
        op: "layers",
        prompt: text,
        image: toApiImage(selectedLayer),
        layerCount,
        imageSize,
        thinking,
      });
      await addImagesAsLayers(images, "Split layer");
      // The check is advisory: if it cannot run, the split still stands.
      setSplitCheck(
        await checkSplit(
          {
            mime: selectedLayer.mime,
            data: selectedLayer.data,
            width: selectedLayer.width,
            height: selectedLayer.height,
          },
          images,
        ).catch(() => null),
      );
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
      const images = await requestWithUsage({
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
      const images = await requestWithUsage({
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

      const images = await requestWithUsage({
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

  async function handleEdit() {
    if (busy) return;
    if (!selectedLayer) {
      setError("Select a layer to edit.");
      return;
    }
    const text = prompt.trim();
    if (!text) {
      setError("Enter a prompt before generating.");
      return;
    }

    let referencedImage = 0;
    for (const match of text.matchAll(/\bimages?\s+([2-9])\b/gi)) {
      referencedImage = Math.max(referencedImage, Number(match[1]));
    }
    if (referencedImage > 0 && referencedImage - 1 > references.length) {
      setError(
        `The prompt refers to Image ${referencedImage} but only ${references.length} reference image${
          references.length === 1 ? " is" : "s are"
        } added.`,
      );
      return;
    }

    setError(null);
    setSvgDownload(null);
    setEditNote(null);
    setPending("edit");

    try {
      const { ratio } = nearestAspectRatio(
        selectedLayer.width,
        selectedLayer.height,
      );
      const images = await requestWithUsage({
        op: "edit",
        prompt: text,
        image: toApiImage(selectedLayer),
        references: references.map(({ mime, data }) => ({ mime, data })),
        aspectRatio: ratio,
        imageSize,
        thinking,
      });

      const first = images[0];
      if (!first) {
        setError("The server returned no usable image.");
        return;
      }

      let stretch: number | null = null;
      try {
        const returned = await loadImageDimensions(
          `data:${first.mime};base64,${first.data}`,
        );
        if (returned.width > 0 && returned.height > 0) {
          const layerRatio = selectedLayer.width / selectedLayer.height;
          const returnedRatio = returned.width / returned.height;
          stretch =
            Math.max(layerRatio, returnedRatio) /
              Math.min(layerRatio, returnedRatio) -
            1;
        }
      } catch {
        stretch = null;
      }

      let result: Nb3Image = first;
      let resizeFailed = false;
      try {
        result = await resizeImageTo(
          first,
          selectedLayer.width,
          selectedLayer.height,
        );
      } catch {
        resizeFailed = true;
      }
      await addImagesAsLayers([result], "Edit");

      // The check is advisory: if it cannot run, the edit still stands.
      const check = await checkSplit(
        {
          mime: selectedLayer.mime,
          data: selectedLayer.data,
          width: selectedLayer.width,
          height: selectedLayer.height,
        },
        [result],
      ).catch(() => null);

      const notes: string[] = [];
      if (resizeFailed) {
        notes.push(
          "The result could not be resized to fit the layer, so it was added at its original size.",
        );
      }
      if (!resizeFailed && stretch !== null && stretch > 0.02) {
        notes.push(
          `The result was resized to fit the layer and stretched by ${(
            stretch * 100
          ).toFixed(1)}%.`,
        );
      }
      if (check && check.regions.length > 0) {
        const count = check.regions.length;
        notes.push(
          `${count} ${
            count === 1 ? "area differs" : "areas differ"
          } from the original. An edit is expected to change some; compare the two layers.`,
        );
      }
      setEditNote(notes.length > 0 ? notes.join(" ") : null);
    } catch (editError) {
      setError(errorMessage(editError));
    } finally {
      setPending(null);
    }
  }

  async function handleCutout() {
    if (busy) return;
    if (!selectedLayer) {
      setError("Select a layer to cut out.");
      return;
    }
    const text = prompt.trim();
    if (!text) {
      setError(
        "Name the objects to extract in the prompt box, separated by commas.",
      );
      return;
    }

    // shortcut: same split as parseCutoutObjects in lib/nb3.ts, which is server-only; keep in sync
    const objects = text
      .split(/[\n,]/)
      .map((object) => object.trim())
      .filter((object) => object.length > 0);
    if (objects.length === 0) {
      setError(
        "Name the objects to extract in the prompt box, separated by commas.",
      );
      return;
    }
    if (objects.length > 6) {
      setError("Cut out supports at most 6 objects at a time.");
      return;
    }

    setError(null);
    setSvgDownload(null);
    setCutoutNote(null);
    setPending("cutout");

    try {
      const { ratio } = nearestAspectRatio(
        selectedLayer.width,
        selectedLayer.height,
      );
      const images = await requestWithUsage({
        op: "cutout",
        prompt: text,
        image: toApiImage(selectedLayer),
        aspectRatio: ratio,
        imageSize,
        thinking,
      });

      if (images.length === 0) {
        setError("The server returned no usable image.");
        return;
      }

      const resized: Nb3Image[] = [];
      let resizeFailures = 0;
      let firstResizeFailed = false;
      for (let index = 0; index < images.length; index += 1) {
        const image = images[index];
        if (!image) continue;
        try {
          resized.push(
            await resizeImageTo(
              image,
              selectedLayer.width,
              selectedLayer.height,
            ),
          );
        } catch {
          resized.push(image);
          resizeFailures += 1;
          if (index === 0) firstResizeFailed = true;
        }
      }

      await addImagesAsLayers(resized, "Cutout", objects);

      const first = images[0];
      const stretch =
        first && !firstResizeFailed
          ? await measureStretch(selectedLayer, first)
          : null;

      const notes: string[] = [];
      if (images.length !== objects.length) {
        notes.push(
          `Asked for ${objects.length} cutouts, got ${images.length}. Check the layers.`,
        );
      }
      if (resizeFailures > 0) {
        notes.push(
          `${resizeFailures} result(s) could not be resized and were added at their original size.`,
        );
      }
      if (stretch !== null && stretch > 0.02) {
        notes.push(
          `The results were resized to fit the layer and stretched by ${(
            stretch * 100
          ).toFixed(1)}%, so they may not line up exactly.`,
        );
      }
      setCutoutNote(notes.length > 0 ? notes.join(" ") : null);
    } catch (cutoutError) {
      setError(errorMessage(cutoutError));
    } finally {
      setPending(null);
    }
  }

  async function handleMap(kind: "depth" | "normals") {
    if (busy) return;
    if (!selectedLayer) {
      setError("Select a layer to build a map from.");
      return;
    }

    setError(null);
    setSvgDownload(null);
    setMapNote(null);
    setPending(kind);

    const name = kind === "depth" ? "Depth map" : "Normals map";

    try {
      const { ratio } = nearestAspectRatio(
        selectedLayer.width,
        selectedLayer.height,
      );
      const images = await requestWithUsage({
        op: kind,
        prompt: "",
        image: toApiImage(selectedLayer),
        aspectRatio: ratio,
        imageSize,
        thinking: "high",
      });

      const first = images[0];
      if (!first) {
        setError("The server returned no usable image.");
        return;
      }

      let result: Nb3Image = first;
      let resizeFailed = false;
      try {
        result = await resizeImageTo(
          first,
          selectedLayer.width,
          selectedLayer.height,
        );
      } catch {
        resizeFailed = true;
        // Keep the original: a paid result is never discarded.
      }

      const stretch = resizeFailed
        ? null
        : await measureStretch(selectedLayer, first);
      await addImagesAsLayers([result], name, [name], true);
      setMapNote(
        stretch !== null && stretch > 0.02
          ? `The results were resized to fit the layer and stretched by ${(
              stretch * 100
            ).toFixed(1)}%, so they may not line up exactly.`
          : null,
      );
    } catch (mapError) {
      setError(errorMessage(mapError));
    } finally {
      setPending(null);
    }
  }

  async function handleUpscale() {
    if (busy) return;
    if (!selectedLayer) {
      setError("Select a layer to upscale.");
      return;
    }

    const targets =
      upscaleScope === "selected" ? [selectedLayer] : visibleLayers;
    if (targets.length === 0) {
      setError("Show at least one layer to upscale.");
      return;
    }
    if (targets.length > MAX_UPSCALE_LAYERS) {
      setError(
        `Upscale supports up to ${MAX_UPSCALE_LAYERS} layers at a time.`,
      );
      return;
    }

    setError(null);
    setSvgDownload(null);
    setUpscaleNote(null);
    setPending("upscale");

    try {
      const images = await requestWithUsage({
        op: "upscale",
        images: targets.map(toApiImage),
        imageSize: upscaleSize,
      });

      if (images.length === 0) {
        setError("The server returned no usable image.");
        return;
      }

      const sameCount = images.length === targets.length;
      const names = sameCount
        ? targets.map((layer) => `${layer.name} ${upscaleSize}`)
        : images.map((_, index) => `Upscaled ${index + 1}`);

      await addImagesAsLayers(
        images,
        "Upscaled",
        names,
        false,
        sameCount ? targets.map((layer) => layer.id) : undefined,
      );

      if (!sameCount) {
        setUpscaleNote(
          `Asked for ${targets.length} upscaled layers, got ${images.length}. Check the layers.`,
        );
      }
    } catch (upscaleError) {
      setError(errorMessage(upscaleError));
    } finally {
      setPending(null);
    }
  }

  const lastDeleted = deleted[deleted.length - 1] ?? null;
  const statusText = pending ? PENDING_LABELS[pending] : "Ready";
  const saveWarning = !storageAvailable
    ? "Browser storage is not available, projects will not be saved."
    : projectStatus === "failed"
      ? `Changes are not being saved: ${
          saveError ?? "The browser storage operation failed."
        }`
      : null;
  const sectionTitle = "text-xs font-semibold text-ink";
  const secondaryButton =
    "inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-ui font-semibold text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-raised";

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex h-dvh flex-col bg-app text-ink"
    >
      <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
        <div className="flex items-center gap-2.5">
          <Image
            src="/brand/pentimento-logo-64.png"
            alt=""
            width={26}
            height={26}
            unoptimized
            className="h-[26px] w-[26px]"
          />
          <h1 className="text-ui font-semibold tracking-tight">
            Pentimento
          </h1>
        </div>

        <div
          className="mx-1 hidden h-4 w-px bg-line md:block"
          aria-hidden="true"
        />
        <p className="hidden min-w-0 truncate text-xs text-faint md:block">
          {statusLayer ? statusLayer.name : "No image"}
        </p>

        <div className="ml-auto flex items-center gap-2">
          <UploadControl
            busy={busy}
            uploading={pending === "upload"}
            variant="bar"
            onChange={handleFileChange}
          />
          {svgDownload ? (
            <a
              href={`data:${svgDownload.mime};base64,${svgDownload.data}`}
              download="nb3-result.svg"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-ui font-semibold text-accent-ink transition hover:brightness-110"
            >
              <DownloadIcon className="h-4 w-4" />
              Download SVG
            </a>
          ) : (
            <button
              type="button"
              disabled
              title="Create an SVG to enable download"
              className={secondaryButton}
            >
              <DownloadIcon className="h-4 w-4" />
              Download SVG
            </button>
          )}
          <ProjectsMenu
            projects={projects}
            currentId={currentId}
            currentName={currentName}
            status={projectStatus}
            storageAvailable={storageAvailable}
            notice={notice}
            actionError={actionError}
            busy={busy}
            onOpen={(id) => void openProject(id)}
            onCreateNew={() => void createNewProject()}
            onRename={(id, name) => void renameProject(id, name)}
            onDuplicate={(id) => void duplicateProject(id)}
            onRemove={(id) => void removeProject(id)}
            onDismissNotice={dismissNotice}
            onDismissActionError={dismissActionError}
          />
          <ExportMenu layers={layers} onError={setError} />
          <button
            type="button"
            onClick={() => setInspectorOpen((open) => !open)}
            aria-expanded={inspectorOpen}
            aria-controls="inspector"
            aria-label="Toggle inspector"
            title="Toggle inspector"
            className="grid h-8 w-8 place-items-center rounded-lg border border-line-strong bg-raised text-dim hover:bg-hover hover:text-ink lg:hidden"
          >
            <PanelIcon className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <ToolRail
          maskMode={maskMode}
          busy={busy}
          pendingAction={pending}
          hasSelection={selectedLayer !== null}
          hasStrokes={strokes.length > 0}
          onSelectTool={() => {
            if (maskMode) closeMaskTool();
          }}
          onBrushTool={() => {
            if (!maskMode) openMaskTool();
          }}
          onSplit={() => {
            setInspectorOpen(false);
            void handleGenerateLayers();
          }}
          onTransparent={() => {
            setInspectorOpen(false);
            void handleTransparent();
          }}
          onSvg={() => {
            setInspectorOpen(false);
            void handleSvg();
          }}
          onEdit={() => {
            setInspectorOpen(false);
            void handleEdit();
          }}
          onCutout={() => {
            setInspectorOpen(false);
            void handleCutout();
          }}
          onMaskEdit={() => {
            setInspectorOpen(false);
            void handleMaskEdit();
          }}
        />

        <main className="relative min-h-0 min-w-0 flex-1 bg-canvas">
          <div
            ref={canvasContainerRef}
            className="absolute inset-0 flex items-center justify-center overflow-hidden"
          >
            {layers.length === 0 ? (
              <div
                className={`mx-6 flex w-full max-w-md flex-col items-center rounded-2xl border border-dashed px-8 py-14 text-center transition-colors ${
                  dragging
                    ? "border-accent bg-accent/5"
                    : "border-line-strong bg-panel/60"
                }`}
              >
                <Image
                  src="/brand/pentimento-logo-512.png"
                  alt="Pentimento"
                  width={72}
                  height={72}
                  unoptimized
                  className="h-[72px] w-[72px]"
                />
                <h2 className="mt-4 text-base font-semibold">
                  Drop an image to start
                </h2>
                <p className="mt-1.5 max-w-xs text-ui leading-relaxed text-dim">
                  PNG or JPEG. It becomes your first layer. From there you can
                  split it into parts, make it transparent, create an SVG, or
                  paint a mask to edit one area.
                </p>
                <div className="mt-5">
                  <UploadControl
                    busy={busy}
                    uploading={pending === "upload"}
                    variant="primary"
                    onChange={handleFileChange}
                  />
                </div>
                {pending === "upload" ? (
                  <p role="status" className="mt-3 text-xs text-dim">
                    {PENDING_LABELS.upload}
                  </p>
                ) : null}
              </div>
            ) : (
              <div
                className="relative shadow-[0_0_0_1px_var(--color-line-strong),0_12px_40px_rgba(0,0,0,0.5)]"
                style={CHECKERBOARD_STYLE}
              >
                <Stage
                  ref={stageRef}
                  width={stageWidth}
                  height={stageHeight}
                  style={{
                    display: "block",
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
                        placement={fitPlacement(layer, stageWidth, stageHeight)}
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
                              fill={MASK_COLOR}
                              listening={false}
                            />
                          );
                        }

                        return (
                          <Line
                            key={strokeIndex}
                            points={points}
                            stroke={MASK_COLOR}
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
                  <BusyOverlay
                    key={pending}
                    label={PENDING_LABELS[pending]}
                    slow={pending !== "upload"}
                  />
                ) : null}
              </div>
            )}
          </div>

          {dragging && layers.length > 0 ? (
            <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-2xl border border-dashed border-accent bg-app/70">
              <p className="text-ui font-semibold text-ink">
                Drop to add as a new layer
              </p>
            </div>
          ) : null}

          {maskMode && selectedLayer ? (
            <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-panel/90 px-2.5 py-1 text-xs font-medium text-danger ring-1 ring-line-strong">
              Mask mode · {selectedLayer.name}
            </div>
          ) : null}

          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-2">
            {lastDeleted ? (
              <div
                role="status"
                className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-xl border border-line-strong bg-panel px-3.5 py-2 shadow-2xl"
              >
                <p className="min-w-0 truncate text-ui text-ink">
                  Deleted {lastDeleted.layer.name}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={undoDelete}
                  title="Undo delete (Cmd or Ctrl + Z)"
                  className="shrink-0 rounded-md px-2 py-1 text-ui font-semibold text-accent hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Undo
                </button>
                <button
                  type="button"
                  onClick={() => setDeleted([])}
                  aria-label="Dismiss undo"
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-dim hover:bg-hover hover:text-ink"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>
            ) : null}
            {error ? (
              <div
                role="alert"
                className="pointer-events-auto flex w-full max-w-lg items-start gap-3 rounded-xl border border-danger/40 bg-panel px-3.5 py-3 shadow-2xl"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <p className="min-w-0 flex-1 text-ui leading-snug text-ink [overflow-wrap:anywhere]">
                  {error}
                </p>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="Dismiss error"
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-dim hover:bg-hover hover:text-ink"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>
            ) : null}
          </div>
        </main>

        <aside
          id="inspector"
          aria-label="Inspector"
          className={`flex w-[320px] shrink-0 flex-col border-l border-line bg-panel transition-[transform,visibility] duration-200 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-2xl ${
            inspectorOpen ? "" : "max-lg:invisible max-lg:translate-x-full"
          }`}
        >
          <LayerPanel
            layers={layers}
            selectedId={selectedId}
            disabled={busy}
            pendingCount={pending === "layers" ? layerCount : 0}
            onSelect={selectLayer}
            onToggleVisibility={toggleVisibility}
            onMoveUp={(index) => moveLayer(index, 1)}
            onMoveDown={(index) => moveLayer(index, -1)}
            onDelete={deleteLayer}
          />

          <div className="scroll-thin max-h-[60%] shrink-0 space-y-4 overflow-y-auto border-t border-line p-3">
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="nb3-prompt" className={sectionTitle}>
                  Prompt
                </label>
                <PresetMenu
                  prompt={prompt}
                  layerCount={layerCount}
                  imageSize={imageSize}
                  onApply={(preset) => {
                    setPrompt(preset.prompt);
                    if (preset.layerCount !== undefined) {
                      setLayerCount(preset.layerCount);
                    }
                    if (preset.imageSize !== undefined) {
                      setImageSize(preset.imageSize);
                    }
                  }}
                  onError={setError}
                />
              </div>
              <textarea
                id="nb3-prompt"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                rows={3}
                placeholder="Describe the change, e.g. remove the lamp and rebuild the wall behind it"
                className="w-full resize-none rounded-lg border border-line-strong bg-app px-3 py-2 text-ui leading-snug text-ink placeholder:text-faint focus:border-accent focus-visible:outline-none"
              />
              <p className="mt-1 text-meta text-faint">
                Mask edits only change the painted area.
              </p>
              {cutoutNote ? (
                <p role="status" className="mt-2 text-meta leading-snug text-faint">
                  {cutoutNote}
                </p>
              ) : null}
            </div>

            <ReferencePanel
              references={references}
              onChange={setReferences}
            />
            {editNote ? (
              <p role="status" className="text-meta leading-snug text-faint">
                {editNote}
              </p>
            ) : null}

            <MapsPanel
              disabled={busy || maskMode || !selectedLayer}
              loading={
                pending === "depth" || pending === "normals" ? pending : null
              }
              onDepth={() => void handleMap("depth")}
              onNormals={() => void handleMap("normals")}
            />
            {mapNote ? (
              <p role="status" className="text-meta leading-snug text-faint">
                {mapNote}
              </p>
            ) : null}

            <UpscalePanel
              size={upscaleSize}
              onSizeChange={setUpscaleSize}
              scope={upscaleScope}
              onScopeChange={setUpscaleScope}
              visibleCount={visibleLayers.length}
              disabled={busy || maskMode || !selectedLayer}
              loading={pending === "upscale"}
              onUpscale={() => void handleUpscale()}
            />
            {upscaleNote ? (
              <p role="status" className="text-meta leading-snug text-faint">
                {upscaleNote}
              </p>
            ) : null}

            <AnalysisPanel
              analysis={analysis}
              loading={analyzing}
              error={analysisError}
              hasImage={layers.length > 0}
              hasPrompt={prompt.trim().length > 0}
              check={splitCheck}
              onAnalyze={handleAnalyze}
              onUsePlan={(plan, count) => {
                setPrompt(plan);
                setLayerCount(count);
              }}
              onUseEnhanced={setPrompt}
            />

            <Segmented
              legend="Image size"
              name="image-size"
              value={imageSize}
              options={IMAGE_SIZE_OPTIONS}
              onChange={setImageSize}
            />
            <Segmented
              legend="Thinking"
              name="thinking"
              value={thinking}
              options={THINKING_OPTIONS}
              onChange={setThinking}
            />
            <p className="-mt-2 text-xs text-faint">
              Split always uses high thinking. The other tools follow this
              setting.
            </p>
            <Segmented
              legend="Split parts"
              name="split-parts"
              value={layerCount}
              options={LAYER_COUNT_OPTIONS}
              onChange={setLayerCount}
            />

            {maskMode && selectedLayer ? (
              <div className="space-y-2.5 rounded-lg border border-danger/30 bg-app p-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="brush-size" className={sectionTitle}>
                    Brush size
                  </label>
                  <span className="text-xs text-dim">{brushSize}px</span>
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
                  className="w-full accent-accent"
                />
                <p className="text-meta leading-snug text-faint">
                  Paint on the canvas to choose the area to change in{" "}
                  {selectedLayer.name}, then run Mask edit.
                </p>
                <button
                  type="button"
                  disabled={busy || strokes.length === 0}
                  onClick={() => setStrokes([])}
                  className={`${secondaryButton} w-full`}
                >
                  Clear mask
                </button>
              </div>
            ) : null}
          </div>
        </aside>
      </div>

      <footer
        className="flex h-7 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-line bg-panel px-3 text-meta text-dim"
      >
        <span>
          {statusLayer
            ? `${statusLayer.width} × ${statusLayer.height} px`
            : "No image"}
        </span>
        <span>
          {layers.length} {layers.length === 1 ? "layer" : "layers"}
          {layers.length > 0 ? ` · ${visibleLayers.length} visible` : ""}
        </span>
        <span>Zoom {zoomPercent !== null ? `${zoomPercent}%` : "—"}</span>
        {maskMode ? (
          <span className="text-danger">
            Mask · {strokes.length} {strokes.length === 1 ? "stroke" : "strokes"}
          </span>
        ) : null}
        {lastUsage ? (
          <span
            title={`Input ${lastUsage.input.toLocaleString()} · Output ${lastUsage.output.toLocaleString()} · Thinking ${lastUsage.thoughts.toLocaleString()}`}
          >
            Last run {lastUsage.total.toLocaleString()} tokens · ≈
            {formatUsd(estimateCostUsd(lastUsage))}
          </span>
        ) : lastCostUsd !== null ? (
          <span title="Kie bills in credits; 1 credit = $0.005.">
            Last run ≈{formatUsd(lastCostUsd)}
          </span>
        ) : null}
        {sessionCostUsd > 0 ? (
          <span title="Estimated from provider usage: Gemini token rates or Kie credits (1 credit = $0.005).">
            Session ≈{formatUsd(sessionCostUsd)}
          </span>
        ) : null}
        {saveWarning ? (
          <span
            role="alert"
            title={saveWarning}
            className="min-w-0 truncate text-danger"
          >
            {saveWarning}
          </span>
        ) : null}
        <span className="ml-auto hidden text-faint md:inline">
          Logo designed by Nano Banana 3
        </span>
        <span role="status" className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${
              pending ? "animate-pulse bg-accent" : "bg-faint"
            }`}
          />
          {statusText}
        </span>
      </footer>
    </div>
  );
}

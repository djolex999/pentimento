"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { LayerItem } from "@/components/LayerPanel";
import { ChevronDownIcon, DownloadIcon } from "@/components/icons";
import { flattenLayers } from "@/lib/flatten";
import { createZip } from "@/lib/zip";

type ExportMenuProps = {
  layers: LayerItem[];
  onError: (message: string) => void;
};

type ManifestLayer = {
  file: string;
  name: string;
  visible: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
};

const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-ui font-semibold text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-raised";
const menuItemClass =
  "flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-ui font-medium text-dim transition-colors hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink";

function sanitizeName(name: string): string {
  const sanitized = name
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return sanitized || "layer";
}

function extensionFor(mime: string): "jpg" | "png" {
  return mime.toLowerCase() === "image/jpeg" ? "jpg" : "png";
}

function base64ToBytes(data: string): Uint8Array {
  let binary: string;
  try {
    binary = atob(data);
  } catch {
    throw new Error("A layer's image data could not be decoded.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Firefox and Safari can cancel the download if the URL is revoked immediately.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function buildZip(layers: LayerItem[]): Promise<Blob> {
  const first = layers[0];
  if (!first) {
    throw new Error("There are no layers to export.");
  }

  const exportedAt = new Date();
  const files: { name: string; data: Uint8Array }[] = [];
  const manifestLayers: ManifestLayer[] = [];

  layers.forEach((layer, index) => {
    const file = `${String(index + 1).padStart(2, "0")}-${sanitizeName(layer.name)}.${extensionFor(layer.mime)}`;
    files.push({ name: file, data: base64ToBytes(layer.data) });
    manifestLayers.push({
      file,
      name: layer.name,
      visible: layer.visible,
      x: 0,
      y: 0,
      width: layer.width,
      height: layer.height,
    });
  });

  files.push({
    name: "manifest.json",
    data: new TextEncoder().encode(
      JSON.stringify(
        {
          name: "Pentimento",
          exportedAt: exportedAt.toISOString(),
          width: first.width,
          height: first.height,
          layers: manifestLayers,
        },
        null,
        2,
      ),
    ),
  });

  return new Blob([createZip(files, exportedAt)], { type: "application/zip" });
}

export function ExportMenu({ layers, onError }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
      ?.focus();

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node) || !rootRef.current?.contains(target)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const menu = menuRef.current;
    if (!menu) return;

    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    );
    if (items.length === 0) return;

    const currentIndex = items.findIndex((item) => item === document.activeElement);
    let nextIndex: number;
    switch (event.key) {
      case "ArrowDown":
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
        break;
      case "ArrowUp":
        nextIndex =
          currentIndex < 0
            ? items.length - 1
            : (currentIndex - 1 + items.length) % items.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = items.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    items[nextIndex]?.focus();
  }

  async function runExport(kind: "zip" | "png") {
    setOpen(false);
    try {
      if (kind === "zip") {
        downloadBlob(await buildZip(layers), "pentimento-export.zip");
      } else {
        downloadBlob(await flattenLayers(layers), "pentimento-flattened.png");
      }
    } catch (error) {
      onError(
        error instanceof Error ? error.message : "The export could not be created.",
      );
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        ref={triggerRef}
        disabled={layers.length === 0}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="export-menu"
        title={layers.length === 0 ? "Add a layer to export" : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || open) return;
          event.preventDefault();
          setOpen(true);
        }}
        className={buttonClass}
      >
        <DownloadIcon className="h-4 w-4" />
        Export
        <ChevronDownIcon className="h-4 w-4 text-dim" />
      </button>

      {open ? (
        <div
          id="export-menu"
          ref={menuRef}
          role="menu"
          aria-label="Export"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-full z-50 mt-2 w-48 rounded-lg border border-line-strong bg-panel p-1 shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void runExport("zip")}
            className={menuItemClass}
          >
            Layers as zip
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => void runExport("png")}
            className={menuItemClass}
          >
            Flattened PNG
          </button>
        </div>
      ) : null}
    </div>
  );
}

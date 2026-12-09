"use client";

import { useState, type ChangeEvent } from "react";
import { CloseIcon, UploadIcon } from "@/components/icons";

// lib/nb3.ts exports MAX_EDIT_REFERENCES, but that module is server-only
// (it imports @google/genai), so this value is duplicated here. Keep it in sync.
const MAX_REFERENCES = 6;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg"]);
const INVALID_FILE_MESSAGE = "Use a PNG or JPEG image under 10 MB.";
const LIMIT_MESSAGE = `You can add up to ${MAX_REFERENCES} reference images.`;

export type ReferenceImage = {
  id: string;
  name: string;
  mime: string;
  data: string;
  width: number;
  height: number;
};

type ReferencePanelProps = {
  references: ReferenceImage[];
  onChange: (references: ReferenceImage[]) => void;
};

const sectionTitle = "text-xs font-semibold text-ink";
const addButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-ui font-semibold text-ink transition-colors hover:bg-hover";

function createReferenceId(): string {
  return `reference-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function stripDataUrl(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("The selected file could not be read."));
    };
    reader.onerror = () =>
      reject(new Error("The selected file could not be read."));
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

export function ReferencePanel({
  references,
  onChange,
}: ReferencePanelProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const atLimit = references.length >= MAX_REFERENCES;

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    const next = [...references];
    let message: string | null = null;

    for (const file of files) {
      if (next.length >= MAX_REFERENCES) {
        message = LIMIT_MESSAGE;
        break;
      }
      if (!ACCEPTED_TYPES.has(file.type) || file.size > MAX_FILE_BYTES) {
        message = INVALID_FILE_MESSAGE;
        continue;
      }

      try {
        const dataUrl = await readFileAsDataUrl(file);
        const { width, height } = await loadImageDimensions(dataUrl);
        if (width < 1 || height < 1) {
          message = "The image has no readable dimensions.";
          continue;
        }
        next.push({
          id: createReferenceId(),
          name: file.name || "Reference image",
          mime: file.type,
          data: stripDataUrl(dataUrl),
          width,
          height,
        });
      } catch (readError) {
        message =
          readError instanceof Error
            ? readError.message
            : "The image could not be read.";
      }
    }

    if (next.length !== references.length) onChange(next);
    setNotice(message);
  }

  function removeReference(id: string) {
    onChange(references.filter((reference) => reference.id !== id));
    setNotice(null);
  }

  return (
    <section aria-labelledby="reference-heading" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id="reference-heading" className={sectionTitle}>
          Reference images (optional)
        </h2>
        <span className="text-meta text-faint">
          {references.length} / {MAX_REFERENCES}
        </span>
      </div>

      {references.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {references.map((reference) => (
            <li key={reference.id} className="relative">
              <div
                role="img"
                aria-label={reference.name}
                title={reference.name}
                className="h-12 w-12 rounded-md border border-line-strong bg-app bg-cover bg-center"
                style={{
                  backgroundImage: `url("data:${reference.mime};base64,${reference.data}")`,
                }}
              />
              <button
                type="button"
                onClick={() => removeReference(reference.id)}
                aria-label={`Remove reference ${reference.name}`}
                title={`Remove ${reference.name}`}
                className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-line-strong bg-panel text-faint transition-colors hover:text-danger"
              >
                <CloseIcon className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <label
        className={`${addButtonClass} ${
          atLimit
            ? "cursor-not-allowed opacity-40 hover:bg-raised"
            : "cursor-pointer"
        }`}
      >
        <UploadIcon className="h-4 w-4" />
        Add images
        <input
          type="file"
          accept="image/png,image/jpeg"
          multiple
          disabled={atLimit}
          onChange={(event) => void handleFiles(event)}
          className="sr-only"
        />
      </label>

      {notice ? (
        <p role="alert" className="text-xs leading-snug text-danger">
          {notice}
        </p>
      ) : null}

      <p className="text-meta leading-snug text-faint">
        Refer to them in the prompt as Image 2, Image 3 and so on; the layer you
        are editing is Image 1.
      </p>
    </section>
  );
}

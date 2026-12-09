"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type SubmitEvent as ReactSubmitEvent,
} from "react";
import { ChevronDownIcon, TrashIcon } from "@/components/icons";
import {
  BUILT_IN_PRESETS,
  MAX_USER_PRESETS,
  loadUserPresets,
  saveUserPresets,
  type Preset,
  type PresetOp,
} from "@/lib/presets";

type PresetMenuProps = {
  prompt: string;
  layerCount: number;
  imageSize: "1K" | "2K" | "4K" | "8K";
  onApply: (preset: Preset) => void;
  onError: (message: string) => void;
};

const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-ui font-semibold text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-raised";
const menuItemClass =
  "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-ui font-medium text-dim transition-colors hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink";
const deleteButtonClass =
  "grid h-7 w-7 shrink-0 place-items-center rounded-md text-faint transition-colors hover:bg-hover hover:text-danger focus-visible:bg-hover focus-visible:text-danger";
const inputClass =
  "w-full rounded-lg border border-line-strong bg-app px-2.5 py-1.5 text-ui text-ink placeholder:text-faint focus:border-accent focus-visible:outline-none";

const OP_LABELS: Record<PresetOp, string> = {
  layers: "Split",
  transparent: "Transparent",
  svg: "SVG",
  mask: "Mask edit",
  edit: "Edit",
};

const OP_OPTIONS: { value: PresetOp; label: string }[] = [
  { value: "layers", label: OP_LABELS.layers },
  { value: "transparent", label: OP_LABELS.transparent },
  { value: "svg", label: OP_LABELS.svg },
  { value: "mask", label: OP_LABELS.mask },
  { value: "edit", label: OP_LABELS.edit },
];

function createUserPresetId(): string {
  return `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isPresetLayerCount(value: number): value is 3 | 4 | 5 | 6 {
  return value === 3 || value === 4 || value === 5 || value === 6;
}

function PresetTag({ op }: { op: PresetOp }) {
  return (
    <span className="shrink-0 rounded border border-line bg-app px-1 py-0.5 text-micro font-medium text-faint">
      {OP_LABELS[op]}
    </span>
  );
}

export function PresetMenu({
  prompt,
  layerCount,
  imageSize,
  onApply,
  onError,
}: PresetMenuProps) {
  const [open, setOpen] = useState(false);
  const [userPresets, setUserPresets] = useState<Preset[]>([]);
  const [label, setLabel] = useState("");
  const [saveOp, setSaveOp] = useState<PresetOp>("layers");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // localStorage is only available after mount, so this cannot be initial state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUserPresets(loadUserPresets());
  }, []);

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
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)
    ) {
      return;
    }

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

  function applyPreset(preset: Preset) {
    onApply(preset);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleSave(event: ReactSubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (userPresets.length >= MAX_USER_PRESETS) {
      onError("You can keep up to 50 presets. Delete one to save another.");
      return;
    }
    const nextLabel = label.trim();
    const nextPrompt = prompt.trim();
    if (!nextLabel || !nextPrompt) return;

    const preset: Preset = {
      id: createUserPresetId(),
      label: nextLabel,
      op: saveOp,
      prompt: nextPrompt,
    };
    if (saveOp === "layers" && isPresetLayerCount(layerCount)) {
      preset.layerCount = layerCount;
    }
    // Preset sizes stop at 4K, so an 8K editor setting is not stored.
    if (imageSize !== "8K") preset.imageSize = imageSize;

    const next = [...userPresets, preset];
    if (!saveUserPresets(next)) {
      onError("Could not save the preset. Browser storage may be blocked.");
      return;
    }
    setUserPresets(next);
    setLabel("");
  }

  function deletePreset(id: string) {
    const next = userPresets.filter((preset) => preset.id !== id);
    if (!saveUserPresets(next)) {
      onError("Could not save the preset. Browser storage may be blocked.");
      return;
    }
    setUserPresets(next);
  }

  const canSave = label.trim().length > 0 && prompt.trim().length > 0;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        ref={triggerRef}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="preset-menu"
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || open) return;
          event.preventDefault();
          setOpen(true);
        }}
        className={buttonClass}
      >
        Presets
        <ChevronDownIcon className="h-4 w-4 text-dim" />
      </button>

      {open ? (
        <div
          id="preset-menu"
          ref={menuRef}
          role="menu"
          aria-label="Presets"
          onKeyDown={handleMenuKeyDown}
          className="scroll-thin absolute right-0 top-full z-50 mt-2 max-h-[min(36rem,calc(100dvh-7rem))] w-72 overflow-y-auto rounded-lg border border-line-strong bg-panel p-1 shadow-2xl"
        >
          <div role="group" aria-labelledby="preset-built-in-heading">
            <p
              id="preset-built-in-heading"
              className="px-2.5 py-1 text-meta font-semibold text-faint"
            >
              Built-in
            </p>
            {BUILT_IN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="menuitem"
                onClick={() => applyPreset(preset)}
                className={`${menuItemClass} w-full`}
              >
                <span className="min-w-0 flex-1 truncate">{preset.label}</span>
                <PresetTag op={preset.op} />
              </button>
            ))}
          </div>

          <div className="my-1 h-px bg-line" />

          <div role="group" aria-labelledby="preset-yours-heading">
            <p
              id="preset-yours-heading"
              className="px-2.5 py-1 text-meta font-semibold text-faint"
            >
              Yours
            </p>
            {userPresets.length === 0 ? (
              <p className="px-2.5 py-1 text-meta text-faint">
                No saved presets yet.
              </p>
            ) : (
              userPresets.map((preset) => (
                <div key={preset.id} className="flex items-center gap-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => applyPreset(preset)}
                    className={menuItemClass}
                  >
                    <span className="min-w-0 flex-1 truncate">{preset.label}</span>
                    <PresetTag op={preset.op} />
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePreset(preset.id)}
                    aria-label={`Delete preset ${preset.label}`}
                    title="Delete preset"
                    className={deleteButtonClass}
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSave} className="mt-1 border-t border-line p-1.5">
            <p className="mb-2 text-meta font-semibold text-ink">
              Save current prompt
            </p>
            <label htmlFor="preset-save-label" className="sr-only">
              Preset name
            </label>
            <input
              id="preset-save-label"
              type="text"
              value={label}
              maxLength={40}
              placeholder="Preset name"
              onChange={(event) => setLabel(event.target.value)}
              className={inputClass}
            />
            <div className="mt-1.5 flex items-center gap-1.5">
              <label htmlFor="preset-save-tool" className="sr-only">
                Tool
              </label>
              <select
                id="preset-save-tool"
                value={saveOp}
                onChange={(event) => setSaveOp(event.target.value as PresetOp)}
                className={`${inputClass} min-w-0 flex-1`}
              >
                {OP_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!canSave}
                className="inline-flex shrink-0 items-center justify-center rounded-lg bg-accent px-3 py-1.5 text-ui font-semibold text-accent-ink transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

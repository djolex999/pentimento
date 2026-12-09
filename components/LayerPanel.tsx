import type { CSSProperties } from "react";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  EyeIcon,
  EyeOffIcon,
  TrashIcon,
} from "@/components/icons";

export type LayerItem = {
  id: string;
  name: string;
  mime: string;
  data: string;
  width: number;
  height: number;
  visible: boolean;
};

type LayerPanelProps = {
  layers: LayerItem[];
  selectedId: string | null;
  disabled: boolean;
  onSelect: (id: string) => void;
  onToggleVisibility: (id: string) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onDelete: (id: string) => void;
  /** Number of layers being generated; shown as skeleton rows. */
  pendingCount?: number;
};

const THUMB_CHECKER: CSSProperties = {
  backgroundColor: "#f4f5f7",
  backgroundImage:
    "linear-gradient(45deg, #d8dadf 25%, transparent 25%), linear-gradient(-45deg, #d8dadf 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d8dadf 75%), linear-gradient(-45deg, transparent 75%, #d8dadf 75%)",
  backgroundSize: "8px 8px",
  backgroundPosition: "0 0, 0 4px, 4px -4px, -4px 0",
};

function thumbnailStyle(layer: LayerItem): CSSProperties {
  return {
    backgroundImage: `url("data:${layer.mime};base64,${layer.data}")`,
    backgroundSize: "contain",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  };
}

const iconButtonClass =
  "flex h-7 w-7 items-center justify-center rounded-md text-faint transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-faint";

export function LayerPanel({
  layers,
  selectedId,
  disabled,
  onSelect,
  onToggleVisibility,
  onMoveUp,
  onMoveDown,
  onDelete,
  pendingCount = 0,
}: LayerPanelProps) {
  const ordered = layers.map((layer, index) => ({ layer, index })).reverse();

  return (
    <section
      aria-label="Layers"
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex h-10 shrink-0 items-center justify-between px-3">
        <h2 className="text-xs font-semibold text-ink">Layers</h2>
        <span className="rounded-md bg-raised px-1.5 py-0.5 text-[11px] font-medium text-dim">
          {layers.length}
        </span>
      </div>

      {layers.length === 0 && pendingCount === 0 ? (
        <p className="px-3 py-6 text-xs leading-relaxed text-faint">
          No layers yet. Upload an image and it appears here as the first layer.
        </p>
      ) : (
        <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {Array.from({ length: pendingCount }, (_, i) => (
            <li
              key={`pending-${i}`}
              aria-hidden="true"
              className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5"
            >
              <span className="skeleton h-10 w-10 shrink-0 rounded-md" />
              <span className="min-w-0 flex-1 space-y-1.5">
                <span className="skeleton block h-2.5 w-24 rounded" />
                <span className="skeleton block h-2 w-14 rounded" />
              </span>
            </li>
          ))}
          {ordered.map(({ layer, index }) => {
            const isSelected = layer.id === selectedId;
            const isTop = index === layers.length - 1;
            const isBottom = index === 0;

            return (
              <li
                key={layer.id}
                className={`group flex items-center gap-1 rounded-lg px-1.5 py-1.5 transition-colors ${
                  isSelected
                    ? "bg-raised shadow-[inset_2px_0_0_var(--color-accent)]"
                    : "hover:bg-raised/60"
                }`}
              >
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={isSelected}
                  onClick={() => onSelect(layer.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left disabled:cursor-not-allowed"
                >
                  <span
                    aria-hidden="true"
                    className={`block h-10 w-10 shrink-0 overflow-hidden rounded-md border border-line-strong ${
                      layer.visible ? "" : "opacity-40"
                    }`}
                    style={THUMB_CHECKER}
                  >
                    <span
                      className="block h-full w-full"
                      style={thumbnailStyle(layer)}
                    />
                  </span>
                  <span
                    className={`min-w-0 flex-1 ${layer.visible ? "" : "opacity-50"}`}
                  >
                    <span className="block truncate text-[13px] font-medium text-ink">
                      {layer.name}
                    </span>
                    <span className="block text-[11px] text-faint">
                      {layer.width} × {layer.height}
                    </span>
                  </span>
                </button>

                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onToggleVisibility(layer.id)}
                    className={iconButtonClass}
                    aria-label={
                      layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`
                    }
                    title={layer.visible ? "Hide layer" : "Show layer"}
                  >
                    {layer.visible ? (
                      <EyeIcon className="h-4 w-4" />
                    ) : (
                      <EyeOffIcon className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={disabled || isTop}
                    onClick={() => onMoveUp(index)}
                    className={iconButtonClass}
                    aria-label={`Move ${layer.name} up`}
                    title="Move up"
                  >
                    <ChevronUpIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || isBottom}
                    onClick={() => onMoveDown(index)}
                    className={iconButtonClass}
                    aria-label={`Move ${layer.name} down`}
                    title="Move down"
                  >
                    <ChevronDownIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onDelete(layer.id)}
                    className={`${iconButtonClass} hover:text-danger`}
                    aria-label={`Delete ${layer.name}`}
                    title="Delete layer"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

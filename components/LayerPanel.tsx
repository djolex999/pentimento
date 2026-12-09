import type { CSSProperties } from "react";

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
  "flex h-7 w-7 items-center justify-center rounded text-sm text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 disabled:cursor-not-allowed disabled:opacity-30";

export function LayerPanel({
  layers,
  selectedId,
  disabled,
  onSelect,
  onToggleVisibility,
  onMoveUp,
  onMoveDown,
  onDelete,
}: LayerPanelProps) {
  const ordered = layers
    .map((layer, index) => ({ layer, index }))
    .reverse();

  return (
    <aside className="flex h-full flex-col rounded-xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-zinc-900">Layers</h2>
        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">
          {layers.length}
        </span>
      </div>

      {layers.length === 0 ? (
        <p className="px-4 py-8 text-sm text-zinc-500">
          No layers yet. Upload an image to start.
        </p>
      ) : (
        <ul className="max-h-[65vh] flex-1 divide-y divide-zinc-100 overflow-y-auto">
          {ordered.map(({ layer, index }) => {
            const isSelected = layer.id === selectedId;
            const isTop = index === layers.length - 1;
            const isBottom = index === 0;

            return (
              <li
                key={layer.id}
                className={isSelected ? "bg-amber-50" : "bg-white"}
              >
                <div className="flex items-center gap-2 px-3 py-2">
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={isSelected}
                    onClick={() => onSelect(layer.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 disabled:cursor-not-allowed"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-10 w-10 shrink-0 rounded border border-zinc-200 ${
                        layer.visible ? "" : "opacity-40"
                      }`}
                      style={thumbnailStyle(layer)}
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-sm font-medium ${
                          isSelected ? "text-amber-900" : "text-zinc-800"
                        } ${layer.visible ? "" : "opacity-50 line-through"}`}
                      >
                        {layer.name}
                      </span>
                      <span className="block text-xs text-zinc-500">
                        {layer.width} × {layer.height}
                      </span>
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onToggleVisibility(layer.id)}
                      className={iconButtonClass}
                      aria-label={
                        layer.visible
                          ? `Hide ${layer.name}`
                          : `Show ${layer.name}`
                      }
                      title={layer.visible ? "Hide layer" : "Show layer"}
                    >
                      {layer.visible ? "●" : "○"}
                    </button>
                    <button
                      type="button"
                      disabled={disabled || isTop}
                      onClick={() => onMoveUp(index)}
                      className={iconButtonClass}
                      aria-label={`Move ${layer.name} up`}
                      title="Move up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={disabled || isBottom}
                      onClick={() => onMoveDown(index)}
                      className={iconButtonClass}
                      aria-label={`Move ${layer.name} down`}
                      title="Move down"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onDelete(layer.id)}
                      className={`${iconButtonClass} hover:bg-rose-50 hover:text-rose-700`}
                      aria-label={`Delete ${layer.name}`}
                      title="Delete layer"
                    >
                      ×
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

import { SpinnerIcon } from "@/components/icons";
import { Segmented } from "@/components/Segmented";
import { estimateUpscaleCostUsd, formatUsd } from "@/lib/cost";

export type UpscaleSize = "2K" | "4K";
export type UpscaleScope = "selected" | "visible";

export const MAX_UPSCALE_LAYERS = 14;

const SIZE_OPTIONS: { value: UpscaleSize; label: string }[] = [
  { value: "2K", label: "2K" },
  { value: "4K", label: "4K" },
];

type UpscalePanelProps = {
  size: UpscaleSize;
  onSizeChange: (size: UpscaleSize) => void;
  scope: UpscaleScope;
  onScopeChange: (scope: UpscaleScope) => void;
  visibleCount: number;
  disabled: boolean;
  loading: boolean;
  onUpscale: () => void;
};

const sectionTitle = "text-xs font-semibold text-ink";
const primaryButton =
  "inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-ui font-semibold text-accent-ink transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

export function UpscalePanel({
  size,
  onSizeChange,
  scope,
  onScopeChange,
  visibleCount,
  disabled,
  loading,
  onUpscale,
}: UpscalePanelProps) {
  const count = scope === "selected" ? 1 : visibleCount;
  const tooMany = scope === "visible" && visibleCount > MAX_UPSCALE_LAYERS;
  const nothingVisible = scope === "visible" && visibleCount === 0;
  const buttonDisabled = disabled || loading || tooMany || nothingVisible;

  return (
    <section aria-labelledby="upscale-heading" className="space-y-2">
      <h2 id="upscale-heading" className={sectionTitle}>
        Upscale
      </h2>

      <Segmented
        legend="Size"
        name="upscale-size"
        value={size}
        options={SIZE_OPTIONS}
        onChange={onSizeChange}
      />

      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-xs font-medium text-dim">Scope</legend>
        <div className="space-y-1.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-dim">
            <input
              type="radio"
              name="upscale-scope"
              value="selected"
              checked={scope === "selected"}
              onChange={() => onScopeChange("selected")}
              className="accent-accent"
            />
            Selected layer
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-dim">
            <input
              type="radio"
              name="upscale-scope"
              value="visible"
              checked={scope === "visible"}
              onChange={() => onScopeChange("visible")}
              className="accent-accent"
            />
            Visible layers ({visibleCount})
          </label>
        </div>
      </fieldset>

      {tooMany ? (
        <p className="text-meta leading-snug text-danger">
          Upscale supports up to {MAX_UPSCALE_LAYERS} layers at a time.
        </p>
      ) : count > 0 ? (
        <p className="text-meta leading-snug text-faint">
          Estimated cost: up to {formatUsd(estimateUpscaleCostUsd(count, size))}{" "}
          for {count} {count === 1 ? "image" : "images"}
        </p>
      ) : null}

      <p className="text-meta leading-snug text-faint">
        Enlarges and sharpens. The originals are hidden, not deleted. 4K can
        take a few minutes.
      </p>

      <button
        type="button"
        onClick={onUpscale}
        disabled={buttonDisabled}
        aria-busy={loading || undefined}
        className={primaryButton}
      >
        {loading ? <SpinnerIcon className="h-4 w-4" /> : null}
        Upscale
      </button>
    </section>
  );
}

import { SpinnerIcon } from "@/components/icons";

type MapKind = "depth" | "normals";

type MapsPanelProps = {
  disabled: boolean;
  loading: MapKind | null;
  onDepth: () => void;
  onNormals: () => void;
};

const sectionTitle = "text-xs font-semibold text-ink";
const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-ui font-semibold text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-raised";

export function MapsPanel({
  disabled,
  loading,
  onDepth,
  onNormals,
}: MapsPanelProps) {
  const buttonsDisabled = disabled || loading !== null;

  return (
    <section aria-labelledby="maps-heading" className="space-y-2">
      <h2 id="maps-heading" className={sectionTitle}>
        Maps
      </h2>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onDepth}
          disabled={buttonsDisabled}
          aria-busy={loading === "depth" || undefined}
          className={secondaryButton}
        >
          {loading === "depth" ? <SpinnerIcon className="h-4 w-4" /> : null}
          Depth map
        </button>
        <button
          type="button"
          onClick={onNormals}
          disabled={buttonsDisabled}
          aria-busy={loading === "normals" || undefined}
          className={secondaryButton}
        >
          {loading === "normals" ? <SpinnerIcon className="h-4 w-4" /> : null}
          Normals map
        </button>
      </div>

      <p className="text-meta leading-snug text-faint">
        Adds a map of the selected layer as a new layer. Use it in other tools;
        hide the layer to see the image again.
      </p>
    </section>
  );
}

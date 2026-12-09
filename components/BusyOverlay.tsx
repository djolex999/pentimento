import { useEffect, useState } from "react";

type BusyOverlayProps = {
  label: string;
  slow: boolean;
};

// Generations take 40-60 seconds, so show elapsed time next to an
// indeterminate bar instead of a bare spinner.
export function BusyOverlay({ label, slow }: BusyOverlayProps) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-canvas/70 backdrop-blur-[2px]">
      <div
        role="status"
        className="w-64 max-w-[80%] rounded-xl border border-line-strong bg-panel p-4 shadow-2xl"
      >
        <p className="text-sm font-medium text-ink">{label}</p>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-raised">
          <div
            className="h-full w-1/3 rounded-full bg-accent"
            style={{ animation: "sweep 1.4s ease-in-out infinite" }}
          />
        </div>
        <p className="mt-2 text-xs text-dim">
          {slow
            ? `${elapsed}s elapsed. This usually takes 40 to 60 seconds.`
            : `${elapsed}s elapsed`}
        </p>
      </div>
    </div>
  );
}

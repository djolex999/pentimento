"use client";

import type { Analysis } from "@/lib/analyze";
import type { SplitCheck } from "@/lib/split-check";

type AnalysisPanelProps = {
  analysis: Analysis | null;
  loading: boolean;
  error: string | null;
  hasImage: boolean;
  hasPrompt: boolean;
  check: SplitCheck | null;
  onAnalyze: () => void;
  onUsePlan: (prompt: string, layerCount: number) => void;
  onUseEnhanced: (prompt: string) => void;
};

const sectionTitle = "text-xs font-semibold text-ink";
const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-ui font-semibold text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-raised";

function checkMessage(check: SplitCheck): string {
  if (check.level === "close") {
    return "The layers match the original closely.";
  }
  if (check.regions.length === 0) {
    return "The layers differ from the original. Worth a look.";
  }
  return `The layers differ from the original in ${check.regions.length} ${check.regions.length === 1 ? "area" : "areas"}. Worth a look.`;
}

export function AnalysisPanel({
  analysis,
  loading,
  error,
  hasImage,
  hasPrompt,
  check,
  onAnalyze,
  onUsePlan,
  onUseEnhanced,
}: AnalysisPanelProps) {
  const enhancedPrompt = analysis?.enhancedPrompt ?? null;

  return (
    <section
      aria-label="Image check"
      className="space-y-3 border-t border-line p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className={sectionTitle}>Image check</h2>
        <button
          type="button"
          onClick={onAnalyze}
          disabled={loading || !hasImage}
          className={`${secondaryButton} shrink-0`}
        >
          {loading ? "Analyzing..." : "Analyze image"}
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-xs leading-snug text-danger">
          {error}
        </p>
      ) : null}

      {analysis ? (
        <div className="space-y-2.5">
          <p className="text-xs leading-relaxed text-dim">{analysis.summary}</p>

          {analysis.risks.length > 0 ? (
            <ul className="list-disc space-y-1 pl-4 text-xs leading-snug text-dim">
              {analysis.risks.map((risk, index) => (
                <li key={index}>{risk}</li>
              ))}
            </ul>
          ) : null}

          <button
            type="button"
            onClick={() =>
              onUsePlan(analysis.suggestedPrompt, analysis.suggestedLayerCount)
            }
            className={`${secondaryButton} w-full`}
          >
            Use suggested plan
          </button>

          {hasPrompt && enhancedPrompt !== null ? (
            <div className="space-y-2 rounded-lg border border-line bg-app p-2.5">
              <p className="whitespace-pre-wrap text-xs leading-snug text-dim">
                {enhancedPrompt}
              </p>
              <button
                type="button"
                onClick={() => onUseEnhanced(enhancedPrompt)}
                className={`${secondaryButton} w-full`}
              >
                Use enhanced prompt
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {check ? (
        <div className="space-y-1">
          <p className="text-xs leading-snug text-dim">
            {checkMessage(check)}
          </p>
          {check.shapeMismatch ? (
            <p className="text-xs leading-snug text-dim">
              The layers have a different shape than the original.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

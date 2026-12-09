import type { ComponentType } from "react";
import {
  BrushIcon,
  CutoutIcon,
  EditIcon,
  SelectIcon,
  SpinnerIcon,
  SplitIcon,
  TransparentIcon,
  VectorIcon,
  WandIcon,
} from "@/components/icons";

type RailButtonProps = {
  label: string;
  hint: string;
  Icon: ComponentType<{ className?: string }>;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  loading?: boolean;
  shortcut?: string;
  toggle?: boolean;
  accent?: boolean;
};

function RailButton({
  label,
  hint,
  Icon,
  onClick,
  disabled = false,
  active = false,
  loading = false,
  shortcut,
  toggle = false,
  accent = false,
}: RailButtonProps) {
  const tone = active
    ? "bg-accent text-accent-ink"
    : accent
      ? "text-accent hover:bg-hover"
      : "text-dim hover:bg-hover hover:text-ink";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={shortcut ? `${hint} (${shortcut})` : hint}
      aria-label={label}
      aria-pressed={toggle ? active : undefined}
      aria-busy={loading || undefined}
      aria-keyshortcuts={shortcut}
      className={`flex w-16 flex-col items-center gap-1 rounded-lg px-0.5 py-2 text-micro font-medium leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent ${tone}`}
    >
      {loading ? <SpinnerIcon /> : <Icon />}
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

type ToolRailProps = {
  maskMode: boolean;
  busy: boolean;
  pendingAction: string | null;
  hasSelection: boolean;
  hasStrokes: boolean;
  onSelectTool: () => void;
  onBrushTool: () => void;
  onSplit: () => void;
  onTransparent: () => void;
  onSvg: () => void;
  onEdit: () => void;
  onCutout: () => void;
  onMaskEdit: () => void;
};

export function ToolRail({
  maskMode,
  busy,
  pendingAction,
  hasSelection,
  hasStrokes,
  onSelectTool,
  onBrushTool,
  onSplit,
  onTransparent,
  onSvg,
  onEdit,
  onCutout,
  onMaskEdit,
}: ToolRailProps) {
  return (
    <nav
      aria-label="Tools"
      className="flex w-[72px] shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-line bg-panel px-1 py-2 scroll-thin"
    >
      <div
        role="toolbar"
        aria-label="Canvas tools"
        aria-orientation="vertical"
        className="flex flex-col items-center gap-1"
      >
        <RailButton
          label="Select"
          hint="Select and view layers"
          Icon={SelectIcon}
          toggle
          active={!maskMode}
          shortcut="V"
          disabled={busy}
          onClick={onSelectTool}
        />
        <RailButton
          label="Brush"
          hint="Paint a mask on the selected layer"
          Icon={BrushIcon}
          toggle
          active={maskMode}
          shortcut="B"
          disabled={busy || (!maskMode && !hasSelection)}
          onClick={onBrushTool}
        />
      </div>

      <div role="separator" className="my-2 h-px w-8 bg-line" />

      <div
        role="toolbar"
        aria-label="AI actions"
        aria-orientation="vertical"
        className="flex flex-col items-center gap-1"
      >
        <RailButton
          label="Split"
          hint="Split into layers"
          Icon={SplitIcon}
          loading={pendingAction === "layers"}
          disabled={busy || maskMode}
          onClick={onSplit}
        />
        <RailButton
          label="Transparent"
          hint="Make transparent"
          Icon={TransparentIcon}
          loading={pendingAction === "transparent"}
          disabled={busy || maskMode}
          onClick={onTransparent}
        />
        <RailButton
          label="SVG"
          hint="Create SVG"
          Icon={VectorIcon}
          loading={pendingAction === "svg"}
          disabled={busy || maskMode}
          onClick={onSvg}
        />
        <RailButton
          label="Edit"
          hint={
            !hasSelection
              ? "Select a layer to edit"
              : maskMode
                ? "Exit mask mode to edit the whole layer"
                : "Edit the selected layer with the prompt"
          }
          Icon={EditIcon}
          loading={pendingAction === "edit"}
          disabled={busy || maskMode || !hasSelection}
          onClick={onEdit}
        />
        <RailButton
          label="Cut out"
          hint="Extract the objects named in the prompt as separate transparent layers"
          Icon={CutoutIcon}
          loading={pendingAction === "cutout"}
          disabled={busy || maskMode || !hasSelection}
          onClick={onCutout}
        />
        <RailButton
          label="Mask edit"
          hint={
            maskMode
              ? "Apply the prompt to the painted area"
              : "Choose the Brush tool and paint an area first"
          }
          Icon={WandIcon}
          accent
          loading={pendingAction === "mask"}
          disabled={busy || !maskMode || !hasStrokes}
          onClick={onMaskEdit}
        />
      </div>
    </nav>
  );
}

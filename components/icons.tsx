import type { ReactNode } from "react";

type IconProps = { className?: string };

function Svg({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

export function SelectIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M6 4l12 7.5-5.2 1.4L10.6 18z" />
    </Svg>
  );
}

export function BrushIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M14.5 5.5l4 4L10 18H6v-4z" />
      <path d="M12.5 7.5l4 4" />
      <path d="M4 21h8" />
    </Svg>
  );
}

export function SplitIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 3l9 5-9 5-9-5z" />
      <path d="M3 12.5l9 5 9-5" />
      <path d="M3 17l9 5 9-5" />
    </Svg>
  );
}

export function TransparentIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M4 12h8V4M12 20v-8h8" />
    </Svg>
  );
}

export function VectorIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5 19C5 10 12 14 12 8s7-3 7-3" />
      <rect x="3" y="17" width="4" height="4" rx="1" />
      <rect x="17" y="3" width="4" height="4" rx="1" />
    </Svg>
  );
}

export function EditIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 20l5-1L19.5 8.5a2.1 2.1 0 00-3-3L6 16z" />
      <path d="M13.5 6.5l4 4" />
      <path d="M6 16h4" />
    </Svg>
  );
}

export function CutoutIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="6.5" cy="6.5" r="2.5" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <path d="M8.6 8.2L20 18M8.6 15.8L20 6" />
    </Svg>
  );
}

export function WandIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5 19L15 9" />
      <path d="M14 4v3M12.5 5.5h3M19 10v3M17.5 11.5h3M9 3v2M8 4h2" />
    </Svg>
  );
}

export function UploadIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 15v4a1 1 0 001 1h14a1 1 0 001-1v-4" />
    </Svg>
  );
}

export function DownloadIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 4v12M7 11l5 5 5-5" />
      <path d="M4 19h16" />
    </Svg>
  );
}

export function EyeIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </Svg>
  );
}

export function EyeOffIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 4l16 16" />
      <path d="M9.9 5.8A9.7 9.7 0 0112 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 01-3 3.8M6.2 7.6A15.7 15.7 0 002.5 12S6 18.5 12 18.5a9 9 0 003.4-.7" />
    </Svg>
  );
}

export function ChevronUpIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M6 15l6-6 6 6" />
    </Svg>
  );
}

export function ChevronDownIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M6 9l6 6 6-6" />
    </Svg>
  );
}

export function TrashIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
    </Svg>
  );
}

export function PanelIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
    </Svg>
  );
}

export function CloseIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

export function AlertIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 3.5l9.5 16.5h-19z" />
      <path d="M12 10v4.5M12 17.2v.1" />
    </Svg>
  );
}

export function ImageIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M21 16l-5-5-8 8" />
    </Svg>
  );
}

export function SpinnerIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
      className={`animate-spin ${className ?? ""}`}
    >
      <path d="M12 3a9 9 0 019 9" />
      <circle cx="12" cy="12" r="9" opacity="0.2" />
    </svg>
  );
}

import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function IconFrame({ className, children, ...props }: IconProps) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {children}
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M3 8.5l3.2 3L13 4.5" />
    </IconFrame>
  );
}

export function BlockedIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <rect x="3" y="3" width="10" height="10" />
      <path d="M5 11L11 5" />
    </IconFrame>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 4.5V8l2.5 1.5" />
    </IconFrame>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <rect x="3" y="3" width="10" height="10" />
      <path d="M8 7v3.5" />
      <path d="M8 5.2v.4" />
    </IconFrame>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <rect x="5.5" y="5.5" width="7" height="7" />
      <path d="M10.5 5.5V3.5h-7v7h2" />
    </IconFrame>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </IconFrame>
  );
}

export function NetworkIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="8" cy="8" r="5" />
      <path d="M3 8h10M8 3c2 1.5 2 8.5 0 10M8 3c-2 1.5-2 8.5 0 10" />
    </IconFrame>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M8 3v10M3 8h10" />
    </IconFrame>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M5.5 4v8M10.5 4v8" />
    </IconFrame>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M5 3.5l7 4.5-7 4.5z" />
    </IconFrame>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <rect x="3.5" y="7" width="9" height="6" rx="1.5" />
      <path d="M5.5 7V5.5a2.5 2.5 0 015 0V7" />
    </IconFrame>
  );
}

export function ShieldIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path d="M8 2.5l5 2v4c0 2.7-2.1 4.5-5 5.5-2.9-1-5-2.8-5-5.5v-4l5-2z" />
      <path d="M6 8l1.5 1.5L10.2 6.8" />
    </IconFrame>
  );
}

export function UsersIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="6" cy="5.5" r="2" />
      <path d="M2.5 13c0-2.1 1.6-3.5 3.5-3.5s3.5 1.4 3.5 3.5" />
      <path d="M10.5 4.2a2 2 0 010 3.8" />
      <path d="M11.5 9.8c1.2.4 2 1.5 2 3.2" />
    </IconFrame>
  );
}

export function ScanIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="7" cy="7" r="3.5" />
      <path d="M9.7 9.7L13 13" />
    </IconFrame>
  );
}

import type { ReactNode } from "react";
import { BlockedIcon, CheckIcon, ClockIcon, InfoIcon } from "./icons";

export type StatusTone = "clean" | "dirty" | "wait" | "neutral" | "brand";

const toneClasses: Record<StatusTone, string> = {
  clean: "border-status-clean/40 text-status-clean",
  dirty: "border-status-dirty/40 text-status-dirty",
  wait: "border-status-wait/40 text-status-wait",
  neutral: "border-rule text-ink-muted",
  brand: "border-brand-ink/40 text-brand-ink",
};

function ToneIcon({ tone }: { tone: StatusTone }) {
  if (tone === "clean") return <CheckIcon className="h-3.5 w-3.5 shrink-0" />;
  if (tone === "dirty") return <BlockedIcon className="h-3.5 w-3.5 shrink-0" />;
  if (tone === "wait") return <ClockIcon className="h-3.5 w-3.5 shrink-0" />;
  if (tone === "brand") return <CheckIcon className="h-3.5 w-3.5 shrink-0" />;
  return <InfoIcon className="h-3.5 w-3.5 shrink-0" />;
}

export function StatusPill({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-chip border bg-canvas px-2 py-1 text-xs font-medium ${toneClasses[tone]} ${className}`.trim()}
    >
      <ToneIcon tone={tone} />
      <span>{children}</span>
    </span>
  );
}

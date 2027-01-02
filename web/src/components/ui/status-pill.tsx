import type { ReactNode } from "react";
import { BlockedIcon, CheckIcon, ClockIcon, InfoIcon } from "./icons";

export type StatusTone = "clean" | "dirty" | "wait" | "neutral" | "brand";

const toneClasses: Record<StatusTone, string> = {
  clean: "border-status-clean/20 bg-status-clean/10 text-status-clean",
  dirty: "border-status-dirty/20 bg-status-dirty/10 text-status-dirty",
  wait: "border-status-wait/25 bg-status-wait/10 text-status-wait",
  neutral: "border-rule bg-surface-tint text-ink-muted",
  brand: "border-accent/50 bg-accent-soft text-brand-ink",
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
      className={`inline-flex items-center gap-1.5 rounded-chip border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${toneClasses[tone]} ${className}`.trim()}
    >
      <ToneIcon tone={tone} />
      <span>{children}</span>
    </span>
  );
}

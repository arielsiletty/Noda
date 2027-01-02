import type { ReactNode } from "react";
import { BlockedIcon, CheckIcon, InfoIcon } from "./icons";
import { StatusPill } from "./status-pill";

export type LampStatus = "idle" | "clean" | "tainted";

const config = {
  idle: {
    title: "Awaiting screening",
    detail: "Screen a deposit to reveal a clean or tainted result.",
    tile: "bg-surface-tint text-ink-muted",
    color: "text-ink",
    Icon: InfoIcon,
  },
  clean: {
    title: "Clean",
    detail: "Within the dust threshold.",
    tile: "bg-status-clean/10 text-status-clean",
    color: "text-status-clean",
    Icon: CheckIcon,
  },
  tainted: {
    title: "Tainted",
    detail: "Blocked. The transfer carries value above the dust threshold.",
    tile: "bg-status-dirty/10 text-status-dirty",
    color: "text-status-dirty",
    Icon: BlockedIcon,
  },
} as const;

export function Lamp({
  status,
  title,
  detail,
  timestamp,
  stale = false,
  staleDetail,
  action,
  className = "",
}: {
  status: LampStatus;
  title?: string;
  detail?: string;
  timestamp?: string;
  stale?: boolean;
  staleDetail?: string;
  action?: ReactNode;
  className?: string;
}) {
  const item = config[status];
  const Icon = item.Icon;

  return (
    <section
      aria-live="polite"
      className={`flex flex-col gap-5 rounded-card border border-rule bg-surface p-5 shadow-card sm:p-6 ${className}`.trim()}
    >
      <div className="flex items-start gap-4">
        <span
          className={`flex size-12 shrink-0 items-center justify-center rounded-2xl ${item.tile}`}
        >
          <Icon className="h-6 w-6" />
        </span>
        <div className="min-w-0 pt-0.5">
          <p
            className={`text-xl leading-tight font-semibold tracking-tight ${item.color}`}
          >
            {title ?? item.title}
          </p>
          <p className="mt-1.5 max-w-prose text-sm text-ink-muted">
            {detail ?? item.detail}
          </p>
        </div>
      </div>

      {stale ? (
        <div className="flex flex-col gap-2 border-t border-rule pt-4">
          <StatusPill tone="wait" className="self-start">
            Stale result
          </StatusPill>
          <p className="text-sm text-ink">
            {staleDetail ??
              "A later transfer changed this state. Screen again for a current result."}
          </p>
        </div>
      ) : null}

      {timestamp || action ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
          {timestamp ? (
            <p className="text-xs text-ink-muted">{timestamp}</p>
          ) : (
            <span />
          )}
          {action}
        </div>
      ) : null}
    </section>
  );
}

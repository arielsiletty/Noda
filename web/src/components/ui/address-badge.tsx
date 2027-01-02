"use client";

import { truncateHex } from "@/lib/format";
import { CopyIcon } from "./icons";
import { useCopy } from "./use-copy";

export function AddressBadge({
  address,
  head = 6,
  tail = 4,
  showCopy = true,
  className = "",
}: {
  address: string;
  head?: number;
  tail?: number;
  showCopy?: boolean;
  className?: string;
}) {
  const { status, copy } = useCopy();
  const short = truncateHex(address, head, tail);

  return (
    <span
      className={`inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5 ${className}`.trim()}
    >
      <span
        className="min-w-0 font-mono text-sm break-all text-ink"
        title={address}
      >
        {short}
      </span>
      {showCopy ? (
        <button
          type="button"
          onClick={() => copy(address)}
          aria-label={`Copy address ${short}`}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-control border border-rule bg-surface px-2 text-xs font-semibold text-ink-muted transition-colors duration-150 hover:bg-surface-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
        >
          <CopyIcon className="h-3.5 w-3.5" />
          <span aria-live="polite">
            {status === "copied"
              ? "Copied"
              : status === "failed"
                ? "Failed"
                : "Copy"}
          </span>
        </button>
      ) : null}
    </span>
  );
}

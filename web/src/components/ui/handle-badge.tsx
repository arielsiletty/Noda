"use client";

import { useId, useState } from "react";
import { truncateHex } from "@/lib/format";
import { CopyIcon } from "./icons";
import { useCopy } from "./use-copy";

export function HandleBadge({
  handle,
  head = 6,
  tail = 4,
  className = "",
}: {
  handle?: string;
  head?: number;
  tail?: number;
  className?: string;
}) {
  const { status, copy } = useCopy();
  const [open, setOpen] = useState(false);
  const explanationId = useId();

  if (!handle || /^0x0+$/i.test(handle)) {
    return <span className="text-sm text-ink-muted">No handle yet</span>;
  }

  const short = truncateHex(handle, head, tail);

  return (
    <span
      className={`inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5 ${className}`.trim()}
    >
      <span
        className="min-w-0 font-mono text-sm break-all text-ink"
        title={handle}
      >
        {short}
      </span>
      <button
        type="button"
        onClick={() => copy(handle)}
        aria-label={`Copy handle ${short}`}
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
      <button
        type="button"
        aria-expanded={open}
        aria-controls={explanationId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-control border border-transparent px-2 text-xs font-semibold text-ink-muted underline underline-offset-2 transition-colors duration-150 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
      >
        What is this?
      </button>
      {open ? (
        <span
          id={explanationId}
          className="w-full rounded-chip border border-rule bg-surface px-3 py-2 text-xs text-ink-muted"
        >
          This is a public reference to an encrypted value. Only the account
          authorized by the contract can decrypt it.
        </span>
      ) : null}
    </span>
  );
}

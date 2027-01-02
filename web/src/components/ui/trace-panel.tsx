"use client";

import { useEffect, type ReactNode } from "react";
import { CloseIcon } from "./icons";

export type TracePanelItem = {
  label: string;
  value: ReactNode;
};

export function TracePanel({
  eyebrow,
  title,
  status,
  items,
  emptyMessage = "Select a node or edge to inspect its public metadata.",
  onClose,
  className = "",
}: {
  eyebrow?: string;
  title: string;
  status?: ReactNode;
  items: TracePanelItem[];
  emptyMessage?: string;
  onClose?: () => void;
  className?: string;
}) {
  useEffect(() => {
    if (!onClose) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose?.();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <aside
      aria-label="Trace details"
      className={`rounded-card border border-rule bg-surface p-4 shadow-card ${className}`.trim()}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {eyebrow ? (
            <p className="text-xs font-medium text-ink-muted">{eyebrow}</p>
          ) : null}
          <h2 className="text-base font-semibold break-words text-ink">
            {title}
          </h2>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-control border border-rule bg-surface text-ink-muted transition-colors duration-150 hover:bg-surface-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {status ? <div className="mt-3">{status}</div> : null}

      {items.length > 0 ? (
        <dl className="mt-4 flex flex-col divide-y divide-rule border-t border-rule">
          {items.map((item, index) => (
            <div
              key={`${item.label}-${index}`}
              className="flex flex-col gap-1 py-3"
            >
              <dt className="text-xs font-medium text-ink-muted">
                {item.label}
              </dt>
              <dd className="min-w-0 text-sm break-words text-ink">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-4 border-t border-rule pt-3 text-sm text-ink-muted">
          {emptyMessage}
        </p>
      )}
    </aside>
  );
}

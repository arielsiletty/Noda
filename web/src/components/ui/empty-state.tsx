import type { ReactNode } from "react";

export function EmptyState({
  title,
  description,
  action,
  variant = "boxed",
  className = "",
}: {
  title: string;
  description: string;
  action?: ReactNode;
  variant?: "boxed" | "plain";
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-start gap-2 ${
        variant === "boxed"
          ? "rounded-card border border-rule bg-canvas px-6 py-8"
          : ""
      } ${className}`.trim()}
    >
      <p className="text-xl font-semibold text-ink">{title}</p>
      <p className="max-w-prose text-sm text-ink-muted">{description}</p>
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}

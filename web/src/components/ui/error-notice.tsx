import type { ReactNode } from "react";
import { BlockedIcon } from "./icons";

export function ErrorNotice({
  title = "Something went wrong",
  children,
  action,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-col gap-2 rounded-card border border-status-dirty/25 bg-status-dirty/5 p-4 ${className}`.trim()}
    >
      <div className="flex items-start gap-2">
        <BlockedIcon className="mt-0.5 h-4 w-4 shrink-0 text-status-dirty" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-status-dirty">{title}</p>
          <div className="mt-1 text-sm text-ink">{children}</div>
        </div>
      </div>
      {action ? <div className="pl-6">{action}</div> : null}
    </div>
  );
}

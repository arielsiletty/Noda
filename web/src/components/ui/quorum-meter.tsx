export function QuorumMeter({
  approvals,
  threshold,
  total,
  label,
  neededLabel,
  metLabel = "Threshold met",
  className = "",
}: {
  approvals: number;
  threshold: number;
  total: number;
  label?: string;
  neededLabel?: string;
  metLabel?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(approvals, total));
  const met = approvals >= threshold;
  const percent = total > 0 ? (clamped / total) * 100 : 0;

  return (
    <div className={`flex flex-col gap-2 ${className}`.trim()}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-sm font-semibold text-ink tabular-nums">
          {approvals}/{total} approved
        </p>
        <p
          className={`text-sm tabular-nums ${
            met ? "font-medium text-status-clean" : "text-ink-muted"
          }`}
        >
          {met ? metLabel : (neededLabel ?? `Needs ${threshold}/${total}`)}
        </p>
      </div>
      <div
        role="meter"
        aria-label={label ?? "Approval quorum"}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={clamped}
        aria-valuetext={`${approvals} of ${total} approvals, ${threshold} needed`}
        className="h-2 w-full overflow-hidden rounded-full bg-surface-tint ring-1 ring-rule/70"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-150 motion-reduce:transition-none ${
            met ? "bg-status-clean" : "bg-highlight"
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

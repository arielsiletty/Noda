export function Spinner({
  label = "Loading",
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 text-sm text-ink-muted ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className="h-4 w-4 shrink-0 rounded-full border-2 border-rule border-t-brand-ink motion-safe:animate-spin"
      />
      <span>{label}</span>
    </span>
  );
}

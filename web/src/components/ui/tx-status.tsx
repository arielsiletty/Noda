import { BlockedIcon, CheckIcon, ClockIcon } from "./icons";
import { ErrorNotice } from "./error-notice";

export type TxStatusState =
  | "encrypting"
  | "confirming"
  | "pending"
  | "pending-decryption"
  | "done"
  | "failed";

type FailedStep = "encrypting" | "confirming" | "pending";

export type TxStatusVariant =
  "decryption" | "transfer" | "action" | "screening";

const stepSets = {
  decryption: [
    { key: "encrypting", label: "Encrypting" },
    { key: "confirming", label: "Confirming" },
    { key: "pending-decryption", label: "Pending decryption" },
    { key: "done", label: "Done" },
  ],
  transfer: [
    { key: "encrypting", label: "Encrypting" },
    { key: "confirming", label: "Confirming" },
    { key: "pending", label: "Pending" },
    { key: "done", label: "Confirmed" },
  ],
  action: [
    { key: "confirming", label: "Confirming" },
    { key: "pending", label: "Pending" },
    { key: "done", label: "Confirmed" },
  ],
  screening: [
    { key: "confirming", label: "Confirming" },
    { key: "pending-decryption", label: "Pending decryption" },
    { key: "done", label: "Done" },
  ],
} as const;

export function TxStatus({
  state,
  failedAt,
  error,
  errorTitle = "Transaction failed",
  variant = "decryption",
  className = "",
}: {
  state: TxStatusState;
  failedAt?: FailedStep;
  error?: string;
  errorTitle?: string;
  variant?: TxStatusVariant;
  className?: string;
}) {
  const steps = stepSets[variant];
  const canonicalState =
    variant === "transfer" && state === "pending-decryption"
      ? "pending"
      : (variant === "decryption" || variant === "screening") &&
          state === "pending"
        ? "pending-decryption"
        : state;
  const canonicalFailedAt =
    failedAt === "pending" &&
    (variant === "decryption" || variant === "screening")
      ? "pending-decryption"
      : failedAt;
  const activeIndex =
    canonicalState === "failed"
      ? -1
      : steps.findIndex((step) => step.key === canonicalState);
  const failedIndex = canonicalFailedAt
    ? steps.findIndex((step) => step.key === canonicalFailedAt)
    : -1;

  return (
    <div className={`flex flex-col gap-3 ${className}`.trim()}>
      <ol
        aria-label="Transaction progress"
        className="flex flex-wrap items-center gap-x-2 gap-y-2"
      >
        {steps.map((step, index) => {
          const isCurrent =
            canonicalState !== "done" &&
            canonicalState !== "failed" &&
            activeIndex === index;
          const isComplete =
            canonicalState === "done" ||
            activeIndex > index ||
            (canonicalState === "failed" && failedIndex > index);
          const isFailed = canonicalState === "failed" && index === failedIndex;

          let tone = "border-rule text-ink-muted";
          let icon = null;

          if (isFailed) {
            tone =
              "border-status-dirty/25 bg-status-dirty/10 text-status-dirty";
            icon = <BlockedIcon className="h-3.5 w-3.5 shrink-0" />;
          } else if (isCurrent) {
            tone = "border-accent/50 bg-accent-soft text-brand-deep";
            icon = <ClockIcon className="h-3.5 w-3.5 shrink-0" />;
          } else if (isComplete) {
            tone = "border-rule bg-surface-tint text-ink-muted";
            icon = <CheckIcon className="h-3.5 w-3.5 shrink-0" />;
          }

          return (
            <li key={step.key} className="flex items-center gap-2">
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  className="hidden h-px w-4 bg-rule sm:block"
                />
              ) : null}
              <span
                aria-current={isCurrent || isFailed ? "step" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-chip border px-2 py-1 text-xs font-medium ${tone}`}
              >
                {icon}
                <span>{isFailed ? "Failed" : step.label}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {canonicalState === "failed" ? (
        <ErrorNotice title={errorTitle}>
          {error ??
            "The transaction did not complete. Check your wallet and try again."}
        </ErrorNotice>
      ) : null}
    </div>
  );
}

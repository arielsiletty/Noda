import { BlockedIcon, CheckIcon, ClockIcon } from "./icons";
import { ErrorNotice } from "./error-notice";

export type TxStatusState =
  "encrypting" | "confirming" | "pending-decryption" | "done" | "failed";

type FailedStep = "encrypting" | "confirming" | "pending-decryption";

const steps = [
  { key: "encrypting", label: "Encrypting" },
  { key: "confirming", label: "Confirming" },
  { key: "pending-decryption", label: "Pending decryption" },
  { key: "done", label: "Done" },
] as const;

export function TxStatus({
  state,
  failedAt,
  error,
  className = "",
}: {
  state: TxStatusState;
  failedAt?: FailedStep;
  error?: string;
  className?: string;
}) {
  const activeIndex = steps.findIndex((step) => step.key === state);
  const failedIndex = failedAt
    ? steps.findIndex((step) => step.key === failedAt)
    : -1;

  return (
    <div className={`flex flex-col gap-3 ${className}`.trim()}>
      <ol
        aria-label="Transaction progress"
        className="flex flex-wrap items-center gap-x-2 gap-y-2"
      >
        {steps.map((step, index) => {
          const isCurrent = state !== "done" && activeIndex === index;
          const isComplete =
            state === "done" ||
            activeIndex > index ||
            (state === "failed" && failedIndex > index);
          const isFailed = state === "failed" && index === failedIndex;

          let tone = "border-rule text-ink-muted";
          let icon = null;

          if (isFailed) {
            tone = "border-status-dirty bg-canvas text-status-dirty";
            icon = <BlockedIcon className="h-3.5 w-3.5 shrink-0" />;
          } else if (isCurrent) {
            tone = "border-brand-ink bg-canvas text-ink";
            icon = <ClockIcon className="h-3.5 w-3.5 shrink-0" />;
          } else if (isComplete) {
            tone = "border-rule bg-canvas text-ink-muted";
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
                aria-current={isCurrent ? "step" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-chip border px-2 py-1 text-xs font-medium ${tone}`}
              >
                {icon}
                <span>{step.label}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {state === "failed" ? (
        <ErrorNotice title="Transaction failed">
          {error ??
            "The transaction did not complete. Check your wallet and try again."}
        </ErrorNotice>
      ) : null}
    </div>
  );
}

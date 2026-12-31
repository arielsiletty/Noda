"use client";

import { Button, type ButtonVariant } from "./button";
import { ErrorNotice } from "./error-notice";
import { Spinner } from "./spinner";

export type EncryptedValueState = "hidden" | "pending" | "revealed" | "error";

export function EncryptedValue({
  state,
  value,
  suffix,
  onReveal,
  onHide,
  revealLabel = "Reveal",
  hideLabel = "Hide",
  revealVariant = "primary",
  pendingLabel = "Decryption pending",
  errorMessage = "Could not decrypt this value. Try again.",
  className = "",
  valueClassName = "",
}: {
  state: EncryptedValueState;
  value?: string;
  suffix?: string;
  onReveal?: () => void;
  onHide?: () => void;
  revealLabel?: string;
  hideLabel?: string;
  revealVariant?: ButtonVariant;
  pendingLabel?: string;
  errorMessage?: string;
  className?: string;
  valueClassName?: string;
}) {
  const masked = state !== "revealed";

  return (
    <div className={`flex flex-col gap-3 ${className}`.trim()}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          aria-label={
            state === "hidden"
              ? "Encrypted value hidden"
              : state === "pending"
                ? "Decryption pending"
                : undefined
          }
          className={`tabular-nums ${
            masked
              ? "border-b border-dashed border-ink-muted text-ink-muted"
              : "text-ink"
          } ${valueClassName}`.trim()}
        >
          {masked ? "••••••" : (value ?? "0")}
        </span>
        {suffix ? (
          <span className="text-base font-medium text-ink-muted">{suffix}</span>
        ) : null}
      </div>

      {state === "hidden" && onReveal ? (
        <div>
          <Button variant={revealVariant} onClick={onReveal}>
            {revealLabel}
          </Button>
        </div>
      ) : null}

      {state === "pending" ? <Spinner label={pendingLabel} /> : null}

      {state === "error" ? (
        <ErrorNotice
          title="Decryption failed"
          action={
            onReveal ? (
              <Button variant="secondary" onClick={onReveal}>
                Try again
              </Button>
            ) : undefined
          }
        >
          {errorMessage}
        </ErrorNotice>
      ) : null}

      {state === "revealed" && onHide ? (
        <div>
          <Button variant="secondary" onClick={onHide}>
            {hideLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

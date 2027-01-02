"use client";

import { useId, type ComponentPropsWithoutRef } from "react";

type InputProps = Omit<ComponentPropsWithoutRef<"input">, "id"> & {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
};

export function Input({
  id,
  label,
  hint,
  error,
  className = "",
  containerClassName = "",
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = error ? errorId : hintId;

  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`.trim()}>
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`min-h-11 w-full rounded-control border bg-surface px-3 py-2 text-base text-ink transition-colors duration-150 outline-none placeholder:text-ink-muted hover:border-rule-strong focus-visible:border-brand-ink focus-visible:ring-3 focus-visible:ring-brand-ink/20 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ${
          error ? "border-status-dirty" : "border-rule"
        } ${className}`.trim()}
        {...props}
      />
      {hint && !error ? (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-status-dirty">
          {error}
        </p>
      ) : null}
    </div>
  );
}

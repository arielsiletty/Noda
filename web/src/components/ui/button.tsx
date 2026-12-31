import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "quiet";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "border-accent bg-accent text-ink hover:border-ink active:border-ink active:bg-accent-soft",
  secondary:
    "border-rule bg-transparent text-ink hover:border-ink hover:bg-surface active:bg-canvas",
  danger:
    "border-status-dirty bg-transparent text-status-dirty hover:bg-surface active:bg-canvas",
  quiet:
    "border-transparent bg-transparent text-ink-muted hover:text-ink hover:bg-surface",
};

const baseClasses =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-control border px-4 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-not-allowed disabled:opacity-60";

export function buttonClassName({
  variant = "secondary",
  className = "",
}: {
  variant?: ButtonVariant;
  className?: string;
} = {}) {
  return `${baseClasses} ${variantClasses[variant]} ${className}`.trim();
}

type ButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: ButtonVariant;
};

export function Button({
  variant = "secondary",
  type = "button",
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClassName({ variant, className })}
      {...props}
    />
  );
}

type ButtonLinkProps = ComponentPropsWithoutRef<typeof Link> & {
  variant?: ButtonVariant;
};

export function ButtonLink({
  variant = "secondary",
  className = "",
  ...props
}: ButtonLinkProps) {
  return (
    <Link className={buttonClassName({ variant, className })} {...props} />
  );
}

import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "quiet";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "border-accent bg-accent text-brand-deep hover:brightness-105 active:translate-y-px active:brightness-95",
  secondary:
    "border-rule bg-surface text-ink hover:border-rule-strong hover:bg-surface-tint active:bg-accent-soft",
  danger:
    "border-status-dirty/30 bg-status-dirty/10 text-status-dirty hover:border-status-dirty/50 hover:bg-status-dirty/15 active:bg-status-dirty/20",
  quiet:
    "border-transparent bg-transparent text-brand-ink hover:bg-accent-soft hover:text-brand-deep active:bg-accent-soft",
};

const baseClasses =
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-control border px-4 text-sm font-medium whitespace-nowrap transition-[background-color,border-color,color,filter,transform] duration-150 outline-none select-none focus-visible:border-brand-ink focus-visible:ring-3 focus-visible:ring-brand-ink/20 motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0";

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

import type { ComponentPropsWithoutRef } from "react";

export function Card({
  className = "",
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={`rounded-card border border-rule bg-canvas ${className}`.trim()}
      {...props}
    />
  );
}

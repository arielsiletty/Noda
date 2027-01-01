"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/wallet", label: "Wallet" },
  { href: "/council", label: "Council Room" },
  { href: "/trace", label: "Trace Map" },
  { href: "/exchange", label: "Exchange Desk" },
  { href: "/explorer", label: "Public View" },
];

export function MainNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Primary">
      <ul className="-mb-px flex gap-1 overflow-x-auto">
        {links.map((link) => {
          const active =
            pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <li key={link.href} className="shrink-0">
              <Link
                href={link.href}
                prefetch={
                  link.href === "/wallet" || link.href === "/exchange"
                    ? false
                    : undefined
                }
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none ${
                  active
                    ? "border-brand-ink font-semibold text-ink"
                    : "border-transparent font-medium text-ink-muted hover:border-rule hover:text-ink"
                }`}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

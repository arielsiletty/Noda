"use client";

import {
  ArrowLeftRightIcon,
  GlobeIcon,
  LandmarkIcon,
  WalletIcon,
  WaypointsIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";

const ITEM =
  "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-brand-ink/20 motion-reduce:transition-none";
const ITEM_IDLE = "text-ink-muted hover:bg-surface-tint hover:text-ink";
const ITEM_ACTIVE = "bg-accent-soft text-brand-ink";

const NAV_GROUPS: Array<{
  label: string;
  links: Array<{
    href: string;
    label: string;
    icon: ComponentType<{ className?: string }>;
  }>;
}> = [
  {
    label: "Workspace",
    links: [
      { href: "/wallet", label: "Wallet", icon: WalletIcon },
      { href: "/council", label: "Council Room", icon: LandmarkIcon },
      { href: "/trace", label: "Trace Map", icon: WaypointsIcon },
      {
        href: "/exchange",
        label: "Exchange Desk",
        icon: ArrowLeftRightIcon,
      },
    ],
  },
  {
    label: "Public",
    links: [{ href: "/explorer", label: "Public View", icon: GlobeIcon }],
  },
];

function labelClass(rail: boolean): string {
  return [
    "whitespace-nowrap transition-[opacity,translate] duration-[180ms] ease-out motion-reduce:transition-none",
    rail
      ? "-translate-x-1 opacity-0"
      : "translate-x-0 opacity-100 delay-[90ms]",
  ].join(" ");
}

export function MainNav({
  rail = false,
  onNavigate,
}: {
  rail?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const label = labelClass(rail);

  return (
    <nav
      aria-label="Primary"
      className="no-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
    >
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p
            className={`px-3 pt-5 pb-1.5 text-[11px] font-medium tracking-wider text-ink-muted uppercase ${label}`}
          >
            {group.label}
          </p>
          <ul className="flex flex-col gap-0.5">
            {group.links.map((link) => {
              const active =
                pathname === link.href || pathname.startsWith(`${link.href}/`);
              const Icon = link.icon;
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    prefetch={
                      link.href === "/wallet" || link.href === "/exchange"
                        ? false
                        : undefined
                    }
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`${ITEM} ${active ? ITEM_ACTIVE : ITEM_IDLE}`}
                  >
                    <Icon className="size-[18px] shrink-0" />
                    <span className={label}>{link.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

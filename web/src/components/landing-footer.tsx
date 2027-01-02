import { ArrowUpIcon, GlobeIcon } from "lucide-react";
import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { STACK_ITEMS, StackLogo } from "@/components/brand/stack-logos";
import {
  CONTRACT_LABELS,
  contractAddresses,
  isConfiguredAddress,
} from "@/lib/contracts";

const BSCSCAN_TESTNET_URL = "https://testnet.bscscan.com";

const PRODUCT_LINKS = [
  { href: "/wallet", label: "Wallet" },
  { href: "/council", label: "Council Room" },
  { href: "/trace", label: "Trace Map" },
  { href: "/exchange", label: "Exchange Desk" },
  { href: "/explorer", label: "Public View" },
];

const CONTRACT_KEYS = ["usdcMock", "nodaToken", "council"] as const;

export function LandingFooter() {
  const contracts = CONTRACT_KEYS.flatMap((key) => {
    const address = contractAddresses[key];
    return isConfiguredAddress(address)
      ? [{ key, address, label: CONTRACT_LABELS[key] }]
      : [];
  });

  return (
    <footer className="relative z-10 border-t border-rule bg-surface/40">
      <div className="mx-auto grid w-full max-w-5xl gap-10 px-6 py-14 sm:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2">
            <LogoMark size={24} />
            <span className="text-lg font-semibold tracking-tight text-ink">
              Noda
            </span>
          </div>
          <p className="mt-3 max-w-xs text-sm leading-6 text-ink-muted">
            Confidential USDC on BNB Smart Chain. Amounts stay encrypted while
            transfer links remain public.
          </p>
          <ul className="mt-4 space-y-1.5 text-xs text-ink-muted">
            <li className="flex items-start gap-2">
              <GlobeIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>BNB Smart Chain, chain 97</span>
            </li>
            <li>Demonstration build</li>
            <li>No real value is involved</li>
          </ul>
        </div>

        <div>
          <p className="text-xs font-medium tracking-wider text-ink-muted uppercase">
            Product
          </p>
          <ul className="mt-3 space-y-2">
            {PRODUCT_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  prefetch={
                    link.href === "/wallet" || link.href === "/exchange"
                      ? false
                      : undefined
                  }
                  className="text-sm text-ink-muted transition-colors hover:text-ink"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="text-xs font-medium tracking-wider text-ink-muted uppercase">
            Stack
          </p>
          <ul className="mt-3 space-y-2">
            {STACK_ITEMS.map((item) => (
              <li key={item.key}>
                <a
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm text-ink-muted transition-colors hover:text-ink"
                >
                  <StackLogo item={item} size={20} />
                  {item.name}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="text-xs font-medium tracking-wider text-ink-muted uppercase">
            Contracts
          </p>
          {contracts.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {contracts.map((contract) => (
                <li key={contract.key}>
                  <a
                    href={`${BSCSCAN_TESTNET_URL}/address/${contract.address}`}
                    target="_blank"
                    rel="noreferrer"
                    title={contract.address}
                    className="text-sm text-ink-muted underline-offset-4 transition-colors hover:text-ink hover:underline"
                  >
                    {contract.label} on BscScan
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-ink-muted">
              Contract addresses are not configured in this build.
            </p>
          )}
        </div>
      </div>

      <div className="border-t border-rule">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-4 text-xs text-ink-muted">
          <p>Noda Ikut is a demonstration build. No real value is involved.</p>
          <a
            href="#top"
            className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-rule-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            Back to top
            <ArrowUpIcon className="size-3" />
          </a>
        </div>
      </div>
    </footer>
  );
}

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { ConnectButton } from "@/components/connect-button";
import { ContractConfigBanner } from "@/components/contract-config-banner";
import { MainNav } from "@/components/main-nav";
import { StatusPill } from "@/components/ui";
import { PersonaHint, PersonaSwitcher } from "@/features/demo";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="border-b border-rule bg-canvas">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-4 rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            <Image
              src="/logo.png"
              alt=""
              width={40}
              height={37}
              priority
              className="h-10 w-auto"
            />
            <span className="flex flex-col">
              <span className="text-base leading-tight font-semibold text-ink">
                Noda
              </span>
              <span className="text-xs text-ink-muted">
                Confidential USDC on testnet
              </span>
            </span>
          </Link>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div data-slot="persona-switcher">
              <PersonaSwitcher />
            </div>
            <StatusPill tone="neutral">
              BNB Smart Chain Testnet, chain 97
            </StatusPill>
            <ConnectButton />
          </div>
        </div>
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <MainNav />
        </div>
      </header>

      <PersonaHint />

      <ContractConfigBanner />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 focus:outline-none sm:px-6 sm:py-8 lg:py-10"
      >
        {children}
      </main>

      <footer className="border-t border-rule bg-canvas">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-1 px-4 py-6 text-sm text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>Noda Ikut is a testnet prototype. No real value is involved.</p>
          <p>BNB Smart Chain Testnet, chain 97</p>
        </div>
      </footer>
    </div>
  );
}

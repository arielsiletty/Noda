import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  EyeIcon,
  ExternalLinkIcon,
  GlobeIcon,
  LandmarkIcon,
  LockIcon,
  ScanIcon,
  SendIcon,
  ShieldIcon,
  UsersIcon,
  WalletIcon,
  WaypointsIcon,
} from "lucide-react";
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { FloatingDeco } from "@/components/brand/floating-deco";
import { LogoWordmark } from "@/components/brand/logo";
import { STACK, STACK_ITEMS, StackLogo } from "@/components/brand/stack-logos";
import { LandingFooter } from "@/components/landing-footer";
import { ButtonLink } from "@/components/ui";

type Step = {
  icon: ComponentType<{ className?: string }>;
  title: string;
  body: string;
  tint: string;
};

const STEPS: Step[] = [
  {
    icon: WalletIcon,
    title: "Wrap USDC",
    body: "Wrap USDC into nUSDC at a 1:1 rate. Your balance is encrypted on-chain.",
    tint: "bg-accent text-brand-deep",
  },
  {
    icon: SendIcon,
    title: "Transfer privately",
    body: "Send nUSDC with encrypted amounts. Any tainted portion is spent before clean funds.",
    tint: "bg-accent-soft text-brand-ink",
  },
  {
    icon: UsersIcon,
    title: "Council reviews",
    body: "Five council members open a case with 2 of 5 approvals and clear it with 3 of 5.",
    tint: "bg-secondary/15 text-secondary-ink",
  },
  {
    icon: ScanIcon,
    title: "Screen or prove clean",
    body: "Recipients screen incoming deposits. Owners can prove clean funds to a chosen verifier.",
    tint: "bg-growth/15 text-growth-ink",
  },
];

const FEATURES: Array<{
  icon: ComponentType<{ className?: string }>;
  iconClass: string;
  title: string;
  description: string;
  badge: string;
  href: string;
}> = [
  {
    icon: WalletIcon,
    iconClass: "bg-accent text-brand-deep",
    title: "Confidential balance",
    description:
      "Wrap, unwrap, send, and return tainted funds. Reveal your balance only when you choose.",
    badge: "Wallet",
    href: "/wallet",
  },
  {
    icon: ShieldIcon,
    iconClass: "bg-accent-soft text-brand-ink",
    title: "Dirty-first transfers",
    description:
      "A transfer spends any tainted portion first, so taint cannot be split away from clean funds.",
    badge: "Wallet",
    href: "/wallet",
  },
  {
    icon: LandmarkIcon,
    iconClass: "bg-secondary/15 text-secondary-ink",
    title: "Council cases",
    description:
      "Published thresholds approve cases and unwrap holds. Proposal history stays public.",
    badge: "Council Room",
    href: "/council",
  },
  {
    icon: WaypointsIcon,
    iconClass: "bg-growth/15 text-growth-ink",
    title: "Public trace map",
    description:
      "Follow transfer links and keeper cursors. Amounts and private taint never appear.",
    badge: "Trace Map",
    href: "/trace",
  },
  {
    icon: ArrowLeftRightIcon,
    iconClass: "bg-gold/15 text-gold-ink",
    title: "Exchange screening",
    description:
      "Recipients screen incoming deposits and reveal a clean or tainted result explicitly.",
    badge: "Exchange Desk",
    href: "/exchange",
  },
  {
    icon: GlobeIcon,
    iconClass: "bg-surface-tint text-ink",
    title: "Public ledger",
    description:
      "Read public transfers, cases, unwraps, and encrypted handles without connecting a wallet.",
    badge: "Public View",
    href: "/explorer",
  },
];

function NetworkBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-surface/80 px-3 py-1.5 text-xs font-medium text-ink-muted backdrop-blur">
      <StackLogo item={STACK.bnb} size={16} />
      BNB Smart Chain
    </span>
  );
}

function SectionHeading({
  id,
  title,
  caption,
}: {
  id?: string;
  title: string;
  caption: string;
}) {
  return (
    <div className="text-center">
      <h2
        id={id}
        className="text-3xl font-semibold tracking-tight text-balance text-ink sm:text-4xl"
      >
        {title}
      </h2>
      <p className="mx-auto mt-3 max-w-2xl text-ink-muted">{caption}</p>
    </div>
  );
}

function HeroDemoCard() {
  return (
    <div className="relative w-full max-w-sm shrink-0 rounded-3xl border border-rule bg-surface/90 p-5 text-left shadow-raised backdrop-blur">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
          Confidential balance
        </p>
        <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-brand-ink">
          <LockIcon className="size-3" />
          Encrypted
        </span>
      </div>
      <p className="mt-2 flex items-baseline gap-2 text-3xl font-semibold tracking-tight text-ink tabular-nums">
        <span aria-hidden="true">••••••</span>
        <span className="text-base font-normal text-ink-muted">nUSDC</span>
      </p>
      <div className="mt-4 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-tint">
        <div className="w-[42%] rounded-full bg-secondary" />
        <div className="relative flex-1 overflow-hidden rounded-full bg-gold">
          <span className="absolute inset-0 animate-liquid-shimmer bg-[linear-gradient(90deg,transparent,color-mix(in_oklch,white_45%,transparent),transparent)] bg-[length:200%_100%] motion-reduce:animate-none" />
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-ink-muted uppercase">
            <span className="size-2 rounded-full bg-secondary" />
            Public links
          </p>
          <p className="mt-1 text-sm font-medium text-ink">
            Addresses and transfers
          </p>
        </div>
        <div className="text-right">
          <p className="flex items-center justify-end gap-1.5 text-[11px] font-medium tracking-wider text-ink-muted uppercase">
            Private amounts
            <span className="size-2 rounded-full bg-gold" />
          </p>
          <p className="mt-1 text-sm font-medium text-gold-ink">Handles only</p>
        </div>
      </div>
      <dl className="mt-5 flex flex-col divide-y divide-rule border-t border-rule text-sm">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-ink-muted">Token</dt>
          <dd className="font-medium text-ink">nUSDC</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-ink-muted">Wrap rate</dt>
          <dd className="font-medium text-ink">1:1</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-ink-muted">Network</dt>
          <dd className="font-medium text-ink">BNB Smart Chain</dd>
        </div>
      </dl>
    </div>
  );
}

function TransferPreviewCard() {
  return (
    <div
      aria-hidden="true"
      className="w-full max-w-sm shrink-0 rounded-3xl border border-rule bg-surface/90 p-5 text-left shadow-raised backdrop-blur select-none"
    >
      <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
        Confidential transfer
      </p>
      <div className="mt-4 flex flex-col gap-3">
        <div className="rounded-2xl border border-rule bg-surface-tint/60 p-3.5">
          <p className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
            From
          </p>
          <p className="mt-1 font-mono text-sm text-ink">
            0x7a3f••••••••••••••••••••••••1c92
          </p>
        </div>
        <div className="flex justify-center">
          <span className="flex size-7 items-center justify-center rounded-full border border-rule bg-surface text-ink-muted">
            <ArrowRightIcon className="size-3.5 rotate-90" />
          </span>
        </div>
        <div className="rounded-2xl border border-rule bg-surface-tint/60 p-3.5">
          <p className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
            To
          </p>
          <p className="mt-1 font-mono text-sm text-ink">
            0x4c8d••••••••••••••••••••••••e51a
          </p>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-rule bg-surface p-3.5">
        <div>
          <p className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
            Amount
          </p>
          <p className="mt-0.5 text-lg font-semibold tracking-tight text-ink">
            ••••••{" "}
            <span className="text-sm font-normal text-ink-muted">nUSDC</span>
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-accent/50 bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-brand-ink">
          <LockIcon className="size-3" />
          Encrypted
        </span>
      </div>
      <div className="mt-4 flex h-10 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-medium text-brand-deep">
        Send nUSDC
        <SendIcon className="size-4" />
      </div>
      <p className="mt-3 text-xs text-ink-muted">
        Public ledger shows the transfer link and encrypted handles. Amounts
        stay private.
      </p>
    </div>
  );
}

function HeroSection() {
  return (
    <section className="relative flex min-h-svh items-center overflow-hidden px-6 py-16">
      <FloatingDeco side="both" />
      <div className="relative mx-auto flex w-full max-w-5xl flex-col items-center gap-12 lg:flex-row lg:justify-between">
        <div className="max-w-xl text-center lg:text-left">
          <h1 className="text-4xl font-semibold tracking-tight text-balance text-ink sm:text-5xl">
            Confidential USDC on BNB Smart Chain.
          </h1>
          <p className="mt-4 text-lg leading-7 text-ink-muted">
            Noda wraps USDC into nUSDC. The public ledger shows addresses,
            transfer links, and encrypted handles. Amounts stay encrypted.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
            <ButtonLink
              href="/wallet"
              variant="primary"
              prefetch={false}
              className="px-6"
            >
              Open wallet
            </ButtonLink>
            <ButtonLink href="/explorer" variant="secondary" className="px-6">
              View public ledger
            </ButtonLink>
          </div>
        </div>
        <HeroDemoCard />
      </div>
    </section>
  );
}

function HowItWorksSection() {
  return (
    <section id="how" className="mx-auto w-full max-w-5xl px-6 py-20">
      <SectionHeading
        title="How Noda works"
        caption="Four steps from USDC to a screened, traceable confidential transfer."
      />
      <div className="relative mt-14 grid gap-10 sm:grid-cols-4 sm:gap-6">
        <div
          aria-hidden="true"
          className="absolute top-7 right-[12.5%] left-[12.5%] hidden h-0.5 overflow-hidden rounded-full bg-rule sm:block"
        >
          <span className="absolute top-1/2 h-2 w-20 -translate-y-1/2 animate-flow-line rounded-full bg-[linear-gradient(90deg,transparent,var(--color-accent),transparent)] blur-[3px] motion-reduce:hidden" />
        </div>
        {STEPS.map((step, index) => (
          <div
            key={step.title}
            className="relative flex flex-col items-center text-center"
          >
            <span
              className={`relative z-10 flex size-14 items-center justify-center rounded-2xl ring-4 ring-canvas ${step.tint}`}
            >
              <step.icon className="size-6" />
            </span>
            <p className="mt-4 text-xs font-medium tracking-wider text-ink-muted uppercase">
              {String(index + 1).padStart(2, "0")}
            </p>
            <p className="mt-1 font-medium text-ink">{step.title}</p>
            <p className="mt-1 text-sm leading-6 text-ink-muted">{step.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function ProductPreviewSection() {
  return (
    <section className="relative overflow-hidden px-6 py-20">
      <div className="relative mx-auto flex w-full max-w-5xl flex-col items-center gap-12 lg:flex-row lg:justify-between">
        <div className="max-w-xl text-center lg:text-left">
          <h2 className="text-3xl font-semibold tracking-tight text-balance text-ink sm:text-4xl">
            Public links, private amounts.
          </h2>
          <p className="mt-3 text-ink-muted">
            Noda keeps the public ledger useful without publishing balances.
            Anyone can follow transfer links while amounts remain encrypted.
          </p>
          <ul className="mt-6 flex flex-col gap-3 text-left">
            {[
              "Dirty-first transfers spend tainted funds before clean ones.",
              "Recipients screen incoming deposits before crediting them.",
              "Wallet owners prove clean funds to a chosen verifier without revealing amounts.",
            ].map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 text-sm text-ink"
              >
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-growth/15 text-growth-ink">
                  <ShieldIcon className="size-3" />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
        <TransferPreviewCard />
      </div>
    </section>
  );
}

function FeatureGridSection() {
  return (
    <section id="product" className="relative overflow-hidden px-6 py-20">
      <FloatingDeco side="both" variant="alt" />
      <div className="relative mx-auto w-full max-w-5xl">
        <SectionHeading
          title="Built for every role"
          caption="Wallet holders, council members, exchange operators, and the public share one transparent ledger."
        />
        <div className="mt-12 grid gap-4 sm:grid-cols-3">
          {FEATURES.map((feature) => (
            <Link
              key={feature.title}
              href={feature.href}
              prefetch={
                feature.href === "/wallet" || feature.href === "/exchange"
                  ? false
                  : undefined
              }
              className="group flex flex-col items-center gap-3 rounded-2xl border border-rule bg-surface p-6 text-center transition-[transform,box-shadow,border-color] duration-150 outline-none hover:-translate-y-1 hover:border-brand-ink/40 hover:shadow-card focus-visible:ring-3 focus-visible:ring-brand-ink/20 motion-reduce:transition-none"
            >
              <span
                className={`flex size-16 shrink-0 items-center justify-center rounded-full ${feature.iconClass}`}
              >
                <feature.icon className="size-6" />
              </span>
              <div>
                <p className="font-medium text-ink">{feature.title}</p>
                <p className="mt-1 text-sm leading-6 text-ink-muted">
                  {feature.description}
                </p>
              </div>
              <span className="rounded-full border border-rule px-2.5 py-0.5 text-[10px] font-medium text-ink-muted">
                {feature.badge}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function EcosystemSection() {
  return (
    <section id="stack" className="mx-auto w-full max-w-5xl px-6 py-20">
      <SectionHeading
        title="The stack behind Noda"
        caption="Noda composes BNB Smart Chain, Zama encryption, USDC, OpenZeppelin contracts, and MetaMask wallets."
      />
      <div className="mt-12 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {STACK_ITEMS.map((item) => (
          <a
            key={item.key}
            href={item.href}
            target="_blank"
            rel="noreferrer"
            className="group flex flex-col items-center gap-3 rounded-2xl border border-rule bg-surface p-5 text-center transition-[transform,box-shadow,border-color] duration-150 outline-none hover:-translate-y-1 hover:border-brand-ink/40 hover:shadow-card focus-visible:ring-3 focus-visible:ring-brand-ink/20 motion-reduce:transition-none"
          >
            <StackLogo item={item} size={56} />
            <div>
              <p className="flex items-center justify-center gap-1 text-sm font-medium text-ink">
                {item.name}
                <ExternalLinkIcon className="size-3.5 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
              </p>
              <p className="mt-1 text-xs leading-5 text-ink-muted">
                {item.role}
              </p>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}

function ComparisonCard({
  variant,
  icon,
  label,
  value,
  body,
}: {
  variant: "muted" | "highlight";
  icon: ReactNode;
  label: string;
  value: string;
  body: string;
}) {
  if (variant === "muted") {
    return (
      <div className="rounded-3xl border border-rule bg-surface-tint/60 p-8">
        <span className="flex size-10 items-center justify-center rounded-full bg-surface-tint text-ink-muted">
          {icon}
        </span>
        <p className="mt-4 font-medium text-ink-muted">{label}</p>
        <p className="mt-2 text-4xl font-semibold tracking-tight text-ink-muted/60 tabular-nums">
          {value}
        </p>
        <p className="mt-3 text-sm leading-6 text-ink-muted">{body}</p>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-3xl border border-gold/40 bg-gold/5 p-8 shadow-card">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 animate-liquid-shimmer bg-[linear-gradient(115deg,transparent,color-mix(in_oklch,var(--color-gold)_18%,transparent),transparent)] bg-[length:200%_100%] motion-reduce:animate-none"
      />
      <span className="relative flex size-10 items-center justify-center rounded-full bg-gold/20 text-gold-ink">
        {icon}
      </span>
      <p className="relative mt-4 font-medium text-gold-ink">{label}</p>
      <p className="relative mt-2 text-4xl font-semibold tracking-tight text-gold-ink tabular-nums">
        {value}
      </p>
      <p className="relative mt-3 text-sm leading-6 text-ink-muted">{body}</p>
    </div>
  );
}

function ComparisonSection() {
  return (
    <section id="compare" className="mx-auto w-full max-w-4xl px-6 py-20">
      <SectionHeading
        title="Public ledger, private amounts"
        caption="The same transfer links are visible to everyone. Amounts and private taint stay encrypted."
      />
      <div className="mt-12 grid gap-4 sm:grid-cols-2">
        <ComparisonCard
          variant="muted"
          icon={<EyeIcon className="size-5" />}
          label="A standard token ledger"
          value="Visible"
          body="Every balance and transfer amount is readable by anyone. Tainted funds look the same as clean funds on-chain."
        />
        <ComparisonCard
          variant="highlight"
          icon={<LockIcon className="size-5" />}
          label="With Noda"
          value="••••••"
          body="Addresses, transfer links, and encrypted handles stay public. Only authorized accounts can decrypt amounts, and dirty-first transfers keep taint attached."
        />
      </div>
    </section>
  );
}

function FinalCtaSection() {
  return (
    <section className="relative flex min-h-svh items-center overflow-hidden px-6 py-24">
      <FloatingDeco side="both" variant="alt" />
      <div className="relative mx-auto w-full max-w-3xl text-center">
        <h2 className="text-3xl font-semibold tracking-tight text-balance text-ink sm:text-4xl">
          Try confidential USDC on BNB Smart Chain.
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-ink-muted">
          Connect a wallet on BNB Smart Chain and walk through wrap, transfer,
          screening, and council flows with demo personas.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink
            href="/wallet"
            variant="primary"
            prefetch={false}
            className="px-6"
          >
            Open wallet
          </ButtonLink>
          <ButtonLink href="/explorer" variant="secondary" className="px-6">
            View public ledger
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}

export default function HomePage() {
  return (
    <div id="top" className="relative flex min-h-svh flex-col overflow-hidden">
      <header className="relative z-10 flex items-center justify-between gap-4 px-6 py-4">
        <Link
          href="/"
          aria-label="Noda home"
          className="rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-brand-ink/20"
        >
          <LogoWordmark priority />
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-ink-muted sm:flex">
          <a href="#how" className="transition-colors hover:text-ink">
            How it works
          </a>
          <a href="#product" className="transition-colors hover:text-ink">
            Product
          </a>
          <a href="#stack" className="transition-colors hover:text-ink">
            Stack
          </a>
          <a href="#compare" className="transition-colors hover:text-ink">
            Compare
          </a>
        </nav>
        <NetworkBadge />
      </header>
      <main id="main-content" className="relative z-10 flex-1">
        <HeroSection />
        <HowItWorksSection />
        <ProductPreviewSection />
        <FeatureGridSection />
        <EcosystemSection />
        <ComparisonSection />
        <FinalCtaSection />
      </main>
      <LandingFooter />
    </div>
  );
}

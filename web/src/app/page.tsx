import { ButtonLink } from "@/components/ui";

const flow = [
  {
    title: "Confidential balance",
    description:
      "Wrap test USDC into nUSDC. Balances and transfer amounts stay encrypted on-chain, and only your wallet can decrypt your balance.",
  },
  {
    title: "Dirty-first transfers",
    description:
      "A transfer spends any tainted portion before clean funds, so taint cannot be split away from clean balances.",
  },
  {
    title: "Council cases",
    description:
      "Five council members can open a case on a transfer with 2 of 5 approvals and clear it with 3 of 5.",
  },
  {
    title: "Screening answer",
    description:
      "A recipient can screen an incoming transfer, and a wallet owner can prove clean funds to a chosen verifier without revealing the amount.",
  },
];

export default function HomePage() {
  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-5">
        <h1 className="max-w-3xl text-2xl font-semibold tracking-tight text-ink sm:text-4xl">
          Confidential USDC on BNB Smart Chain testnet.
        </h1>
        <p className="max-w-2xl text-base text-ink-muted">
          Noda wraps test USDC into nUSDC. The public ledger shows addresses,
          transfer links, and encrypted handles. Amounts stay encrypted.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href="/wallet" variant="primary" prefetch={false}>
            Open wallet
          </ButtonLink>
          <ButtonLink href="/explorer" variant="secondary">
            View public ledger
          </ButtonLink>
        </div>
      </section>

      <section
        aria-labelledby="product-rules"
        className="border-t border-rule pt-6"
      >
        <h2 id="product-rules" className="text-xl font-semibold text-ink">
          How the ledger stays useful
        </h2>
        <dl className="mt-4 divide-y divide-rule border-y border-rule">
          {flow.map((item) => (
            <div
              key={item.title}
              className="grid gap-1 py-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-6"
            >
              <dt className="text-base font-semibold text-ink">{item.title}</dt>
              <dd className="max-w-prose text-sm text-ink-muted">
                {item.description}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

import type { Metadata } from "next";
import { ScreenHeader } from "@/components/screen-header";
import { Card, EncryptedValue, HandleBadge, StatusPill } from "@/components/ui";

export const metadata: Metadata = {
  title: "Wallet",
};

export default function WalletPage() {
  return (
    <div className="flex flex-col gap-8">
      <ScreenHeader
        title="Wallet"
        description="Your confidential nUSDC balance, wrap and unwrap actions, and clean proof in one place."
      />

      <section
        aria-labelledby="balance-heading"
        className="flex flex-col gap-6 rounded-card border border-rule bg-canvas p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2
              id="balance-heading"
              className="text-base font-semibold text-ink"
            >
              Confidential balance
            </h2>
            <p className="text-sm text-ink-muted">
              Only the account authorized by the contract can decrypt this
              value.
            </p>
          </div>
          <StatusPill tone="neutral">Encrypted on-chain</StatusPill>
        </div>

        <EncryptedValue
          state="hidden"
          suffix="nUSDC"
          valueClassName="text-2xl font-semibold sm:text-4xl"
        />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule pt-4">
          <span className="text-sm font-medium text-ink-muted">
            Balance handle
          </span>
          <HandleBadge />
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="flex flex-col gap-3 p-6">
          <h2 className="text-base font-semibold text-ink">Wrap and send</h2>
          <p className="text-sm text-ink-muted">
            Approve test USDC, wrap it into nUSDC, and send encrypted transfers.
            Balances remain hidden until you choose to reveal them.
          </p>
        </Card>
        <Card className="flex flex-col gap-3 p-6">
          <h2 className="text-base font-semibold text-ink">
            Unwrap, return dirty, prove clean
          </h2>
          <p className="text-sm text-ink-muted">
            Request an unwrap with a delay, return tainted funds to quarantine,
            or share a clean proof with a verifier address.
          </p>
        </Card>
      </div>
    </div>
  );
}

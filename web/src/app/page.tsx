import { ConnectButton } from "@/components/connect-button";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-8 px-6 py-16">
      <div className="flex flex-col gap-4">
        <h1 className="text-4xl font-semibold tracking-tight">Noda</h1>
        <p className="max-w-prose text-base text-[#57515f]">
          Confidential USDC on BNB Smart Chain testnet. The web workspace is
          ready for the wallet, council, trace, exchange, and public ledger
          screens.
        </p>
      </div>
      <section className="flex flex-col gap-3 border-t border-[#dddddd] pt-6">
        <h2 className="text-xl font-semibold">Wallet connection</h2>
        <p className="max-w-prose text-sm text-[#57515f]">
          Connect an injected wallet on BNB Smart Chain Testnet, chain 97.
        </p>
        <ConnectButton />
      </section>
    </main>
  );
}

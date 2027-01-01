import type { Metadata } from "next";
import { ExchangeDesk, parseFreshnessWindowSeconds } from "@/features/exchange";
import { ZamaFeatureProvider } from "@/providers/zama-provider";

export const metadata: Metadata = {
  title: "Exchange Desk",
};

export default function ExchangePage() {
  return (
    <ZamaFeatureProvider>
      <ExchangeDesk
        configuredAddress={process.env.NEXT_PUBLIC_EXCHANGE_ADDRESS}
        proofFreshnessSeconds={parseFreshnessWindowSeconds(
          process.env.NEXT_PUBLIC_CLEAN_PROOF_FRESHNESS_SECONDS,
        )}
      />
    </ZamaFeatureProvider>
  );
}

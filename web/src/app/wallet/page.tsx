import type { Metadata } from "next";
import { WalletOverview } from "@/features/wallet";
import { ZamaFeatureProvider } from "@/providers/zama-provider";

export const metadata: Metadata = {
  title: "Wallet",
};

export default function WalletPage() {
  return (
    <ZamaFeatureProvider>
      <WalletOverview />
    </ZamaFeatureProvider>
  );
}

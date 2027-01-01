"use client";

import { ZamaProvider } from "@zama-fhe/react-sdk";
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { bscTestnet as bscTestnetFhe } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { type ReactNode, useState } from "react";
import { wagmiConfig } from "./providers";

export function ZamaFeatureProvider({ children }: { children: ReactNode }) {
  const [zamaConfig] = useState(() =>
    createZamaConfig({
      chains: [bscTestnetFhe],
      wagmiConfig,
      relayers: {
        [bscTestnetFhe.id]: web(),
      },
    }),
  );

  return <ZamaProvider config={zamaConfig}>{children}</ZamaProvider>;
}

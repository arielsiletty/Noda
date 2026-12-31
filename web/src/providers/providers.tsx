"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ZamaProvider } from "@zama-fhe/react-sdk";
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { bscTestnet as bscTestnetFhe } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { type ReactNode, useState } from "react";
import { WagmiProvider, createConfig, http, injected } from "wagmi";
import { bscTestnet } from "wagmi/chains";
import { PersonaProvider } from "@/features/demo/persona-context";

const rpcUrl =
  process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL ?? bscTestnetFhe.network;

const wagmiConfig = createConfig({
  chains: [bscTestnet],
  connectors: [injected()],
  transports: {
    [bscTestnet.id]: http(rpcUrl),
  },
  ssr: true,
});

const zamaConfig = createZamaConfig({
  chains: [bscTestnetFhe],
  wagmiConfig,
  relayers: {
    [bscTestnetFhe.id]: web(),
  },
});

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ZamaProvider config={zamaConfig}>
          <PersonaProvider>{children}</PersonaProvider>
        </ZamaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

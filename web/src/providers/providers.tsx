"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { WagmiProvider, createConfig, injected } from "wagmi";
import { bscTestnet } from "wagmi/chains";
import { PersonaProvider } from "@/features/demo/persona-context";
import { getBscTestnetTransport } from "@/lib/contracts/client";
import { DecryptionCacheReset } from "./decryption-state-reset";

export const wagmiConfig = createConfig({
  chains: [bscTestnet],
  connectors: [injected()],
  transports: {
    [bscTestnet.id]: getBscTestnetTransport(),
  },
  ssr: true,
});

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <PersonaProvider>
          <DecryptionCacheReset />
          {children}
        </PersonaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

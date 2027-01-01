"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useAccount } from "wagmi";
import { contractAddresses } from "@/lib/contracts";

export function decryptionScopeKey({
  chainId,
  address,
  tokenAddress,
  councilAddress,
  usdcAddress,
}: {
  chainId: number | undefined;
  address: string | undefined;
  tokenAddress: string;
  councilAddress: string;
  usdcAddress: string;
}): string {
  return [
    chainId ?? "none",
    address?.toLowerCase() ?? "none",
    tokenAddress.toLowerCase(),
    councilAddress.toLowerCase(),
    usdcAddress.toLowerCase(),
  ].join(":");
}

export function DecryptionCacheReset() {
  const queryClient = useQueryClient();
  const { address, chainId } = useAccount();
  const scope = decryptionScopeKey({
    chainId,
    address,
    tokenAddress: contractAddresses.nodaToken,
    councilAddress: contractAddresses.council,
    usdcAddress: contractAddresses.usdcMock,
  });
  const previousScope = useRef<string | null>(null);

  useEffect(() => {
    if (previousScope.current === null) {
      previousScope.current = scope;
      return;
    }
    if (previousScope.current === scope) return;
    previousScope.current = scope;
    queryClient.removeQueries({ queryKey: ["zama.decryption"] });
  }, [queryClient, scope]);

  return null;
}

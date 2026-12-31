"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { formatTokenAmount } from "@/lib/format";
import { isUsableHandle } from "./wallet-data";
import { useDecryptValues, useGrantPermit, useHasPermit } from "./wallet-zama";

type RevealState = "hidden" | "pending" | "revealed" | "error";

function clearValueToBigInt(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "string") {
    try {
      return BigInt(value);
    } catch {
      return null;
    }
  }
  return null;
}

export function useWalletBalanceReveal({
  tokenAddress,
  balanceHandle,
  decimals,
}: {
  tokenAddress: Address;
  balanceHandle: Hex;
  decimals: number;
}) {
  const queryClient = useQueryClient();
  const [requested, setRequested] = useState(false);
  const [permitReady, setPermitReady] = useState(false);
  const [permitError, setPermitError] = useState(false);
  const [retryingDecrypt, setRetryingDecrypt] = useState(false);

  const hasHandle = isUsableHandle(balanceHandle);
  const hasPermitQuery = useHasPermit(
    { contractAddresses: [tokenAddress] },
    { enabled: hasHandle, retry: false },
  );
  const grantPermit = useGrantPermit();
  const decryptInputs = useMemo(
    () =>
      hasHandle
        ? [{ encryptedValue: balanceHandle, contractAddress: tokenAddress }]
        : [],
    [balanceHandle, hasHandle, tokenAddress],
  );
  const decryptQuery = useDecryptValues(decryptInputs, {
    enabled: requested && permitReady,
    retry: false,
  });

  const decrypted = clearValueToBigInt(decryptQuery.data?.[balanceHandle]);
  const decryptError =
    requested &&
    permitReady &&
    ((decryptQuery.isError && !retryingDecrypt) ||
      (decryptQuery.data !== undefined && decrypted === null));
  const state: RevealState =
    permitError || decryptError
      ? "error"
      : decrypted !== null
        ? "revealed"
        : requested
          ? "pending"
          : "hidden";

  const pendingLabel =
    requested && !permitReady
      ? "Waiting for permit signature"
      : "Decryption pending";

  async function onReveal() {
    if (!hasHandle) return;
    setPermitError(false);
    setRequested(true);

    if (requested && permitReady) {
      setRetryingDecrypt(true);
      try {
        await decryptQuery.refetch();
      } catch {
        // Query state carries the error for the retry notice.
      } finally {
        setRetryingDecrypt(false);
      }
      return;
    }

    try {
      let allowed = hasPermitQuery.data;
      if (allowed === undefined) {
        const result = await hasPermitQuery.refetch();
        if (result.error) throw result.error;
        allowed = result.data === true;
      }
      if (!allowed) {
        await grantPermit.mutateAsync([tokenAddress]);
      }
      setPermitReady(true);
    } catch {
      setRequested(false);
      setPermitReady(false);
      setPermitError(true);
    }
  }

  function onHide() {
    setRequested(false);
    setPermitReady(false);
    setPermitError(false);
    setRetryingDecrypt(false);
    queryClient.removeQueries({ queryKey: ["zama.decryption"] });
  }

  return {
    state,
    rawValue: state === "revealed" ? decrypted : null,
    value:
      decrypted === null
        ? undefined
        : formatTokenAmount(decrypted, { decimals }),
    pendingLabel,
    errorMessage: permitError
      ? "The permit signature was not granted. Try again to authorize decryption."
      : "The relayer could not decrypt this balance. Try again.",
    onReveal,
    onHide,
  };
}

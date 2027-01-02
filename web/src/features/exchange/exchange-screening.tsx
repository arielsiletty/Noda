"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Address, Hash, Hex } from "viem";
import { useConfig } from "wagmi";
import { Button, HandleBadge, Lamp, Spinner, TxStatus } from "@/components/ui";
import { CopyIcon } from "@/components/ui/icons";
import { useCopy } from "@/components/ui/use-copy";
import {
  useDecryptValues,
  useGrantPermit,
  useHasPermit,
} from "@/features/wallet/wallet-zama";
import { deploymentStartBlock } from "@/lib/contracts";
import { formatTimestamp, truncateHex } from "@/lib/format";
import {
  SCREENING_STALENESS_NOTE,
  readLatestExchangeTraceActivity,
  type ExchangeDeposit,
} from "./exchange-data";
import {
  describeScreeningError,
  isScreeningHandle,
  screenTransfer,
} from "./exchange-transactions";

export type ExchangeScreeningResult = {
  clean: boolean;
  screenedAt: number;
  handle: Hex;
  transactionHash: Hash;
  screenedBlockNumber: bigint;
};

export type SessionScreeningResults = Record<string, ExchangeScreeningResult>;

type ScreeningFlow =
  | { phase: "idle" }
  | { phase: "confirming" }
  | { phase: "pending"; hash: Hash }
  | { phase: "decrypting"; hash: Hash; handle: Hex; blockNumber: bigint }
  | { phase: "done"; hash: Hash }
  | { phase: "failed"; stage: "confirming" | "pending"; message: string };

function decryptedBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") {
    if (value === 0n) return false;
    if (value === 1n) return true;
    return null;
  }
  if (typeof value === "number") {
    if (value === 0) return false;
    if (value === 1) return true;
    return null;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
  }
  return null;
}

export function TransactionHashBadge({ hash }: { hash: string }) {
  const { status, copy } = useCopy();
  const short = truncateHex(hash);

  return (
    <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
      <span
        className="min-w-0 font-mono text-sm break-all text-ink"
        title={hash}
      >
        {short}
      </span>
      <button
        type="button"
        onClick={() => copy(hash)}
        aria-label={`Copy transaction hash ${short}`}
        className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-control border border-rule bg-surface px-2 text-xs font-semibold text-ink-muted transition-colors duration-150 hover:bg-surface-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
      >
        <CopyIcon className="h-3.5 w-3.5" />
        <span aria-live="polite">
          {status === "copied"
            ? "Copied"
            : status === "failed"
              ? "Failed"
              : "Copy"}
        </span>
      </button>
    </span>
  );
}

function ScreeningDecrypt({
  tokenAddress,
  handle,
  onDecrypted,
  onErrorChange,
}: {
  tokenAddress: Address;
  handle: Hex;
  onDecrypted: (clean: boolean) => void;
  onErrorChange: (message: string | null) => void;
}) {
  const [requested, setRequested] = useState(false);
  const [permitReady, setPermitReady] = useState(false);
  const [permitError, setPermitError] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const hasHandle = isScreeningHandle(handle);
  const hasPermitQuery = useHasPermit(
    { contractAddresses: [tokenAddress] },
    { enabled: hasHandle, retry: false },
  );
  const grantPermit = useGrantPermit();
  const decryptInputs = useMemo(
    () =>
      hasHandle
        ? [{ encryptedValue: handle, contractAddress: tokenAddress }]
        : [],
    [handle, hasHandle, tokenAddress],
  );
  const decryptQuery = useDecryptValues(decryptInputs, {
    enabled: requested && permitReady,
    retry: false,
  });
  const { refetch: refetchDecrypt } = decryptQuery;
  const { data: hasPermitData, refetch: refetchHasPermit } = hasPermitQuery;
  const { mutateAsync: grantPermitAsync } = grantPermit;

  const decrypted = decryptedBoolean(decryptQuery.data?.[handle]);
  const decryptError =
    requested &&
    permitReady &&
    ((decryptQuery.isError && !retrying) ||
      (decryptQuery.data !== undefined && decrypted === null));
  const errorMessage = permitError
    ? "The permit signature was not granted. Try again to authorize decryption."
    : decryptError
      ? "Could not decrypt the screening result. Only the deposit recipient can read it. Check that this wallet is the recipient, then try again."
      : null;
  const pendingLabel =
    requested && !permitReady && !permitError
      ? "Waiting for permit signature"
      : "Checking deposit...";

  const onDecrypt = useCallback(async () => {
    if (!hasHandle) return;
    setPermitError(false);
    setRequested(true);

    if (requested && permitReady) {
      setRetrying(true);
      try {
        await refetchDecrypt();
      } catch {
        // Query state carries the error for the retry notice.
      } finally {
        setRetrying(false);
      }
      return;
    }

    try {
      let allowed = hasPermitData;
      if (allowed === undefined) {
        const permit = await refetchHasPermit();
        if (permit.error) throw permit.error;
        allowed = permit.data === true;
      }
      if (!allowed) {
        await grantPermitAsync([tokenAddress]);
      }
      setPermitReady(true);
    } catch {
      setRequested(false);
      setPermitReady(false);
      setPermitError(true);
    }
  }, [
    grantPermitAsync,
    hasHandle,
    hasPermitData,
    permitReady,
    refetchDecrypt,
    refetchHasPermit,
    requested,
    tokenAddress,
  ]);

  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void onDecrypt();
  }, [onDecrypt]);

  useEffect(() => {
    onErrorChange(errorMessage);
  }, [errorMessage, onErrorChange]);

  const deliveredRef = useRef(false);
  useEffect(() => {
    if (decrypted === null || deliveredRef.current) return;
    deliveredRef.current = true;
    onDecrypted(decrypted);
  }, [decrypted, onDecrypted]);

  if (errorMessage) {
    return (
      <div className="flex flex-col items-start gap-2">
        <Button
          variant="secondary"
          onClick={() => void onDecrypt()}
          disabled={retrying}
          aria-busy={retrying}
        >
          {retrying ? "Trying again..." : "Try again"}
        </Button>
      </div>
    );
  }

  if (decrypted !== null) return null;

  return <Spinner label={pendingLabel} />;
}

export function ExchangeScreeningPanel({
  deposit,
  tokenAddress,
  chainId,
  canScreen,
  result,
  onResult,
}: {
  deposit: ExchangeDeposit;
  tokenAddress: Address;
  chainId: number | undefined;
  canScreen: boolean;
  result: ExchangeScreeningResult | null;
  onResult: (transferId: bigint, result: ExchangeScreeningResult) => void;
}) {
  const config = useConfig();
  const [flow, setFlow] = useState<ScreeningFlow>({ phase: "idle" });
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const stageRef = useRef<"confirming" | "pending">("confirming");
  const transferIdText = deposit.transferId.toString();

  const activityQuery = useQuery({
    queryKey: [
      "exchange-screening-activity",
      chainId ?? "unconnected",
      tokenAddress,
      transferIdText,
      result?.screenedBlockNumber.toString() ?? "none",
    ],
    queryFn: () =>
      readLatestExchangeTraceActivity({
        tokenAddress,
        transferId: deposit.transferId,
        fromBlock: deploymentStartBlock,
      }),
    enabled: Boolean(result),
    staleTime: 15_000,
    retry: false,
  });

  const isStale = Boolean(
    result &&
    activityQuery.data &&
    activityQuery.data.blockNumber > result.screenedBlockNumber,
  );
  const busy =
    flow.phase === "confirming" ||
    flow.phase === "pending" ||
    flow.phase === "decrypting";

  async function onScreen() {
    if (!canScreen || busy) return;
    stageRef.current = "confirming";
    setDecryptError(null);
    setFlow({ phase: "confirming" });

    try {
      const { hash, screened, blockNumber } = await screenTransfer({
        config,
        chainId,
        tokenAddress,
        txId: deposit.transferId,
        onSubmitted: (submittedHash) => {
          stageRef.current = "pending";
          setFlow({ phase: "pending", hash: submittedHash });
        },
      });
      if (!screened) {
        setFlow({
          phase: "failed",
          stage: "pending",
          message:
            "The screening transaction confirmed, but its Screened event was not found in the receipt. Check the transaction hash and try again.",
        });
        return;
      }
      setFlow({
        phase: "decrypting",
        hash,
        handle: screened.clean,
        blockNumber,
      });
    } catch (error) {
      setFlow({
        phase: "failed",
        stage: stageRef.current,
        message: describeScreeningError(error),
      });
    }
  }

  const handleDecryptError = useCallback((message: string | null) => {
    setDecryptError(message);
  }, []);

  const handleDecrypted = useCallback(
    (clean: boolean) => {
      if (flow.phase !== "decrypting") return;
      onResult(deposit.transferId, {
        clean,
        screenedAt: Math.floor(Date.now() / 1000),
        handle: flow.handle,
        transactionHash: flow.hash,
        screenedBlockNumber: flow.blockNumber,
      });
      setFlow({ phase: "done", hash: flow.hash });
    },
    [deposit.transferId, flow, onResult],
  );

  const lampStatus = result ? (result.clean ? "clean" : "tainted") : "idle";
  const lampTitle = result
    ? result.clean
      ? "Clean: within dust limit"
      : "Tainted: do not credit"
    : `Transfer #${transferIdText} awaits screening`;
  const lampDetail = result
    ? result.clean
      ? "The deposit's taint was at or below the dust threshold when it was screened."
      : "The deposit's taint was above the dust threshold when it was screened. Do not credit this deposit."
    : "Screening results appear here only after an explicit action by the recipient wallet. Amounts are never shown.";

  const actionLabel =
    flow.phase === "confirming"
      ? "Confirm in wallet"
      : flow.phase === "pending" || flow.phase === "decrypting"
        ? "Screening..."
        : flow.phase === "failed"
          ? "Try again"
          : result
            ? "Re-screen"
            : "Screen deposit";

  let txStatus = null;
  if (flow.phase === "confirming") {
    txStatus = <TxStatus variant="screening" state="confirming" />;
  } else if (flow.phase === "pending") {
    txStatus = <TxStatus variant="screening" state="pending-decryption" />;
  } else if (flow.phase === "decrypting") {
    txStatus = decryptError ? (
      <TxStatus
        variant="screening"
        state="failed"
        failedAt="pending"
        error={decryptError}
        errorTitle="Could not decrypt screening result"
      />
    ) : (
      <TxStatus variant="screening" state="pending-decryption" />
    );
  } else if (flow.phase === "done") {
    txStatus = <TxStatus variant="screening" state="done" />;
  } else if (flow.phase === "failed") {
    txStatus = (
      <TxStatus
        variant="screening"
        state="failed"
        failedAt={flow.stage}
        error={flow.message}
        errorTitle="Screening failed"
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Lamp
        status={lampStatus}
        title={lampTitle}
        detail={lampDetail}
        timestamp={
          result ? `Screened ${formatTimestamp(result.screenedAt)}` : undefined
        }
        stale={isStale}
        staleDetail="A trace or case event happened after this screening. Re-screen for a current result."
        action={
          <Button
            variant="primary"
            onClick={() => void onScreen()}
            disabled={!canScreen || busy}
            aria-busy={busy}
          >
            {actionLabel}
          </Button>
        }
      />

      {txStatus}

      {flow.phase === "decrypting" ? (
        <ScreeningDecrypt
          key={flow.handle}
          tokenAddress={tokenAddress}
          handle={flow.handle}
          onDecrypted={handleDecrypted}
          onErrorChange={handleDecryptError}
        />
      ) : null}

      {result ? (
        <div className="flex flex-col gap-3 border-t border-rule pt-4">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs font-medium text-ink-muted">
                Screening handle
              </dt>
              <dd className="min-w-0">
                <HandleBadge handle={result.handle} />
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs font-medium text-ink-muted">
                Screening transaction
              </dt>
              <dd className="min-w-0">
                <TransactionHashBadge hash={result.transactionHash} />
              </dd>
            </div>
          </dl>

          <p className="max-w-2xl text-sm text-ink-muted">
            {SCREENING_STALENESS_NOTE}
          </p>

          {activityQuery.data ? (
            <p className="text-xs text-ink-muted">
              Latest trace activity:{" "}
              {formatTimestamp(activityQuery.data.timestamp)} (
              {activityQuery.data.kind === "traced" ? "trace" : "case opened"})
            </p>
          ) : null}

          {activityQuery.isError ? (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 text-xs text-ink-muted"
            >
              <span>Newer trace activity could not be checked.</span>
              <Button
                variant="quiet"
                onClick={() => void activityQuery.refetch()}
                disabled={activityQuery.isFetching}
              >
                {activityQuery.isFetching ? "Checking..." : "Check again"}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

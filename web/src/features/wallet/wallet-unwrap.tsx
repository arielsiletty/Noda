"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import type { Address, Hex } from "viem";
import { useConfig } from "wagmi";
import {
  Button,
  EmptyState,
  ErrorNotice,
  Input,
  Spinner,
  StatusPill,
  TxStatus,
  type StatusTone,
} from "@/components/ui";
import {
  formatTimestamp,
  formatTokenAmount,
  formatUsdc,
  truncateHex,
} from "@/lib/format";
import { readPendingUnwraps, type PendingUnwrap } from "./wallet-data";
import {
  assertWriteChain,
  describeWriteError,
  finalizeUnwrap,
  requestUnwrap,
  TransferEncryptionError,
  UnwrapDecryptionError,
  validateUnwrapAmount,
  type TransferStage,
} from "./wallet-transactions";
import { useDecryptPublicValues, useEncrypt } from "./wallet-zama";

const UINT64_MAX = (1n << 64n) - 1n;

type UnwrapFlow =
  | { phase: "idle" }
  | { phase: "encrypting" }
  | { phase: "confirming" }
  | { phase: "pending" }
  | { phase: "success"; requestId: Hex | null }
  | { phase: "error"; stage: TransferStage; message: string };

type FinalizeState =
  | { phase: "idle" }
  | { phase: "decrypting" }
  | { phase: "confirming" }
  | { phase: "pending" }
  | { phase: "error"; message: string };

type FinalizedUnwrap = {
  requestId: Hex;
  clearAmount: bigint;
};

export function formatUnwrapCountdown(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(remainingSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatUnwrapDelay(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe === 0) return "0 seconds";
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  if (minutes === 0) {
    return `${remainder} second${remainder === 1 ? "" : "s"}`;
  }
  if (remainder === 0) {
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  return `${minutes}m ${remainder}s`;
}

function parseClearUint64(value: unknown): bigint | null {
  if (typeof value === "bigint") {
    return value >= 0n && value <= UINT64_MAX ? value : null;
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    const amount = BigInt(value);
    return amount <= UINT64_MAX ? amount : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    try {
      const amount = BigInt(value);
      return amount >= 0n && amount <= UINT64_MAX ? amount : null;
    } catch {
      return null;
    }
  }
  return null;
}

function unwrapStatus(
  request: PendingUnwrap,
  unlockAt: number,
  nowSeconds: number,
): { tone: StatusTone; label: string } {
  if (request.held) {
    return { tone: "dirty", label: "Held by council" };
  }
  if (nowSeconds < unlockAt) {
    return {
      tone: "wait",
      label: `Waiting, unlocks in ${formatUnwrapCountdown(unlockAt - nowSeconds)}`,
    };
  }
  return { tone: "clean", label: "Ready to finalize" };
}

function PendingUnwrapRow({
  request,
  chainId,
  tokenAddress,
  unwrapDelay,
  nowSeconds,
  onRefreshStatus,
  onFinalized,
}: {
  request: PendingUnwrap;
  chainId: number;
  tokenAddress: Address;
  unwrapDelay: bigint;
  nowSeconds: number;
  onRefreshStatus: () => Promise<unknown> | void;
  onFinalized: (result: FinalizedUnwrap) => Promise<unknown> | void;
}) {
  const config = useConfig();
  const decryptPublic = useDecryptPublicValues();
  const [finalizeState, setFinalizeState] = useState<FinalizeState>({
    phase: "idle",
  });
  const unlockAt = request.requestedAt + Number(unwrapDelay);
  const status = unwrapStatus(request, unlockAt, nowSeconds);
  const busy =
    finalizeState.phase === "decrypting" ||
    finalizeState.phase === "confirming" ||
    finalizeState.phase === "pending";
  const locked = request.held || nowSeconds < unlockAt;

  async function onFinalize() {
    if (busy || locked) return;
    setFinalizeState({ phase: "decrypting" });

    try {
      let clearAmount: bigint | null = null;
      let decryptionProof: Hex | null = null;
      try {
        const decrypted = await decryptPublic.mutateAsync([request.requestId]);
        clearAmount = parseClearUint64(
          decrypted.clearValues[request.requestId],
        );
        if (
          typeof decrypted.decryptionProof === "string" &&
          /^0x[0-9a-fA-F]+$/.test(decrypted.decryptionProof)
        ) {
          decryptionProof = decrypted.decryptionProof as Hex;
        }
      } catch {
        throw new UnwrapDecryptionError();
      }
      if (clearAmount === null || decryptionProof === null) {
        throw new UnwrapDecryptionError();
      }

      setFinalizeState({ phase: "confirming" });
      await finalizeUnwrap({
        config,
        chainId,
        tokenAddress,
        requestId: request.requestId,
        clearAmount,
        decryptionProof,
        onSubmitted: () => setFinalizeState({ phase: "pending" }),
      });

      setFinalizeState({ phase: "idle" });
      await onFinalized({ requestId: request.requestId, clearAmount });
    } catch (error) {
      setFinalizeState({
        phase: "error",
        message: describeWriteError(error),
      });
      void onRefreshStatus();
    }
  }

  function onRetryStatus() {
    setFinalizeState({ phase: "idle" });
    void onRefreshStatus();
  }

  const buttonLabel =
    finalizeState.phase === "decrypting"
      ? "Decrypting..."
      : finalizeState.phase === "confirming"
        ? "Confirm in wallet"
        : finalizeState.phase === "pending"
          ? "Finalizing..."
          : "Finalize unwrap";

  const pendingCopy =
    finalizeState.phase === "decrypting"
      ? "Decrypting the unwrap amount with the relayer."
      : finalizeState.phase === "confirming"
        ? "Confirm the finalize transaction in your wallet."
        : finalizeState.phase === "pending"
          ? "Waiting for finalize confirmation."
          : null;

  return (
    <li className="flex flex-col gap-3 border-b border-rule py-4 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-semibold text-ink">
            Request{" "}
            <span className="font-mono" title={request.requestId}>
              {truncateHex(request.requestId, 10, 8)}
            </span>
          </span>
          <span className="text-xs text-ink-muted">
            Requested {formatTimestamp(request.requestedAt)}
          </span>
        </div>
        <StatusPill tone={status.tone}>{status.label}</StatusPill>
      </div>

      <dl className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <dt className="text-ink-muted">Unlock time</dt>
        <dd className="font-medium text-ink tabular-nums">
          {formatTimestamp(unlockAt)}
        </dd>
      </dl>

      {request.held ? (
        <p className="text-sm text-ink">
          The council placed this unwrap on hold. Finalize is blocked until the
          council releases it. Retry the status check after the council acts.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          onClick={onFinalize}
          disabled={locked || busy}
          aria-busy={busy}
        >
          {buttonLabel}
        </Button>
        {request.held ? (
          <Button variant="quiet" onClick={onRetryStatus} disabled={busy}>
            Retry status
          </Button>
        ) : null}
        {pendingCopy ? (
          <span className="text-xs text-ink-muted">{pendingCopy}</span>
        ) : null}
      </div>

      {finalizeState.phase === "error" ? (
        <ErrorNotice
          title="Finalize failed"
          action={
            locked ? (
              <Button variant="quiet" onClick={onRetryStatus} disabled={busy}>
                Retry status
              </Button>
            ) : (
              <Button variant="quiet" onClick={onFinalize} disabled={busy}>
                Try again
              </Button>
            )
          }
        >
          {finalizeState.message}
        </ErrorNotice>
      ) : null}
    </li>
  );
}

export function WalletUnwrapCard({
  address,
  chainId,
  tokenAddress,
  tokenDecimals,
  tokenSymbol,
  usdcSymbol,
  rate,
  unwrapDelay,
  onRefresh,
  onBalanceChanged,
}: {
  address: Address;
  chainId: number;
  tokenAddress: Address;
  tokenDecimals: number;
  tokenSymbol: string;
  usdcSymbol: string;
  rate: bigint;
  unwrapDelay: bigint;
  onRefresh: () => Promise<unknown> | void;
  onBalanceChanged?: () => void;
}) {
  const config = useConfig();
  const encrypt = useEncrypt();
  const [amountInput, setAmountInput] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [flow, setFlow] = useState<UnwrapFlow>({ phase: "idle" });
  const [nowSeconds, setNowSeconds] = useState(() =>
    Math.floor(Date.now() / 1000),
  );
  const [completedIds, setCompletedIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [lastFinalized, setLastFinalized] = useState<FinalizedUnwrap | null>(
    null,
  );

  const {
    data: pending,
    isPending,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["wallet-unwraps", chainId, tokenAddress, address],
    queryFn: () => readPendingUnwraps({ account: address, tokenAddress }),
    staleTime: 15_000,
  });

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSeconds(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const busy =
    flow.phase === "encrypting" ||
    flow.phase === "confirming" ||
    flow.phase === "pending";
  const validation = validateUnwrapAmount(amountInput, tokenDecimals);
  const showError =
    amountInput.trim() !== "" || (amountTouched && amountInput.trim() === "");
  const inputError = showError ? (validation.error ?? undefined) : undefined;
  const visiblePending = (pending ?? []).filter(
    (request) => !completedIds.has(request.requestId.toLowerCase()),
  );

  function resetTransientFlow() {
    if (flow.phase === "success" || flow.phase === "error") {
      setFlow({ phase: "idle" });
    }
  }

  function onAmountChange(value: string) {
    setAmountInput(value);
    resetTransientFlow();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setAmountTouched(true);
    const { amount } = validateUnwrapAmount(amountInput, tokenDecimals);
    if (amount === null) {
      resetTransientFlow();
      return;
    }

    let stage: TransferStage = "encrypting";
    setFlow({ phase: "encrypting" });
    try {
      assertWriteChain(chainId);
      const encrypted = await encrypt.mutateAsync({
        values: [{ type: "euint64", value: amount }],
        contractAddress: tokenAddress,
        userAddress: address,
      });
      const encryptedAmount = encrypted.encryptedValues[0];
      const inputProof = encrypted.inputProof;
      if (
        !encryptedAmount ||
        !/^0x[0-9a-fA-F]{64}$/.test(encryptedAmount) ||
        !inputProof ||
        !/^0x[0-9a-fA-F]+$/.test(inputProof)
      ) {
        throw new TransferEncryptionError();
      }

      stage = "confirming";
      setFlow({ phase: "confirming" });
      const { requestId } = await requestUnwrap({
        config,
        chainId,
        tokenAddress,
        account: address,
        encryptedAmount,
        inputProof,
        onSubmitted: () => {
          stage = "pending";
          setFlow({ phase: "pending" });
        },
      });

      setFlow({ phase: "success", requestId });
      setAmountInput("");
      setAmountTouched(false);
      setLastFinalized(null);
      onBalanceChanged?.();
      void refetch();
      void onRefresh();
    } catch (error) {
      setFlow({
        phase: "error",
        stage,
        message: describeWriteError(error),
      });
      if (stage !== "encrypting") {
        void refetch();
        void onRefresh();
      }
    }
  }

  async function onFinalized(result: FinalizedUnwrap) {
    setCompletedIds((current) => {
      const next = new Set(current);
      next.add(result.requestId.toLowerCase());
      return next;
    });
    setLastFinalized(result);
    await Promise.all([refetch(), onRefresh()]);
  }

  const txStatus = (() => {
    if (flow.phase === "idle") return null;
    if (flow.phase === "success") {
      return <TxStatus variant="transfer" state="done" />;
    }
    if (flow.phase === "error") {
      return (
        <TxStatus
          variant="transfer"
          state="failed"
          failedAt={flow.stage}
          error={flow.message}
          errorTitle="Unwrap request failed"
        />
      );
    }
    return <TxStatus variant="transfer" state={flow.phase} />;
  })();

  const requestPendingCopy =
    flow.phase === "encrypting"
      ? "Encrypting the amount in your browser"
      : flow.phase === "confirming"
        ? "Confirm the unwrap request in your wallet"
        : flow.phase === "pending"
          ? "Waiting for unwrap request confirmation"
          : null;

  return (
    <section
      aria-labelledby="unwrap-heading"
      className="flex flex-col gap-5 rounded-card border border-rule bg-surface p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id="unwrap-heading" className="text-base font-semibold text-ink">
          Unwrap {tokenSymbol}
        </h2>
        <p className="max-w-2xl text-sm text-ink-muted">
          Only the clean part of your balance can be unwrapped. Tainted funds
          are blocked automatically on-chain. Requests wait for the contract
          delay of {formatUnwrapDelay(Number(unwrapDelay))} before they can be
          finalized.
        </p>
      </div>

      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <Input
          label={`Amount to unwrap (${tokenSymbol})`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amountInput}
          onChange={(event) => onAmountChange(event.target.value)}
          disabled={busy}
          error={inputError}
          hint="Encrypted in your browser after you submit. Up to 6 decimals."
        />

        <p className="text-sm text-ink">
          If the clean balance cannot cover the amount, the chain burns 0 and
          the request releases 0 after finalize. The tainted remainder is never
          unwrapped.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="secondary"
            disabled={busy}
            aria-busy={busy}
          >
            {flow.phase === "encrypting"
              ? "Encrypting..."
              : flow.phase === "confirming"
                ? "Confirm in wallet"
                : flow.phase === "pending"
                  ? "Requesting..."
                  : "Request unwrap"}
          </Button>
          {busy ? (
            <span className="text-xs text-ink-muted">
              Keep this tab open while the request confirms.
            </span>
          ) : null}
        </div>
      </form>

      {requestPendingCopy ? <Spinner label={requestPendingCopy} /> : null}

      {txStatus}

      {flow.phase === "success" ? (
        <div
          role="status"
          className="flex flex-col gap-2 border-t border-rule pt-4"
        >
          <div>
            <StatusPill tone="clean">Unwrap requested</StatusPill>
          </div>
          {flow.requestId !== null ? (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
              <span>Request</span>
              <span className="font-mono" title={flow.requestId}>
                {truncateHex(flow.requestId, 10, 8)}
              </span>
              <span>is pending in the list below.</span>
            </p>
          ) : (
            <p className="text-sm text-ink">
              The request was confirmed, but its id was not present in the
              receipt. Refresh the pending list to find it.
            </p>
          )}
          <p className="text-sm text-ink-muted">
            The confidential balance changed. Select Reveal balance on the
            confidential balance card to decrypt the new total.
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 border-t border-rule pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">Pending unwraps</h3>
          <Button
            variant="quiet"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            {isFetching ? "Refreshing..." : "Refresh list"}
          </Button>
        </div>

        {isPending ? <Spinner label="Reading pending unwraps" /> : null}

        {isError ? (
          <ErrorNotice
            title="Could not read pending unwraps"
            action={
              <Button
                variant="secondary"
                onClick={() => refetch()}
                disabled={isFetching}
              >
                {isFetching ? "Retrying..." : "Try again"}
              </Button>
            }
          >
            The unwrap log read did not respond. Check the RPC connection and
            try again.
          </ErrorNotice>
        ) : null}

        {!isPending && !isError && visiblePending.length === 0 ? (
          <EmptyState
            variant="plain"
            title="No pending unwraps"
            description={`Request an unwrap to see it here with its unlock time.`}
          />
        ) : null}

        {visiblePending.length > 0 ? (
          <ul aria-label="Pending unwraps" className="border-t border-rule">
            {visiblePending.map((request) => (
              <PendingUnwrapRow
                key={request.requestId}
                request={request}
                chainId={chainId}
                tokenAddress={tokenAddress}
                unwrapDelay={unwrapDelay}
                nowSeconds={nowSeconds}
                onRefreshStatus={refetch}
                onFinalized={onFinalized}
              />
            ))}
          </ul>
        ) : null}

        {lastFinalized ? (
          <div
            role="status"
            className="flex flex-col gap-2 border-t border-rule pt-4"
          >
            <div>
              <StatusPill tone="clean">Unwrap finalized</StatusPill>
            </div>
            {lastFinalized.clearAmount === 0n ? (
              <p className="text-sm text-ink">
                Request{" "}
                <span className="font-mono" title={lastFinalized.requestId}>
                  {truncateHex(lastFinalized.requestId, 10, 8)}
                </span>{" "}
                was finalized with 0 {usdcSymbol} released. The clean balance
                could not cover the request, so nothing was burned.
              </p>
            ) : (
              <p className="text-sm text-ink">
                {formatTokenAmount(lastFinalized.clearAmount, {
                  decimals: tokenDecimals,
                })}{" "}
                {tokenSymbol} burned and{" "}
                {formatUsdc(lastFinalized.clearAmount * rate)} {usdcSymbol}{" "}
                released to your public balance.
              </p>
            )}
            <p className="text-sm text-ink-muted">
              The request was removed from the pending list.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

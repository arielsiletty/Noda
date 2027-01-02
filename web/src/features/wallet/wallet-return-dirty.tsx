"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import type { Address } from "viem";
import { useConfig } from "wagmi";
import { Button, Spinner, StatusPill, TxStatus } from "@/components/ui";
import { readPublicTaintHint } from "./wallet-data";
import {
  describeWriteError,
  returnDirty,
  type DirtyReturnedEvent,
} from "./wallet-transactions";

type ReturnDirtyFlow =
  | { phase: "idle" }
  | { phase: "confirming" }
  | { phase: "pending" }
  | { phase: "success"; result: DirtyReturnedEvent | null }
  | { phase: "error"; stage: "confirming" | "pending"; message: string };

function explorerTransferHref(transferId: bigint): string {
  return `/explorer?transfer=${transferId.toString()}`;
}

function isPendingStage(stage: "confirming" | "pending"): boolean {
  return stage === "pending";
}

export function WalletReturnDirtyCard({
  address,
  chainId,
  tokenAddress,
  onRefresh,
  onBalanceChanged,
}: {
  address: Address;
  chainId: number;
  tokenAddress: Address;
  onRefresh: () => Promise<unknown> | void;
  onBalanceChanged?: () => void;
}) {
  const config = useConfig();
  const [flow, setFlow] = useState<ReturnDirtyFlow>({ phase: "idle" });
  const stageRef = useRef<"confirming" | "pending">("confirming");
  const { data: traceHint } = useQuery({
    queryKey: ["wallet-taint-hint", chainId, tokenAddress, address],
    queryFn: () => readPublicTaintHint({ account: address, tokenAddress }),
    staleTime: 30_000,
    retry: false,
  });

  const busy = flow.phase === "confirming" || flow.phase === "pending";

  async function onReturnDirty() {
    if (busy) return;
    stageRef.current = "confirming";
    setFlow({ phase: "confirming" });

    try {
      const { returned } = await returnDirty({
        config,
        chainId,
        tokenAddress,
        onSubmitted: () => {
          stageRef.current = "pending";
          setFlow({ phase: "pending" });
        },
      });
      setFlow({ phase: "success", result: returned });
      if (returned) {
        onBalanceChanged?.();
      }
      void onRefresh();
    } catch (error) {
      const stage = stageRef.current;
      setFlow({
        phase: "error",
        stage,
        message: describeWriteError(error, "returnDirty"),
      });
      if (isPendingStage(stage)) {
        void onRefresh();
      }
    }
  }

  const buttonLabel =
    flow.phase === "confirming"
      ? "Confirm in wallet"
      : flow.phase === "pending"
        ? "Returning..."
        : "Return dirty";

  const pendingMessage =
    flow.phase === "confirming"
      ? "Confirm the Return dirty transaction in your wallet"
      : flow.phase === "pending"
        ? "Waiting for transaction confirmation"
        : null;

  const txStatus = (() => {
    if (flow.phase === "idle") return null;
    if (flow.phase === "success") {
      return <TxStatus variant="action" state="done" />;
    }
    if (flow.phase === "error") {
      return (
        <TxStatus
          variant="action"
          state="failed"
          failedAt={flow.stage}
          error={flow.message}
          errorTitle="Return dirty failed"
        />
      );
    }
    return <TxStatus variant="action" state={flow.phase} />;
  })();

  const hintLabel =
    traceHint?.source === "trace" ? "Public trace hint" : "Public case hint";

  return (
    <section
      aria-labelledby="clean-wallet-heading"
      className="flex flex-col gap-5 rounded-card border border-rule bg-surface p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="clean-wallet-heading"
          className="text-base font-semibold text-ink"
        >
          Clean my wallet
        </h2>
        <p className="max-w-2xl text-sm text-ink-muted">
          If you received tainted funds, you can move the tainted portion to the
          quarantine address. You keep your clean funds.
        </p>
      </div>

      <p className="border-t border-rule pt-4 text-sm text-ink">
        The contract works out the tainted portion on-chain. You do not enter an
        amount, and the app never shows the tainted amount.
      </p>

      {traceHint && flow.phase !== "success" ? (
        <div className="flex flex-col gap-2 border-t border-rule pt-4">
          <div>
            <StatusPill tone="wait">{hintLabel}</StatusPill>
          </div>
          <p className="text-sm text-ink">
            {`Incoming transfer #${traceHint.transferId.toString()} appears in a public ${
              traceHint.source === "trace" ? "trace" : "case"
            }. If it brought tainted funds, Return dirty can move that portion to quarantine.`}
          </p>
          <p className="text-xs text-ink-muted">
            This hint uses only public chain data. The app cannot see your
            private tainted balance.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          onClick={onReturnDirty}
          disabled={busy}
          aria-busy={busy}
        >
          {buttonLabel}
        </Button>
        {busy ? (
          <span className="text-xs text-ink-muted">
            Keep this tab open while the transaction confirms.
          </span>
        ) : null}
      </div>

      {pendingMessage ? <Spinner label={pendingMessage} /> : null}

      {txStatus}

      {flow.phase === "success" ? (
        <div
          role="status"
          className="flex flex-col gap-2 border-t border-rule pt-4"
        >
          {flow.result ? (
            <>
              <div>
                <StatusPill tone="clean">Tainted funds returned</StatusPill>
              </div>
              <p className="text-sm text-ink">
                {`Tainted funds moved to quarantine (transfer #${flow.result.transferId.toString()})`}
              </p>
              <div>
                <Link
                  href={explorerTransferHref(flow.result.transferId)}
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
                >
                  View transfer in public explorer
                </Link>
              </div>
              <p className="text-sm text-ink-muted">
                The confidential balance changed. Select Reveal balance on the
                confidential balance card to decrypt the new total.
              </p>
            </>
          ) : (
            <>
              <div>
                <StatusPill tone="neutral">No tainted funds</StatusPill>
              </div>
              <p className="text-sm text-ink">No tainted funds to return</p>
              <p className="text-sm text-ink-muted">
                The contract found nothing to move, so the balance did not
                change. You can reveal the balance again to confirm the current
                total.
              </p>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

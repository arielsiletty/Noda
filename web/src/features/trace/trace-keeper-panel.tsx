"use client";

import { useMemo, useRef, useState } from "react";
import type { Address } from "viem";
import { useAccount, useConfig } from "wagmi";
import {
  AddressBadge,
  Button,
  ButtonLink,
  EmptyState,
  TxStatus,
} from "@/components/ui";
import type { PersonaAssignments } from "@/features/demo/personas";
import { findPersonaByAddress, getPersona } from "@/features/demo/personas";
import { BSC_TESTNET_ID } from "@/lib/contracts";
import {
  countTraceProgress,
  describeTraceEmptyState,
  findTraceCandidates,
} from "./trace-candidates";
import type { TraceGraphSource } from "./trace-data";
import type { TraceTransfer } from "./trace-graph";
import { describeTraceError, traceTransfer } from "./trace-transactions";

type TraceFlow =
  | { phase: "idle" }
  | { phase: "confirming"; candidate: TraceTransfer }
  | { phase: "pending"; candidate: TraceTransfer }
  | {
      phase: "success";
      candidate: TraceTransfer;
      traced: { caseId: bigint; txId: bigint };
    }
  | {
      phase: "error";
      candidate: TraceTransfer;
      stage: "confirming" | "pending";
      message: string;
    };

function personaFor(
  address: Address,
  assignments: PersonaAssignments,
): string | null {
  const id = findPersonaByAddress(assignments, address);
  return id ? getPersona(id).label : null;
}

function CandidateTransferOption({
  transfer,
  selected,
  disabled,
  assignments,
  onSelect,
}: {
  transfer: TraceTransfer;
  selected: boolean;
  disabled: boolean;
  assignments: PersonaAssignments;
  onSelect: () => void;
}) {
  const id = transfer.transferId.toString();
  const fromPersona = personaFor(transfer.from, assignments);
  const toPersona = personaFor(transfer.to, assignments);
  return (
    <li>
      <label
        className={`flex cursor-pointer items-start gap-3 rounded-card border px-3 py-3 transition-colors duration-150 motion-reduce:transition-none ${
          selected
            ? "border-brand-ink bg-accent-soft"
            : "border-rule bg-surface-tint"
        } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
      >
        <input
          type="radio"
          name="trace-candidate"
          value={id}
          checked={selected}
          disabled={disabled}
          onChange={onSelect}
          className="mt-1 h-4 w-4 shrink-0 accent-[#8e6704]"
        />
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="text-sm font-semibold text-ink tabular-nums">
            {`Transfer #${id}`}
          </span>
          <span className="grid gap-2 text-xs text-ink-muted sm:grid-cols-3">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span>From</span>
              <AddressBadge address={transfer.from} showCopy={false} />
              {fromPersona ? (
                <span className="text-xs text-ink-muted">{fromPersona}</span>
              ) : null}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span>To</span>
              <AddressBadge address={transfer.to} showCopy={false} />
              {toPersona ? (
                <span className="text-xs text-ink-muted">{toPersona}</span>
              ) : null}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span>Prev out</span>
              <span className="text-sm text-ink tabular-nums">
                {transfer.prevOut === 0n
                  ? "None"
                  : `#${transfer.prevOut.toString()}`}
              </span>
            </span>
          </span>
        </span>
      </label>
    </li>
  );
}

export function TraceKeeperPanel({
  tokenAddress,
  source,
  assignments,
  onRefresh,
}: {
  tokenAddress: Address;
  source: TraceGraphSource;
  assignments: PersonaAssignments;
  onRefresh: () => Promise<void>;
}) {
  const config = useConfig();
  const { address: account, isConnected, chainId } = useAccount();
  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(
    null,
  );
  const [flow, setFlow] = useState<TraceFlow>({ phase: "idle" });
  const stageRef = useRef<"confirming" | "pending">("confirming");

  const candidates = useMemo(
    () =>
      findTraceCandidates({
        transfers: source.transfers,
        caseInfo: source.caseInfo,
        cursors: source.cursors,
      }),
    [source],
  );
  const progress = useMemo(
    () =>
      countTraceProgress({
        transfers: source.transfers,
        caseInfo: source.caseInfo,
        cursors: source.cursors,
      }),
    [source],
  );
  const emptyState = useMemo(
    () =>
      candidates.length === 0
        ? describeTraceEmptyState({
            transfers: source.transfers,
            caseInfo: source.caseInfo,
            cursors: source.cursors,
          })
        : null,
    [candidates.length, source],
  );

  const selectedCandidate =
    candidates.find(
      (candidate) => candidate.transferId.toString() === selectedTransferId,
    ) ??
    candidates[0] ??
    null;

  const busy = flow.phase === "confirming" || flow.phase === "pending";
  const canWrite = Boolean(
    isConnected && account && chainId === BSC_TESTNET_ID,
  );
  const writeNotice =
    !isConnected || !account
      ? "Connect a wallet to trace. Any connected account can be the keeper; no council membership is required."
      : chainId !== BSC_TESTNET_ID
        ? "Switch to BNB Smart Chain, chain 97, to submit a trace transaction."
        : null;

  async function refreshQuietly() {
    try {
      await onRefresh();
    } catch {
      // The query surfaces read errors separately; keep the trace outcome visible.
    }
  }

  async function onTraceNext() {
    if (busy || !canWrite || !selectedCandidate) return;
    const candidate = selectedCandidate;
    stageRef.current = "confirming";
    setFlow({ phase: "confirming", candidate });
    try {
      const result = await traceTransfer({
        config,
        chainId,
        tokenAddress,
        caseId: source.caseInfo.caseId,
        txId: candidate.transferId,
        onSubmitted: () => {
          stageRef.current = "pending";
          setFlow({ phase: "pending", candidate });
        },
      });
      setFlow({ phase: "success", candidate, traced: result.traced });
      await refreshQuietly();
    } catch (error) {
      const stage = stageRef.current;
      setFlow({
        phase: "error",
        candidate,
        stage,
        message: describeTraceError(error),
      });
      await refreshQuietly();
    }
  }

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
          errorTitle="Trace failed"
        />
      );
    }
    return <TxStatus variant="action" state={flow.phase} />;
  })();

  return (
    <section
      aria-labelledby="trace-next-heading"
      className="flex flex-col gap-4 rounded-card border border-rule bg-surface p-4 shadow-card sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2
            id="trace-next-heading"
            className="text-base font-semibold text-ink"
          >
            Trace next
          </h2>
          <p className="max-w-2xl text-sm text-ink-muted">
            Anyone can advance the trace. The keeper only pays gas; no encrypted
            data is revealed to them.
          </p>
        </div>
        {progress.total > 0 ? (
          <p className="text-sm text-ink-muted tabular-nums">
            {`${progress.traced} traced of ${progress.total} candidate transfers`}
          </p>
        ) : null}
      </div>

      {emptyState ? (
        <EmptyState
          variant="plain"
          title={emptyState.title}
          description={emptyState.description}
          action={
            <ButtonLink href={emptyState.actionHref} variant="secondary">
              {emptyState.actionLabel}
            </ButtonLink>
          }
        />
      ) : (
        <>
          <fieldset className="flex flex-col gap-2" disabled={busy}>
            <legend className="text-sm font-medium text-ink">
              Next eligible transfers
            </legend>
            <ul className="flex flex-col gap-2">
              {candidates.map((candidate) => (
                <CandidateTransferOption
                  key={candidate.transferId.toString()}
                  transfer={candidate}
                  selected={
                    selectedCandidate?.transferId === candidate.transferId
                  }
                  disabled={busy}
                  assignments={assignments}
                  onSelect={() => {
                    setSelectedTransferId(candidate.transferId.toString());
                    if (flow.phase !== "idle") setFlow({ phase: "idle" });
                  }}
                />
              ))}
            </ul>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              onClick={() => void onTraceNext()}
              disabled={!canWrite || busy || !selectedCandidate}
              aria-busy={busy}
              title={writeNotice ?? undefined}
            >
              Trace next
            </Button>
            {writeNotice ? (
              <p className="max-w-xl text-sm text-ink-muted">{writeNotice}</p>
            ) : null}
          </div>
        </>
      )}

      {flow.phase !== "idle" ? (
        <div className="flex flex-col gap-2 border-t border-rule pt-4">
          {flow.phase === "confirming" ? (
            <p className="text-sm text-ink">
              {`Confirm tracing transfer #${flow.candidate.transferId.toString()} in your wallet.`}
            </p>
          ) : null}
          {flow.phase === "pending" ? (
            <p className="text-sm text-ink">
              {`Waiting for transfer #${flow.candidate.transferId.toString()} to confirm on-chain.`}
            </p>
          ) : null}
          {flow.phase === "success" ? (
            <p role="status" className="text-sm text-ink">
              {`Traced(${flow.traced.caseId.toString()}, ${flow.traced.txId.toString()}) confirmed on-chain. The graph and cursors refreshed.`}
            </p>
          ) : null}
          {txStatus}
        </div>
      ) : null}
    </section>
  );
}

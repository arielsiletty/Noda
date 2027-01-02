"use client";

import { useState } from "react";
import type { Address } from "viem";
import { useConfig } from "wagmi";
import {
  Button,
  ErrorNotice,
  Input,
  Spinner,
  StatusPill,
  type StatusTone,
} from "@/components/ui";
import { formatTokenAmount, formatUsdc } from "@/lib/format";
import {
  approveUsdcForWrap,
  describeWriteError,
  mintFaucetUsdc,
  validateWrapAmount,
  wrapUsdc,
} from "./wallet-transactions";

type FaucetState =
  | { status: "idle" }
  | { status: "pending"; step: "wallet" | "confirming" }
  | { status: "success" }
  | { status: "error"; message: string };

type WrapFlow =
  | { phase: "idle" }
  | {
      phase: "approve-pending";
      amount: bigint;
      step: "wallet" | "confirming";
      wrapped: bigint;
    }
  | {
      phase: "wrap-pending";
      amount: bigint;
      step: "wallet" | "confirming";
      approvalNeeded: boolean;
      wrapped: bigint;
    }
  | {
      phase: "success";
      amount: bigint;
      approvalNeeded: boolean;
      wrapped: bigint;
    }
  | {
      phase: "error";
      stage: "approve" | "wrap";
      amount: bigint;
      approvalNeeded: boolean;
      wrapped: bigint;
      message: string;
    };

type StepStatus = { tone: StatusTone; label: string };

function approvalStepStatus(
  flow: WrapFlow,
  draftAmount: bigint | null,
  allowance: bigint,
): StepStatus {
  if (flow.phase === "idle") {
    if (draftAmount !== null && draftAmount > 0n) {
      return allowance >= draftAmount
        ? { tone: "neutral", label: "Not needed" }
        : { tone: "neutral", label: "Needed" };
    }
    return { tone: "neutral", label: "Exact amount" };
  }
  if (flow.phase === "approve-pending") {
    return { tone: "wait", label: "Pending" };
  }
  if (flow.phase === "wrap-pending" || flow.phase === "success") {
    return flow.approvalNeeded
      ? { tone: "clean", label: "Approved" }
      : { tone: "neutral", label: "Not needed" };
  }
  if (flow.stage === "approve") {
    return { tone: "dirty", label: "Failed" };
  }
  return flow.approvalNeeded
    ? { tone: "clean", label: "Approved" }
    : { tone: "neutral", label: "Not needed" };
}

function wrapStepStatus(flow: WrapFlow): StepStatus {
  if (flow.phase === "success") {
    return { tone: "clean", label: "Confirmed" };
  }
  if (flow.phase === "wrap-pending") {
    return { tone: "wait", label: "Pending" };
  }
  if (flow.phase === "error" && flow.stage === "wrap") {
    return { tone: "dirty", label: "Failed" };
  }
  return { tone: "neutral", label: "Waiting" };
}

function pendingCopy(flow: WrapFlow): string | null {
  if (flow.phase === "approve-pending") {
    return flow.step === "wallet"
      ? "Confirm the exact approval in your wallet"
      : "Waiting for approval confirmation";
  }
  if (flow.phase === "wrap-pending") {
    return flow.step === "wallet"
      ? "Confirm the wrap transaction in your wallet"
      : "Waiting for wrap confirmation";
  }
  return null;
}

export function WalletFaucetCard({
  address,
  chainId,
  usdcAddress,
  usdcBalance,
  usdcSymbol,
  onRefresh,
}: {
  address: Address;
  chainId: number;
  usdcAddress: Address;
  usdcBalance: bigint;
  usdcSymbol: string;
  onRefresh: () => Promise<unknown> | void;
}) {
  const config = useConfig();
  const [state, setState] = useState<FaucetState>({ status: "idle" });
  const pending = state.status === "pending";

  async function onMint() {
    if (pending) return;
    setState({ status: "pending", step: "wallet" });
    try {
      await mintFaucetUsdc({
        config,
        chainId,
        usdcAddress,
        account: address,
        onSubmitted: () => setState({ status: "pending", step: "confirming" }),
      });
      setState({ status: "success" });
      void onRefresh();
    } catch (error) {
      setState({ status: "error", message: describeWriteError(error) });
    }
  }

  return (
    <section
      aria-labelledby="faucet-heading"
      className="flex flex-col gap-4 rounded-card border border-rule bg-surface p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id="faucet-heading" className="text-base font-semibold text-ink">
          USDC faucet
        </h2>
        <p className="max-w-md text-sm text-ink-muted">
          Add 1,000 USDC to this wallet before wrapping. Demo only. No real
          value.
        </p>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-rule pt-4">
        <span className="text-sm font-medium text-ink-muted">
          Public USDC balance
        </span>
        <span className="text-ink tabular-nums">
          <span className="text-xl font-semibold">
            {formatUsdc(usdcBalance)}
          </span>{" "}
          <span className="text-sm font-medium text-ink-muted">
            {usdcSymbol}
          </span>
        </span>
      </div>

      <div className="flex flex-col items-start gap-3">
        <Button
          variant="secondary"
          onClick={onMint}
          disabled={pending}
          aria-busy={pending}
        >
          {state.status === "pending"
            ? state.step === "wallet"
              ? "Confirm in wallet"
              : "Minting..."
            : "Get USDC"}
        </Button>

        {state.status === "pending" ? (
          <Spinner
            label={
              state.step === "wallet"
                ? "Confirm the mint transaction in your wallet"
                : "Waiting for mint confirmation"
            }
          />
        ) : null}

        {state.status === "success" ? (
          <div role="status">
            <StatusPill tone="clean">1,000 USDC added</StatusPill>
          </div>
        ) : null}

        {state.status === "error" ? (
          <ErrorNotice title="Mint failed">{state.message}</ErrorNotice>
        ) : null}
      </div>
    </section>
  );
}

export function WalletWrapCard({
  address,
  chainId,
  tokenAddress,
  usdcAddress,
  usdcBalance,
  usdcAllowance,
  usdcSymbol,
  tokenSymbol,
  tokenDecimals,
  rate,
  onRefresh,
}: {
  address: Address;
  chainId: number;
  tokenAddress: Address;
  usdcAddress: Address;
  usdcBalance: bigint;
  usdcAllowance: bigint;
  usdcSymbol: string;
  tokenSymbol: string;
  tokenDecimals: number;
  rate: bigint;
  onRefresh: () => Promise<unknown> | void;
}) {
  const config = useConfig();
  const [amountInput, setAmountInput] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [flow, setFlow] = useState<WrapFlow>({ phase: "idle" });

  const busy =
    flow.phase === "approve-pending" || flow.phase === "wrap-pending";
  const validation = validateWrapAmount(amountInput, usdcBalance);
  const showError =
    amountInput.trim() !== "" || (amountTouched && amountInput.trim() === "");
  const inputError = showError ? (validation.error ?? undefined) : undefined;
  const expected =
    validation.amount !== null && rate > 0n ? validation.amount / rate : 0n;
  const approvalStatus = approvalStepStatus(
    flow,
    validation.amount,
    usdcAllowance,
  );
  const wrapStatus = wrapStepStatus(flow);
  const pendingMessage = pendingCopy(flow);

  function resetTransientFlow() {
    if (flow.phase === "success" || flow.phase === "error") {
      setFlow({ phase: "idle" });
    }
  }

  function onAmountChange(value: string) {
    setAmountInput(value);
    resetTransientFlow();
  }

  async function onWrap() {
    if (busy) return;
    setAmountTouched(true);
    const { amount } = validateWrapAmount(amountInput, usdcBalance);
    if (amount === null) {
      resetTransientFlow();
      return;
    }
    if (rate <= 0n) {
      setFlow({
        phase: "error",
        stage: "wrap",
        amount,
        approvalNeeded: false,
        wrapped: 0n,
        message:
          "The wrap rate is unavailable. Reload the wallet data and try again.",
      });
      return;
    }

    const wrapped = amount / rate;
    const approvalNeeded = usdcAllowance < amount;

    if (approvalNeeded) {
      setFlow({
        phase: "approve-pending",
        amount,
        step: "wallet",
        wrapped,
      });
      try {
        await approveUsdcForWrap({
          config,
          chainId,
          usdcAddress,
          spender: tokenAddress,
          amount,
          onSubmitted: () =>
            setFlow({
              phase: "approve-pending",
              amount,
              step: "confirming",
              wrapped,
            }),
        });
      } catch (error) {
        setFlow({
          phase: "error",
          stage: "approve",
          amount,
          approvalNeeded,
          wrapped,
          message: describeWriteError(error),
        });
        return;
      }
      void onRefresh();
    }

    setFlow({
      phase: "wrap-pending",
      amount,
      step: "wallet",
      approvalNeeded,
      wrapped,
    });
    try {
      await wrapUsdc({
        config,
        chainId,
        tokenAddress,
        account: address,
        amount,
        onSubmitted: () =>
          setFlow({
            phase: "wrap-pending",
            amount,
            step: "confirming",
            approvalNeeded,
            wrapped,
          }),
      });
    } catch (error) {
      setFlow({
        phase: "error",
        stage: "wrap",
        amount,
        approvalNeeded,
        wrapped,
        message: describeWriteError(error),
      });
      void onRefresh();
      return;
    }

    setFlow({
      phase: "success",
      amount,
      approvalNeeded,
      wrapped,
    });
    setAmountInput("");
    setAmountTouched(false);
    void onRefresh();
  }

  function onWrapMax() {
    if (busy || usdcBalance <= 0n) return;
    setAmountInput(formatUsdc(usdcBalance, { useGrouping: false }));
    setAmountTouched(true);
    resetTransientFlow();
  }

  return (
    <section
      aria-labelledby="wrap-heading"
      className="flex flex-col gap-4 rounded-card border border-rule bg-surface p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id="wrap-heading" className="text-base font-semibold text-ink">
          Wrap USDC
        </h2>
        <p className="max-w-md text-sm text-ink-muted">
          Convert public USDC into confidential {tokenSymbol}. Only this wallet
          can decrypt the resulting balance.
        </p>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-rule pt-4">
        <span className="text-sm font-medium text-ink-muted">
          Available to wrap
        </span>
        <span className="text-ink tabular-nums">
          <span className="text-base font-semibold">
            {formatUsdc(usdcBalance)}
          </span>{" "}
          <span className="text-sm font-medium text-ink-muted">
            {usdcSymbol}
          </span>
        </span>
      </div>

      <Input
        label={`Amount to wrap (${usdcSymbol})`}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        value={amountInput}
        onChange={(event) => onAmountChange(event.target.value)}
        disabled={busy}
        error={inputError}
        hint="Approves the exact amount only when allowance is lower."
      />

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-rule pt-4">
        <span className="text-sm font-medium text-ink-muted">
          Expected {tokenSymbol}
        </span>
        <span className="text-ink tabular-nums">
          {formatTokenAmount(expected, { decimals: tokenDecimals })}{" "}
          {tokenSymbol}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          onClick={onWrap}
          disabled={busy}
          aria-busy={busy}
        >
          {flow.phase === "approve-pending"
            ? "Approving..."
            : flow.phase === "wrap-pending"
              ? "Wrapping..."
              : "Wrap USDC"}
        </Button>
        <Button
          variant="quiet"
          onClick={onWrapMax}
          disabled={busy || usdcBalance <= 0n}
        >
          Wrap max
        </Button>
      </div>

      <ol
        aria-label="Wrap steps"
        className="flex flex-col gap-2 border-t border-rule pt-4"
      >
        <li className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-ink">1. Approve USDC</span>
          <StatusPill tone={approvalStatus.tone}>
            {approvalStatus.label}
          </StatusPill>
        </li>
        <li className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-ink">2. Wrap to {tokenSymbol}</span>
          <StatusPill tone={wrapStatus.tone}>{wrapStatus.label}</StatusPill>
        </li>
      </ol>

      {pendingMessage ? <Spinner label={pendingMessage} /> : null}

      {flow.phase === "success" ? (
        <div role="status" className="flex flex-col gap-2">
          <div>
            <StatusPill tone="clean">Wrap confirmed</StatusPill>
          </div>
          <p className="text-sm text-ink">
            {formatUsdc(flow.amount)} {usdcSymbol} wrapped to{" "}
            {formatTokenAmount(flow.wrapped, { decimals: tokenDecimals })}{" "}
            {tokenSymbol}.
          </p>
          <p className="text-sm text-ink-muted">
            The confidential balance changed. Select Reveal balance on the
            confidential balance card to decrypt the new total.
          </p>
        </div>
      ) : null}

      {flow.phase === "error" ? (
        <ErrorNotice
          title={flow.stage === "approve" ? "Approval failed" : "Wrap failed"}
        >
          {flow.message}
        </ErrorNotice>
      ) : null}
    </section>
  );
}

"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { Address } from "viem";
import { useConfig } from "wagmi";
import {
  AddressBadge,
  Button,
  EmptyState,
  ErrorNotice,
  Input,
  Spinner,
  StatusPill,
  TxStatus,
} from "@/components/ui";
import {
  describeWriteError,
  assertWriteChain,
  sendConfidentialTransfer,
  TransferEncryptionError,
  validateTransferAmount,
  validateTransferRecipient,
  type TransferStage,
} from "./wallet-transactions";
import { readIncomingTransfers } from "./wallet-data";
import { useEncrypt } from "./wallet-zama";

type SendFlow =
  | { phase: "idle" }
  | { phase: "encrypting" }
  | { phase: "confirming" }
  | { phase: "pending" }
  | {
      phase: "success";
      transferId: bigint | null;
      to: Address;
    }
  | { phase: "error"; stage: TransferStage; message: string };

function explorerTransferHref(transferId: bigint): string {
  return `/explorer?transfer=${transferId.toString()}`;
}

export function WalletCleanReminder() {
  return (
    <aside
      aria-label="Before you send"
      className="flex flex-col gap-2 rounded-card border border-rule bg-surface p-4 shadow-card"
    >
      <p className="text-sm font-semibold text-ink">Before you send</p>
      <p className="text-sm text-ink-muted">
        Before a large transfer, prove your balance is clean to yourself or a
        chosen verifier with Prove clean. Screen any incoming deposit before you
        rely on it.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-xs text-ink-muted">
          This reminder never blocks a transfer.
        </span>
        <Link
          href="/exchange"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
        >
          Open Exchange Desk
        </Link>
      </div>
    </aside>
  );
}

export function WalletSendCard({
  address,
  chainId,
  tokenAddress,
  tokenSymbol,
  tokenDecimals,
  lastRevealedBalance,
  onRefresh,
  onTransferConfirmed,
}: {
  address: Address;
  chainId: number;
  tokenAddress: Address;
  tokenSymbol: string;
  tokenDecimals: number;
  lastRevealedBalance: bigint | null;
  onRefresh: () => Promise<unknown> | void;
  onTransferConfirmed?: () => void;
}) {
  const config = useConfig();
  const encrypt = useEncrypt();
  const [recipientInput, setRecipientInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [recipientTouched, setRecipientTouched] = useState(false);
  const [amountTouched, setAmountTouched] = useState(false);
  const [flow, setFlow] = useState<SendFlow>({ phase: "idle" });

  const busy =
    flow.phase === "encrypting" ||
    flow.phase === "confirming" ||
    flow.phase === "pending";
  const recipientValidation = validateTransferRecipient(
    recipientInput,
    tokenAddress,
  );
  const amountValidation = validateTransferAmount(
    amountInput,
    lastRevealedBalance,
    tokenDecimals,
  );
  const showRecipientError = recipientInput.trim() !== "" || recipientTouched;
  const showAmountError = amountInput.trim() !== "" || amountTouched;
  const recipientError = showRecipientError
    ? (recipientValidation.error ?? undefined)
    : undefined;
  const amountError = showAmountError
    ? (amountValidation.error ?? undefined)
    : undefined;
  const isSelf =
    recipientValidation.address !== null &&
    recipientValidation.address.toLowerCase() === address.toLowerCase();
  const balanceWarning = amountValidation.balanceWarning;

  function resetTransientFlow() {
    if (flow.phase === "success" || flow.phase === "error") {
      setFlow({ phase: "idle" });
    }
  }

  function onRecipientChange(value: string) {
    setRecipientInput(value);
    resetTransientFlow();
  }

  function onAmountChange(value: string) {
    setAmountInput(value);
    resetTransientFlow();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setRecipientTouched(true);
    setAmountTouched(true);

    const recipient = validateTransferRecipient(recipientInput, tokenAddress);
    const amountResult = validateTransferAmount(
      amountInput,
      lastRevealedBalance,
      tokenDecimals,
    );
    if (recipient.address === null || amountResult.amount === null) {
      resetTransientFlow();
      return;
    }

    const to = recipient.address;
    const amount = amountResult.amount;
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
      const { transferId } = await sendConfidentialTransfer({
        config,
        chainId,
        tokenAddress,
        to,
        encryptedAmount,
        inputProof,
        onSubmitted: () => {
          stage = "pending";
          setFlow({ phase: "pending" });
        },
      });

      setFlow({ phase: "success", transferId, to });
      setRecipientInput("");
      setAmountInput("");
      setRecipientTouched(false);
      setAmountTouched(false);
      onTransferConfirmed?.();
      void onRefresh();
    } catch (error) {
      setFlow({
        phase: "error",
        stage,
        message: describeWriteError(error),
      });
      if (stage !== "encrypting") {
        void onRefresh();
      }
    }
  }

  const buttonLabel =
    flow.phase === "encrypting"
      ? "Encrypting..."
      : flow.phase === "confirming"
        ? "Confirm in wallet"
        : flow.phase === "pending"
          ? "Sending..."
          : `Send ${tokenSymbol}`;

  const pendingMessage =
    flow.phase === "encrypting"
      ? "Encrypting the amount in your browser"
      : flow.phase === "confirming"
        ? "Confirm the transfer transaction in your wallet"
        : flow.phase === "pending"
          ? "Waiting for transfer confirmation"
          : null;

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
          errorTitle="Transfer failed"
        />
      );
    }
    return <TxStatus variant="transfer" state={flow.phase} />;
  })();

  return (
    <section
      aria-labelledby="send-heading"
      className="flex flex-col gap-5 rounded-card border border-rule bg-surface p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id="send-heading" className="text-base font-semibold text-ink">
          Send confidential transfer
        </h2>
        <p className="max-w-lg text-sm text-ink-muted">
          Send {tokenSymbol} from the connected wallet to any address. Transfers
          come from this wallet only, so an operator approval is not needed.
          Only the two wallets can decrypt the amount.
        </p>
      </div>

      <p className="border-t border-rule pt-4 text-sm text-ink">
        Taint leaves first. If part of your balance is tainted, the tainted part
        moves before clean funds. Nobody can see the amount on-chain.
      </p>

      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <Input
          label="Recipient address"
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="0x..."
          value={recipientInput}
          onChange={(event) => onRecipientChange(event.target.value)}
          disabled={busy}
          error={recipientError}
          hint={
            isSelf
              ? "Self-transfer: the transfer is logged and the funds return to this same wallet. It still follows the taint-first rule."
              : "Transfers come from the connected wallet only. Self-transfer is allowed."
          }
        />

        <Input
          label={`Amount to send (${tokenSymbol})`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amountInput}
          onChange={(event) => onAmountChange(event.target.value)}
          disabled={busy}
          error={amountError}
          hint="Encrypted in your browser after you submit. Up to 6 decimals."
        />

        {balanceWarning ? (
          <div
            role="status"
            className="flex flex-col gap-2 rounded-control border border-status-wait/25 bg-status-wait/10 p-3"
          >
            <div>
              <StatusPill tone="wait">Check amount</StatusPill>
            </div>
            <p className="text-sm text-ink">{balanceWarning}</p>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="secondary"
            disabled={busy}
            aria-busy={busy}
          >
            {buttonLabel}
          </Button>
          {busy ? (
            <span className="text-xs text-ink-muted">
              Keep this tab open while the transfer confirms.
            </span>
          ) : null}
        </div>
      </form>

      {pendingMessage ? <Spinner label={pendingMessage} /> : null}

      {txStatus}

      {flow.phase === "success" ? (
        <div
          role="status"
          className="flex flex-col gap-2 border-t border-rule pt-4"
        >
          <div>
            <StatusPill tone="clean">Transfer confirmed</StatusPill>
          </div>
          {flow.transferId !== null ? (
            <>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
                <span>
                  Transfer #{flow.transferId.toString()} recorded on{" "}
                  {tokenSymbol} to
                </span>
                <AddressBadge address={flow.to} showCopy={false} />
              </p>
              <div>
                <Link
                  href={explorerTransferHref(flow.transferId)}
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
                >
                  View transfer in public explorer
                </Link>
              </div>
            </>
          ) : (
            <p className="text-sm text-ink">
              The transfer was confirmed, but its transfer id was not present in
              the receipt.
            </p>
          )}
          <p className="text-sm text-ink-muted">
            The confidential balance changed. Select Reveal balance on the
            confidential balance card to decrypt the new total.
          </p>
        </div>
      ) : null}
    </section>
  );
}

export function WalletIncomingTransfers({
  address,
  chainId,
  tokenAddress,
  tokenSymbol,
}: {
  address: Address;
  chainId: number;
  tokenAddress: Address;
  tokenSymbol: string;
}) {
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["wallet-incoming", chainId, tokenAddress, address],
    queryFn: () =>
      readIncomingTransfers({
        account: address,
        tokenAddress,
      }),
    staleTime: 30_000,
  });

  return (
    <section
      aria-labelledby="incoming-heading"
      className="flex flex-col gap-4 rounded-card border border-rule bg-surface p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id="incoming-heading" className="text-base font-semibold text-ink">
          Incoming transfers
        </h2>
        <p className="max-w-lg text-sm text-ink-muted">
          Recent public transfer logs sent to this wallet. Amounts stay
          encrypted; the public log shows only the transfer id and addresses.
        </p>
      </div>

      {isPending ? <Spinner label="Reading incoming transfers" /> : null}

      {isError ? (
        <ErrorNotice
          title="Could not read incoming transfers"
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
          The public log read did not respond. Check the RPC connection and try
          again.
        </ErrorNotice>
      ) : null}

      {data && data.length === 0 ? (
        <EmptyState
          variant="plain"
          title="No incoming transfers yet"
          description={`Send confidential ${tokenSymbol} to this address to see it here.`}
        />
      ) : null}

      {data && data.length > 0 ? (
        <ul className="flex flex-col border-t border-rule">
          {data.map((transfer) => {
            const transferId = transfer.transferId.toString();
            return (
              <li
                key={`${transfer.transactionHash}:${transfer.logIndex}`}
                className="flex flex-col gap-2 border-b border-rule py-4 last:border-b-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">
                    Transfer #{transferId}
                  </span>
                  <span className="text-xs text-ink-muted">
                    Block {transfer.blockNumber.toString()}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                  <span>From</span>
                  <AddressBadge address={transfer.from} showCopy={false} />
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Link
                    href={explorerTransferHref(transfer.transferId)}
                    aria-label={`View transfer #${transferId} in the public explorer`}
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
                  >
                    View transfer
                  </Link>
                  <Link
                    href="/exchange"
                    aria-label={`Screen transfer #${transferId} in the Exchange Desk`}
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
                  >
                    Screen in Exchange Desk
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      <p className="border-t border-rule pt-4 text-sm text-ink-muted">
        Screen incoming deposits in the Exchange Desk before relying on them.
        Prove clean checks your own balance.
      </p>
    </section>
  );
}

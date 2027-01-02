"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { Address, Hash, Hex } from "viem";
import { useConfig } from "wagmi";
import {
  AddressBadge,
  Button,
  EmptyState,
  ErrorNotice,
  HandleBadge,
  Input,
  Spinner,
  StatusPill,
  TxStatus,
} from "@/components/ui";
import { CopyIcon } from "@/components/ui/icons";
import { useCopy } from "@/components/ui/use-copy";
import { usePersona } from "@/features/demo/persona-context";
import { decodeEncryptedBoolean } from "@/lib/chain/clean-proof";
import { truncateHex } from "@/lib/format";
import {
  isUsableHandle,
  readIncomingProofs,
  type IncomingCleanProof,
} from "./wallet-data";
import {
  describeWriteError,
  proveClean,
  validateVerifierAddress,
  type CleanProofEvent,
} from "./wallet-transactions";
import { useDecryptValues, useGrantPermit, useHasPermit } from "./wallet-zama";

type ProveCleanFlow =
  | { phase: "idle" }
  | { phase: "confirming" }
  | { phase: "pending" }
  | {
      phase: "success";
      hash: Hash;
      proof: CleanProofEvent | null;
      verifier: Address;
    }
  | { phase: "error"; stage: "confirming" | "pending"; message: string };

type ProofDecryptStatus = "idle" | "pending" | "decrypted" | "error";

function isPendingStage(stage: "confirming" | "pending"): boolean {
  return stage === "pending";
}

function proofsQueryKey(
  chainId: number,
  tokenAddress: Address,
  address: Address,
) {
  return ["wallet-proofs", chainId, tokenAddress, address] as const;
}

export const clearValueToBoolean = decodeEncryptedBoolean;

function useProofDecrypt({
  tokenAddress,
  handle,
}: {
  tokenAddress: Address;
  handle: Hex;
}) {
  const [requested, setRequested] = useState(false);
  const [permitReady, setPermitReady] = useState(false);
  const [permitError, setPermitError] = useState(false);
  const [retryingDecrypt, setRetryingDecrypt] = useState(false);

  const hasHandle = isUsableHandle(handle);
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

  const result = clearValueToBoolean(decryptQuery.data?.[handle]);
  const decryptError =
    requested &&
    permitReady &&
    ((decryptQuery.isError && !retryingDecrypt) ||
      (decryptQuery.data !== undefined && result === null));
  const status: ProofDecryptStatus =
    permitError || decryptError
      ? "error"
      : result !== null
        ? "decrypted"
        : requested
          ? "pending"
          : "idle";
  const waitingForPermit = requested && !permitReady;
  const pendingLabel = waitingForPermit
    ? "Waiting for permit signature"
    : "Decrypting proof";
  const errorMessage = permitError
    ? "The permit signature was not granted. Try again to authorize decryption."
    : "Could not decrypt this proof. Only the verifier can read the result. Check that this wallet is the verifier, then try again.";

  async function onDecrypt() {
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
        const permit = await hasPermitQuery.refetch();
        if (permit.error) throw permit.error;
        allowed = permit.data === true;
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

  return {
    status,
    result,
    waitingForPermit,
    pendingLabel,
    errorMessage,
    onDecrypt,
  };
}

function ProofResultDecrypt({
  tokenAddress,
  handle,
}: {
  tokenAddress: Address;
  handle: Hex;
}) {
  const decrypt = useProofDecrypt({ tokenAddress, handle });
  const { onDecrypt } = decrypt;

  if (!isUsableHandle(handle)) {
    return (
      <p className="text-sm text-ink-muted">No decryptable result handle.</p>
    );
  }

  if (decrypt.status === "decrypted") {
    const clean = decrypt.result === true;
    return (
      <div role="status" className="flex flex-col gap-2">
        <div>
          <StatusPill tone={clean ? "clean" : "dirty"}>
            {clean ? "Clean result" : "Tainted result"}
          </StatusPill>
        </div>
        <p className="text-sm text-ink">
          {clean
            ? "The wallet's taint was within the dust limit when this proof was created."
            : "The wallet's taint was above the dust limit when this proof was created."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          onClick={onDecrypt}
          disabled={decrypt.status === "pending"}
          aria-busy={decrypt.status === "pending"}
        >
          {decrypt.status === "pending"
            ? decrypt.waitingForPermit
              ? "Waiting for permit..."
              : "Decrypting..."
            : decrypt.status === "error"
              ? "Try again"
              : "Decrypt result"}
        </Button>
      </div>
      {decrypt.status === "pending" ? (
        <Spinner label={decrypt.pendingLabel} />
      ) : null}
      {decrypt.status === "error" ? (
        <ErrorNotice title="Could not decrypt proof">
          {decrypt.errorMessage}
        </ErrorNotice>
      ) : null}
    </div>
  );
}

function TransactionHashBadge({ hash }: { hash: string }) {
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

function ProofSummaryRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

function IncomingProofRow({
  proof,
  tokenAddress,
}: {
  proof: IncomingCleanProof;
  tokenAddress: Address;
}) {
  return (
    <li className="flex flex-col gap-3 border-b border-rule py-4 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-medium text-ink-muted">Owner</span>
          <AddressBadge address={proof.owner} />
        </div>
        <span className="text-xs text-ink-muted">
          Block {proof.blockNumber.toString()}
        </span>
      </div>

      <dl className="flex flex-col gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs font-medium text-ink-muted">Result handle</dt>
          <dd className="min-w-0">
            <HandleBadge handle={proof.clean} />
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs font-medium text-ink-muted">
            Transaction hash
          </dt>
          <dd className="min-w-0">
            <TransactionHashBadge hash={proof.transactionHash} />
          </dd>
        </div>
      </dl>

      <ProofResultDecrypt tokenAddress={tokenAddress} handle={proof.clean} />
    </li>
  );
}

function WalletIncomingProofs({
  address,
  chainId,
  tokenAddress,
}: {
  address: Address;
  chainId: number;
  tokenAddress: Address;
}) {
  const {
    data: proofs,
    isPending,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: proofsQueryKey(chainId, tokenAddress, address),
    queryFn: () => readIncomingProofs({ account: address, tokenAddress }),
    staleTime: 15_000,
    retry: false,
  });

  const visibleProofs = (proofs ?? []).filter(
    (proof) => proof.verifier.toLowerCase() === address.toLowerCase(),
  );

  return (
    <div className="flex flex-col gap-4 border-t border-rule pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h3
            id="incoming-proofs-heading"
            className="text-sm font-semibold text-ink"
          >
            Incoming proofs
          </h3>
          <p className="max-w-2xl text-sm text-ink-muted">
            Proofs where this wallet is the verifier. Decrypt a result to see
            the yes/no answer for that proof.
          </p>
        </div>
        <Button variant="quiet" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? "Refreshing..." : "Refresh list"}
        </Button>
      </div>

      {isPending ? <Spinner label="Reading incoming proofs" /> : null}

      {isError ? (
        <ErrorNotice
          title="Could not read incoming proofs"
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
          The CleanProof log read did not respond. Check the RPC connection and
          try again.
        </ErrorNotice>
      ) : null}

      {!isPending && !isError && visibleProofs.length === 0 ? (
        <EmptyState
          variant="plain"
          title="No incoming proofs yet"
          description="When a wallet proves clean to this address, the proof appears here to decrypt."
        />
      ) : null}

      {visibleProofs.length > 0 ? (
        <ul aria-label="Incoming proofs" className="border-t border-rule">
          {visibleProofs.map((proof) => (
            <IncomingProofRow
              key={`${proof.transactionHash}:${proof.logIndex}:${proof.clean}`}
              proof={proof}
              tokenAddress={tokenAddress}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function WalletProveCleanCard({
  address,
  chainId,
  tokenAddress,
}: {
  address: Address;
  chainId: number;
  tokenAddress: Address;
}) {
  const config = useConfig();
  const queryClient = useQueryClient();
  const { demoEnabled, assignments } = usePersona();
  const exchangeVerifier =
    demoEnabled && assignments.exchange ? assignments.exchange : "";

  const [editedVerifier, setEditedVerifier] = useState<string | null>(null);
  const verifierInput = editedVerifier ?? exchangeVerifier;
  const [verifierTouched, setVerifierTouched] = useState(false);
  const [flow, setFlow] = useState<ProveCleanFlow>({ phase: "idle" });
  const stageRef = useRef<"confirming" | "pending">("confirming");

  const busy = flow.phase === "confirming" || flow.phase === "pending";
  const validation = validateVerifierAddress(verifierInput);
  const showError = verifierInput.trim() !== "" || verifierTouched;
  const inputError = showError ? (validation.error ?? undefined) : undefined;
  const isSelfTarget =
    validation.address !== null &&
    validation.address.toLowerCase() === address.toLowerCase();

  function invalidateProofs() {
    void queryClient.invalidateQueries({
      queryKey: proofsQueryKey(chainId, tokenAddress, address),
    });
  }

  function resetTransientFlow() {
    if (flow.phase === "success" || flow.phase === "error") {
      setFlow({ phase: "idle" });
    }
  }

  function onVerifierChange(value: string) {
    setEditedVerifier(value);
    resetTransientFlow();
  }

  function useOwnAddress() {
    setEditedVerifier(address);
    resetTransientFlow();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setVerifierTouched(true);
    const result = validateVerifierAddress(verifierInput);
    if (result.address === null) {
      resetTransientFlow();
      return;
    }

    const verifier = result.address;
    stageRef.current = "confirming";
    setFlow({ phase: "confirming" });

    try {
      const { hash, proof } = await proveClean({
        config,
        chainId,
        tokenAddress,
        verifier,
        onSubmitted: () => {
          stageRef.current = "pending";
          setFlow({ phase: "pending" });
        },
      });
      setFlow({ phase: "success", hash, proof, verifier });
      setVerifierTouched(false);
      invalidateProofs();
    } catch (error) {
      const stage = stageRef.current;
      setFlow({
        phase: "error",
        stage,
        message: describeWriteError(error, "proveClean"),
      });
      if (isPendingStage(stage)) {
        invalidateProofs();
      }
    }
  }

  const buttonLabel =
    flow.phase === "confirming"
      ? "Confirm in wallet"
      : flow.phase === "pending"
        ? "Proving..."
        : "Prove clean";

  const pendingMessage =
    flow.phase === "confirming"
      ? "Confirm the Prove clean transaction in your wallet"
      : flow.phase === "pending"
        ? "Waiting for proof confirmation"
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
          errorTitle="Prove clean failed"
        />
      );
    }
    return <TxStatus variant="action" state={flow.phase} />;
  })();

  const successProof = flow.phase === "success" ? flow.proof : null;
  const successVerifier =
    flow.phase === "success" ? (successProof?.verifier ?? flow.verifier) : null;
  const isSelfProof =
    successProof !== null &&
    successVerifier !== null &&
    successVerifier.toLowerCase() === address.toLowerCase();

  return (
    <section
      aria-labelledby="prove-clean-heading"
      className="flex flex-col gap-5 rounded-card border border-rule bg-surface p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="prove-clean-heading"
          className="text-base font-semibold text-ink"
        >
          Prove clean
        </h2>
        <p className="max-w-2xl text-sm text-ink-muted">
          Create an encrypted yes/no proof that your taint is within the dust
          limit for a chosen verifier to check.
        </p>
      </div>

      <p className="max-w-2xl border-t border-rule pt-4 text-sm text-ink">
        Your verifier can decrypt only this yes/no answer. Nobody learns your
        balance or dirty amount. To check your own status, prove clean to your
        own address first.
      </p>
      <p className="max-w-2xl text-sm text-ink-muted">
        This proof applies to the moment it was created. Only the verifier can
        decrypt the result.
      </p>

      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <Input
          label="Verifier address"
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="0x..."
          value={verifierInput}
          onChange={(event) => onVerifierChange(event.target.value)}
          disabled={busy}
          error={inputError}
          hint={
            isSelfTarget
              ? "Self-proof: after the proof confirms, you can decrypt the yes/no result."
              : "Only this address can decrypt the proof result."
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="secondary"
            disabled={busy}
            aria-busy={busy}
          >
            {buttonLabel}
          </Button>
          <Button variant="quiet" onClick={useOwnAddress} disabled={busy}>
            Use my address
          </Button>
          {busy ? (
            <span className="text-xs text-ink-muted">
              Keep this tab open while the proof confirms.
            </span>
          ) : null}
        </div>
      </form>

      {pendingMessage ? <Spinner label={pendingMessage} /> : null}

      {txStatus}

      {flow.phase === "success" ? (
        <div
          role="status"
          className="flex flex-col gap-4 border-t border-rule pt-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="brand">Proof issued</StatusPill>
            <span className="text-sm text-ink-muted">
              Share the result handle and transaction hash with the verifier.
            </span>
          </div>

          {!flow.proof ? (
            <p className="text-sm text-ink">
              The proof transaction confirmed, but its CleanProof event was not
              found in the receipt. Check the transaction hash before sharing.
            </p>
          ) : null}

          <dl className="grid grid-cols-1 gap-3 rounded-card border border-rule bg-surface p-4 sm:grid-cols-2">
            <ProofSummaryRow label="Owner">
              <AddressBadge address={flow.proof?.owner ?? address} />
            </ProofSummaryRow>
            <ProofSummaryRow label="Verifier">
              <AddressBadge address={flow.proof?.verifier ?? flow.verifier} />
            </ProofSummaryRow>
            <ProofSummaryRow label="Result handle">
              {flow.proof ? (
                <HandleBadge handle={flow.proof.clean} />
              ) : (
                <span className="text-sm text-ink-muted">
                  No result handle in receipt
                </span>
              )}
            </ProofSummaryRow>
            <ProofSummaryRow label="Transaction hash">
              <TransactionHashBadge hash={flow.hash} />
            </ProofSummaryRow>
          </dl>

          {flow.proof && isSelfProof ? (
            <div className="flex flex-col gap-2 border-t border-rule pt-4">
              <p className="text-sm text-ink">
                Self-proof: this wallet is the verifier, so you can decrypt the
                yes/no result.
              </p>
              <ProofResultDecrypt
                key={flow.proof.clean}
                tokenAddress={tokenAddress}
                handle={flow.proof.clean}
              />
            </div>
          ) : flow.proof ? (
            <p className="text-sm text-ink-muted">
              You proved to another address. Only that verifier can decrypt the
              result; this wallet cannot.
            </p>
          ) : null}
        </div>
      ) : null}

      <WalletIncomingProofs
        address={address}
        chainId={chainId}
        tokenAddress={tokenAddress}
      />
    </section>
  );
}

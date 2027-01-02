"use client";

import { useQuery } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Address, Hex } from "viem";
import {
  AddressBadge,
  Button,
  EmptyState,
  ErrorNotice,
  HandleBadge,
  Lamp,
  Spinner,
  StatusPill,
  TableView,
  type TableColumn,
} from "@/components/ui";
import {
  decodeEncryptedBoolean,
  isUsableCleanProofHandle,
} from "@/lib/chain/clean-proof";
import { deploymentStartBlock } from "@/lib/contracts";
import { formatTimestamp, truncateAddress } from "@/lib/format";
import {
  useDecryptValues,
  useGrantPermit,
  useHasPermit,
} from "@/features/wallet/wallet-zama";
import {
  CLEAN_PROOF_EXPLANATION,
  CLEAN_PROOF_FRESHNESS_SECONDS,
  cleanProofFreshnessGuidance,
  formatCleanProofAge,
  formatFreshnessWindow,
  isCleanProofStale,
  readExchangeCleanProofs,
  sameExchangeAddress,
  type ExchangeCleanProof,
} from "./exchange-data";
import { TransactionHashBadge } from "./exchange-screening";

function proofKey(proof: ExchangeCleanProof): string {
  return `${proof.transactionHash}:${proof.logIndex}:${proof.clean}`;
}

function ProofCheckRunner({
  tokenAddress,
  handle,
  onDecrypted,
}: {
  tokenAddress: Address;
  handle: Hex;
  onDecrypted: (clean: boolean) => void;
}) {
  const [requested, setRequested] = useState(false);
  const [permitReady, setPermitReady] = useState(false);
  const [permitError, setPermitError] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const hasHandle = isUsableCleanProofHandle(handle);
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

  const decrypted = decodeEncryptedBoolean(decryptQuery.data?.[handle]);
  const decryptError =
    requested &&
    permitReady &&
    ((decryptQuery.isError && !retrying) ||
      (decryptQuery.data !== undefined && decrypted === null));
  const errorMessage = permitError
    ? "The permit signature was not granted. Try again to authorize decryption."
    : decryptError
      ? "Could not decrypt this proof. Only the proof verifier can read the result. Check that this wallet is the verifier, then try again."
      : null;
  const pendingLabel =
    requested && !permitReady && !permitError
      ? "Waiting for permit signature"
      : "Checking proof...";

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

  const deliveredRef = useRef(false);
  useEffect(() => {
    if (decrypted === null || deliveredRef.current) return;
    deliveredRef.current = true;
    onDecrypted(decrypted);
  }, [decrypted, onDecrypted]);

  if (!hasHandle) {
    return (
      <p className="text-sm text-ink-muted">No decryptable result handle.</p>
    );
  }

  if (errorMessage) {
    return (
      <ErrorNotice
        title="Could not decrypt proof"
        action={
          <Button
            variant="secondary"
            onClick={() => void onDecrypt()}
            disabled={retrying}
            aria-busy={retrying}
          >
            {retrying ? "Trying again..." : "Try again"}
          </Button>
        }
      >
        {errorMessage}
      </ErrorNotice>
    );
  }

  if (decrypted !== null) return null;

  return <Spinner label={pendingLabel} />;
}

export function ExchangeCleanProofs({
  activeAddress,
  tokenAddress,
  chainId,
  connectedAddress,
  isConnected,
  freshnessSeconds = CLEAN_PROOF_FRESHNESS_SECONDS,
}: {
  activeAddress: Address;
  tokenAddress: Address;
  chainId: number | undefined;
  connectedAddress: Address | null;
  isConnected: boolean;
  freshnessSeconds?: number;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, boolean>>({});
  const [nowSeconds, setNowSeconds] = useState(() =>
    Math.floor(Date.now() / 1000),
  );
  const noteId = useId();

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSeconds(Math.floor(Date.now() / 1000));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const {
    data: proofData,
    isPending,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: [
      "exchange-clean-proofs",
      chainId ?? "unconnected",
      tokenAddress,
      activeAddress,
    ],
    queryFn: () =>
      readExchangeCleanProofs({
        tokenAddress,
        verifierAddress: activeAddress,
        fromBlock: deploymentStartBlock,
      }),
    staleTime: 0,
  });

  const proofs = useMemo(() => proofData ?? [], [proofData]);
  const canCheck = Boolean(
    isConnected &&
    connectedAddress &&
    sameExchangeAddress(connectedAddress, activeAddress),
  );
  const selectedProof = selectedKey
    ? (proofs.find((proof) => proofKey(proof) === selectedKey) ?? null)
    : null;
  const selectedResult = selectedKey ? results[selectedKey] : undefined;
  const waitingForSelected =
    selectedKey !== null &&
    selectedProof !== null &&
    selectedResult === undefined;

  const columns: Array<TableColumn<ExchangeCleanProof>> = [
    {
      key: "owner",
      header: "Owner",
      render: (proof) => <AddressBadge address={proof.owner} />,
    },
    {
      key: "time",
      header: "Time",
      render: (proof) => (
        <span className="flex flex-col gap-0.5 text-sm text-ink-muted">
          <span>{formatTimestamp(proof.timestamp)}</span>
          <span className="text-xs">
            {formatCleanProofAge(proof.timestamp, nowSeconds)}
          </span>
        </span>
      ),
    },
    {
      key: "transaction",
      header: "Transaction",
      render: (proof) => <TransactionHashBadge hash={proof.transactionHash} />,
    },
    {
      key: "status",
      header: "Status",
      render: (proof) => {
        const decrypted = results[proofKey(proof)] !== undefined;
        return (
          <StatusPill tone={decrypted ? "brand" : "neutral"}>
            {decrypted ? "Decrypted" : "Unread"}
          </StatusPill>
        );
      },
    },
    {
      key: "action",
      header: "Action",
      render: (proof) => {
        const key = proofKey(proof);
        const selected = selectedKey === key;
        return (
          <Button
            variant="secondary"
            onClick={() => setSelectedKey(key)}
            disabled={!canCheck || waitingForSelected}
            aria-expanded={selected}
            aria-controls="proof-lamp"
            aria-describedby={!canCheck ? noteId : undefined}
            className={selected ? "border-brand-ink bg-accent-soft" : ""}
          >
            Check proof
          </Button>
        );
      },
    },
  ];

  const selectedStale = selectedProof
    ? isCleanProofStale(selectedProof.timestamp, nowSeconds, freshnessSeconds)
    : false;
  const handleDecrypted = useCallback(
    (clean: boolean) => {
      if (!selectedKey) return;
      setResults((current) => ({ ...current, [selectedKey]: clean }));
    },
    [selectedKey],
  );

  return (
    <section
      aria-labelledby="proofs-heading"
      className="flex flex-col gap-4 border-t border-rule pt-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="proofs-heading" className="text-xl font-semibold text-ink">
            Clean proof inbox
          </h2>
          <p className="max-w-2xl text-sm text-ink-muted">
            Clean proofs issued to this verifier address. Results are revealed
            only when you check a proof.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-busy={isFetching}
        >
          {isFetching ? "Refreshing..." : "Refresh proofs"}
        </Button>
      </div>

      <div className="flex flex-col gap-1">
        <p className="max-w-3xl text-sm text-ink">{CLEAN_PROOF_EXPLANATION}</p>
        <p className="max-w-3xl text-sm text-ink-muted">
          {cleanProofFreshnessGuidance(freshnessSeconds)}
        </p>
      </div>

      {!canCheck ? (
        <div
          id={noteId}
          className="flex max-w-2xl flex-col gap-1 rounded-card border border-rule bg-surface p-3 shadow-card"
        >
          <p className="text-sm font-semibold text-ink">
            {!isConnected || !connectedAddress
              ? "Connect the verifier wallet to check proofs"
              : "Connected wallet is not the proof verifier"}
          </p>
          <p className="text-sm text-ink-muted">
            Only the verifier wallet, {truncateAddress(activeAddress)}, can
            decrypt a clean proof result. You can still view public proof
            events.
          </p>
        </div>
      ) : null}

      {isPending ? (
        <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
          <Spinner label="Reading clean proofs" />
        </div>
      ) : isError ? (
        <ErrorNotice
          title="Could not read clean proofs"
          action={
            <Button
              variant="secondary"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              {isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The public CleanProof event scan did not respond from chain 97. Check
          the RPC connection and try again.
        </ErrorNotice>
      ) : (
        <TableView
          caption="Clean proof inbox"
          columns={columns}
          rows={proofs}
          getRowKey={(row) => proofKey(row)}
          empty={
            <EmptyState
              variant="plain"
              title="No clean proofs yet"
              description="Clean proofs shared with this exchange verifier address appear here without an amount."
            />
          }
        />
      )}

      {selectedProof ? (
        <div
          id="proof-lamp"
          className="flex flex-col gap-4 border-t border-rule pt-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-xs font-medium text-ink-muted">
                Selected proof
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <AddressBadge address={selectedProof.owner} showCopy={false} />
                <span className="text-sm text-ink-muted">to</span>
                <AddressBadge
                  address={selectedProof.verifier}
                  showCopy={false}
                />
              </div>
            </div>
            <Button variant="quiet" onClick={() => setSelectedKey(null)}>
              Close
            </Button>
          </div>

          {selectedResult !== undefined ? (
            <Lamp
              status={selectedResult ? "clean" : "tainted"}
              title={
                selectedResult
                  ? "Clean: within dust limit"
                  : "Tainted: rejected"
              }
              detail={
                selectedResult
                  ? "The wallet's taint was within the dust threshold when this proof was created."
                  : "The wallet's taint was above the dust threshold when this proof was created. Do not rely on this proof."
              }
              timestamp={`Proof created ${formatTimestamp(selectedProof.timestamp)}`}
            />
          ) : (
            <ProofCheckRunner
              key={proofKey(selectedProof)}
              tokenAddress={tokenAddress}
              handle={selectedProof.clean}
              onDecrypted={handleDecrypted}
            />
          )}

          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs font-medium text-ink-muted">Owner</dt>
              <dd className="min-w-0">
                <AddressBadge address={selectedProof.owner} />
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs font-medium text-ink-muted">Verifier</dt>
              <dd className="min-w-0">
                <AddressBadge address={selectedProof.verifier} />
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs font-medium text-ink-muted">
                Proof created
              </dt>
              <dd className="text-sm text-ink">
                {formatTimestamp(selectedProof.timestamp)} (
                {formatCleanProofAge(selectedProof.timestamp, nowSeconds)})
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs font-medium text-ink-muted">
                Transaction
              </dt>
              <dd className="min-w-0">
                <TransactionHashBadge hash={selectedProof.transactionHash} />
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
              <dt className="text-xs font-medium text-ink-muted">
                Result handle
              </dt>
              <dd className="min-w-0">
                <HandleBadge handle={selectedProof.clean} />
              </dd>
            </div>
          </dl>

          {selectedStale ? (
            <div
              role="status"
              className="flex flex-col items-start gap-1 border-t border-rule pt-3"
            >
              <StatusPill tone="wait">Request a new proof</StatusPill>
              <p className="max-w-2xl text-sm text-ink">
                This proof is{" "}
                {formatCleanProofAge(selectedProof.timestamp, nowSeconds)},
                beyond the {formatFreshnessWindow(freshnessSeconds)} demo
                freshness window. Ask the owner for a new proof before relying
                on it. Freshness is display only and is not enforced on-chain.
              </p>
            </div>
          ) : (
            <p className="text-xs text-ink-muted">
              Within the {formatFreshnessWindow(freshnessSeconds)} demo
              freshness window. Freshness is display only and is not enforced
              on-chain.
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}

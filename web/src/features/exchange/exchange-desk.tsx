"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useCallback, useId, useMemo, useState, type FormEvent } from "react";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { ScreenHeader } from "@/components/screen-header";
import {
  AddressBadge,
  Button,
  EmptyState,
  ErrorNotice,
  Input,
  Lamp,
  Spinner,
  StatusPill,
  TableView,
  type TableColumn,
} from "@/components/ui";
import { usePersona } from "@/features/demo/persona-context";
import {
  findPersonaByAddress,
  getPersona,
  type PersonaAssignments,
} from "@/features/demo/personas";
import {
  contractAddresses,
  deploymentStartBlock,
  isConfiguredAddress,
} from "@/lib/contracts";
import {
  formatTimestamp,
  formatTokenAmount,
  truncateAddress,
} from "@/lib/format";
import {
  CLEAN_PROOF_FRESHNESS_SECONDS,
  EXCHANGE_DUST_EXPLANATION,
  parseExchangeAddress,
  readExchangeDeposits,
  readExchangeDust,
  sameExchangeAddress,
  validateExchangeAddressInput,
  type ExchangeDeposit,
} from "./exchange-data";
import { ExchangeCleanProofs } from "./exchange-clean-proofs";
import {
  ExchangeScreeningPanel,
  type ExchangeScreeningResult,
  type SessionScreeningResults,
} from "./exchange-screening";

type ExchangeAddressSource =
  "connected" | "manual" | "configured" | "persona" | "none";

const SOURCE_LABELS: Record<ExchangeAddressSource, string> = {
  connected: "Connected Exchange wallet",
  manual: "Manually viewed address",
  configured: "Configured exchange address",
  persona: "Exchange persona address",
  none: "No address selected",
};

const SOURCE_DESCRIPTIONS: Record<ExchangeAddressSource, string> = {
  connected:
    "The connected wallet is assigned the Exchange persona in demo mode, so its address is the deposit recipient.",
  manual:
    "Viewing public deposits for the address entered below. Connect that wallet to screen deposits.",
  configured:
    "Default exchange address from NEXT_PUBLIC_EXCHANGE_ADDRESS. You can view another address below.",
  persona:
    "Default exchange address from the Exchange persona assignment in demo mode.",
  none: "",
};

type DepositFilter = "all" | "unscreened";

function SenderCell({
  address,
  assignments,
}: {
  address: Address;
  assignments: PersonaAssignments;
}) {
  const personaId = findPersonaByAddress(assignments, address);
  const personaLabel = personaId ? getPersona(personaId).label : null;

  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <AddressBadge address={address} showCopy={false} />
      {personaLabel ? (
        <span className="text-xs text-ink-muted">{personaLabel}</span>
      ) : null}
    </div>
  );
}

function ExchangeWorkspace({
  activeAddress,
  tokenAddress,
  chainId,
  connectedAddress,
  isConnected,
  assignments,
  proofFreshnessSeconds,
}: {
  activeAddress: Address;
  tokenAddress: Address;
  chainId: number | undefined;
  connectedAddress: Address | null;
  isConnected: boolean;
  assignments: PersonaAssignments;
  proofFreshnessSeconds: number;
}) {
  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(
    null,
  );
  const [filter, setFilter] = useState<DepositFilter>("all");
  const [sessionResults, setSessionResults] = useState<SessionScreeningResults>(
    {},
  );
  const screenNoteId = useId();

  const handleScreeningResult = useCallback(
    (transferId: bigint, result: ExchangeScreeningResult) => {
      setSessionResults((current) => ({
        ...current,
        [transferId.toString()]: result,
      }));
    },
    [],
  );

  const {
    data: depositData,
    isPending,
    isError,
    isFetching,
    refetch: refetchDeposits,
  } = useQuery({
    queryKey: [
      "exchange-deposits",
      chainId ?? "unconnected",
      tokenAddress,
      activeAddress,
    ],
    queryFn: () =>
      readExchangeDeposits({
        tokenAddress,
        exchangeAddress: activeAddress,
        fromBlock: deploymentStartBlock,
      }),
    staleTime: 0,
  });

  const {
    data: dust,
    isPending: dustPending,
    isError: dustError,
    isFetching: dustFetching,
    refetch: refetchDust,
  } = useQuery({
    queryKey: ["exchange-dust", chainId ?? "unconnected", tokenAddress],
    queryFn: () => readExchangeDust({ tokenAddress }),
    staleTime: 60_000,
  });

  const deposits = useMemo(() => depositData ?? [], [depositData]);
  const canScreen = Boolean(
    isConnected &&
    connectedAddress &&
    sameExchangeAddress(connectedAddress, activeAddress),
  );
  const refreshing = isFetching || dustFetching;
  const visibleDeposits = useMemo(
    () =>
      filter === "unscreened"
        ? deposits.filter(
            (deposit) => !sessionResults[deposit.transferId.toString()],
          )
        : deposits,
    [deposits, filter, sessionResults],
  );
  const selectedDeposit = selectedTransferId
    ? (deposits.find(
        (deposit) => deposit.transferId.toString() === selectedTransferId,
      ) ?? null)
    : null;

  async function refreshAll() {
    await Promise.all([refetchDeposits(), refetchDust()]);
  }

  const columns: Array<TableColumn<ExchangeDeposit>> = [
    {
      key: "id",
      header: "Transfer",
      render: (deposit) => {
        const transferId = deposit.transferId.toString();
        return (
          <Link
            href={`/explorer?transfer=${transferId}`}
            aria-label={`View transfer #${transferId} in the public explorer`}
            className="inline-flex min-h-11 items-center font-mono text-sm font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
          >
            #{transferId}
          </Link>
        );
      },
    },
    {
      key: "sender",
      header: "Sender",
      render: (deposit) => (
        <SenderCell address={deposit.from} assignments={assignments} />
      ),
    },
    {
      key: "time",
      header: "Time",
      render: (deposit) => (
        <span className="text-sm text-ink-muted">
          {formatTimestamp(deposit.timestamp)}
        </span>
      ),
    },
    {
      key: "screening",
      header: "Screening",
      render: (deposit) => {
        const result = sessionResults[deposit.transferId.toString()];
        if (!result) {
          return <StatusPill tone="neutral">Unscreened</StatusPill>;
        }
        return (
          <StatusPill tone={result.clean ? "clean" : "dirty"}>
            {result.clean ? "Clean" : "Tainted"}
          </StatusPill>
        );
      },
    },
    {
      key: "action",
      header: "Action",
      render: (deposit) => {
        const transferId = deposit.transferId.toString();
        const selected = selectedTransferId === transferId;
        return (
          <Button
            variant="secondary"
            onClick={() =>
              setSelectedTransferId((current) =>
                current === transferId ? null : transferId,
              )
            }
            disabled={!canScreen}
            aria-expanded={selected}
            aria-controls="screening-panel"
            aria-describedby={!canScreen ? screenNoteId : undefined}
            className={selected ? "border-brand-ink bg-accent-soft" : ""}
          >
            Screen
          </Button>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section
          aria-labelledby="deposits-heading"
          className="flex min-w-0 flex-col gap-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2
                id="deposits-heading"
                className="text-xl font-semibold text-ink"
              >
                Incoming deposits
              </h2>
              <p className="max-w-2xl text-sm text-ink-muted">
                Public transfer logs sent to this address, newest first. Amounts
                stay encrypted and are never shown here.
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => void refreshAll()}
              disabled={refreshing}
              aria-busy={refreshing}
            >
              {refreshing ? "Refreshing..." : "Refresh deposits"}
            </Button>
          </div>

          <div className="flex flex-col gap-1 border-t border-rule pt-4">
            {dustPending ? (
              <Spinner label="Reading dust threshold" />
            ) : dustError ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-status-wait">
                  Dust threshold unavailable
                </span>
                <Button
                  variant="quiet"
                  onClick={() => void refetchDust()}
                  disabled={dustFetching}
                >
                  Retry threshold
                </Button>
              </div>
            ) : (
              <p className="text-sm font-medium text-ink">
                Dust threshold: {formatTokenAmount(dust ?? 0n)} nUSDC
              </p>
            )}
            <p className="max-w-2xl text-sm text-ink-muted">
              {EXCHANGE_DUST_EXPLANATION}
            </p>
          </div>

          {!canScreen ? (
            <div
              id={screenNoteId}
              className="flex flex-col gap-1 rounded-card border border-rule bg-surface p-3 shadow-card"
            >
              <p className="text-sm font-semibold text-ink">
                {!isConnected || !connectedAddress
                  ? "Connect the recipient wallet to screen"
                  : "Connected wallet is not the deposit recipient"}
              </p>
              <p className="text-sm text-ink-muted">
                Screening requires connecting the deposit recipient wallet,{" "}
                {truncateAddress(activeAddress)}. You can still view public
                deposits.
              </p>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Deposit filter"
              className="inline-flex rounded-control border border-rule p-1"
            >
              <button
                type="button"
                aria-pressed={filter === "all"}
                onClick={() => setFilter("all")}
                className={`min-h-11 rounded-control px-3 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none ${
                  filter === "all"
                    ? "bg-accent-soft font-semibold text-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                All transfers to this address
              </button>
              <button
                type="button"
                aria-pressed={filter === "unscreened"}
                onClick={() => setFilter("unscreened")}
                className={`min-h-11 rounded-control px-3 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none ${
                  filter === "unscreened"
                    ? "bg-accent-soft font-semibold text-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Only unscreened
              </button>
            </div>
            {depositData ? (
              <p className="text-sm text-ink-muted">
                Showing {visibleDeposits.length} of {deposits.length} deposits.
              </p>
            ) : null}
          </div>
          {filter === "unscreened" &&
          Object.keys(sessionResults).length === 0 ? (
            <p className="text-sm text-ink-muted">
              No deposits have been screened in this session yet, so every
              transfer is listed.
            </p>
          ) : null}

          {isPending ? (
            <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
              <Spinner label="Reading exchange deposits" />
            </div>
          ) : isError ? (
            <ErrorNotice
              title="Could not read exchange deposits"
              action={
                <Button
                  variant="secondary"
                  onClick={() => void refetchDeposits()}
                  disabled={isFetching}
                >
                  {isFetching ? "Retrying..." : "Try again"}
                </Button>
              }
            >
              The public Logged event scan did not respond from chain 97. Check
              the RPC connection and try again.
            </ErrorNotice>
          ) : (
            <TableView
              caption="Incoming deposits"
              columns={columns}
              rows={visibleDeposits}
              getRowKey={(row) => row.transferId.toString()}
              empty={
                deposits.length === 0 ? (
                  <EmptyState
                    variant="plain"
                    title="No deposits yet"
                    description="Send confidential nUSDC to this address to see it here."
                  />
                ) : (
                  <EmptyState
                    variant="plain"
                    title="No unscreened deposits"
                    description="Every deposit in this view has a screening result for this session."
                  />
                )
              }
            />
          )}
        </section>

        <section
          id="screening-panel"
          aria-labelledby="lamp-heading"
          className="flex flex-col gap-4"
        >
          <h2 id="lamp-heading" className="text-xl font-semibold text-ink">
            Screening lamp
          </h2>
          {selectedDeposit ? (
            <>
              <div className="flex flex-col gap-2 rounded-card border border-rule bg-surface p-4 shadow-card">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="text-xs font-medium text-ink-muted">
                      Selected deposit
                    </p>
                    <p className="text-sm font-semibold text-ink">
                      Transfer #{selectedDeposit.transferId.toString()}
                    </p>
                  </div>
                  <Button
                    variant="quiet"
                    onClick={() => setSelectedTransferId(null)}
                  >
                    Close
                  </Button>
                </div>
                <div className="flex min-w-0 flex-col gap-1 text-sm">
                  <span className="text-xs font-medium text-ink-muted">
                    From
                  </span>
                  <SenderCell
                    address={selectedDeposit.from}
                    assignments={assignments}
                  />
                </div>
                <p className="text-xs text-ink-muted">
                  {formatTimestamp(selectedDeposit.timestamp)}
                </p>
              </div>
              <ExchangeScreeningPanel
                key={selectedDeposit.transferId.toString()}
                deposit={selectedDeposit}
                tokenAddress={tokenAddress}
                chainId={chainId}
                canScreen={canScreen}
                result={
                  sessionResults[selectedDeposit.transferId.toString()] ?? null
                }
                onResult={handleScreeningResult}
              />
            </>
          ) : (
            <Lamp status="idle" />
          )}
        </section>
      </div>

      <ExchangeCleanProofs
        activeAddress={activeAddress}
        tokenAddress={tokenAddress}
        chainId={chainId}
        connectedAddress={connectedAddress}
        isConnected={isConnected}
        freshnessSeconds={proofFreshnessSeconds}
      />
    </div>
  );
}

export function ExchangeDesk({
  configuredAddress: configuredAddressInput,
  proofFreshnessSeconds = CLEAN_PROOF_FRESHNESS_SECONDS,
}: {
  configuredAddress?: string | null;
  proofFreshnessSeconds?: number;
}) {
  const { address: rawAddress, chainId, isConnected } = useAccount();
  const { assignments, demoEnabled } = usePersona();
  const [manualAddress, setManualAddress] = useState<Address | null>(null);
  const [manualInput, setManualInput] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);

  const connectedAddress = parseExchangeAddress(rawAddress);
  const configuredAddress = parseExchangeAddress(configuredAddressInput);
  const personaAddress = parseExchangeAddress(assignments.exchange);
  const connectedExchange = Boolean(
    demoEnabled &&
    connectedAddress &&
    findPersonaByAddress(assignments, connectedAddress) === "exchange",
  );

  let activeAddress: Address | null = null;
  let addressSource: ExchangeAddressSource = "none";

  if (connectedExchange && connectedAddress) {
    activeAddress = connectedAddress;
    addressSource = "connected";
  } else if (manualAddress) {
    activeAddress = manualAddress;
    addressSource = "manual";
  } else if (configuredAddress) {
    activeAddress = configuredAddress;
    addressSource = "configured";
  } else if (personaAddress) {
    activeAddress = personaAddress;
    addressSource = "persona";
  }

  const tokenAddress = contractAddresses.nodaToken;
  const tokenConfigured = isConfiguredAddress(tokenAddress);
  const hasDefaultAddress = Boolean(configuredAddress || personaAddress);

  function onManualSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateExchangeAddressInput(manualInput);
    if (result.error) {
      setManualError(result.error);
      return;
    }
    setManualError(null);
    setManualAddress(result.address);
  }

  function resetManualAddress() {
    setManualAddress(null);
    setManualInput("");
    setManualError(null);
  }

  return (
    <div className="flex flex-col gap-8">
      <ScreenHeader
        title="Exchange Desk"
        description="Incoming confidential nUSDC deposits to the exchange address, with public transfer metadata and no amounts."
      />

      <section
        aria-labelledby="deposit-address-heading"
        className="flex flex-col gap-4 rounded-card border border-rule bg-surface p-4 shadow-card sm:p-6"
      >
        <div className="flex flex-col gap-1">
          <h2
            id="deposit-address-heading"
            className="text-base font-semibold text-ink"
          >
            Deposit address
          </h2>
          <p className="max-w-2xl text-sm text-ink-muted">
            Deposits come from public transfer logs. Only the recipient wallet
            can screen them.
          </p>
        </div>

        {activeAddress ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-ink-muted">
              Deposits shown for
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <AddressBadge address={activeAddress} />
              <StatusPill
                tone={addressSource === "connected" ? "brand" : "neutral"}
              >
                {SOURCE_LABELS[addressSource]}
              </StatusPill>
            </div>
            <p className="max-w-2xl text-sm text-ink-muted">
              {SOURCE_DESCRIPTIONS[addressSource]}
            </p>
          </div>
        ) : (
          <p className="text-sm text-ink-muted">
            No exchange address is configured. Enter an address to view its
            incoming deposits.
          </p>
        )}

        {!connectedExchange ? (
          <form
            onSubmit={onManualSubmit}
            className="flex flex-col gap-3 border-t border-rule pt-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <Input
                label="Exchange deposit address"
                value={manualInput}
                onChange={(event) => {
                  setManualInput(event.target.value);
                  if (manualError) setManualError(null);
                }}
                placeholder="0x..."
                hint="Enter the exchange recipient address to list its incoming deposits."
                error={manualError ?? undefined}
                containerClassName="min-w-0 flex-1"
                spellCheck={false}
                autoComplete="off"
              />
              <Button type="submit" variant="secondary" className="sm:mt-7">
                View deposits
              </Button>
              {manualAddress ? (
                <Button
                  type="button"
                  variant="quiet"
                  onClick={resetManualAddress}
                  className="sm:mt-7"
                >
                  {hasDefaultAddress ? "Use default address" : "Clear address"}
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </section>

      {!tokenConfigured ? (
        <EmptyState
          title="Contracts not configured"
          description="NodaToken is not configured for chain 97. Deploy the contracts, run scripts/sync-contracts, and rebuild the web app."
        />
      ) : activeAddress ? (
        <ExchangeWorkspace
          key={`${chainId ?? "none"}:${tokenAddress}:${activeAddress}:${connectedAddress ?? "none"}`}
          activeAddress={activeAddress}
          tokenAddress={tokenAddress}
          chainId={chainId}
          connectedAddress={connectedAddress}
          isConnected={isConnected}
          assignments={assignments}
          proofFreshnessSeconds={proofFreshnessSeconds}
        />
      ) : (
        <EmptyState
          title="Choose an exchange address"
          description="Enter an exchange deposit address above to load incoming deposits from public logs."
        />
      )}
    </div>
  );
}

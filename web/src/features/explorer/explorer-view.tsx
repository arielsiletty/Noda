"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ScreenHeader } from "@/components/screen-header";
import {
  AddressBadge,
  Button,
  ButtonLink,
  EmptyState,
  ErrorNotice,
  HandleBadge,
  Spinner,
  StatusPill,
  TableView,
  Tabs,
  type StatusTone,
  type TableColumn,
} from "@/components/ui";
import { CopyIcon } from "@/components/ui/icons";
import { useCopy } from "@/components/ui/use-copy";
import {
  BSC_TESTNET_ID,
  CONTRACT_LABELS,
  contractAddresses,
  deploymentStartBlock,
  isConfiguredAddress,
} from "@/lib/contracts";
import { formatTimestamp, formatTokenAmount, truncateHex } from "@/lib/format";
import {
  BSCSCAN_TESTNET_URL,
  EXPLORER_HANDLE_RULE_LABEL,
  EXPLORER_UNWRAP_STATUS_LABELS,
  HIDDEN_UNWRAP_AMOUNT_LABEL,
  MAX_EXPLORER_TRANSFERS,
  PUBLIC_FINALIZATION_LABEL,
  TRANSFERS_PAGE_SIZE,
  formatCount,
  formatUnwrapDelay,
  formatWrapRateValue,
  parseTransferIdParam,
  readExplorerCases,
  readExplorerOverview,
  readExplorerTransferById,
  readExplorerTransfers,
  readExplorerUnwraps,
  type ExplorerCase,
  type ExplorerOverview,
  type ExplorerTab,
  type ExplorerTransfer,
  type ExplorerUnwrap,
  type ExplorerUnwrapStatus,
} from "./explorer-data";

const UNWRAP_STATUS_TONES: Record<ExplorerUnwrapStatus, StatusTone> = {
  PENDING: "wait",
  HELD: "wait",
  FINALIZED: "clean",
};

export type ExplorerViewProps = {
  initialTransferId?: string | null;
  initialTransferError?: string | null;
  initialTab?: ExplorerTab;
};

function bscScanAddressUrl(address: string) {
  return `${BSCSCAN_TESTNET_URL}/address/${address}`;
}

function bscScanTxUrl(hash: string) {
  return `${BSCSCAN_TESTNET_URL}/tx/${hash}`;
}

function HashBadge({
  value,
  label,
  head = 10,
  tail = 6,
}: {
  value: string;
  label: string;
  head?: number;
  tail?: number;
}) {
  const { status, copy } = useCopy();
  const short = truncateHex(value, head, tail);
  return (
    <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
      <span
        className="min-w-0 font-mono text-sm break-all text-ink"
        title={value}
      >
        {short}
      </span>
      <button
        type="button"
        onClick={() => void copy(value)}
        aria-label={`Copy ${label} ${short}`}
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

function BscScanAddressLink({
  address,
  label,
}: {
  address: string;
  label: string;
}) {
  return (
    <a
      href={bscScanAddressUrl(address)}
      target="_blank"
      rel="noreferrer"
      aria-label={`View ${label} on BscScan (opens in a new tab)`}
      className="inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
    >
      View on BscScan
    </a>
  );
}

function BscScanTxLink({
  hash,
  children,
}: {
  hash: string;
  children: ReactNode;
}) {
  return (
    <a
      href={bscScanTxUrl(hash)}
      target="_blank"
      rel="noreferrer"
      aria-label="Open transaction on BscScan (opens in a new tab)"
      className="inline-flex min-h-11 items-center text-xs font-semibold text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
    >
      {children}
    </a>
  );
}

function TransferLink({
  transferId,
  active = false,
}: {
  transferId: bigint;
  active?: boolean;
}) {
  const id = transferId.toString();
  return (
    <Link
      href={`/explorer?transfer=${id}`}
      aria-label={`View transfer #${id} in the public ledger`}
      className={`inline-flex min-h-11 items-center font-mono text-sm font-semibold underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none ${
        active ? "text-brand-ink" : "text-ink"
      }`}
    >
      #{id}
    </Link>
  );
}

function StatsStrip({
  overview,
  isPending,
  isError,
  isFetching,
  onRetry,
}: {
  overview: ExplorerOverview | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
}) {
  if (isPending) {
    return (
      <section
        aria-label="Public chain stats"
        className="rounded-card border border-rule bg-surface px-6 py-8 shadow-card"
      >
        <Spinner label="Reading public stats" />
      </section>
    );
  }

  if (isError || !overview) {
    return (
      <ErrorNotice
        title="Could not read public stats"
        action={
          <Button variant="secondary" onClick={onRetry} disabled={isFetching}>
            {isFetching ? "Retrying..." : "Try again"}
          </Button>
        }
      >
        The public token reads did not respond from chain {BSC_TESTNET_ID}.
        Check the RPC connection and try again.
      </ErrorNotice>
    );
  }

  const cellClass = "border-r border-b border-rule p-4";
  const items: Array<{ label: string; value: ReactNode; className: string }> = [
    {
      label: "Total transfers logged",
      value: formatCount(overview.transferCount),
      className: "xl:col-span-3",
    },
    {
      label: "Active cases",
      value: overview.activeCaseCount.toLocaleString("en-US"),
      className: "xl:col-span-3",
    },
    {
      label: "Total cases",
      value: formatCount(overview.caseCount),
      className: "xl:col-span-3",
    },
    {
      label: "Current unwrap delay",
      value: formatUnwrapDelay(overview.unwrapDelay),
      className: "xl:col-span-3",
    },
    {
      label: "Token address",
      value: <AddressBadge address={overview.tokenAddress} showCopy={false} />,
      className: "xl:col-span-4",
    },
    {
      label: "Underlying address",
      value: (
        <AddressBadge address={overview.underlyingAddress} showCopy={false} />
      ),
      className: "xl:col-span-4",
    },
    {
      label: "Chain",
      value: `BNB Smart Chain, chain ${BSC_TESTNET_ID}`,
      className: "sm:col-span-2 xl:col-span-4",
    },
  ];

  return (
    <section aria-label="Public chain stats">
      <dl className="grid grid-cols-1 overflow-hidden rounded-card border border-rule bg-surface shadow-card sm:grid-cols-2 xl:grid-cols-12">
        {items.map((item) => (
          <div
            key={item.label}
            className={`${cellClass} ${item.className}`.trim()}
          >
            <dt className="text-xs font-medium text-ink-muted">{item.label}</dt>
            <dd className="mt-1 text-base font-medium break-words text-ink tabular-nums">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function TransferDetail({ transfer }: { transfer: ExplorerTransfer }) {
  const id = transfer.transferId.toString();
  return (
    <section
      aria-label={`Transfer #${id} details`}
      className="overflow-hidden rounded-card border border-rule bg-surface shadow-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-ink-muted">
            Selected transfer
          </p>
          <h3 className="text-base font-semibold text-ink">Transfer #{id}</h3>
          <p className="text-xs text-ink-muted">{EXPLORER_HANDLE_RULE_LABEL}</p>
        </div>
        <ButtonLink href="/explorer?tab=transfers" variant="quiet">
          Clear selection
        </ButtonLink>
      </div>
      <dl className="divide-y divide-rule border-t border-rule">
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-medium text-ink-muted">From</dt>
          <dd className="min-w-0 text-sm break-words text-ink">
            <AddressBadge address={transfer.from} />
          </dd>
        </div>
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-medium text-ink-muted">To</dt>
          <dd className="min-w-0 text-sm break-words text-ink">
            <AddressBadge address={transfer.to} />
          </dd>
        </div>
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-medium text-ink-muted">Prev out</dt>
          <dd className="min-w-0 font-mono text-sm break-words text-ink">
            {transfer.prevOut === 0n
              ? "None"
              : `#${transfer.prevOut.toString()}`}
          </dd>
        </div>
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-medium text-ink-muted">Time</dt>
          <dd className="min-w-0 text-sm break-words text-ink">
            {formatTimestamp(transfer.timestamp)}
          </dd>
        </div>
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-medium text-ink-muted">Block</dt>
          <dd className="min-w-0 font-mono text-sm break-words text-ink">
            #{formatCount(transfer.blockNumber)}
          </dd>
        </div>
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-medium text-ink-muted">Transaction</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-ink">
            <HashBadge
              value={transfer.transactionHash}
              label="transaction hash"
              tail={8}
            />
            <BscScanTxLink hash={transfer.transactionHash}>
              Open transaction
            </BscScanTxLink>
          </dd>
        </div>
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-medium text-ink-muted">Amount handle</dt>
          <dd className="min-w-0 text-sm text-ink">
            <HandleBadge handle={transfer.amountHandle} />
          </dd>
        </div>
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-xs font-medium text-ink-muted">Dirty handle</dt>
          <dd className="min-w-0 text-sm text-ink">
            <HandleBadge handle={transfer.dirtyHandle} />
          </dd>
        </div>
      </dl>
    </section>
  );
}

function FinalizedAmount({
  unwrap,
  overview,
}: {
  unwrap: ExplorerUnwrap;
  overview: ExplorerOverview | undefined;
}) {
  if (unwrap.status !== "FINALIZED" || unwrap.finalizedAmount === null) {
    return (
      <span className="text-sm text-ink-muted">
        {HIDDEN_UNWRAP_AMOUNT_LABEL}
      </span>
    );
  }

  if (!overview) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="font-mono text-sm break-all text-ink">
          {formatCount(unwrap.finalizedAmount)} base units
        </span>
        <span className="text-xs text-ink-muted">
          {PUBLIC_FINALIZATION_LABEL}
        </span>
      </div>
    );
  }

  const wrappedAmount = formatTokenAmount(unwrap.finalizedAmount, {
    decimals: overview.tokenDecimals,
    maxFractionDigits: overview.tokenDecimals,
  });
  const underlyingPayout = formatTokenAmount(
    unwrap.finalizedAmount * overview.rate,
    {
      decimals: overview.underlyingDecimals,
      maxFractionDigits: overview.underlyingDecimals,
    },
  );

  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-sm font-medium text-ink tabular-nums">
        {wrappedAmount} {overview.tokenSymbol}
      </span>
      <span className="text-xs text-ink-muted">
        {PUBLIC_FINALIZATION_LABEL}
      </span>
      <span className="text-xs text-ink-muted">
        Underlying payout: {underlyingPayout} {overview.underlyingSymbol}
      </span>
    </div>
  );
}

function TransferLogPanel({
  tokenAddress,
  overview,
  initialTransferError,
  selectedTransferId,
  activeTab,
}: {
  tokenAddress: `0x${string}`;
  overview: ExplorerOverview | undefined;
  initialTransferError: string | null;
  selectedTransferId: string | null;
  activeTab: ExplorerTab;
}) {
  const [manualPage, setManualPage] = useState<number | null>(null);

  const transfersQuery = useQuery({
    queryKey: ["explorer-transfers", tokenAddress],
    queryFn: () =>
      readExplorerTransfers({
        tokenAddress,
        fromBlock: deploymentStartBlock,
      }),
    enabled: activeTab === "transfers",
    staleTime: 20_000,
  });

  const transfers = useMemo(
    () => transfersQuery.data ?? [],
    [transfersQuery.data],
  );
  const selectedInList = useMemo(
    () =>
      selectedTransferId
        ? (transfers.find(
            (transfer) => transfer.transferId.toString() === selectedTransferId,
          ) ?? null)
        : null,
    [selectedTransferId, transfers],
  );

  const detailNeeded = Boolean(
    selectedTransferId &&
    activeTab === "transfers" &&
    transfersQuery.isSuccess &&
    !selectedInList,
  );

  const detailQuery = useQuery({
    queryKey: ["explorer-transfer", tokenAddress, selectedTransferId ?? "none"],
    queryFn: () => {
      if (!selectedTransferId) return Promise.resolve(null);
      return readExplorerTransferById({
        tokenAddress,
        transferId: BigInt(selectedTransferId),
        fromBlock: deploymentStartBlock,
      });
    },
    enabled: detailNeeded,
    staleTime: 20_000,
  });

  const selectedTransfer =
    selectedInList ?? (detailNeeded ? (detailQuery.data ?? null) : null);

  const selectedIndex = selectedTransferId
    ? transfers.findIndex(
        (transfer) => transfer.transferId.toString() === selectedTransferId,
      )
    : -1;
  const selectedPage =
    selectedIndex >= 0 ? Math.floor(selectedIndex / TRANSFERS_PAGE_SIZE) : null;

  const totalTransfers = transfers.length;
  const pageCount = Math.max(
    1,
    Math.ceil(totalTransfers / TRANSFERS_PAGE_SIZE),
  );
  const transferPage = manualPage ?? selectedPage ?? 0;
  const safePage = Math.min(transferPage, pageCount - 1);
  const pageStart = safePage * TRANSFERS_PAGE_SIZE;
  const visibleTransfers = transfers.slice(
    pageStart,
    pageStart + TRANSFERS_PAGE_SIZE,
  );
  const rangeEnd = Math.min(pageStart + TRANSFERS_PAGE_SIZE, totalTransfers);

  const columns: Array<TableColumn<ExplorerTransfer>> = [
    {
      key: "transfer",
      header: "Transfer",
      render: (transfer) => {
        const id = transfer.transferId.toString();
        return (
          <div className="flex min-w-0 flex-col gap-0.5">
            <TransferLink
              transferId={transfer.transferId}
              active={selectedTransferId === id}
            />
            <span className="text-xs text-ink-muted">
              {formatTimestamp(transfer.timestamp)}
            </span>
            <span className="text-xs text-ink-muted">
              {transfer.prevOut === 0n
                ? "Prev out: none"
                : `Prev out: #${transfer.prevOut.toString()}`}
            </span>
          </div>
        );
      },
    },
    {
      key: "from",
      header: "From",
      render: (transfer) => (
        <AddressBadge address={transfer.from} showCopy={false} />
      ),
    },
    {
      key: "to",
      header: "To",
      render: (transfer) => (
        <AddressBadge address={transfer.to} showCopy={false} />
      ),
    },
    {
      key: "amountHandle",
      header: "Amount handle",
      render: (transfer) => <HandleBadge handle={transfer.amountHandle} />,
    },
    {
      key: "dirtyHandle",
      header: "Dirty handle",
      render: (transfer) => <HandleBadge handle={transfer.dirtyHandle} />,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-ink">Transfers</h2>
        <p className="max-w-2xl text-sm text-ink-muted">
          {deploymentStartBlock
            ? "Public Logged events with metadata, newest first, read from the deployment block."
            : "Public Logged events with metadata, newest first, read from the most recent 10,000 blocks."}
        </p>
        <p className="max-w-2xl text-sm text-ink-muted">
          {EXPLORER_HANDLE_RULE_LABEL}. Handles reference encrypted values that
          only the authorized account can decrypt.
        </p>
      </div>

      {initialTransferError ? (
        <ErrorNotice
          title="Transfer link could not be read"
          action={
            <ButtonLink href="/explorer?tab=transfers" variant="secondary">
              View all transfers
            </ButtonLink>
          }
        >
          {initialTransferError}
        </ErrorNotice>
      ) : null}

      {selectedTransferId && !initialTransferError ? (
        selectedTransfer ? (
          <TransferDetail transfer={selectedTransfer} />
        ) : transfersQuery.isPending && activeTab === "transfers" ? (
          <div className="border-y border-rule py-4">
            <Spinner label={`Reading transfer #${selectedTransferId}`} />
          </div>
        ) : detailNeeded && detailQuery.isPending ? (
          <div className="border-y border-rule py-4">
            <Spinner label={`Reading transfer #${selectedTransferId}`} />
          </div>
        ) : detailNeeded && detailQuery.isError ? (
          <ErrorNotice
            title={`Could not read transfer #${selectedTransferId}`}
            action={
              <Button
                variant="secondary"
                onClick={() => void detailQuery.refetch()}
                disabled={detailQuery.isFetching}
              >
                {detailQuery.isFetching ? "Retrying..." : "Try again"}
              </Button>
            }
          >
            The public transfer read did not respond from chain {BSC_TESTNET_ID}
            . Check the RPC connection and try again.
          </ErrorNotice>
        ) : transfersQuery.isSuccess &&
          detailNeeded &&
          detailQuery.isSuccess &&
          detailQuery.data === null ? (
          <div
            role="status"
            className="flex flex-col gap-2 border-y border-rule bg-surface px-4 py-3"
          >
            <p className="text-sm font-semibold text-ink">
              Transfer #{selectedTransferId} was not found in the public
              transfer log scan.
            </p>
            <p className="text-sm text-ink-muted">
              It may be outside the scanned block range or not logged on this
              token contract.
            </p>
            <div>
              <ButtonLink href="/explorer?tab=transfers" variant="quiet">
                View all transfers
              </ButtonLink>
            </div>
          </div>
        ) : null
      ) : null}

      {transfersQuery.isPending && activeTab === "transfers" ? (
        <div className="border-y border-rule py-8">
          <Spinner label="Reading public transfers" />
        </div>
      ) : transfersQuery.isError ? (
        <ErrorNotice
          title="Could not read public transfers"
          action={
            <Button
              variant="secondary"
              onClick={() => void transfersQuery.refetch()}
              disabled={transfersQuery.isFetching}
            >
              {transfersQuery.isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The public Logged event scan did not respond from chain{" "}
          {BSC_TESTNET_ID}. Check the RPC connection and try again.
        </ErrorNotice>
      ) : transfersQuery.isSuccess ? (
        <>
          <p className="text-sm text-ink-muted">
            Showing{" "}
            {totalTransfers === 0 ? "0" : `${pageStart + 1}-${rangeEnd}`} of{" "}
            {totalTransfers} loaded transfers.
            {overview &&
            overview.transferCount > BigInt(totalTransfers) &&
            transfers.length >= MAX_EXPLORER_TRANSFERS
              ? ` Chain reports ${formatCount(overview.transferCount)} logged transfers in total.`
              : null}
          </p>
          <TableView
            caption="Public transfers"
            columns={columns}
            rows={visibleTransfers}
            getRowKey={(row) => row.transferId.toString()}
            empty={
              <EmptyState
                variant="plain"
                title="No transfers logged yet"
                description="Public transfer records appear here once the token contract logs a transfer in the scanned block range."
              />
            }
          />
          {pageCount > 1 ? (
            <nav
              aria-label="Transfer pages"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4"
            >
              <Button
                variant="secondary"
                onClick={() => setManualPage(Math.max(0, safePage - 1))}
                disabled={safePage === 0}
              >
                Previous page
              </Button>
              <p className="text-sm text-ink-muted">
                Page {safePage + 1} of {pageCount}
              </p>
              <Button
                variant="secondary"
                onClick={() =>
                  setManualPage(Math.min(pageCount - 1, safePage + 1))
                }
                disabled={safePage >= pageCount - 1}
              >
                Next page
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function CasesPanel({
  tokenAddress,
  activeTab,
}: {
  tokenAddress: `0x${string}`;
  activeTab: ExplorerTab;
}) {
  const casesQuery = useQuery({
    queryKey: ["explorer-cases", tokenAddress],
    queryFn: () =>
      readExplorerCases({
        tokenAddress,
        fromBlock: deploymentStartBlock,
      }),
    enabled: activeTab === "cases",
    staleTime: 20_000,
  });

  const cases = useMemo(() => casesQuery.data ?? [], [casesQuery.data]);

  const columns: Array<TableColumn<ExplorerCase>> = [
    {
      key: "case",
      header: "Case",
      render: (caseItem) => (
        <span className="font-mono text-sm font-semibold text-ink">
          #{caseItem.caseId.toString()}
        </span>
      ),
    },
    {
      key: "origin",
      header: "Origin transfer",
      render: (caseItem) => <TransferLink transferId={caseItem.originTx} />,
    },
    {
      key: "openedAt",
      header: "Opened at",
      render: (caseItem) => (
        <span className="font-mono text-sm text-ink">
          #{caseItem.openedAtTx.toString()}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (caseItem) => (
        <div className="flex flex-wrap gap-1.5">
          <StatusPill tone={caseItem.active ? "brand" : "neutral"}>
            {caseItem.active ? "Active" : "Cleared"}
          </StatusPill>
          <StatusPill tone={caseItem.traced ? "brand" : "neutral"}>
            {caseItem.traced ? "Traced" : "Not traced"}
          </StatusPill>
        </div>
      ),
    },
    {
      key: "traced",
      header: "Traced transfers",
      render: (caseItem) =>
        caseItem.tracedTxIds.length === 0 ? (
          <span className="text-sm text-ink-muted">None</span>
        ) : (
          <div className="flex flex-wrap gap-x-2 gap-y-1">
            {caseItem.tracedTxIds.map((txId) => (
              <TransferLink key={txId.toString()} transferId={txId} />
            ))}
          </div>
        ),
    },
    {
      key: "applied",
      header: "Applied",
      render: (caseItem) =>
        caseItem.applied.length === 0 ? (
          <span className="text-sm text-ink-muted">None</span>
        ) : (
          <ul className="flex flex-col gap-1">
            {caseItem.applied.map((event) => (
              <li
                key={`${event.account}-${event.viaTx.toString()}`}
                className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted"
              >
                <span
                  className="font-mono break-all text-ink"
                  title={event.account}
                >
                  {truncateHex(event.account, 6, 4)}
                </span>
                <span>via</span>
                <TransferLink transferId={event.viaTx} />
              </li>
            ))}
          </ul>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-ink">Cases</h2>
        <p className="max-w-2xl text-sm text-ink-muted">
          Public CaseOpened, CaseCleared, Traced, and Applied events summarized
          per case. No amounts.
        </p>
      </div>

      {casesQuery.isPending && activeTab === "cases" ? (
        <div className="border-y border-rule py-8">
          <Spinner label="Reading public cases" />
        </div>
      ) : casesQuery.isError ? (
        <ErrorNotice
          title="Could not read public cases"
          action={
            <Button
              variant="secondary"
              onClick={() => void casesQuery.refetch()}
              disabled={casesQuery.isFetching}
            >
              {casesQuery.isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The public case event scan did not respond from chain {BSC_TESTNET_ID}
          . Check the RPC connection and try again.
        </ErrorNotice>
      ) : casesQuery.isSuccess ? (
        <>
          <p className="text-sm text-ink-muted">
            {cases.length === 1
              ? "1 case in the scan."
              : `${cases.length} cases in the scan.`}
          </p>
          <TableView
            caption="Public cases"
            columns={columns}
            rows={cases}
            getRowKey={(row) => row.caseId.toString()}
            empty={
              <EmptyState
                variant="plain"
                title="No cases opened yet"
                description="Case metadata appears here when the council opens a case on a transfer."
              />
            }
          />
        </>
      ) : null}
    </div>
  );
}

function UnwrapsPanel({
  tokenAddress,
  overview,
  activeTab,
}: {
  tokenAddress: `0x${string}`;
  overview: ExplorerOverview | undefined;
  activeTab: ExplorerTab;
}) {
  const unwrapsQuery = useQuery({
    queryKey: ["explorer-unwraps", tokenAddress],
    queryFn: () =>
      readExplorerUnwraps({
        tokenAddress,
        fromBlock: deploymentStartBlock,
      }),
    enabled: activeTab === "unwraps",
    staleTime: 20_000,
  });

  const unwraps = useMemo(() => unwrapsQuery.data ?? [], [unwrapsQuery.data]);

  const columns: Array<TableColumn<ExplorerUnwrap>> = [
    {
      key: "request",
      header: "Request",
      render: (unwrap) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <HashBadge value={unwrap.requestId} label="unwrap request id" />
          {unwrap.requestedTxHash ? (
            <BscScanTxLink hash={unwrap.requestedTxHash}>
              Request transaction
            </BscScanTxLink>
          ) : null}
          {unwrap.finalizedTxHash ? (
            <BscScanTxLink hash={unwrap.finalizedTxHash}>
              Finalize transaction
            </BscScanTxLink>
          ) : null}
        </div>
      ),
    },
    {
      key: "receiver",
      header: "Receiver",
      render: (unwrap) => (
        <AddressBadge address={unwrap.receiver} showCopy={false} />
      ),
    },
    {
      key: "time",
      header: "Time",
      render: (unwrap) => (
        <div className="flex flex-col gap-0.5">
          {unwrap.requestedAt !== null ? (
            <span className="text-sm text-ink">
              {formatTimestamp(unwrap.requestedAt)}
            </span>
          ) : (
            <span className="text-xs text-ink-muted">
              Request time not in scan range
            </span>
          )}
          {unwrap.finalizedAt !== null ? (
            <span className="text-xs text-ink-muted">
              Finalized {formatTimestamp(unwrap.finalizedAt)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (unwrap) => (
        <StatusPill tone={UNWRAP_STATUS_TONES[unwrap.status]}>
          {EXPLORER_UNWRAP_STATUS_LABELS[unwrap.status]}
        </StatusPill>
      ),
    },
    {
      key: "finalizedAmount",
      header: "Finalized amount",
      render: (unwrap) => (
        <FinalizedAmount unwrap={unwrap} overview={overview} />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-ink">Unwraps</h2>
        <p className="max-w-2xl text-sm text-ink-muted">
          Public UnwrapRequested and UnwrapFinalized events. Pre-finalize
          amounts stay encrypted; finalized amounts are public on-chain.
        </p>
      </div>

      {unwrapsQuery.isPending && activeTab === "unwraps" ? (
        <div className="border-y border-rule py-8">
          <Spinner label="Reading public unwraps" />
        </div>
      ) : unwrapsQuery.isError ? (
        <ErrorNotice
          title="Could not read public unwraps"
          action={
            <Button
              variant="secondary"
              onClick={() => void unwrapsQuery.refetch()}
              disabled={unwrapsQuery.isFetching}
            >
              {unwrapsQuery.isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The public unwrap event scan did not respond from chain{" "}
          {BSC_TESTNET_ID}. Check the RPC connection and try again.
        </ErrorNotice>
      ) : unwrapsQuery.isSuccess ? (
        <>
          <p className="text-sm text-ink-muted">
            {unwraps.length === 1
              ? "1 unwrap request in the scan."
              : `${unwraps.length} unwrap requests in the scan.`}
          </p>
          <TableView
            caption="Public unwrap requests"
            columns={columns}
            rows={unwraps}
            getRowKey={(row) => row.requestId.toLowerCase()}
            empty={
              <EmptyState
                variant="plain"
                title="No unwrap requests yet"
                description="Public unwrap request and finalization events appear here. Pre-finalize amounts remain encrypted."
              />
            }
          />
        </>
      ) : null}
    </div>
  );
}

function TokensPanel({
  overview,
  isPending,
  isError,
  isFetching,
  onRetry,
}: {
  overview: ExplorerOverview | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
}) {
  if (isPending) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold text-ink">Tokens</h2>
        <div className="border-y border-rule py-8">
          <Spinner label="Reading token metadata" />
        </div>
      </div>
    );
  }

  if (isError || !overview) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold text-ink">Tokens</h2>
        <ErrorNotice
          title="Could not read token metadata"
          action={
            <Button variant="secondary" onClick={onRetry} disabled={isFetching}>
              {isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The public token reads did not respond from chain {BSC_TESTNET_ID}.
          Check the RPC connection and try again.
        </ErrorNotice>
      </div>
    );
  }

  type TokenRow = {
    key: string;
    contract: string;
    name: string;
    symbol: string;
    decimals: number;
    address: string;
  };

  const tokenRows: TokenRow[] = [
    {
      key: "nodaToken",
      contract: CONTRACT_LABELS.nodaToken,
      name: overview.tokenName,
      symbol: overview.tokenSymbol,
      decimals: overview.tokenDecimals,
      address: overview.tokenAddress,
    },
    {
      key: "usdcMock",
      contract: CONTRACT_LABELS.usdcMock,
      name: overview.underlyingName,
      symbol: overview.underlyingSymbol,
      decimals: overview.underlyingDecimals,
      address: overview.underlyingAddress,
    },
  ];

  const tokenColumns: Array<TableColumn<TokenRow>> = [
    {
      key: "contract",
      header: "Contract",
      render: (row) => (
        <span className="text-sm font-semibold text-ink">{row.contract}</span>
      ),
    },
    {
      key: "name",
      header: "Name",
      render: (row) => <span className="text-sm text-ink">{row.name}</span>,
    },
    {
      key: "symbol",
      header: "Symbol",
      render: (row) => (
        <span className="font-mono text-sm text-ink">{row.symbol}</span>
      ),
    },
    {
      key: "decimals",
      header: "Decimals",
      render: (row) => (
        <span className="font-mono text-sm text-ink">{row.decimals}</span>
      ),
    },
    {
      key: "address",
      header: "Address",
      render: (row) => <AddressBadge address={row.address} />,
    },
    {
      key: "scan",
      header: "BscScan",
      render: (row) => (
        <BscScanAddressLink address={row.address} label={row.contract} />
      ),
    },
  ];

  const protocolContracts = (["council", "quarantine"] as const)
    .map((key) => ({ key, address: contractAddresses[key] }))
    .filter((entry) => isConfiguredAddress(entry.address));

  const rateValue = formatWrapRateValue({
    rate: overview.rate,
    tokenDecimals: overview.tokenDecimals,
    underlyingDecimals: overview.underlyingDecimals,
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-ink">Tokens</h2>
        <p className="max-w-2xl text-sm text-ink-muted">
          Public token and underlying metadata, wrap rate, and BscScan links.
        </p>
      </div>

      <TableView
        caption="Token metadata"
        columns={tokenColumns}
        rows={tokenRows}
        getRowKey={(row) => row.key}
      />

      <section
        aria-labelledby="wrap-rate-heading"
        className="flex flex-col gap-2 border-t border-rule pt-4"
      >
        <h3 id="wrap-rate-heading" className="text-base font-semibold text-ink">
          Wrap rate
        </h3>
        <dl className="grid gap-1 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-sm text-ink-muted">Conversion</dt>
          <dd className="text-sm font-medium text-ink tabular-nums">
            1 {overview.tokenSymbol} = {rateValue} {overview.underlyingSymbol}
          </dd>
          <dt className="text-sm text-ink-muted">On-chain rate</dt>
          <dd className="font-mono text-sm text-ink">
            {overview.rate.toString()}
          </dd>
        </dl>
      </section>

      {protocolContracts.length > 0 ? (
        <section
          aria-labelledby="protocol-contracts-heading"
          className="flex flex-col gap-2 border-t border-rule pt-4"
        >
          <h3
            id="protocol-contracts-heading"
            className="text-base font-semibold text-ink"
          >
            Protocol contracts
          </h3>
          <ul className="divide-y divide-rule border-y border-rule">
            {protocolContracts.map((entry) => (
              <li
                key={entry.key}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-semibold text-ink">
                    {CONTRACT_LABELS[entry.key]}
                  </span>
                  <AddressBadge address={entry.address} />
                </div>
                <BscScanAddressLink
                  address={entry.address}
                  label={CONTRACT_LABELS[entry.key]}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export function ExplorerView({
  initialTransferId = null,
  initialTransferError = null,
  initialTab = "transfers",
}: ExplorerViewProps) {
  const parsedInitial = useMemo(
    () => parseTransferIdParam(initialTransferId),
    [initialTransferId],
  );
  const normalizedInitialTransferId =
    parsedInitial.transferId?.toString() ?? null;
  const transferError = initialTransferError ?? parsedInitial.error;

  const [activeTab, setActiveTab] = useState<ExplorerTab>(initialTab);
  const selectedTransferId = normalizedInitialTransferId;
  const [refreshing, setRefreshing] = useState(false);
  const queryClient = useQueryClient();

  const tokenAddress = contractAddresses.nodaToken;
  const tokenConfigured = isConfiguredAddress(tokenAddress);

  const overviewQuery = useQuery({
    queryKey: ["explorer-overview", tokenAddress],
    queryFn: () => readExplorerOverview({ tokenAddress }),
    enabled: tokenConfigured,
    staleTime: 60_000,
  });

  async function refreshLedger() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["explorer-overview", tokenAddress],
        }),
        queryClient.invalidateQueries({
          queryKey: ["explorer-transfers", tokenAddress],
        }),
        queryClient.invalidateQueries({
          queryKey: ["explorer-transfer", tokenAddress],
        }),
        queryClient.invalidateQueries({
          queryKey: ["explorer-cases", tokenAddress],
        }),
        queryClient.invalidateQueries({
          queryKey: ["explorer-unwraps", tokenAddress],
        }),
      ]);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <ScreenHeader
          title="Public View"
          description="Public transfer links, cases, unwraps, and encrypted handles read from BNB Smart Chain. No wallet connection, balances, or private status."
        />
        {tokenConfigured ? (
          <Button
            variant="secondary"
            onClick={() => void refreshLedger()}
            disabled={refreshing}
            aria-busy={refreshing}
          >
            {refreshing ? "Refreshing..." : "Refresh ledger"}
          </Button>
        ) : null}
      </div>

      {!tokenConfigured ? (
        <EmptyState
          title="Public view is not available yet"
          description="Token contracts are not configured for chain 97, so no public ledger can be read. Configure the deployment addresses and reload this page."
        />
      ) : (
        <>
          <StatsStrip
            overview={overviewQuery.data}
            isPending={overviewQuery.isPending}
            isError={overviewQuery.isError}
            isFetching={overviewQuery.isFetching}
            onRetry={() => void overviewQuery.refetch()}
          />
          <p className="text-xs text-ink-muted">
            Public chain {BSC_TESTNET_ID} reads only. Event scans cover the
            deployment block when configured, otherwise the most recent 10,000
            blocks.
          </p>

          <section aria-label="Public ledger">
            <Tabs
              ariaLabel="Public ledger sections"
              value={activeTab}
              onValueChange={(id) => setActiveTab(id as ExplorerTab)}
              items={[
                {
                  id: "transfers",
                  label: "Transfers",
                  content: (
                    <TransferLogPanel
                      tokenAddress={tokenAddress}
                      overview={overviewQuery.data}
                      initialTransferError={transferError}
                      selectedTransferId={selectedTransferId}
                      activeTab={activeTab}
                    />
                  ),
                },
                {
                  id: "cases",
                  label: "Cases",
                  content: (
                    <CasesPanel
                      tokenAddress={tokenAddress}
                      activeTab={activeTab}
                    />
                  ),
                },
                {
                  id: "unwraps",
                  label: "Unwraps",
                  content: (
                    <UnwrapsPanel
                      tokenAddress={tokenAddress}
                      overview={overviewQuery.data}
                      activeTab={activeTab}
                    />
                  ),
                },
                {
                  id: "tokens",
                  label: "Tokens",
                  content: (
                    <TokensPanel
                      overview={overviewQuery.data}
                      isPending={overviewQuery.isPending}
                      isError={overviewQuery.isError}
                      isFetching={overviewQuery.isFetching}
                      onRetry={() => void overviewQuery.refetch()}
                    />
                  ),
                },
              ]}
            />
          </section>
        </>
      )}
    </div>
  );
}

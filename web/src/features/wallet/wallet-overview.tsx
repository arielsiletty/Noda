"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { bscTestnet } from "viem/chains";
import { useAccount, useSwitchChain } from "wagmi";
import { ScreenHeader } from "@/components/screen-header";
import {
  AddressBadge,
  Button,
  Card,
  EmptyState,
  EncryptedValue,
  ErrorNotice,
  HandleBadge,
  Spinner,
  StatusPill,
} from "@/components/ui";
import { ConnectButton } from "@/components/connect-button";
import {
  BSC_TESTNET_ID,
  CONTRACT_LABELS,
  contractAddresses,
  getMissingContractKeys,
} from "@/lib/contracts";
import { formatTokenAmount, formatUsdc } from "@/lib/format";
import {
  isUsableHandle,
  readWalletOverview,
  type WalletOverviewData,
} from "./wallet-data";
import { useWalletBalanceReveal } from "./use-wallet-reveal";
import { WalletFaucetCard, WalletWrapCard } from "./wallet-actions";
import {
  WalletCleanReminder,
  WalletIncomingTransfers,
  WalletSendCard,
} from "./wallet-transfer";
import { WalletProveCleanCard } from "./wallet-prove-clean";
import { WalletReturnDirtyCard } from "./wallet-return-dirty";
import { WalletUnwrapCard } from "./wallet-unwrap";

const MOCK_CHAIN_ID = 31337;

function chainModeFor(chainId: number | undefined): "live" | "mock" | null {
  if (chainId === BSC_TESTNET_ID) return "live";
  if (chainId === MOCK_CHAIN_ID) return "mock";
  return null;
}

function WrongNetworkState() {
  const {
    mutate: switchChain,
    isPending: isSwitching,
    error: switchError,
  } = useSwitchChain();
  const [dismissed, setDismissed] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <EmptyState
        title="Wrong network"
        description="Noda runs on BNB Smart Chain Testnet (chain 97) or localhost (chain 31337). Switch networks to see your wallet."
        action={
          <Button
            variant="primary"
            onClick={() => {
              setDismissed(false);
              switchChain({ chainId: bscTestnet.id });
            }}
            disabled={isSwitching}
          >
            {isSwitching ? "Switching..." : "Switch to BNB Smart Chain Testnet"}
          </Button>
        }
      />
      {switchError && !dismissed ? (
        <ErrorNotice
          title="Could not switch network"
          className="max-w-lg"
          action={
            <Button variant="quiet" onClick={() => setDismissed(true)}>
              Dismiss
            </Button>
          }
        >
          Switch to BNB Smart Chain Testnet, chain 97, in your wallet.
        </ErrorNotice>
      ) : null}
    </div>
  );
}

function MissingContractsState({
  missing,
  chainMode,
}: {
  missing: ReturnType<typeof getMissingContractKeys>;
  chainMode: "live" | "mock";
}) {
  const reload = () => window.location.reload();

  if (chainMode === "mock") {
    return (
      <EmptyState
        title="Mock contracts not configured"
        description="This build includes deployment addresses for chain 97 only. Deploy NodaToken on localhost 31337 and add its addresses to enable mock mode."
        action={
          <Button variant="secondary" onClick={reload}>
            Reload page
          </Button>
        }
      />
    );
  }

  const missingLabels = missing.map((key) => CONTRACT_LABELS[key]).join(", ");

  return (
    <EmptyState
      title="Contracts not configured"
      description={`Chain 97 deployment addresses are missing for ${missingLabels}. Deploy the contracts, run scripts/sync-contracts, and rebuild the web app.`}
      action={
        <Button variant="secondary" onClick={reload}>
          Reload page
        </Button>
      }
    />
  );
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-canvas px-6 py-4 sm:px-8">
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className="text-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

function WalletBalanceCard({
  address,
  data,
  tokenAddress,
  onRevealedBalanceChange,
}: {
  address: string;
  data: WalletOverviewData;
  tokenAddress: `0x${string}`;
  onRevealedBalanceChange?: (balance: bigint | null) => void;
}) {
  const reveal = useWalletBalanceReveal({
    tokenAddress,
    balanceHandle: data.balanceHandle,
    decimals: data.decimals,
  });
  const hasHandle = isUsableHandle(data.balanceHandle);
  const rateLabel =
    data.rate === 1n ? "1:1" : formatTokenAmount(data.rate, { decimals: 0 });

  useEffect(() => {
    onRevealedBalanceChange?.(reveal.rawValue);
  }, [onRevealedBalanceChange, reveal.rawValue]);

  return (
    <section
      aria-labelledby="balance-heading"
      className="rounded-card border border-rule bg-canvas"
    >
      <div className="flex flex-col gap-8 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2
              id="balance-heading"
              className="text-base font-semibold text-ink"
            >
              Confidential balance
            </h2>
            <p className="max-w-md text-sm text-ink-muted">
              Only this wallet can decrypt the balance. It stays masked until
              you choose to reveal it.
            </p>
          </div>
          <StatusPill tone="neutral">Encrypted on-chain</StatusPill>
        </div>

        <div className="flex flex-col gap-3">
          <EncryptedValue
            state={reveal.state}
            value={reveal.value}
            suffix={data.symbol}
            onReveal={hasHandle ? reveal.onReveal : undefined}
            onHide={reveal.onHide}
            revealLabel="Reveal balance"
            hideLabel="Hide"
            pendingLabel={reveal.pendingLabel}
            errorMessage={reveal.errorMessage}
            valueClassName="text-4xl font-semibold sm:text-5xl"
          />
          {!hasHandle ? (
            <p className="text-sm text-ink-muted">
              No encrypted balance handle yet. Wrap test USDC to create one.
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule pt-4">
          <span className="text-sm font-medium text-ink-muted">
            Balance handle
          </span>
          <HandleBadge handle={data.balanceHandle} />
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-px border-t border-rule bg-rule sm:grid-cols-2 lg:grid-cols-4">
        <MetaItem label="Public balance">
          <span className="text-xl font-semibold text-ink tabular-nums">
            {formatUsdc(data.usdcBalance)}
          </span>{" "}
          <span className="text-sm font-medium text-ink-muted">
            {data.underlyingSymbol}
          </span>
        </MetaItem>
        <MetaItem label="Token">
          {data.name}{" "}
          <span className="font-mono text-ink-muted">{data.symbol}</span>
        </MetaItem>
        <MetaItem label="Decimals">{data.decimals}</MetaItem>
        <MetaItem label="Wrap rate">{rateLabel}</MetaItem>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-rule px-6 py-4 sm:px-8">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-sm font-medium text-ink-muted">
            Underlying token
          </span>
          <span className="text-sm font-medium text-ink">
            {data.underlyingSymbol}
          </span>
          <AddressBadge address={data.underlyingAddress} />
        </div>
        <span className="text-xs text-ink-muted">
          Connected as{" "}
          <span className="font-mono text-ink" title={address}>
            {address.slice(0, 6)}...{address.slice(-4)}
          </span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule px-6 py-4 sm:px-8">
        <span className="text-sm font-medium text-ink-muted">
          Total supply handle
        </span>
        <HandleBadge handle={data.totalSupplyHandle} />
      </div>
    </section>
  );
}

function WalletConnected({
  address,
  chainId,
  tokenAddress,
  usdcAddress,
}: {
  address: `0x${string}`;
  chainId: number;
  tokenAddress: `0x${string}`;
  usdcAddress: `0x${string}`;
}) {
  const queryClient = useQueryClient();
  const [lastRevealedBalance, setLastRevealedBalance] = useState<bigint | null>(
    null,
  );
  const [balanceResetKey, setBalanceResetKey] = useState(0);
  const { data, isPending, isFetching, refetch } = useQuery({
    queryKey: ["wallet-overview", chainId, tokenAddress, usdcAddress, address],
    queryFn: () => readWalletOverview({ account: address, tokenAddress }),
  });

  if (isPending) {
    return (
      <Card className="p-6 sm:p-8">
        <Spinner label="Reading wallet data" />
      </Card>
    );
  }

  if (!data) {
    return (
      <ErrorNotice
        title="Could not read wallet data"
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
        The contract reads did not respond. Check the RPC connection and try
        again.
      </ErrorNotice>
    );
  }

  async function refreshAfterTransfer() {
    await Promise.all([
      refetch(),
      queryClient.invalidateQueries({
        queryKey: ["wallet-incoming", chainId, tokenAddress, address],
      }),
    ]);
  }

  function handleTransferConfirmed() {
    setBalanceResetKey((value) => value + 1);
    setLastRevealedBalance(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <WalletBalanceCard
        key={`${address}:${tokenAddress}:${data.balanceHandle}:${balanceResetKey}`}
        address={address}
        data={data}
        tokenAddress={tokenAddress}
        onRevealedBalanceChange={setLastRevealedBalance}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <WalletCleanReminder />
          <WalletSendCard
            key={`send:${address}:${chainId}:${tokenAddress}`}
            address={address}
            chainId={chainId}
            tokenAddress={tokenAddress}
            tokenSymbol={data.symbol}
            tokenDecimals={data.decimals}
            lastRevealedBalance={lastRevealedBalance}
            onRefresh={refreshAfterTransfer}
            onTransferConfirmed={handleTransferConfirmed}
          />
        </div>
        <WalletIncomingTransfers
          key={`incoming:${address}:${chainId}:${tokenAddress}`}
          address={address}
          chainId={chainId}
          tokenAddress={tokenAddress}
          tokenSymbol={data.symbol}
        />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <WalletFaucetCard
          key={`faucet:${address}:${chainId}:${tokenAddress}`}
          address={address}
          chainId={chainId}
          usdcAddress={usdcAddress}
          usdcBalance={data.usdcBalance}
          usdcSymbol={data.underlyingSymbol}
          onRefresh={() => refetch()}
        />
        <WalletWrapCard
          key={`wrap:${address}:${chainId}:${tokenAddress}`}
          address={address}
          chainId={chainId}
          tokenAddress={tokenAddress}
          usdcAddress={usdcAddress}
          usdcBalance={data.usdcBalance}
          usdcAllowance={data.usdcAllowance}
          usdcSymbol={data.underlyingSymbol}
          tokenSymbol={data.symbol}
          tokenDecimals={data.decimals}
          rate={data.rate}
          onRefresh={() => refetch()}
        />
      </div>
      <WalletUnwrapCard
        key={`unwrap:${address}:${chainId}:${tokenAddress}`}
        address={address}
        chainId={chainId}
        tokenAddress={tokenAddress}
        tokenDecimals={data.decimals}
        tokenSymbol={data.symbol}
        usdcSymbol={data.underlyingSymbol}
        rate={data.rate}
        unwrapDelay={data.unwrapDelay}
        onRefresh={() => refetch()}
        onBalanceChanged={handleTransferConfirmed}
      />
      <WalletReturnDirtyCard
        key={`return-dirty:${address}:${chainId}:${tokenAddress}`}
        address={address}
        chainId={chainId}
        tokenAddress={tokenAddress}
        onRefresh={() => refetch()}
        onBalanceChanged={handleTransferConfirmed}
      />
      <WalletProveCleanCard
        key={`prove-clean:${address}:${chainId}:${tokenAddress}`}
        address={address}
        chainId={chainId}
        tokenAddress={tokenAddress}
      />
    </div>
  );
}

export function WalletOverview() {
  const { address, isConnected, chainId } = useAccount();
  const chainMode = isConnected ? chainModeFor(chainId) : "live";
  const missing = getMissingContractKeys();
  const configured = missing.length === 0;
  const tokenAddress = contractAddresses.nodaToken;
  const usdcAddress = contractAddresses.usdcMock;

  let content: ReactNode;

  if (!isConnected || !address) {
    content = (
      <EmptyState
        title="Connect a wallet"
        description="Connect a wallet on BNB Smart Chain Testnet to view token metadata and reveal your encrypted balance."
        action={<ConnectButton variant="primary" />}
      />
    );
  } else if (chainId === undefined || chainMode === null) {
    content = <WrongNetworkState />;
  } else if (chainMode === "mock") {
    content = <MissingContractsState missing={missing} chainMode="mock" />;
  } else if (!configured) {
    content = <MissingContractsState missing={missing} chainMode="live" />;
  } else {
    content = (
      <WalletConnected
        key={`${address}:${chainId}:${tokenAddress}`}
        address={address}
        chainId={chainId}
        tokenAddress={tokenAddress}
        usdcAddress={usdcAddress}
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <ScreenHeader
          title="Wallet"
          description="Your confidential nUSDC balance and the public token metadata behind it."
        />
        {chainMode ? (
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={chainMode === "live" ? "clean" : "neutral"}>
              {chainMode === "live" ? "Live" : "Mock"}
            </StatusPill>
            <span className="text-xs text-ink-muted">
              {chainMode === "live"
                ? "BNB Smart Chain Testnet, chain 97"
                : "Localhost, chain 31337"}
            </span>
          </div>
        ) : null}
      </div>
      {content}
    </div>
  );
}

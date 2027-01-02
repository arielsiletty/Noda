"use client";

import { useState } from "react";
import { bscTestnet } from "viem/chains";
import {
  ProviderNotFoundError,
  useAccount,
  useConnect,
  useConnectors,
  useDisconnect,
  useSwitchChain,
} from "wagmi";
import { ResourceUnavailableRpcError, UserRejectedRequestError } from "viem";
import {
  AddressBadge,
  Button,
  ButtonLink,
  ErrorNotice,
  StatusPill,
} from "@/components/ui";

export type ConnectErrorCopy = {
  title: string;
  message: string;
  showInstallLink: boolean;
};

function errorChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  const seen = new Set<unknown>();
  let current = error;
  while (current && !seen.has(current)) {
    chain.push(current);
    seen.add(current);
    current =
      typeof current === "object" && "cause" in current
        ? (current as { cause?: unknown }).cause
        : undefined;
  }
  return chain;
}

function matchesError(
  error: unknown,
  matcher: (entry: unknown) => boolean,
): boolean {
  return errorChain(error).some(matcher);
}

export function describeConnectError(
  error: unknown,
  hasConnector: boolean,
): ConnectErrorCopy | null {
  if (!error) return null;

  if (
    !hasConnector ||
    matchesError(
      error,
      (entry) =>
        entry instanceof ProviderNotFoundError ||
        (typeof entry === "object" &&
          entry !== null &&
          "name" in entry &&
          (entry as { name?: unknown }).name === "ProviderNotFoundError"),
    )
  ) {
    return {
      title: "No browser wallet detected",
      message:
        "Install a browser wallet such as MetaMask, or open this page in your wallet's in-app browser, then try again.",
      showInstallLink: true,
    };
  }

  if (
    matchesError(
      error,
      (entry) =>
        entry instanceof UserRejectedRequestError ||
        (typeof entry === "object" &&
          entry !== null &&
          (("code" in entry && (entry as { code?: unknown }).code === 4001) ||
            ("name" in entry &&
              (entry as { name?: unknown }).name ===
                "UserRejectedRequestError"))),
    )
  ) {
    return {
      title: "Connection request cancelled",
      message:
        "Approve the connection request in your wallet to connect this site.",
      showInstallLink: false,
    };
  }

  if (
    matchesError(
      error,
      (entry) =>
        entry instanceof ResourceUnavailableRpcError ||
        (typeof entry === "object" &&
          entry !== null &&
          "name" in entry &&
          (entry as { name?: unknown }).name === "ResourceUnavailableRpcError"),
    )
  ) {
    return {
      title: "Wallet request already open",
      message:
        "Finish the open request in your wallet, then try connecting again.",
      showInstallLink: false,
    };
  }

  return {
    title: "Wallet connection failed",
    message:
      "Check that a browser wallet is installed, unlocked, and ready, then try again.",
    showInstallLink: true,
  };
}

export function describeSwitchChainError(
  error: unknown,
): ConnectErrorCopy | null {
  if (!error) return null;

  if (
    matchesError(
      error,
      (entry) =>
        entry instanceof UserRejectedRequestError ||
        (typeof entry === "object" &&
          entry !== null &&
          "code" in entry &&
          (entry as { code?: unknown }).code === 4001),
    )
  ) {
    return {
      title: "Network switch cancelled",
      message:
        "Approve the network switch to BNB Smart Chain, chain 97, in your wallet.",
      showInstallLink: false,
    };
  }

  return {
    title: "Could not switch network",
    message: "Switch to BNB Smart Chain, chain 97, in your wallet.",
    showInstallLink: false,
  };
}

export function ConnectButton({
  variant = "secondary",
}: {
  variant?: "primary" | "secondary";
}) {
  const { address, isConnected, chainId } = useAccount();
  const connectors = useConnectors();
  const {
    mutate: connect,
    isPending: isConnecting,
    error: connectError,
  } = useConnect();
  const { mutate: disconnect, isPending: isDisconnecting } = useDisconnect();
  const {
    mutate: switchChain,
    isPending: isSwitching,
    error: switchError,
  } = useSwitchChain();
  const [connectDismissed, setConnectDismissed] = useState(false);
  const [switchDismissed, setSwitchDismissed] = useState(false);

  const wrongNetwork = isConnected && chainId !== bscTestnet.id;
  const connector = connectors[0];
  const connectCopy = connectDismissed
    ? null
    : describeConnectError(connectError, Boolean(connector));
  const switchCopy = switchDismissed
    ? null
    : describeSwitchChainError(switchError);

  if (!isConnected) {
    return (
      <div className="flex flex-col items-start gap-3">
        <Button
          variant={variant}
          onClick={() => {
            if (!connector) return;
            setConnectDismissed(false);
            connect({ connector });
          }}
          disabled={isConnecting || !connector}
        >
          {isConnecting ? "Connecting..." : "Connect wallet"}
        </Button>
        {connectCopy ? (
          <ErrorNotice
            title={connectCopy.title}
            className="max-w-sm"
            action={
              <div className="flex flex-wrap items-center gap-2">
                {connectCopy.showInstallLink ? (
                  <ButtonLink
                    variant="secondary"
                    href="https://metamask.io/download/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Install MetaMask
                  </ButtonLink>
                ) : null}
                <Button
                  variant="quiet"
                  onClick={() => setConnectDismissed(true)}
                >
                  Dismiss
                </Button>
              </div>
            }
          >
            {connectCopy.message}
          </ErrorNotice>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {wrongNetwork ? (
          <StatusPill tone="wait">Wrong network</StatusPill>
        ) : null}
        {address ? <AddressBadge address={address} /> : null}
        {wrongNetwork ? (
          <Button
            variant="secondary"
            onClick={() => {
              setSwitchDismissed(false);
              switchChain({ chainId: bscTestnet.id });
            }}
            disabled={isSwitching}
          >
            {isSwitching ? "Switching..." : "Switch to BNB Smart Chain"}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          onClick={() => disconnect()}
          disabled={isDisconnecting}
        >
          {isDisconnecting ? "Disconnecting..." : "Disconnect"}
        </Button>
      </div>
      {wrongNetwork && switchCopy ? (
        <ErrorNotice
          title={switchCopy.title}
          className="max-w-sm"
          action={
            <Button variant="quiet" onClick={() => setSwitchDismissed(true)}>
              Dismiss
            </Button>
          }
        >
          {switchCopy.message}
        </ErrorNotice>
      ) : null}
    </div>
  );
}

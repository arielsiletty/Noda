"use client";

import { useState } from "react";
import { bscTestnet } from "viem/chains";
import {
  useAccount,
  useConnect,
  useConnectors,
  useDisconnect,
  useSwitchChain,
} from "wagmi";
import { AddressBadge, Button, ErrorNotice, StatusPill } from "@/components/ui";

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
        {connectError && !connectDismissed ? (
          <ErrorNotice
            title="Wallet connection failed"
            className="max-w-sm"
            action={
              <Button variant="quiet" onClick={() => setConnectDismissed(true)}>
                Dismiss
              </Button>
            }
          >
            Check that a browser wallet is installed and unlocked.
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
            {isSwitching ? "Switching..." : "Switch to BNB Smart Chain Testnet"}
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
      {wrongNetwork && switchError && !switchDismissed ? (
        <ErrorNotice
          title="Could not switch network"
          className="max-w-sm"
          action={
            <Button variant="quiet" onClick={() => setSwitchDismissed(true)}>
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

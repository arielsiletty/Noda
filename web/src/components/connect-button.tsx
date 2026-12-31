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

function truncateAddress(address: string) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function ConnectButton() {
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
        <button
          type="button"
          onClick={() => {
            if (!connector) return;
            setConnectDismissed(false);
            connect({ connector });
          }}
          disabled={isConnecting || !connector}
          className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-[#16121f] bg-[#c6f27a] px-4 text-sm font-semibold text-[#16121f] transition-colors duration-150 hover:bg-[#b5e567] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3a1680] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
        >
          {isConnecting ? "Connecting..." : "Connect wallet"}
        </button>
        {connectError && !connectDismissed ? (
          <div
            role="alert"
            className="flex max-w-sm items-start gap-2 text-sm text-[#b3261e]"
          >
            <span aria-hidden="true" className="mt-0.5 font-semibold">
              !
            </span>
            <span className="flex-1">
              Wallet connection failed. Check that a browser wallet is installed
              and unlocked.
            </span>
            <button
              type="button"
              onClick={() => setConnectDismissed(true)}
              className="min-h-11 cursor-pointer px-2 text-sm font-semibold text-[#57515f] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3a1680]"
            >
              Dismiss
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span
          aria-hidden="true"
          className={`text-sm font-bold ${wrongNetwork ? "text-[#8a5a00]" : "text-[#1b7f4b]"}`}
        >
          {wrongNetwork ? "!" : "\u2713"}
        </span>
        <span className="text-sm font-medium text-[#16121f]">
          {wrongNetwork ? "Wrong network" : "BNB Smart Chain Testnet, chain 97"}
        </span>
        <span className="font-mono text-sm text-[#57515f]">
          {address ? truncateAddress(address) : ""}
        </span>
        {wrongNetwork ? (
          <button
            type="button"
            onClick={() => {
              setSwitchDismissed(false);
              switchChain({ chainId: bscTestnet.id });
            }}
            disabled={isSwitching}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-[#16121f] bg-[#c6f27a] px-4 text-sm font-semibold text-[#16121f] transition-colors duration-150 hover:bg-[#b5e567] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3a1680] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
          >
            {isSwitching ? "Switching..." : "Switch to BNB Smart Chain Testnet"}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => disconnect()}
          disabled={isDisconnecting}
          className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-[#dddddd] bg-transparent px-4 text-sm font-semibold text-[#16121f] transition-colors duration-150 hover:border-[#16121f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3a1680] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
        >
          {isDisconnecting ? "Disconnecting..." : "Disconnect"}
        </button>
      </div>
      {wrongNetwork && switchError && !switchDismissed ? (
        <div
          role="alert"
          className="flex max-w-sm items-start gap-2 text-sm text-[#b3261e]"
        >
          <span aria-hidden="true" className="mt-0.5 font-semibold">
            !
          </span>
          <span className="flex-1">
            Could not switch network. Switch to BNB Smart Chain Testnet, chain
            97, in your wallet.
          </span>
          <button
            type="button"
            onClick={() => setSwitchDismissed(true)}
            className="min-h-11 cursor-pointer px-2 text-sm font-semibold text-[#57515f] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3a1680]"
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  );
}

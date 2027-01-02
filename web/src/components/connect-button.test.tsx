import { cleanup, render, screen } from "@testing-library/react";
import { ProviderNotFoundError } from "wagmi";
import { UserRejectedRequestError } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

const wallet = vi.hoisted(() => ({
  account: {
    address: undefined as string | undefined,
    isConnected: false,
    chainId: 97 as number | undefined,
  },
  connectors: [{ id: "injected" }] as Array<{ id: string }>,
  connectError: null as unknown,
  switchError: null as unknown,
  connect: vi.fn(),
  disconnect: vi.fn(),
  switchChain: vi.fn(),
}));

vi.mock("wagmi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("wagmi")>();
  return {
    ...actual,
    useAccount: () => wallet.account,
    useConnect: () => ({
      mutate: wallet.connect,
      isPending: false,
      error: wallet.connectError,
    }),
    useConnectors: () => wallet.connectors,
    useDisconnect: () => ({
      mutate: wallet.disconnect,
      isPending: false,
    }),
    useSwitchChain: () => ({
      mutate: wallet.switchChain,
      isPending: false,
      error: wallet.switchError,
    }),
  };
});

import {
  ConnectButton,
  describeConnectError,
  describeSwitchChainError,
} from "./connect-button";

afterEach(() => {
  cleanup();
  wallet.account = { address: undefined, isConnected: false, chainId: 97 };
  wallet.connectors = [{ id: "injected" }];
  wallet.connectError = null;
  wallet.switchError = null;
  vi.clearAllMocks();
});

describe("describeConnectError", () => {
  it("returns null without an error", () => {
    expect(describeConnectError(null, true)).toBeNull();
  });

  it("explains when no injected provider is available", () => {
    const copy = describeConnectError(new ProviderNotFoundError(), true);

    expect(copy?.title).toBe("No browser wallet detected");
    expect(copy?.message).toContain("Install a browser wallet");
    expect(copy?.showInstallLink).toBe(true);
  });

  it("explains a rejected connection request", () => {
    const error = new UserRejectedRequestError(new Error("User rejected"));

    const copy = describeConnectError(error, true);

    expect(copy?.title).toBe("Connection request cancelled");
    expect(copy?.showInstallLink).toBe(false);
  });

  it("handles a plain provider rejection code wrapped in a cause", () => {
    const error = new Error("mutation failed", {
      cause: { code: 4001, message: "rejected" },
    });

    expect(describeConnectError(error, true)?.title).toBe(
      "Connection request cancelled",
    );
  });

  it("falls back to a general connection error", () => {
    const copy = describeConnectError(new Error("unexpected"), true);

    expect(copy?.title).toBe("Wallet connection failed");
    expect(copy?.showInstallLink).toBe(true);
  });

  it("describes a cancelled network switch", () => {
    const copy = describeSwitchChainError(
      new UserRejectedRequestError(new Error("User rejected")),
    );

    expect(copy?.title).toBe("Network switch cancelled");
    expect(copy?.message).toContain("chain 97");
  });
});

describe("ConnectButton", () => {
  it("shows a clear notice and install link when no provider is found", () => {
    wallet.connectError = new ProviderNotFoundError();

    render(<ConnectButton />);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("No browser wallet detected");
    expect(alert.textContent).toContain("Install a browser wallet");
    expect(
      screen
        .getByRole("link", { name: "Install MetaMask" })
        .getAttribute("href"),
    ).toBe("https://metamask.io/download/");
  });

  it("shows connection cancellation without an install link", () => {
    wallet.connectError = new UserRejectedRequestError(new Error("rejected"));

    render(<ConnectButton />);

    expect(screen.getByRole("alert").textContent).toContain(
      "Connection request cancelled",
    );
    expect(screen.queryByRole("link", { name: "Install MetaMask" })).toBeNull();
  });
});

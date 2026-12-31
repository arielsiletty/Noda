import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WalletOverview } from "./wallet-overview";

const ADDRESS_A = "0x1111111111111111111111111111111111111111";
const ADDRESS_B = "0x2222222222222222222222222222222222222222";
const ADDRESS_TOKEN = "0x3333333333333333333333333333333333333333";
const ADDRESS_TOKEN_2 = "0x4444444444444444444444444444444444444444";
const ADDRESS_USDC = "0x5555555555555555555555555555555555555555";
const BALANCE_HANDLE =
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TOTAL_SUPPLY_HANDLE =
  "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ZERO_HANDLE =
  "0x0000000000000000000000000000000000000000000000000000000000000000";

type OverviewFixture = {
  name: string;
  symbol: string;
  decimals: number;
  rate: bigint;
  underlyingAddress: string;
  underlyingSymbol: string;
  usdcBalance: bigint;
  balanceHandle: string;
  totalSupplyHandle: string;
};

const walletState = vi.hoisted(() => ({
  account: {
    address: undefined as string | undefined,
    isConnected: false,
    chainId: 97 as number | undefined,
  },
  missing: [] as string[],
  tokenAddress: "0x3333333333333333333333333333333333333333",
  usdcAddress: "0x5555555555555555555555555555555555555555",
  overviewReads: 0,
  overviewError: null as Error | null,
  overview: {
    name: "Noda USDC",
    symbol: "nUSDC",
    decimals: 6,
    rate: 1n,
    underlyingAddress: "0x5555555555555555555555555555555555555555",
    underlyingSymbol: "USDC",
    usdcBalance: 1500000000n,
    balanceHandle:
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    totalSupplyHandle:
      "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  } as OverviewFixture,
  switchChain: vi.fn(),
  noop: vi.fn(),
  hasPermitData: true as boolean | undefined,
  hasPermitRefetch: vi.fn(),
  grantPermit: vi.fn(),
  decryptEnabled: false,
  decryptInputs: [] as unknown[],
  decryptData: undefined as
    Record<string, bigint | string | undefined> | undefined,
  decryptIsError: false,
  decryptIsFetching: false,
  decryptRefetch: vi.fn(),
}));

vi.mock("wagmi", () => ({
  useAccount: () => walletState.account,
  useSwitchChain: () => ({
    mutate: walletState.switchChain,
    isPending: false,
    error: null,
  }),
  useConnect: () => ({
    mutate: walletState.noop,
    isPending: false,
    error: null,
  }),
  useConnectors: () => [],
  useDisconnect: () => ({
    mutate: walletState.noop,
    isPending: false,
  }),
}));

vi.mock("@/lib/contracts", () => ({
  BSC_TESTNET_ID: 97,
  CONTRACT_LABELS: {
    usdcMock: "USDCMock",
    nodaToken: "NodaToken",
    council: "Council",
    quarantine: "Quarantine",
  },
  contractAddresses: {
    get usdcMock() {
      return walletState.usdcAddress;
    },
    get nodaToken() {
      return walletState.tokenAddress;
    },
    council: "0x6666666666666666666666666666666666666666",
    quarantine: "0x7777777777777777777777777777777777777777",
  },
  getMissingContractKeys: () => walletState.missing,
}));

vi.mock("./wallet-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./wallet-data")>();
  return {
    ...actual,
    readWalletOverview: vi.fn(async () => {
      walletState.overviewReads += 1;
      if (walletState.overviewError) throw walletState.overviewError;
      return walletState.overview;
    }),
  };
});

vi.mock("./wallet-zama", () => ({
  useHasPermit: () => ({
    data: walletState.hasPermitData,
    isError: false,
    refetch: walletState.hasPermitRefetch,
  }),
  useGrantPermit: () => ({
    mutateAsync: walletState.grantPermit,
  }),
  useDecryptValues: (inputs: unknown[], options?: { enabled?: boolean }) => {
    const enabled = options?.enabled ?? false;
    walletState.decryptEnabled = enabled;
    walletState.decryptInputs = inputs;
    return {
      data: enabled ? walletState.decryptData : undefined,
      isError: enabled ? walletState.decryptIsError : false,
      isFetching: enabled ? walletState.decryptIsFetching : false,
      refetch: walletState.decryptRefetch,
    };
  },
}));

function renderWallet() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = () => (
    <QueryClientProvider client={client}>
      <WalletOverview />
    </QueryClientProvider>
  );
  const view = render(tree());
  return {
    rerender: () => view.rerender(tree()),
    unmount: () => view.unmount(),
  };
}

function connect(address = ADDRESS_A, chainId = 97) {
  walletState.account = { address, isConnected: true, chainId };
}

beforeEach(() => {
  walletState.account = { address: undefined, isConnected: false, chainId: 97 };
  walletState.missing = [];
  walletState.tokenAddress = ADDRESS_TOKEN;
  walletState.usdcAddress = ADDRESS_USDC;
  walletState.overviewReads = 0;
  walletState.overviewError = null;
  walletState.overview = {
    name: "Noda USDC",
    symbol: "nUSDC",
    decimals: 6,
    rate: 1n,
    underlyingAddress: ADDRESS_USDC,
    underlyingSymbol: "USDC",
    usdcBalance: 1500000000n,
    balanceHandle: BALANCE_HANDLE,
    totalSupplyHandle: TOTAL_SUPPLY_HANDLE,
  };
  walletState.switchChain = vi.fn();
  walletState.noop = vi.fn();
  walletState.hasPermitData = true;
  walletState.hasPermitRefetch = vi.fn(async () => ({
    data: walletState.hasPermitData,
    error: null,
  }));
  walletState.grantPermit = vi.fn(async () => undefined);
  walletState.decryptEnabled = false;
  walletState.decryptInputs = [];
  walletState.decryptData = undefined;
  walletState.decryptIsError = false;
  walletState.decryptIsFetching = false;
  walletState.decryptRefetch = vi.fn(async () => ({}));
});

afterEach(() => {
  cleanup();
});

describe("WalletOverview", () => {
  it("renders the disconnected state without reading contracts or decrypting", () => {
    renderWallet();

    expect(screen.getByRole("heading", { name: "Wallet" })).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("Connect a wallet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect wallet" })).toBeTruthy();
    expect(walletState.overviewReads).toBe(0);
    expect(walletState.grantPermit).not.toHaveBeenCalled();
    expect(walletState.decryptEnabled).toBe(false);
  });

  it("shows the wrong network state with a switch action", () => {
    connect(ADDRESS_A, 1);
    renderWallet();

    expect(screen.getByText("Wrong network")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Switch to BNB Smart Chain Testnet" }),
    );
    expect(walletState.switchChain).toHaveBeenCalledWith({ chainId: 97 });
  });

  it("shows contracts not configured when chain 97 addresses are missing", () => {
    connect();
    walletState.missing = ["nodaToken", "usdcMock"];
    renderWallet();

    expect(screen.getByText("Contracts not configured")).toBeTruthy();
    expect(screen.getByText(/NodaToken, USDCMock/)).toBeTruthy();
    expect(walletState.overviewReads).toBe(0);
  });

  it("shows a Mock chain badge and missing local contracts state on chain 31337", async () => {
    connect(ADDRESS_A, 31337);
    renderWallet();

    expect(screen.getByText("Mock")).toBeTruthy();
    expect(screen.getByText("Mock contracts not configured")).toBeTruthy();
    expect(walletState.overviewReads).toBe(0);
  });

  it("shows public metadata and masked balance without requesting a permit", async () => {
    connect();
    renderWallet();

    expect(await screen.findByText("Reveal balance")).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByLabelText("Encrypted value hidden")).toBeTruthy();
    expect(screen.getByText(/Noda USDC/)).toBeTruthy();
    expect(screen.getAllByText("nUSDC").length).toBeGreaterThan(0);
    expect(screen.getByText("1,500")).toBeTruthy();
    expect(screen.getByText("1:1")).toBeTruthy();
    expect(screen.getByTitle(BALANCE_HANDLE)).toBeTruthy();
    expect(screen.getByTitle(TOTAL_SUPPLY_HANDLE)).toBeTruthy();
    expect(screen.getByTitle(ADDRESS_USDC)).toBeTruthy();
    expect(screen.queryByText("1,234.56")).toBeNull();
    expect(walletState.grantPermit).not.toHaveBeenCalled();
    expect(walletState.decryptEnabled).toBe(false);
  });

  it("disables reveal when no encrypted balance handle exists", async () => {
    connect();
    walletState.overview = {
      ...walletState.overview,
      balanceHandle: ZERO_HANDLE,
    };
    renderWallet();

    expect(
      await screen.findByText(/No encrypted balance handle yet/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reveal balance" })).toBeNull();
    expect(screen.getAllByText("No handle yet").length).toBeGreaterThan(0);
  });

  it("requests a permit once on first reveal, then reuses it and hides the value", async () => {
    connect();
    walletState.hasPermitData = false;
    let resolveGrant: () => void = () => {};
    walletState.grantPermit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveGrant = resolve;
        }),
    );
    const view = renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );

    await waitFor(() =>
      expect(walletState.grantPermit).toHaveBeenCalledWith([ADDRESS_TOKEN]),
    );
    expect(screen.getByText("Waiting for permit signature")).toBeTruthy();
    expect(walletState.decryptEnabled).toBe(false);

    resolveGrant();
    await waitFor(() =>
      expect(screen.getByText("Decryption pending")).toBeTruthy(),
    );
    expect(walletState.decryptEnabled).toBe(true);
    expect(walletState.decryptInputs).toEqual([
      { encryptedValue: BALANCE_HANDLE, contractAddress: ADDRESS_TOKEN },
    ]);

    walletState.decryptData = { [BALANCE_HANDLE]: 1234560000n };
    view.rerender();
    expect(await screen.findByText("1,234.56")).toBeTruthy();
    expect(screen.queryByLabelText("Encrypted value hidden")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Encrypted value hidden")).toBeTruthy(),
    );
    expect(screen.queryByText("1,234.56")).toBeNull();

    walletState.hasPermitData = true;
    view.rerender();
    fireEvent.click(screen.getByRole("button", { name: "Reveal balance" }));
    expect(await screen.findByText("1,234.56")).toBeTruthy();
    expect(walletState.grantPermit).toHaveBeenCalledTimes(1);
  });

  it("shows a permit error with retry", async () => {
    connect();
    walletState.hasPermitData = false;
    walletState.grantPermit = vi.fn(async () => {
      throw new Error("User rejected the request");
    });
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("Decryption failed")).toBeTruthy();
    expect(screen.getByText(/permit signature was not granted/)).toBeTruthy();

    walletState.grantPermit.mockImplementation(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.getByText("Decryption pending")).toBeTruthy(),
    );
    expect(walletState.grantPermit).toHaveBeenCalledWith([ADDRESS_TOKEN]);
    expect(walletState.decryptEnabled).toBe(true);
  });

  it("shows an error when decryption returns no usable value", async () => {
    connect();
    walletState.hasPermitData = true;
    walletState.decryptData = {};
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("Decryption failed")).toBeTruthy();
    expect(screen.getByText(/relayer could not decrypt/)).toBeTruthy();
  });

  it("shows a decryption error and retries the request", async () => {
    connect();
    walletState.hasPermitData = true;
    walletState.decryptIsError = true;
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("Decryption failed")).toBeTruthy();
    expect(screen.getByText(/relayer could not decrypt/)).toBeTruthy();

    walletState.decryptRefetch.mockImplementation(async () => {
      walletState.decryptIsError = false;
      walletState.decryptData = { [BALANCE_HANDLE]: 1234560000n };
      return {};
    });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("1,234.56")).toBeTruthy();
    expect(walletState.decryptRefetch).toHaveBeenCalled();
  });

  it("resets the revealed value on account and token changes", async () => {
    connect(ADDRESS_A, 97);
    walletState.decryptData = { [BALANCE_HANDLE]: 1234560000n };
    const view = renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("1,234.56")).toBeTruthy();

    connect(ADDRESS_B, 97);
    view.rerender();
    await waitFor(() =>
      expect(screen.getByLabelText("Encrypted value hidden")).toBeTruthy(),
    );
    expect(screen.queryByText("1,234.56")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Reveal balance" }));
    expect(await screen.findByText("1,234.56")).toBeTruthy();

    walletState.tokenAddress = ADDRESS_TOKEN_2;
    view.rerender();
    await waitFor(() =>
      expect(screen.getByLabelText("Encrypted value hidden")).toBeTruthy(),
    );
    expect(screen.queryByText("1,234.56")).toBeNull();
  });

  it("resets the revealed value on chain changes", async () => {
    connect(ADDRESS_A, 97);
    walletState.decryptData = { [BALANCE_HANDLE]: 1234560000n };
    const view = renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("1,234.56")).toBeTruthy();

    connect(ADDRESS_A, 31337);
    view.rerender();
    expect(
      await screen.findByText("Mock contracts not configured"),
    ).toBeTruthy();
    expect(screen.queryByText("1,234.56")).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Confidential balance" }),
    ).toBeNull();
  });

  it("shows a read error with retry", async () => {
    connect();
    walletState.overviewError = new Error("RPC down");
    renderWallet();

    expect(await screen.findByText("Could not read wallet data")).toBeTruthy();
    walletState.overviewError = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Reveal balance")).toBeTruthy();
  });
});

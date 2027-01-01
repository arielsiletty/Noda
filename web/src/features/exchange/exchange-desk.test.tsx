import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  encodeAbiParameters,
  encodeEventTopics,
  getAddress,
  zeroAddress,
  type Hex,
} from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonaProvider } from "@/features/demo/persona-context";
import { personaStorageKey } from "@/features/demo/personas";
import { nodaTokenAbi } from "@/lib/contracts";
import { formatTimestamp, truncateHex } from "@/lib/format";
import { ExchangeDesk } from "./exchange-desk";
import {
  CLEAN_PROOF_EXPLANATION,
  cleanProofFreshnessGuidance,
  type ExchangeCleanProof,
  type ExchangeDeposit,
  type ExchangeTraceActivity,
} from "./exchange-data";

const TOKEN = "0x3333333333333333333333333333333333333333";
const EXCHANGE = getAddress("0x4444444444444444444444444444444444444444");
const OTHER = getAddress("0x5555555555555555555555555555555555555555");
const VICTIM = getAddress("0x1111111111111111111111111111111111111111");
const UNKNOWN = getAddress("0x2222222222222222222222222222222222222222");
const TX_HASH = `0x${"aa".repeat(32)}` as const;
const CLEAN_HANDLE = `0x${"99".repeat(32)}` as Hex;
const PROOF_HANDLE = `0x${"77".repeat(32)}` as Hex;
const PROOF_HANDLE_B = `0x${"66".repeat(32)}` as Hex;
const PROOF_TX = `0x${"cc".repeat(32)}` as const;
const PROOF_TX_B = `0x${"dd".repeat(32)}` as const;

const state = vi.hoisted(() => ({
  account: {
    address: undefined as string | undefined,
    isConnected: false,
    chainId: 97 as number | undefined,
  },
  config: {} as unknown,
  tokenAddress: "0x3333333333333333333333333333333333333333",
  deposits: [] as ExchangeDeposit[],
  depositsError: null as Error | null,
  depositsDeferred: null as Promise<ExchangeDeposit[]> | null,
  depositsReads: 0,
  depositCalls: [] as Array<{ exchangeAddress: string; fromBlock?: bigint }>,
  dust: 1_000_000n,
  dustError: null as Error | null,
  dustDeferred: null as Promise<bigint> | null,
  dustReads: 0,
  activity: null as ExchangeTraceActivity | null,
  activityError: null as Error | null,
  activityReads: 0,
  activityCalls: [] as Array<{ transferId: string; fromBlock?: bigint }>,
  proofs: [] as ExchangeCleanProof[],
  proofsError: null as Error | null,
  proofsDeferred: null as Promise<ExchangeCleanProof[]> | null,
  proofsReads: 0,
  proofCalls: [] as Array<{
    tokenAddress: string;
    verifierAddress: string;
    fromBlock?: bigint;
  }>,
  writeContract: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
  hasPermitData: true as boolean | undefined,
  hasPermitRefetch: vi.fn(),
  grantPermit: vi.fn(),
  decryptEnabled: false,
  decryptInputs: [] as unknown[],
  decryptData: undefined as
    Record<string, bigint | string | boolean | undefined> | undefined,
  decryptIsError: false,
  decryptIsFetching: false,
  decryptRefetch: vi.fn(),
}));

vi.mock("wagmi", () => ({
  useAccount: () => state.account,
  useConfig: () => state.config,
}));

vi.mock("wagmi/actions", () => ({
  writeContract: (...args: unknown[]) => state.writeContract(...args),
  waitForTransactionReceipt: (...args: unknown[]) =>
    state.waitForTransactionReceipt(...args),
}));

vi.mock("@/features/wallet/wallet-zama", () => ({
  useHasPermit: () => ({
    data: state.hasPermitData,
    isError: false,
    refetch: state.hasPermitRefetch,
  }),
  useGrantPermit: () => ({
    mutateAsync: state.grantPermit,
  }),
  useDecryptValues: (inputs: unknown[], options?: { enabled?: boolean }) => {
    const enabled = options?.enabled ?? false;
    state.decryptEnabled = enabled;
    state.decryptInputs = inputs;
    return {
      data: enabled ? state.decryptData : undefined,
      isError: enabled ? state.decryptIsError : false,
      isFetching: enabled ? state.decryptIsFetching : false,
      refetch: state.decryptRefetch,
    };
  },
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    get contractAddresses() {
      return {
        usdcMock: zeroAddress,
        nodaToken: state.tokenAddress,
        council: zeroAddress,
        quarantine: zeroAddress,
      };
    },
    deploymentStartBlock: 1_000n,
  };
});

vi.mock("./exchange-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./exchange-data")>();
  return {
    ...actual,
    readExchangeDeposits: vi.fn(
      async ({
        exchangeAddress,
        fromBlock,
      }: {
        exchangeAddress: string;
        fromBlock?: bigint | null;
      }) => {
        state.depositsReads += 1;
        state.depositCalls.push({
          exchangeAddress,
          fromBlock: fromBlock ?? undefined,
        });
        if (state.depositsDeferred) return state.depositsDeferred;
        if (state.depositsError) throw state.depositsError;
        return state.deposits;
      },
    ),
    readExchangeCleanProofs: vi.fn(
      async ({
        tokenAddress,
        verifierAddress,
        fromBlock,
      }: {
        tokenAddress: string;
        verifierAddress: string;
        fromBlock?: bigint | null;
      }) => {
        state.proofsReads += 1;
        state.proofCalls.push({
          tokenAddress,
          verifierAddress,
          fromBlock: fromBlock ?? undefined,
        });
        if (state.proofsDeferred) return state.proofsDeferred;
        if (state.proofsError) throw state.proofsError;
        return state.proofs;
      },
    ),
    readExchangeDust: vi.fn(async () => {
      state.dustReads += 1;
      if (state.dustDeferred) return state.dustDeferred;
      if (state.dustError) throw state.dustError;
      return state.dust;
    }),
    readLatestExchangeTraceActivity: vi.fn(
      async ({
        transferId,
        fromBlock,
      }: {
        transferId: bigint;
        fromBlock?: bigint | null;
      }) => {
        state.activityReads += 1;
        state.activityCalls.push({
          transferId: transferId.toString(),
          fromBlock: fromBlock ?? undefined,
        });
        if (state.activityError) throw state.activityError;
        return state.activity;
      },
    ),
  };
});

function deposit(overrides: Partial<ExchangeDeposit> = {}): ExchangeDeposit {
  return {
    transferId: 12n,
    from: VICTIM,
    to: EXCHANGE,
    blockNumber: 1_500n,
    logIndex: 0,
    transactionHash: TX_HASH,
    timestamp: 1_700_000_100,
    ...overrides,
  };
}

function cleanProof(
  overrides: Partial<ExchangeCleanProof> = {},
): ExchangeCleanProof {
  return {
    owner: VICTIM,
    verifier: EXCHANGE,
    clean: PROOF_HANDLE,
    blockNumber: 1_600n,
    logIndex: 0,
    transactionHash: PROOF_TX,
    timestamp: 1_700_000_150,
    ...overrides,
  };
}

function screenedReceipt({
  txId = 12n,
  clean = CLEAN_HANDLE,
  blockNumber = 1_500n,
  hash = TX_HASH,
}: {
  txId?: bigint;
  clean?: Hex;
  blockNumber?: bigint;
  hash?: Hex;
} = {}) {
  return {
    status: "success" as const,
    blockNumber,
    logs: [
      {
        address: TOKEN,
        data: encodeAbiParameters([{ type: "bytes32" }], [clean]),
        topics: encodeEventTopics({
          abi: nodaTokenAbi,
          eventName: "Screened",
          args: { txId },
        }),
        blockHash: hash,
        blockNumber,
        logIndex: 0,
        transactionHash: hash,
        transactionIndex: 0,
        removed: false,
      },
    ],
  };
}

function deferred<T>() {
  let resolve: (value: T | PromiseLike<T>) => void = () => {};
  let reject: (reason?: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderExchange({
  configuredAddress,
  proofFreshnessSeconds,
}: {
  configuredAddress?: string | null;
  proofFreshnessSeconds?: number;
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = () => (
    <QueryClientProvider client={client}>
      <PersonaProvider>
        <ExchangeDesk
          configuredAddress={configuredAddress}
          proofFreshnessSeconds={proofFreshnessSeconds}
        />
      </PersonaProvider>
    </QueryClientProvider>
  );
  const view = render(tree());
  return {
    ...view,
    rerender: () => view.rerender(tree()),
  };
}

function connect(address: string, chainId = 97) {
  state.account = { address, isConnected: true, chainId };
}

function storeAssignments(assignments: Record<string, string>, chainId = 97) {
  window.localStorage.setItem(
    personaStorageKey(chainId),
    JSON.stringify(assignments),
  );
}

function activeStepLabel() {
  return (
    document.querySelector('[aria-current="step"]')?.textContent?.trim() ?? null
  );
}

async function screenSelectedDepositClean() {
  const screenButtons = (await screen.findAllByRole("button", {
    name: "Screen",
  })) as HTMLButtonElement[];
  fireEvent.click(screenButtons[0]!);
  expect(await screen.findByText("Transfer #12 awaits screening")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Screen deposit" }));
  expect(await screen.findByText("Clean: within dust limit")).toBeTruthy();
}

beforeEach(() => {
  state.account = { address: undefined, isConnected: false, chainId: 97 };
  state.tokenAddress = TOKEN;
  state.deposits = [];
  state.depositsError = null;
  state.depositsDeferred = null;
  state.depositsReads = 0;
  state.depositCalls = [];
  state.dust = 1_000_000n;
  state.dustError = null;
  state.dustDeferred = null;
  state.dustReads = 0;
  state.activity = null;
  state.activityError = null;
  state.activityReads = 0;
  state.activityCalls = [];
  state.proofs = [];
  state.proofsError = null;
  state.proofsDeferred = null;
  state.proofsReads = 0;
  state.proofCalls = [];
  state.writeContract.mockReset();
  state.writeContract.mockResolvedValue(TX_HASH);
  state.waitForTransactionReceipt.mockReset();
  state.waitForTransactionReceipt.mockResolvedValue(screenedReceipt());
  state.hasPermitData = true;
  state.hasPermitRefetch.mockReset();
  state.hasPermitRefetch.mockResolvedValue({ data: true });
  state.grantPermit.mockReset();
  state.grantPermit.mockResolvedValue(undefined);
  state.decryptEnabled = false;
  state.decryptInputs = [];
  state.decryptData = undefined;
  state.decryptIsError = false;
  state.decryptIsFetching = false;
  state.decryptRefetch.mockReset();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn(async () => undefined) },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("ExchangeDesk address resolution", () => {
  it("uses the connected Exchange persona wallet and labels whose deposits are shown", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [
      deposit(),
      deposit({
        transferId: 9n,
        from: UNKNOWN,
        blockNumber: 1_200n,
        timestamp: 1_700_000_050,
      }),
    ];

    renderExchange({ configuredAddress: OTHER });

    expect(
      await screen.findAllByText("Connected Exchange wallet"),
    ).toBeTruthy();
    expect(
      screen.getByText(/The connected wallet is assigned the Exchange persona/),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Exchange deposit address")).toBeNull();
    await waitFor(() =>
      expect(state.depositCalls[0]?.exchangeAddress).toBe(EXCHANGE),
    );
    expect(state.depositCalls[0]?.fromBlock).toBe(1_000n);
  });

  it("defaults to NEXT_PUBLIC_EXCHANGE_ADDRESS then the Exchange persona address", async () => {
    storeAssignments({ exchange: EXCHANGE });
    const first = renderExchange({ configuredAddress: EXCHANGE });

    expect(
      await screen.findAllByText("Configured exchange address"),
    ).toBeTruthy();
    expect(state.depositCalls[0]?.exchangeAddress).toBe(EXCHANGE);
    first.unmount();

    state.depositCalls = [];
    renderExchange();

    expect(await screen.findAllByText("Exchange persona address")).toBeTruthy();
    await waitFor(() =>
      expect(state.depositCalls[0]?.exchangeAddress).toBe(EXCHANGE),
    );
  });

  it("validates manual address input and refetches when the viewed address changes", async () => {
    connect(OTHER);
    state.deposits = [deposit()];
    renderExchange({ configuredAddress: EXCHANGE });

    const input = await screen.findByLabelText("Exchange deposit address");
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));

    expect(
      await screen.findByText("Enter an exchange deposit address."),
    ).toBeTruthy();

    fireEvent.change(input, { target: { value: "0x1234" } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));
    expect(await screen.findByText("Enter a valid 0x address.")).toBeTruthy();

    fireEvent.change(input, { target: { value: zeroAddress } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));
    expect(
      await screen.findByText("The zero address cannot receive deposits."),
    ).toBeTruthy();

    fireEvent.change(input, { target: { value: OTHER.toLowerCase() } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));

    expect(await screen.findAllByText("Manually viewed address")).toBeTruthy();
    await waitFor(() =>
      expect(state.depositCalls.at(-1)?.exchangeAddress).toBe(OTHER),
    );

    const screenButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    expect(screenButtons[0]?.disabled).toBe(false);

    fireEvent.click(
      screen.getByRole("button", { name: "Use default address" }),
    );
    expect(
      await screen.findAllByText("Configured exchange address"),
    ).toBeTruthy();
    await waitFor(() =>
      expect(state.depositCalls.at(-1)?.exchangeAddress).toBe(EXCHANGE),
    );
  });

  it("shows an empty address prompt when nothing is configured", () => {
    renderExchange();

    expect(screen.getByText("Choose an exchange address")).toBeTruthy();
    expect(screen.getByText(/No exchange address is configured/)).toBeTruthy();
    expect(state.depositsReads).toBe(0);
  });
});

describe("ExchangeDesk deposit feed", () => {
  it("renders newest-first public deposit metadata, dust threshold, and no amounts", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [
      deposit(),
      deposit({
        transferId: 9n,
        from: UNKNOWN,
        blockNumber: 1_200n,
        timestamp: 1_700_000_050,
      }),
    ];

    renderExchange();

    expect(await screen.findAllByText("#12")).toBeTruthy();
    expect(screen.getAllByText("#9").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(formatTimestamp(1_700_000_100)).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("Victim").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Unscreened").length).toBeGreaterThan(0);
    expect(screen.getByText("Dust threshold: 1 nUSDC")).toBeTruthy();
    expect(
      screen.getByText(
        "Deposits with taint at or below the dust threshold are treated as clean for exchange purposes.",
      ),
    ).toBeTruthy();

    const headers = screen
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(headers).toContain("Transfer");
    expect(headers).toContain("Sender");
    expect(headers).toContain("Time");
    expect(headers).toContain("Screening");
    expect(headers).toContain("Action");
    expect(headers).not.toContain("Amount");

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).not.toContain("1234.56");
    expect(bodyText).not.toContain("Encrypted balance");
  });

  it("renders deposit rows with persona labels and enables Screen for the recipient", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];

    renderExchange();

    const screenButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    expect(screenButtons.length).toBeGreaterThan(0);
    for (const button of screenButtons) {
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("aria-expanded")).toBe("false");
    }

    fireEvent.click(screenButtons[0]!);

    expect(
      await screen.findByText("Transfer #12 awaits screening"),
    ).toBeTruthy();
    expect(screen.getByText("Selected deposit")).toBeTruthy();
    expect(screenButtons[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByText(
        "Screening results appear here only after an explicit action by the recipient wallet. Amounts are never shown.",
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(await screen.findByText("Awaiting screening")).toBeTruthy();
  });

  it("disables Screen and explains why when the connected wallet is not the recipient", async () => {
    connect(OTHER);
    storeAssignments({ exchange: EXCHANGE });
    state.deposits = [deposit()];

    renderExchange({ configuredAddress: EXCHANGE });

    expect(
      await screen.findByText("Connected wallet is not the deposit recipient"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Screening requires connecting the deposit recipient wallet/,
      ),
    ).toBeTruthy();

    const screenButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    expect(screenButtons.length).toBeGreaterThan(0);
    for (const button of screenButtons) {
      expect(button.disabled).toBe(true);
      const describedBy = button.getAttribute("aria-describedby");
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)?.textContent).toContain(
        "Screening requires connecting the deposit recipient wallet",
      );
    }
  });

  it("disables Screen when no wallet is connected but still shows public deposits", async () => {
    storeAssignments({ exchange: EXCHANGE });
    state.deposits = [deposit()];

    renderExchange({ configuredAddress: EXCHANGE });

    expect(
      await screen.findByText("Connect the recipient wallet to screen"),
    ).toBeTruthy();
    const screenButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    expect(screenButtons.every((button) => button.disabled)).toBe(true);
  });

  it("handles empty, loading, error, dust retry, and refresh states", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE });

    const emptyView = renderExchange();
    expect(await screen.findAllByText("No deposits yet")).toBeTruthy();
    expect(
      screen.getAllByText(
        "Send confidential nUSDC to this address to see it here.",
      ).length,
    ).toBeGreaterThan(0);
    emptyView.unmount();

    const depositsDeferred = deferred<ExchangeDeposit[]>();
    const dustDeferred = deferred<bigint>();
    const depositsPromise = depositsDeferred.promise;
    const dustPromise = dustDeferred.promise;
    state.depositsDeferred = depositsPromise;
    state.dustDeferred = dustPromise;
    const loadingView = renderExchange();

    expect(await screen.findByText("Reading exchange deposits")).toBeTruthy();
    expect(screen.getByText("Reading dust threshold")).toBeTruthy();
    expect(
      screen.getByText(
        "Deposits with taint at or below the dust threshold are treated as clean for exchange purposes.",
      ),
    ).toBeTruthy();
    depositsDeferred.resolve([deposit()]);
    dustDeferred.resolve(1_000_000n);
    expect(await screen.findAllByText("#12")).toBeTruthy();
    expect(await screen.findByText("Dust threshold: 1 nUSDC")).toBeTruthy();
    loadingView.unmount();

    state.depositsDeferred = null;
    state.dustDeferred = null;
    state.deposits = [];
    state.depositsError = new Error("rpc unavailable");
    state.dustError = new Error("dust unavailable");
    const errorView = renderExchange();

    expect(
      await screen.findByText("Could not read exchange deposits"),
    ).toBeTruthy();
    expect(await screen.findByText("Dust threshold unavailable")).toBeTruthy();

    state.depositsError = null;
    state.dustError = null;
    state.deposits = [deposit({ transferId: 14n })];
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findAllByText("#14")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Retry threshold" }));
    expect(await screen.findByText("Dust threshold: 1 nUSDC")).toBeTruthy();

    state.deposits = [
      deposit({ transferId: 15n }),
      deposit({ transferId: 14n }),
    ];
    const readsBeforeRefresh = state.depositsReads;
    fireEvent.click(screen.getByRole("button", { name: "Refresh deposits" }));
    expect(await screen.findAllByText("#15")).toBeTruthy();
    await waitFor(() =>
      expect(state.depositsReads).toBeGreaterThan(readsBeforeRefresh),
    );
    errorView.unmount();
  });

  it("toggles between all transfers and only unscreened", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE });
    state.deposits = [deposit()];

    renderExchange();
    await screen.findAllByText("#12");

    const allButton = screen.getByRole("button", {
      name: "All transfers to this address",
    });
    const unscreenedButton = screen.getByRole("button", {
      name: "Only unscreened",
    });
    expect(allButton.getAttribute("aria-pressed")).toBe("true");
    expect(unscreenedButton.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(unscreenedButton);
    expect(unscreenedButton.getAttribute("aria-pressed")).toBe("true");
    expect(allButton.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getAllByText("#12").length).toBeGreaterThan(0);
    expect(screen.getByText("Showing 1 of 1 deposits.")).toBeTruthy();
    expect(
      screen.getByText(
        "No deposits have been screened in this session yet, so every transfer is listed.",
      ),
    ).toBeTruthy();
  });

  it("clears the selected deposit and refetches when the address changes", async () => {
    connect(OTHER);
    state.deposits = [deposit()];
    renderExchange({ configuredAddress: EXCHANGE });

    const input = await screen.findByLabelText("Exchange deposit address");
    fireEvent.change(input, { target: { value: OTHER } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));
    await screen.findAllByText("#12");

    const screenButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    fireEvent.click(screenButtons[0]!);
    expect(
      await screen.findByText("Transfer #12 awaits screening"),
    ).toBeTruthy();

    const readsBeforeChange = state.depositsReads;
    fireEvent.change(input, { target: { value: VICTIM } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));

    await waitFor(() =>
      expect(state.depositCalls.at(-1)?.exchangeAddress).toBe(VICTIM),
    );
    await waitFor(() =>
      expect(state.depositsReads).toBeGreaterThan(readsBeforeChange),
    );
    expect(screen.queryByText("Transfer #12 awaits screening")).toBeNull();
    expect(await screen.findByText("Awaiting screening")).toBeTruthy();
  });

  it("clears the selected deposit when the connected chain changes", async () => {
    connect(EXCHANGE, 97);
    storeAssignments({ exchange: EXCHANGE }, 97);
    state.deposits = [deposit()];
    const view = renderExchange({ configuredAddress: EXCHANGE });

    const screenButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    fireEvent.click(screenButtons[0]!);
    expect(
      await screen.findByText("Transfer #12 awaits screening"),
    ).toBeTruthy();

    const readsBeforeChange = state.depositsReads;
    connect(EXCHANGE, 31337);
    view.rerender();

    await waitFor(() =>
      expect(state.depositsReads).toBeGreaterThan(readsBeforeChange),
    );
    expect(screen.queryByText("Transfer #12 awaits screening")).toBeNull();
    expect(await screen.findByText("Awaiting screening")).toBeTruthy();
  });

  it("shows contracts not configured without reading chain data", () => {
    state.tokenAddress = zeroAddress;
    renderExchange({ configuredAddress: EXCHANGE });

    expect(screen.getByText("Contracts not configured")).toBeTruthy();
    expect(
      screen.getByText(
        "NodaToken is not configured for chain 97. Deploy the contracts, run scripts/sync-contracts, and rebuild the web app.",
      ),
    ).toBeTruthy();
    expect(state.depositsReads).toBe(0);
    expect(state.dustReads).toBe(0);
  });
});

describe("ExchangeDesk screening lamp", () => {
  it("waits for explicit action, grants a permit once, and shows the clean lamp with audit details", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.hasPermitData = false;
    state.decryptData = { [CLEAN_HANDLE]: true };

    renderExchange({ configuredAddress: EXCHANGE });

    const rowButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    expect(state.writeContract).not.toHaveBeenCalled();
    expect(state.grantPermit).not.toHaveBeenCalled();
    expect(state.decryptEnabled).toBe(false);
    expect(state.activityReads).toBe(0);

    fireEvent.click(rowButtons[0]!);
    expect(
      await screen.findByText("Transfer #12 awaits screening"),
    ).toBeTruthy();
    expect(state.writeContract).not.toHaveBeenCalled();
    expect(state.grantPermit).not.toHaveBeenCalled();
    expect(state.decryptEnabled).toBe(false);
    expect(state.activityReads).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Screen deposit" }));

    expect(await screen.findByText("Clean: within dust limit")).toBeTruthy();
    expect(state.writeContract).toHaveBeenCalledWith(
      state.config,
      expect.objectContaining({
        address: TOKEN,
        functionName: "screenTransfer",
        args: [12n],
        chainId: 97,
      }),
    );
    expect(state.grantPermit).toHaveBeenCalledTimes(1);
    expect(state.grantPermit).toHaveBeenCalledWith([TOKEN]);
    expect(state.decryptInputs).toEqual([
      { encryptedValue: CLEAN_HANDLE, contractAddress: TOKEN },
    ]);

    const title = screen.getByText("Clean: within dust limit");
    expect(title.className).toContain("text-status-clean");
    const lamp = title.closest("section");
    expect(lamp?.getAttribute("aria-live")).toBe("polite");
    expect(lamp?.querySelector("svg")).toBeTruthy();
    expect(screen.getByText(/^Screened /)).toBeTruthy();
    expect(screen.getByText("Screening handle")).toBeTruthy();
    expect(screen.getByText("Screening transaction")).toBeTruthy();
    expect(screen.getByText(truncateHex(CLEAN_HANDLE))).toBeTruthy();
    expect(screen.getByText(truncateHex(TX_HASH))).toBeTruthy();
    expect(
      screen.getByText(
        "Result valid at screening time. Re-screen before crediting if a case is active or new traces occurred.",
      ),
    ).toBeTruthy();

    const clipboard = navigator.clipboard.writeText as ReturnType<typeof vi.fn>;
    fireEvent.click(
      screen.getByRole("button", {
        name: `Copy handle ${truncateHex(CLEAN_HANDLE)}`,
      }),
    );
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(CLEAN_HANDLE));
    fireEvent.click(
      screen.getByRole("button", {
        name: `Copy transaction hash ${truncateHex(TX_HASH)}`,
      }),
    );
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(TX_HASH));
    expect(screen.getByRole("button", { name: "Re-screen" })).toBeTruthy();
    await waitFor(() => expect(state.activityReads).toBe(1));

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).not.toContain("Encrypted balance");
    expect(bodyText).not.toContain("1234.56");
  });

  it("shows a red tainted lamp with icon, text, and table state after decryption", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.decryptData = { [CLEAN_HANDLE]: false };

    renderExchange({ configuredAddress: EXCHANGE });
    const rowButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    fireEvent.click(rowButtons[0]!);
    await screen.findByText("Transfer #12 awaits screening");
    fireEvent.click(screen.getByRole("button", { name: "Screen deposit" }));
    expect(await screen.findByText("Tainted: do not credit")).toBeTruthy();

    const title = screen.getByText("Tainted: do not credit");
    expect(title.className).toContain("text-status-dirty");
    const lamp = title.closest("section");
    expect(lamp?.getAttribute("aria-live")).toBe("polite");
    expect(lamp?.querySelector("svg")).toBeTruthy();
    expect(
      screen.getByText(
        "The deposit's taint was above the dust threshold when it was screened. Do not credit this deposit.",
      ),
    ).toBeTruthy();
    expect(screen.getAllByText("Tainted").length).toBeGreaterThan(0);
    expect(screen.getByText("Tainted: do not credit")).toBeTruthy();
  });

  it("shows confirming, pending decryption, and checking deposit states in order", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.decryptData = undefined;
    const writeDeferred = deferred<Hex>();
    const receiptDeferred = deferred<ReturnType<typeof screenedReceipt>>();
    state.writeContract.mockReturnValue(writeDeferred.promise);
    state.waitForTransactionReceipt.mockReturnValue(receiptDeferred.promise);

    const view = renderExchange({ configuredAddress: EXCHANGE });
    const rowButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    fireEvent.click(rowButtons[0]!);
    await screen.findByText("Transfer #12 awaits screening");
    fireEvent.click(screen.getByRole("button", { name: "Screen deposit" }));

    await waitFor(() => expect(activeStepLabel()).toBe("Confirming"));
    const confirmButton = screen.getByRole("button", {
      name: "Confirm in wallet",
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);

    writeDeferred.resolve(TX_HASH);
    await waitFor(() => expect(activeStepLabel()).toBe("Pending decryption"));
    expect(
      (
        screen.getByRole("button", {
          name: "Screening...",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    receiptDeferred.resolve(screenedReceipt());
    expect(await screen.findByText("Checking deposit...")).toBeTruthy();
    expect(activeStepLabel()).toBe("Pending decryption");

    state.decryptData = { [CLEAN_HANDLE]: true };
    view.rerender();
    expect(await screen.findByText("Clean: within dust limit")).toBeTruthy();
    expect(activeStepLabel()).toBe(null);
  });

  it("shows a transaction error with retry while keeping the deposit context", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.writeContract.mockRejectedValueOnce({
      cause: { data: { errorName: "NotTransferRecipient" } },
    });

    renderExchange({ configuredAddress: EXCHANGE });
    const rowButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    fireEvent.click(rowButtons[0]!);
    await screen.findByText("Transfer #12 awaits screening");
    fireEvent.click(screen.getByRole("button", { name: "Screen deposit" }));

    expect(await screen.findByText("Screening failed")).toBeTruthy();
    expect(
      screen.getByText(
        "Only the deposit recipient can screen this transfer. Connect the exchange wallet and try again.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Selected deposit")).toBeTruthy();
    expect(screen.getByText("Transfer #12")).toBeTruthy();
    expect(activeStepLabel()).toBe("Failed");

    const retry = screen.getByRole("button", {
      name: "Try again",
    }) as HTMLButtonElement;
    expect(retry.disabled).toBe(false);

    state.writeContract.mockResolvedValueOnce(TX_HASH);
    state.decryptData = { [CLEAN_HANDLE]: true };
    fireEvent.click(retry);

    expect(await screen.findByText("Clean: within dust limit")).toBeTruthy();
    expect(state.writeContract).toHaveBeenCalledTimes(2);
  });

  it("shows a decryption error with retry without losing the deposit context", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.decryptData = undefined;
    state.decryptIsError = true;

    renderExchange({ configuredAddress: EXCHANGE });
    const rowButtons = (await screen.findAllByRole("button", {
      name: "Screen",
    })) as HTMLButtonElement[];
    fireEvent.click(rowButtons[0]!);
    await screen.findByText("Transfer #12 awaits screening");
    fireEvent.click(screen.getByRole("button", { name: "Screen deposit" }));

    expect(
      await screen.findByText("Could not decrypt screening result"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Could not decrypt the screening result. Only the deposit recipient can read it. Check that this wallet is the recipient, then try again.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Selected deposit")).toBeTruthy();
    expect(screen.getByText("Transfer #12")).toBeTruthy();
    expect(activeStepLabel()).toBe("Failed");

    state.decryptIsError = false;
    state.decryptData = { [CLEAN_HANDLE]: true };
    state.decryptRefetch.mockImplementation(async () => ({
      data: state.decryptData,
    }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Clean: within dust limit")).toBeTruthy();
    expect(state.decryptRefetch).toHaveBeenCalled();
  });

  it("marks results stale after later trace activity and refreshes on re-screen", async () => {
    const TAINTED_HANDLE = `0x${"88".repeat(32)}` as Hex;
    const SECOND_HASH = `0x${"bb".repeat(32)}` as const;
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.decryptData = { [CLEAN_HANDLE]: true };
    state.activity = {
      kind: "traced",
      blockNumber: 2_000n,
      logIndex: 0,
      timestamp: 1_700_000_300,
    };
    state.writeContract
      .mockResolvedValueOnce(TX_HASH)
      .mockResolvedValueOnce(SECOND_HASH);
    state.waitForTransactionReceipt
      .mockResolvedValueOnce(
        screenedReceipt({
          blockNumber: 1_500n,
          clean: CLEAN_HANDLE,
          hash: TX_HASH,
        }),
      )
      .mockResolvedValueOnce(
        screenedReceipt({
          blockNumber: 2_100n,
          clean: TAINTED_HANDLE,
          hash: SECOND_HASH,
        }),
      );

    renderExchange({ configuredAddress: EXCHANGE });
    await screenSelectedDepositClean();

    expect(await screen.findByText("Stale result")).toBeTruthy();
    expect(
      screen.getByText(
        "A trace or case event happened after this screening. Re-screen for a current result.",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Latest trace activity:/).textContent).toContain(
      formatTimestamp(1_700_000_300),
    );
    expect(state.activityCalls[0]).toEqual({
      transferId: "12",
      fromBlock: 1_000n,
    });

    state.decryptData = {
      [CLEAN_HANDLE]: true,
      [TAINTED_HANDLE]: false,
    };
    fireEvent.click(screen.getByRole("button", { name: "Re-screen" }));

    expect(await screen.findByText("Tainted: do not credit")).toBeTruthy();
    expect(state.writeContract).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Stale result")).toBeNull();
    expect(screen.getByText(truncateHex(TAINTED_HANDLE))).toBeTruthy();
    expect(screen.getByText(truncateHex(SECOND_HASH))).toBeTruthy();
    await waitFor(() => expect(state.activityReads).toBeGreaterThanOrEqual(2));
  });

  it("resets screening results when the connected account changes", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.decryptData = { [CLEAN_HANDLE]: true };

    const view = renderExchange({ configuredAddress: EXCHANGE });
    await screenSelectedDepositClean();

    const readsBefore = state.depositsReads;
    connect(OTHER);
    view.rerender();

    expect(await screen.findByText("Awaiting screening")).toBeTruthy();
    expect(screen.queryByText("Clean: within dust limit")).toBeNull();
    expect(screen.queryByText(truncateHex(CLEAN_HANDLE))).toBeNull();
    await waitFor(() =>
      expect(state.depositsReads).toBeGreaterThan(readsBefore),
    );
  });

  it("resets screening results when the chain changes", async () => {
    connect(EXCHANGE, 97);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM }, 97);
    state.deposits = [deposit()];
    state.decryptData = { [CLEAN_HANDLE]: true };

    const view = renderExchange({ configuredAddress: EXCHANGE });
    await screenSelectedDepositClean();

    const readsBefore = state.depositsReads;
    connect(EXCHANGE, 31337);
    view.rerender();

    expect(await screen.findByText("Awaiting screening")).toBeTruthy();
    expect(screen.queryByText("Clean: within dust limit")).toBeNull();
    expect(screen.queryByText(truncateHex(CLEAN_HANDLE))).toBeNull();
    await waitFor(() =>
      expect(state.depositsReads).toBeGreaterThan(readsBefore),
    );
  });

  it("resets screening results when the token contract address changes", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.decryptData = { [CLEAN_HANDLE]: true };

    const view = renderExchange({ configuredAddress: EXCHANGE });
    await screenSelectedDepositClean();

    const readsBefore = state.depositsReads;
    state.tokenAddress = "0x5555555555555555555555555555555555555555";
    view.rerender();

    expect(await screen.findByText("Awaiting screening")).toBeTruthy();
    expect(screen.queryByText("Clean: within dust limit")).toBeNull();
    expect(screen.queryByText(truncateHex(CLEAN_HANDLE))).toBeNull();
    await waitFor(() =>
      expect(state.depositsReads).toBeGreaterThan(readsBefore),
    );
  });

  it("resets screening results when the viewed exchange address changes", async () => {
    connect(VICTIM);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.deposits = [deposit()];
    state.decryptData = { [CLEAN_HANDLE]: true };

    renderExchange({ configuredAddress: EXCHANGE });
    const input = await screen.findByLabelText("Exchange deposit address");
    fireEvent.change(input, { target: { value: VICTIM } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));
    await waitFor(() =>
      expect(state.depositCalls.at(-1)?.exchangeAddress).toBe(VICTIM),
    );
    await screenSelectedDepositClean();

    fireEvent.change(input, { target: { value: OTHER } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));
    await waitFor(() =>
      expect(state.depositCalls.at(-1)?.exchangeAddress).toBe(OTHER),
    );

    expect(await screen.findByText("Awaiting screening")).toBeTruthy();
    expect(screen.queryByText("Clean: within dust limit")).toBeNull();
    expect(screen.queryByText(truncateHex(CLEAN_HANDLE))).toBeNull();
  });
});

describe("ExchangeDesk clean proof inbox", () => {
  it("lists public clean proofs for the verifier with explanation, freshness guidance, and no amounts", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.proofs = [
      cleanProof(),
      cleanProof({
        owner: UNKNOWN,
        clean: PROOF_HANDLE_B,
        blockNumber: 1_700n,
        logIndex: 1,
        transactionHash: PROOF_TX_B,
        timestamp: 1_700_000_200,
      }),
    ];

    renderExchange({ configuredAddress: EXCHANGE });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });

    await waitFor(() =>
      expect(
        within(section).getAllByRole("button", { name: "Check proof" }).length,
      ).toBeGreaterThanOrEqual(2),
    );
    expect(
      within(section).getAllByText("Unread").length,
    ).toBeGreaterThanOrEqual(2);
    expect(within(section).getByText(CLEAN_PROOF_EXPLANATION)).toBeTruthy();
    expect(
      within(section).getByText(cleanProofFreshnessGuidance(600)),
    ).toBeTruthy();
    expect(
      within(section).getAllByText(truncateHex(PROOF_TX)).length,
    ).toBeGreaterThan(0);
    expect(
      within(section).getAllByText(truncateHex(PROOF_TX_B)).length,
    ).toBeGreaterThan(0);
    expect(
      within(section).getAllByText(formatTimestamp(1_700_000_150)).length,
    ).toBeGreaterThan(0);
    expect(state.proofCalls[0]).toEqual({
      tokenAddress: TOKEN,
      verifierAddress: EXCHANGE,
      fromBlock: 1_000n,
    });

    const checkButtons = within(section).getAllByRole("button", {
      name: "Check proof",
    }) as HTMLButtonElement[];
    expect(checkButtons.every((button) => !button.disabled)).toBe(true);
    expect(state.hasPermitRefetch).not.toHaveBeenCalled();
    expect(state.grantPermit).not.toHaveBeenCalled();
    expect(state.decryptEnabled).toBe(false);

    const headers = within(section)
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(headers).toContain("Owner");
    expect(headers).toContain("Time");
    expect(headers).toContain("Transaction");
    expect(headers).toContain("Status");
    expect(headers).toContain("Action");
    expect(headers).not.toContain("Amount");

    const sectionText = section.textContent ?? "";
    expect(sectionText).not.toContain("Encrypted balance");
    expect(sectionText).not.toContain("1,234.56");
    expect(sectionText).not.toContain("1,500");
  });

  it("disables proof checks for unrelated or disconnected wallets and explains who can decrypt", async () => {
    connect(OTHER);
    storeAssignments({ exchange: EXCHANGE });
    state.proofs = [cleanProof()];

    const unrelated = renderExchange({ configuredAddress: EXCHANGE });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });

    expect(
      await within(section).findByText(
        "Connected wallet is not the proof verifier",
      ),
    ).toBeTruthy();
    expect(
      within(section).getByText(
        new RegExp(
          `Only the verifier wallet, ${truncateHex(EXCHANGE).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, can decrypt`,
        ),
      ),
    ).toBeTruthy();

    const unrelatedButtons = within(section).getAllByRole("button", {
      name: "Check proof",
    }) as HTMLButtonElement[];
    expect(unrelatedButtons.length).toBeGreaterThan(0);
    for (const button of unrelatedButtons) {
      expect(button.disabled).toBe(true);
      const describedBy = button.getAttribute("aria-describedby");
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)?.textContent).toContain(
        "Only the verifier wallet",
      );
    }
    unrelated.unmount();

    state.account = { address: undefined, isConnected: false, chainId: 97 };
    renderExchange({ configuredAddress: EXCHANGE });
    const disconnectedSection = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    expect(
      await within(disconnectedSection).findByText(
        "Connect the verifier wallet to check proofs",
      ),
    ).toBeTruthy();
    const disconnectedButtons = within(disconnectedSection).getAllByRole(
      "button",
      { name: "Check proof" },
    ) as HTMLButtonElement[];
    expect(disconnectedButtons.every((button) => button.disabled)).toBe(true);
    expect(state.grantPermit).not.toHaveBeenCalled();
    expect(state.decryptEnabled).toBe(false);
  });

  it("checks a proof only after explicit action, grants a permit once, and shows a clean lamp with copyable details", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.proofs = [
      cleanProof({ timestamp: Math.floor(Date.now() / 1000) - 30 }),
    ];
    state.hasPermitData = false;
    state.decryptData = { [PROOF_HANDLE]: true };

    renderExchange({ configuredAddress: EXCHANGE });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    const check = (
      await within(section).findAllByRole("button", {
        name: "Check proof",
      })
    )[0] as HTMLButtonElement;

    expect(state.hasPermitRefetch).not.toHaveBeenCalled();
    expect(state.grantPermit).not.toHaveBeenCalled();
    expect(state.decryptEnabled).toBe(false);

    fireEvent.click(check);

    expect(
      await within(section).findByText("Clean: within dust limit"),
    ).toBeTruthy();
    expect(state.grantPermit).toHaveBeenCalledTimes(1);
    expect(state.grantPermit).toHaveBeenCalledWith([TOKEN]);
    expect(state.decryptInputs).toEqual([
      { encryptedValue: PROOF_HANDLE, contractAddress: TOKEN },
    ]);
    expect(within(section).getAllByText("Decrypted").length).toBeGreaterThan(0);

    const title = within(section).getByText("Clean: within dust limit");
    expect(title.className).toContain("text-status-clean");
    const lamp = title.closest("section");
    expect(lamp?.getAttribute("aria-live")).toBe("polite");
    expect(lamp?.querySelector("svg")).toBeTruthy();
    expect(
      within(section).getByText(
        "The wallet's taint was within the dust threshold when this proof was created.",
      ),
    ).toBeTruthy();
    expect(within(section).getByText("Selected proof")).toBeTruthy();
    expect(within(section).getByText("Result handle")).toBeTruthy();
    expect(
      within(section).getByText(
        `Within the 10 minutes demo freshness window. Freshness is display only and is not enforced on-chain.`,
      ),
    ).toBeTruthy();
    expect(within(section).getAllByTitle(PROOF_HANDLE).length).toBeGreaterThan(
      0,
    );
    expect(within(section).getAllByTitle(EXCHANGE).length).toBeGreaterThan(0);

    const clipboard = navigator.clipboard.writeText as ReturnType<typeof vi.fn>;
    fireEvent.click(
      within(section).getByRole("button", {
        name: `Copy handle ${truncateHex(PROOF_HANDLE)}`,
      }),
    );
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(PROOF_HANDLE));
    fireEvent.click(
      within(section).getAllByRole("button", {
        name: `Copy transaction hash ${truncateHex(PROOF_TX)}`,
      })[0]!,
    );
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(PROOF_TX));

    const sectionText = section.textContent ?? "";
    expect(sectionText).not.toContain("Encrypted balance");
    expect(sectionText).not.toContain("1,234.56");
  });

  it("shows a red tainted proof lamp with icon, text, and accessible announcement", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.proofs = [cleanProof()];
    state.decryptData = { [PROOF_HANDLE]: false };

    renderExchange({ configuredAddress: EXCHANGE });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    fireEvent.click(
      (
        await within(section).findAllByRole("button", {
          name: "Check proof",
        })
      )[0]!,
    );

    expect(await within(section).findByText("Tainted: rejected")).toBeTruthy();
    const title = within(section).getByText("Tainted: rejected");
    expect(title.className).toContain("text-status-dirty");
    const lamp = title.closest("section");
    expect(lamp?.getAttribute("aria-live")).toBe("polite");
    expect(lamp?.querySelector("svg")).toBeTruthy();
    expect(
      within(section).getByText(
        "The wallet's taint was above the dust threshold when this proof was created. Do not rely on this proof.",
      ),
    ).toBeTruthy();
    expect(within(section).getAllByText("Decrypted").length).toBeGreaterThan(0);
  });

  it("handles proof decryption failure with retry without losing the proof context", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.proofs = [cleanProof()];
    state.decryptData = undefined;
    state.decryptIsError = true;

    renderExchange({ configuredAddress: EXCHANGE });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    fireEvent.click(
      (
        await within(section).findAllByRole("button", {
          name: "Check proof",
        })
      )[0]!,
    );

    expect(
      await within(section).findByText("Could not decrypt proof"),
    ).toBeTruthy();
    expect(
      within(section).getByText(
        "Could not decrypt this proof. Only the proof verifier can read the result. Check that this wallet is the verifier, then try again.",
      ),
    ).toBeTruthy();
    expect(within(section).getByText("Selected proof")).toBeTruthy();
    expect(within(section).getAllByText("Unread").length).toBeGreaterThan(0);

    state.decryptIsError = false;
    state.decryptData = { [PROOF_HANDLE]: true };
    state.decryptRefetch.mockImplementation(async () => ({
      data: state.decryptData,
    }));
    fireEvent.click(within(section).getByRole("button", { name: "Try again" }));

    expect(
      await within(section).findByText("Clean: within dust limit"),
    ).toBeTruthy();
    expect(state.decryptRefetch).toHaveBeenCalled();
  });

  it("suggests a new proof when a proof is older than the configurable demo freshness window", async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE });
    state.proofs = [
      cleanProof({ timestamp: nowSeconds - 300, blockNumber: 1_600n }),
    ];
    state.decryptData = { [PROOF_HANDLE]: true };

    renderExchange({
      configuredAddress: EXCHANGE,
      proofFreshnessSeconds: 120,
    });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    expect(
      await within(section).findByText(cleanProofFreshnessGuidance(120)),
    ).toBeTruthy();
    fireEvent.click(
      (
        await within(section).findAllByRole("button", {
          name: "Check proof",
        })
      )[0]!,
    );
    expect(
      await within(section).findByText("Request a new proof"),
    ).toBeTruthy();
    expect(
      within(section).getByText(/beyond the 2 minutes demo freshness window/),
    ).toBeTruthy();
    expect(
      within(section).getByText(
        /freshness window\. Ask the owner for a new proof/,
      ),
    ).toBeTruthy();
  });

  it("handles clean proof loading, empty, error, retry, and refresh states", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE });

    const proofsDeferred = deferred<ExchangeCleanProof[]>();
    state.proofsDeferred = proofsDeferred.promise;
    const loadingView = renderExchange({ configuredAddress: EXCHANGE });
    const loadingSection = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    expect(
      await within(loadingSection).findByText("Reading clean proofs"),
    ).toBeTruthy();
    proofsDeferred.resolve([]);
    expect(
      (await within(loadingSection).findAllByText("No clean proofs yet"))
        .length,
    ).toBeGreaterThan(0);
    expect(
      within(loadingSection).getAllByText(
        "Clean proofs shared with this exchange verifier address appear here without an amount.",
      ).length,
    ).toBeGreaterThan(0);
    loadingView.unmount();

    state.proofsDeferred = null;
    state.proofsError = new Error("rpc unavailable");
    const errorView = renderExchange({ configuredAddress: EXCHANGE });
    const errorSection = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    expect(
      await within(errorSection).findByText("Could not read clean proofs"),
    ).toBeTruthy();

    state.proofsError = null;
    state.proofs = [cleanProof()];
    fireEvent.click(
      within(errorSection).getByRole("button", { name: "Try again" }),
    );
    expect(
      await within(errorSection).findAllByRole("button", {
        name: "Check proof",
      }),
    ).toBeTruthy();

    const readsBefore = state.proofsReads;
    state.proofs = [cleanProof({ owner: UNKNOWN, blockNumber: 1_800n })];
    fireEvent.click(
      within(errorSection).getByRole("button", { name: "Refresh proofs" }),
    );
    await waitFor(() => expect(state.proofsReads).toBeGreaterThan(readsBefore));
    errorView.unmount();
  });

  it("resets proof results when the connected account changes", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.proofs = [cleanProof()];
    state.decryptData = { [PROOF_HANDLE]: true };

    const view = renderExchange({ configuredAddress: EXCHANGE });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    fireEvent.click(
      (
        await within(section).findAllByRole("button", {
          name: "Check proof",
        })
      )[0]!,
    );
    expect(
      await within(section).findByText("Clean: within dust limit"),
    ).toBeTruthy();

    const readsBefore = state.proofsReads;
    connect(OTHER);
    view.rerender();

    await waitFor(() => expect(state.proofsReads).toBeGreaterThan(readsBefore));
    const resetSection = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    await within(resetSection).findByText(
      "Connected wallet is not the proof verifier",
    );
    expect(
      within(resetSection).queryByText("Clean: within dust limit"),
    ).toBeNull();
    expect(within(resetSection).queryByText("Decrypted")).toBeNull();
    expect(within(resetSection).getAllByText("Unread").length).toBeGreaterThan(
      0,
    );
  });

  it("resets proof results when the chain changes", async () => {
    connect(EXCHANGE, 97);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM }, 97);
    state.proofs = [cleanProof()];
    state.decryptData = { [PROOF_HANDLE]: true };

    const view = renderExchange({ configuredAddress: EXCHANGE });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    fireEvent.click(
      (
        await within(section).findAllByRole("button", {
          name: "Check proof",
        })
      )[0]!,
    );
    expect(
      await within(section).findByText("Clean: within dust limit"),
    ).toBeTruthy();

    const readsBefore = state.proofsReads;
    connect(EXCHANGE, 31337);
    view.rerender();

    await waitFor(() => expect(state.proofsReads).toBeGreaterThan(readsBefore));
    const resetSection = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    await within(resetSection).findAllByRole("button", {
      name: "Check proof",
    });
    expect(
      within(resetSection).queryByText("Clean: within dust limit"),
    ).toBeNull();
    expect(within(resetSection).queryByText("Decrypted")).toBeNull();
    expect(within(resetSection).getAllByText("Unread").length).toBeGreaterThan(
      0,
    );
  });

  it("resets proof results when the token contract address changes", async () => {
    connect(EXCHANGE);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.proofs = [cleanProof()];
    state.decryptData = { [PROOF_HANDLE]: true };

    const view = renderExchange({ configuredAddress: EXCHANGE });
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    fireEvent.click(
      (
        await within(section).findAllByRole("button", {
          name: "Check proof",
        })
      )[0]!,
    );
    expect(
      await within(section).findByText("Clean: within dust limit"),
    ).toBeTruthy();

    const readsBefore = state.proofsReads;
    state.tokenAddress = "0x5555555555555555555555555555555555555555";
    view.rerender();

    await waitFor(() => expect(state.proofsReads).toBeGreaterThan(readsBefore));
    expect(state.proofCalls.at(-1)?.tokenAddress).toBe(state.tokenAddress);
    const resetSection = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    await within(resetSection).findAllByRole("button", {
      name: "Check proof",
    });
    expect(
      within(resetSection).queryByText("Clean: within dust limit"),
    ).toBeNull();
    expect(within(resetSection).queryByText("Decrypted")).toBeNull();
    expect(within(resetSection).getAllByText("Unread").length).toBeGreaterThan(
      0,
    );
  });

  it("resets proof results when the viewed exchange address changes", async () => {
    connect(VICTIM);
    storeAssignments({ exchange: EXCHANGE, victim: VICTIM });
    state.proofs = [cleanProof()];
    state.decryptData = { [PROOF_HANDLE]: true };

    renderExchange({ configuredAddress: EXCHANGE });
    const input = await screen.findByLabelText("Exchange deposit address");
    fireEvent.change(input, { target: { value: VICTIM } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));
    await waitFor(() =>
      expect(state.proofCalls.at(-1)?.verifierAddress).toBe(VICTIM),
    );
    const section = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    fireEvent.click(
      (
        await within(section).findAllByRole("button", {
          name: "Check proof",
        })
      )[0]!,
    );
    expect(
      await within(section).findByText("Clean: within dust limit"),
    ).toBeTruthy();

    fireEvent.change(input, { target: { value: OTHER } });
    fireEvent.click(screen.getByRole("button", { name: "View deposits" }));
    await waitFor(() =>
      expect(state.proofCalls.at(-1)?.verifierAddress).toBe(OTHER),
    );
    const resetSection = await screen.findByRole("region", {
      name: "Clean proof inbox",
    });
    await within(resetSection).findAllByRole("button", {
      name: "Check proof",
    });
    expect(
      within(resetSection).queryByText("Clean: within dust limit"),
    ).toBeNull();
    expect(within(resetSection).queryByText("Decrypted")).toBeNull();
    expect(within(resetSection).getAllByText("Unread").length).toBeGreaterThan(
      0,
    );
  });
});

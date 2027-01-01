import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getAddress } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { truncateHex } from "@/lib/format";
import {
  EXPLORER_HANDLE_EXPLANATION,
  HIDDEN_UNWRAP_AMOUNT_LABEL,
  PUBLIC_FINALIZATION_LABEL,
  type ExplorerCase,
  type ExplorerOverview,
  type ExplorerTransfer,
  type ExplorerUnwrap,
} from "./explorer-data";
import { ExplorerView, type ExplorerViewProps } from "./explorer-view";

const ADDRESSES = vi.hoisted(() => ({
  token: "0x3333333333333333333333333333333333333333",
  underlying: "0x9999999999999999999999999999999999999999",
  council: "0x6666666666666666666666666666666666666666",
  quarantine: "0x7777777777777777777777777777777777777777",
}));

const TOKEN = getAddress(ADDRESSES.token);
const UNDERLYING = getAddress(ADDRESSES.underlying);
const COUNCIL = getAddress(ADDRESSES.council);
const QUARANTINE = getAddress(ADDRESSES.quarantine);
const ALICE = getAddress("0x1111111111111111111111111111111111111111");
const BOB = getAddress("0x2222222222222222222222222222222222222222");
const CAROL = getAddress("0x4444444444444444444444444444444444444444");
const AMOUNT_HANDLE = `0x${"a1".repeat(32)}` as const;
const DIRTY_HANDLE = `0x${"b2".repeat(32)}` as const;
const ENCRYPTED_HANDLE = `0x${"e1".repeat(32)}` as const;
const TX_HASH = `0x${"aa".repeat(32)}` as const;
const REQUEST_A = `0x${"11".repeat(32)}` as const;
const REQUEST_B = `0x${"22".repeat(32)}` as const;
const REQUEST_C = `0x${"33".repeat(32)}` as const;

const dataMocks = vi.hoisted(() => ({
  readExplorerOverview: vi.fn(),
  readExplorerTransfers: vi.fn(),
  readExplorerTransferById: vi.fn(),
  readExplorerCases: vi.fn(),
  readExplorerUnwraps: vi.fn(),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    contractAddresses: {
      usdcMock: ADDRESSES.underlying,
      nodaToken: ADDRESSES.token,
      council: ADDRESSES.council,
      quarantine: ADDRESSES.quarantine,
    },
    deploymentStartBlock: 1_000n,
  };
});

vi.mock("./explorer-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./explorer-data")>();
  return {
    ...actual,
    ...dataMocks,
  };
});

const OVERVIEW: ExplorerOverview = {
  tokenAddress: TOKEN,
  underlyingAddress: UNDERLYING,
  tokenName: "Noda USDC",
  tokenSymbol: "nUSDC",
  tokenDecimals: 6,
  underlyingName: "USD Coin",
  underlyingSymbol: "USDC",
  underlyingDecimals: 6,
  rate: 1n,
  transferCount: 1_234n,
  caseCount: 12n,
  activeCaseCount: 3,
  unwrapDelay: 3_600n,
};

function makeTransfer(
  transferId: bigint,
  overrides: Partial<ExplorerTransfer> = {},
): ExplorerTransfer {
  return {
    transferId,
    from: ALICE,
    to: BOB,
    prevOut: 5n,
    amountHandle: AMOUNT_HANDLE,
    dirtyHandle: DIRTY_HANDLE,
    blockNumber: 12_000n,
    logIndex: 0,
    transactionHash: TX_HASH,
    timestamp: 1_700_000_000,
    ...overrides,
  };
}

const TRANSFER_7 = makeTransfer(7n);

const CASE_ACTIVE: ExplorerCase = {
  caseId: 1n,
  originTx: 5n,
  openedAtTx: 9n,
  active: true,
  traced: true,
  cleared: false,
  tracedTxIds: [5n, 6n],
  applied: [
    {
      account: ALICE,
      viaTx: 5n,
      blockNumber: 11_000n,
      logIndex: 0,
      transactionHash: TX_HASH,
    },
  ],
};

const CASE_CLEARED: ExplorerCase = {
  caseId: 2n,
  originTx: 8n,
  openedAtTx: 10n,
  active: false,
  traced: false,
  cleared: true,
  tracedTxIds: [],
  applied: [],
};

const UNWRAP_PENDING: ExplorerUnwrap = {
  requestId: REQUEST_A,
  receiver: ALICE,
  requestedAt: 1_700_000_000,
  requestedBlockNumber: 11_000n,
  requestedTxHash: TX_HASH,
  finalizedAt: null,
  finalizedBlockNumber: null,
  finalizedTxHash: null,
  finalizedAmount: null,
  held: false,
  status: "PENDING",
};

const UNWRAP_HELD: ExplorerUnwrap = {
  ...UNWRAP_PENDING,
  requestId: REQUEST_B,
  receiver: BOB,
  held: true,
  status: "HELD",
};

const UNWRAP_FINALIZED: ExplorerUnwrap = {
  requestId: REQUEST_C,
  receiver: CAROL,
  requestedAt: 1_700_000_000,
  requestedBlockNumber: 11_000n,
  requestedTxHash: TX_HASH,
  finalizedAt: 1_700_000_600,
  finalizedBlockNumber: 12_000n,
  finalizedTxHash: TX_HASH,
  finalizedAmount: 2_500_000n,
  held: false,
  status: "FINALIZED",
};

function renderExplorer(props: ExplorerViewProps = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ExplorerView {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  dataMocks.readExplorerOverview.mockResolvedValue(OVERVIEW);
  dataMocks.readExplorerTransfers.mockResolvedValue([TRANSFER_7]);
  dataMocks.readExplorerTransferById.mockResolvedValue(null);
  dataMocks.readExplorerCases.mockResolvedValue([CASE_ACTIVE, CASE_CLEARED]);
  dataMocks.readExplorerUnwraps.mockResolvedValue([
    UNWRAP_PENDING,
    UNWRAP_HELD,
    UNWRAP_FINALIZED,
  ]);
});

afterEach(() => {
  cleanup();
});

describe("ExplorerView public ledger", () => {
  it("renders public stats and handle-only transfer metadata without wallet hooks", async () => {
    renderExplorer();

    expect(await screen.findByText("1,234")).toBeTruthy();
    const stats = screen.getByRole("region", { name: "Public chain stats" });
    expect(within(stats).getByText("Total transfers logged")).toBeTruthy();
    expect(within(stats).getByText("Active cases")).toBeTruthy();
    expect(within(stats).getByText("Total cases")).toBeTruthy();
    expect(within(stats).getByText("Current unwrap delay")).toBeTruthy();
    expect(within(stats).getByText("1 hour")).toBeTruthy();
    expect(within(stats).getByText("Token address")).toBeTruthy();
    expect(within(stats).getByText("Underlying address")).toBeTruthy();
    expect(
      within(stats).getByText("BNB Smart Chain Testnet, chain 97"),
    ).toBeTruthy();
    expect(within(stats).getByText(truncateHex(TOKEN))).toBeTruthy();
    expect(within(stats).getByText(truncateHex(UNDERLYING))).toBeTruthy();

    const transferLinks = await screen.findAllByRole("link", {
      name: "View transfer #7 in the public ledger",
    });
    expect(transferLinks[0]!.getAttribute("href")).toBe("/explorer?transfer=7");
    expect(
      screen.getAllByText(truncateHex(AMOUNT_HANDLE)).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(truncateHex(DIRTY_HANDLE)).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/Encrypted handle: value not public/).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/\b(tainted|clean)\b/i)).toBeNull();
    expect(screen.queryByText(/connect wallet/i)).toBeNull();

    const copyHandles = screen.getAllByRole("button", {
      name: `Copy handle ${truncateHex(AMOUNT_HANDLE)}`,
    });
    expect(copyHandles.length).toBeGreaterThan(0);

    const whatIsThis = screen.getAllByRole("button", {
      name: "What is this?",
    });
    expect(whatIsThis.length).toBeGreaterThan(0);
    fireEvent.click(whatIsThis[0]!);
    expect(screen.getByText(EXPLORER_HANDLE_EXPLANATION)).toBeTruthy();

    expect(dataMocks.readExplorerOverview).toHaveBeenCalledWith({
      tokenAddress: TOKEN,
    });
    expect(dataMocks.readExplorerTransfers).toHaveBeenCalledWith({
      tokenAddress: TOKEN,
      fromBlock: 1_000n,
    });
    expect(dataMocks.readExplorerCases).not.toHaveBeenCalled();
    expect(dataMocks.readExplorerUnwraps).not.toHaveBeenCalled();
  });

  it("opens a selected transfer detail from the transfer query link", async () => {
    renderExplorer({ initialTransferId: "7" });

    const detail = await screen.findByRole("region", {
      name: "Transfer #7 details",
    });
    expect(
      within(detail).getByRole("heading", { name: "Transfer #7" }),
    ).toBeTruthy();
    expect(within(detail).getByText(truncateHex(ALICE))).toBeTruthy();
    expect(within(detail).getByText(truncateHex(BOB))).toBeTruthy();
    expect(within(detail).getByText("#5")).toBeTruthy();
    expect(within(detail).getByText("#12,000")).toBeTruthy();
    expect(
      within(detail)
        .getByRole("link", {
          name: "Open transaction on BscScan (opens in a new tab)",
        })
        .getAttribute("href"),
    ).toBe(`https://testnet.bscscan.com/tx/${TX_HASH}`);
    expect(
      within(detail).getByRole("button", {
        name: `Copy handle ${truncateHex(AMOUNT_HANDLE)}`,
      }),
    ).toBeTruthy();
    expect(
      within(detail).getByRole("button", {
        name: `Copy handle ${truncateHex(DIRTY_HANDLE)}`,
      }),
    ).toBeTruthy();
    expect(dataMocks.readExplorerTransferById).not.toHaveBeenCalled();
  });

  it("loads a deep-linked transfer outside the recent list by id", async () => {
    dataMocks.readExplorerTransferById.mockResolvedValue(makeTransfer(42n));

    renderExplorer({ initialTransferId: "42" });

    const detail = await screen.findByRole("region", {
      name: "Transfer #42 details",
    });
    expect(
      within(detail).getByRole("heading", { name: "Transfer #42" }),
    ).toBeTruthy();
    expect(dataMocks.readExplorerTransferById).toHaveBeenCalledWith({
      tokenAddress: TOKEN,
      transferId: 42n,
      fromBlock: 1_000n,
    });
  });

  it("reports a transfer id that is not in the log scan", async () => {
    renderExplorer({ initialTransferId: "42" });

    expect(
      await screen.findByText(
        "Transfer #42 was not found in the public transfer log scan.",
      ),
    ).toBeTruthy();
  });

  it("shows a validation error for an invalid transfer query", async () => {
    renderExplorer({
      initialTransferError: "Transfer id must be a positive whole number.",
    });

    expect(
      await screen.findByText("Transfer link could not be read"),
    ).toBeTruthy();
    expect(
      screen.getByText("Transfer id must be a positive whole number."),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "View all transfers" })
        .getAttribute("href"),
    ).toBe("/explorer?tab=transfers");
    expect(dataMocks.readExplorerTransferById).not.toHaveBeenCalled();
  });

  it("shows public case summaries without amounts when Cases is selected", async () => {
    renderExplorer();
    fireEvent.click(screen.getByRole("tab", { name: "Cases" }));

    expect(await screen.findByText("2 cases in the scan.")).toBeTruthy();
    expect(screen.getAllByText("#1").length).toBeGreaterThan(0);
    expect(screen.getAllByText("#2").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Active").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Cleared").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Traced").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Not traced").length).toBeGreaterThan(0);

    const originLinks = screen.getAllByRole("link", {
      name: "View transfer #5 in the public ledger",
    });
    expect(originLinks.length).toBeGreaterThan(0);
    expect(originLinks[0]!.getAttribute("href")).toBe("/explorer?transfer=5");
    expect(
      screen
        .getAllByRole("link", {
          name: "View transfer #6 in the public ledger",
        })[0]!
        .getAttribute("href"),
    ).toBe("/explorer?transfer=6");
    expect(screen.getAllByText(truncateHex(ALICE)).length).toBeGreaterThan(0);
    expect(dataMocks.readExplorerCases).toHaveBeenCalledWith({
      tokenAddress: TOKEN,
      fromBlock: 1_000n,
    });
    expect(screen.queryByText(/\b(tainted|clean)\b/i)).toBeNull();
  });

  it("shows unwrap lifecycle statuses and only finalized public amounts", async () => {
    renderExplorer();
    fireEvent.click(screen.getByRole("tab", { name: "Unwraps" }));

    expect(
      await screen.findByText("3 unwrap requests in the scan."),
    ).toBeTruthy();
    expect(screen.getAllByText("Pending").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Held by council").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Finalized").length).toBeGreaterThan(0);
    expect(screen.getAllByText(HIDDEN_UNWRAP_AMOUNT_LABEL)).toHaveLength(4);
    expect(screen.getAllByText("2.5 nUSDC").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Underlying payout: 2.5 USDC").length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(PUBLIC_FINALIZATION_LABEL).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(truncateHex(REQUEST_A, 10, 6)).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(truncateHex(REQUEST_B, 10, 6)).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(truncateHex(REQUEST_C, 10, 6)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryAllByText(truncateHex(ENCRYPTED_HANDLE))).toHaveLength(
      0,
    );
    expect(dataMocks.readExplorerUnwraps).toHaveBeenCalledWith({
      tokenAddress: TOKEN,
      fromBlock: 1_000n,
    });
  });

  it("shows token metadata, rate, and BscScan contract links on Tokens", async () => {
    renderExplorer();
    fireEvent.click(screen.getByRole("tab", { name: "Tokens" }));

    expect(await screen.findByText("1 nUSDC = 1 USDC")).toBeTruthy();
    expect(screen.getAllByText("Noda USDC").length).toBeGreaterThan(0);
    expect(screen.getAllByText("USD Coin").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Wrap rate" })).toBeTruthy();

    const rateRegion = screen.getByRole("region", { name: "Wrap rate" });
    expect(within(rateRegion).getByText("1")).toBeTruthy();

    const tokenScanLink = screen.getAllByRole("link", {
      name: "View NodaToken on BscScan (opens in a new tab)",
    })[0]!;
    expect(tokenScanLink.getAttribute("href")).toBe(
      `https://testnet.bscscan.com/address/${TOKEN}`,
    );
    expect(tokenScanLink.getAttribute("target")).toBe("_blank");
    expect(tokenScanLink.getAttribute("rel")).toBe("noreferrer");

    expect(
      screen
        .getAllByRole("link", {
          name: "View USDCMock on BscScan (opens in a new tab)",
        })[0]!
        .getAttribute("href"),
    ).toBe(`https://testnet.bscscan.com/address/${UNDERLYING}`);
    expect(
      screen
        .getAllByRole("link", {
          name: "View Council on BscScan (opens in a new tab)",
        })[0]!
        .getAttribute("href"),
    ).toBe(`https://testnet.bscscan.com/address/${COUNCIL}`);
    expect(
      screen
        .getAllByRole("link", {
          name: "View Quarantine on BscScan (opens in a new tab)",
        })[0]!
        .getAttribute("href"),
    ).toBe(`https://testnet.bscscan.com/address/${QUARANTINE}`);
  });

  it("pages through transfers with previous and next controls", async () => {
    dataMocks.readExplorerTransfers.mockResolvedValue(
      Array.from({ length: 30 }, (_, index) =>
        makeTransfer(BigInt(30 - index)),
      ),
    );

    renderExplorer();

    expect(
      (
        await screen.findAllByRole("link", {
          name: "View transfer #30 in the public ledger",
        })
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
    expect(
      screen.queryAllByRole("link", {
        name: "View transfer #5 in the public ledger",
      }),
    ).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    expect(
      (
        await screen.findAllByRole("link", {
          name: "View transfer #5 in the public ledger",
        })
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    expect(
      screen.queryAllByRole("link", {
        name: "View transfer #30 in the public ledger",
      }),
    ).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(
      (
        await screen.findAllByRole("link", {
          name: "View transfer #30 in the public ledger",
        })
      ).length,
    ).toBeGreaterThan(0);
  });

  it("shows loading states while public reads are pending", () => {
    dataMocks.readExplorerOverview.mockReturnValue(new Promise(() => {}));
    dataMocks.readExplorerTransfers.mockReturnValue(new Promise(() => {}));

    renderExplorer();

    expect(screen.getByText("Reading public stats")).toBeTruthy();
    expect(screen.getByText("Reading public transfers")).toBeTruthy();
  });

  it("shows empty states for each public ledger section", async () => {
    dataMocks.readExplorerTransfers.mockResolvedValue([]);
    dataMocks.readExplorerCases.mockResolvedValue([]);
    dataMocks.readExplorerUnwraps.mockResolvedValue([]);

    renderExplorer();
    expect(
      (await screen.findAllByText("No transfers logged yet")).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("tab", { name: "Cases" }));
    expect(
      (await screen.findAllByText("No cases opened yet")).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("tab", { name: "Unwraps" }));
    expect(
      (await screen.findAllByText("No unwrap requests yet")).length,
    ).toBeGreaterThan(0);
  });

  it("shows errors with retry and refreshes the active ledger", async () => {
    dataMocks.readExplorerOverview
      .mockRejectedValueOnce(new Error("rpc down"))
      .mockResolvedValueOnce(OVERVIEW);
    dataMocks.readExplorerTransfers
      .mockRejectedValueOnce(new Error("rpc down"))
      .mockResolvedValueOnce([TRANSFER_7]);

    renderExplorer();

    expect(await screen.findByText("Could not read public stats")).toBeTruthy();
    expect(screen.getByText("Could not read public transfers")).toBeTruthy();

    const statsAlert = screen
      .getByText("Could not read public stats")
      .closest('[role="alert"]') as HTMLElement;
    fireEvent.click(
      within(statsAlert).getByRole("button", { name: "Try again" }),
    );
    expect(await screen.findByText("1,234")).toBeTruthy();
    expect(dataMocks.readExplorerOverview).toHaveBeenCalledTimes(2);

    const transfersAlert = screen
      .getByText("Could not read public transfers")
      .closest('[role="alert"]') as HTMLElement;
    fireEvent.click(
      within(transfersAlert).getByRole("button", { name: "Try again" }),
    );
    expect(
      (
        await screen.findAllByRole("link", {
          name: "View transfer #7 in the public ledger",
        })
      ).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Refresh ledger" }));
    await waitFor(() => {
      expect(dataMocks.readExplorerOverview).toHaveBeenCalledTimes(3);
      expect(dataMocks.readExplorerTransfers).toHaveBeenCalledTimes(3);
    });
  });
});

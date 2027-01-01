import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { getAddress, zeroAddress } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonaProvider } from "@/features/demo/persona-context";
import { personaStorageKey } from "@/features/demo/personas";
import { TraceMap } from "./trace-map";
import type { TraceCase, TraceGraphSource } from "./trace-data";

const TOKEN = "0x3333333333333333333333333333333333333333";
const QUARANTINE = "0x7777777777777777777777777777777777777777";
const VICTIM = getAddress("0x1111111111111111111111111111111111111111");
const THIEF = getAddress("0x2222222222222222222222222222222222222222");
const INTERMEDIARY = getAddress("0x3333333333333333333333333333333333333333");
const EXCHANGE = getAddress("0x4444444444444444444444444444444444444444");
const OTHER = getAddress("0x5555555555555555555555555555555555555555");
const UNRELATED = getAddress("0x6666666666666666666666666666666666666666");
const AMOUNT_HANDLE = `0x${"a1".repeat(32)}`;
const DIRTY_HANDLE = `0x${"b2".repeat(32)}`;
const TX_HASH = `0x${"aa".repeat(32)}` as const;

const state = vi.hoisted(() => ({
  account: {
    address: undefined as string | undefined,
    isConnected: false,
    chainId: 97 as number | undefined,
  },
  simulateContract: vi.fn(),
  writeContract: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
  cases: [] as TraceCase[],
  casesError: null as Error | null,
  casesDeferred: null as Promise<TraceCase[]> | null,
  casesReads: 0,
  graphError: null as Error | null,
  graphDeferred: null as Promise<TraceGraphSource | null> | null,
  graphReads: 0,
  caseGraphs: {} as Record<string, TraceGraphSource | null>,
  requestedCases: [] as string[],
}));

vi.mock("wagmi", () => ({
  useAccount: () => state.account,
  useConfig: () => ({}),
}));

vi.mock("wagmi/actions", () => ({
  simulateContract: (...args: unknown[]) => state.simulateContract(...args),
  writeContract: (...args: unknown[]) => state.writeContract(...args),
  waitForTransactionReceipt: (...args: unknown[]) =>
    state.waitForTransactionReceipt(...args),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    get contractAddresses() {
      return {
        usdcMock: zeroAddress,
        nodaToken: TOKEN,
        council: zeroAddress,
        quarantine: QUARANTINE,
      };
    },
    deploymentStartBlock: 1_000n,
  };
});

vi.mock("./trace-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./trace-data")>();
  return {
    ...actual,
    readTraceCases: vi.fn(async () => {
      state.casesReads += 1;
      if (state.casesDeferred) return state.casesDeferred;
      if (state.casesError) throw state.casesError;
      return state.cases;
    }),
    readTraceCaseGraph: vi.fn(async ({ caseId }: { caseId: bigint }) => {
      state.graphReads += 1;
      const key = caseId.toString();
      state.requestedCases.push(key);
      if (state.graphDeferred) return state.graphDeferred;
      if (state.graphError) throw state.graphError;
      return state.caseGraphs[key] ?? null;
    }),
  };
});

function traceCase(overrides: Partial<TraceCase> = {}): TraceCase {
  return {
    caseId: 1n,
    originTx: 1n,
    openedAtTx: 5n,
    active: true,
    traced: true,
    cleared: false,
    ...overrides,
  };
}

function transfer(transferId: bigint, from = VICTIM, to = THIEF, prevOut = 0n) {
  return {
    transferId,
    from,
    to,
    prevOut,
    blockNumber: 1_000n + transferId,
    transactionHash: TX_HASH,
  };
}

function sourceOne(): TraceGraphSource {
  return {
    caseInfo: {
      caseId: 1n,
      originTx: 1n,
      openedAtTx: 5n,
      active: true,
      traced: true,
      cleared: false,
      tracedTxIds: [2n, 3n],
      originRecipient: THIEF,
      quarantineAddress: QUARANTINE,
    },
    transfers: [
      transfer(1n, VICTIM, THIEF),
      transfer(2n, THIEF, INTERMEDIARY),
      transfer(3n, INTERMEDIARY, EXCHANGE),
      transfer(4n, INTERMEDIARY, OTHER, 3n),
    ],
    cursors: {
      [THIEF.toLowerCase()]: 1n,
      [INTERMEDIARY.toLowerCase()]: 2n,
      [EXCHANGE.toLowerCase()]: 3n,
    },
  };
}

function keeperSource(
  overrides: Partial<TraceGraphSource["caseInfo"]> = {},
  cursor = 1n,
): TraceGraphSource {
  return {
    caseInfo: {
      caseId: 1n,
      originTx: 1n,
      openedAtTx: 5n,
      active: true,
      traced: false,
      cleared: false,
      tracedTxIds: [],
      originRecipient: THIEF,
      quarantineAddress: QUARANTINE,
      ...overrides,
    },
    transfers: [
      transfer(1n, VICTIM, THIEF),
      transfer(2n, THIEF, INTERMEDIARY),
      transfer(3n, THIEF, EXCHANGE),
      transfer(4n, UNRELATED, VICTIM),
      transfer(5n, THIEF, OTHER),
    ],
    cursors: {
      [THIEF.toLowerCase()]: cursor,
    },
  };
}

function sourceTwo(): TraceGraphSource {
  return {
    caseInfo: {
      caseId: 2n,
      originTx: 6n,
      openedAtTx: 20n,
      active: true,
      traced: true,
      cleared: false,
      tracedTxIds: [7n],
      originRecipient: THIEF,
      quarantineAddress: QUARANTINE,
    },
    transfers: [transfer(6n, VICTIM, THIEF), transfer(7n, THIEF, INTERMEDIARY)],
    cursors: {
      [THIEF.toLowerCase()]: 6n,
      [INTERMEDIARY.toLowerCase()]: 7n,
    },
  };
}

function renderTrace(initialCaseId?: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PersonaProvider>
        <TraceMap initialCaseId={initialCaseId} />
      </PersonaProvider>
    </QueryClientProvider>,
  );
}

const BANNER_ONE =
  "Case #1 on transfer #1 - active, 2 traced transfers, opened at transfer #5";
const BANNER_TWO =
  "Case #2 on transfer #6 - active, 1 traced transfer, opened at transfer #20";

beforeEach(() => {
  state.account = { address: undefined, isConnected: false, chainId: 97 };
  state.simulateContract.mockReset();
  state.writeContract.mockReset();
  state.waitForTransactionReceipt.mockReset();
  state.simulateContract.mockResolvedValue({ request: {} });
  state.writeContract.mockResolvedValue(TX_HASH);
  state.waitForTransactionReceipt.mockResolvedValue({
    status: "success",
    logs: [],
  });
  state.cases = [traceCase()];
  state.casesError = null;
  state.casesDeferred = null;
  state.casesReads = 0;
  state.graphError = null;
  state.graphDeferred = null;
  state.graphReads = 0;
  state.caseGraphs = { "1": sourceOne(), "2": sourceTwo() };
  state.requestedCases = [];
  window.history.replaceState(null, "", "/trace");
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("TraceMap", () => {
  it("renders public nodes, edges, banner, legend, and panels without private values", async () => {
    window.localStorage.setItem(
      personaStorageKey(97),
      JSON.stringify({ thief: THIEF }),
    );
    renderTrace();

    expect(await screen.findByText(BANNER_ONE)).toBeTruthy();
    expect(
      screen.getByText(
        "Amounts are encrypted and never shown here. This map only shows public transfer links and which links have been processed by a keeper.",
      ),
    ).toBeTruthy();
    expect(screen.getAllByText("Traced out: tx #2").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Traced out: tx #3").length).toBeGreaterThan(0);
    expect(screen.getAllByText("On trace (case #1)").length).toBeGreaterThan(0);

    const originButton = screen.getByRole("button", { name: /^Thief,/ });
    fireEvent.click(originButton);

    const panel = screen.getByRole("complementary", {
      name: "Trace details",
    });
    expect(within(panel).getByText("Public node metadata")).toBeTruthy();
    expect(within(panel).getAllByText("Thief").length).toBeGreaterThan(0);
    expect(within(panel).getByText("On trace (case #1)")).toBeTruthy();
    expect(within(panel).getByText("Transfer #2")).toBeTruthy();
    expect(panel.textContent).not.toMatch(
      /balance|amount|dirty|clean|tainted/i,
    );
    expect(panel.textContent).not.toContain(AMOUNT_HANDLE);
    expect(panel.textContent).not.toContain(DIRTY_HANDLE);

    const edgeButton = screen.getByRole("button", {
      name: /Transfer #2 from/,
    });
    fireEvent.click(edgeButton);

    const edgePanel = screen.getByRole("complementary", {
      name: "Trace details",
    });
    expect(
      within(edgePanel).getByText("Public transfer metadata"),
    ).toBeTruthy();
    expect(
      within(edgePanel).getAllByText("Transfer #2").length,
    ).toBeGreaterThan(0);
    expect(within(edgePanel).getByText("Prev out")).toBeTruthy();
    expect(within(edgePanel).getByText("None")).toBeTruthy();
    expect(within(edgePanel).getByText("Block")).toBeTruthy();
    expect(within(edgePanel).getByText("#1002")).toBeTruthy();
    expect(edgePanel.textContent).not.toMatch(
      /balance|amount|dirty|clean|tainted/i,
    );
    expect(edgePanel.textContent).not.toContain(AMOUNT_HANDLE);
    expect(edgePanel.textContent).not.toContain(DIRTY_HANDLE);
  });

  it("lists the same edges in the accessible List view and opens edge metadata", async () => {
    renderTrace();
    await screen.findByText(BANNER_ONE);

    fireEvent.click(screen.getByRole("tab", { name: "List view" }));

    const table = screen.getByRole("table");
    expect(within(table).getByText("Trace transfers")).toBeTruthy();
    expect(within(table).getByText("Origin transfer")).toBeTruthy();
    expect(within(table).getByText("Traced out: tx #2")).toBeTruthy();
    expect(within(table).getByText("Traced out: tx #3")).toBeTruthy();
    expect(within(table).getByText("Untraced")).toBeTruthy();
    expect(within(table).getAllByRole("row")).toHaveLength(5);

    fireEvent.click(
      within(table).getByRole("button", { name: "Inspect transfer #3" }),
    );
    const panel = screen.getByRole("complementary", {
      name: "Trace details",
    });
    expect(within(panel).getByText("Public transfer metadata")).toBeTruthy();
    expect(within(panel).getByText("Traced out: tx #3")).toBeTruthy();
  });

  it("supports keyboard node and edge selection, Escape to close, and arrow tab navigation", async () => {
    renderTrace();
    await screen.findByText(BANNER_ONE);

    const origin = screen.getByRole("button", { name: /^Origin wallet,/ });
    origin.focus();
    fireEvent.keyDown(origin, { key: "Enter" });

    let panel = screen.getByRole("complementary", { name: "Trace details" });
    expect(within(panel).getByText("Public node metadata")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    panel = screen.getByRole("complementary", { name: "Trace details" });
    expect(within(panel).getByText("No node selected")).toBeTruthy();

    const edge = screen.getByRole("button", { name: /Transfer #2 from/ });
    edge.focus();
    fireEvent.keyDown(edge, { key: " " });
    panel = screen.getByRole("complementary", { name: "Trace details" });
    expect(within(panel).getByText("Public transfer metadata")).toBeTruthy();

    const graphTab = screen.getByRole("tab", { name: "Graph" });
    graphTab.focus();
    fireEvent.keyDown(graphTab, { key: "ArrowRight" });
    expect(
      screen
        .getByRole("tab", { name: "List view" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("selects the case from the query parameter and updates the URL on change", async () => {
    state.cases = [
      traceCase({
        caseId: 2n,
        originTx: 6n,
        openedAtTx: 20n,
        traced: true,
      }),
      traceCase({ caseId: 1n, originTx: 1n, openedAtTx: 5n }),
    ];
    renderTrace("1");

    expect(await screen.findByText(BANNER_ONE)).toBeTruthy();
    const select = screen.getByRole("combobox", {
      name: "Case",
    }) as HTMLSelectElement;
    expect(select.value).toBe("1");
    expect(state.requestedCases).toContain("1");
    expect(window.location.search).toBe("");

    fireEvent.change(select, { target: { value: "2" } });

    expect(await screen.findByText(BANNER_TWO)).toBeTruthy();
    expect(select.value).toBe("2");
    expect(state.requestedCases).toContain("2");
    expect(window.location.search).toBe("?case=2");
  });

  it("shows the cleared banner for a cleared case", async () => {
    state.cases = [
      traceCase({
        caseId: 3n,
        originTx: 1n,
        active: false,
        traced: false,
        cleared: true,
      }),
    ];
    state.caseGraphs["3"] = {
      caseInfo: {
        caseId: 3n,
        originTx: 1n,
        openedAtTx: 5n,
        active: false,
        traced: false,
        cleared: true,
        tracedTxIds: [],
        originRecipient: THIEF,
        quarantineAddress: QUARANTINE,
      },
      transfers: [transfer(1n, VICTIM, THIEF)],
      cursors: {},
    };
    renderTrace();

    expect(await screen.findByText("Case cleared (before trace)")).toBeTruthy();
  });

  it("renders empty states for no cases, empty graphs, and missing cases", async () => {
    state.cases = [];
    const { unmount } = renderTrace();

    expect(await screen.findByText("No cases opened yet")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Open council room" })
        .getAttribute("href"),
    ).toBe("/council");
    unmount();

    state.cases = [traceCase()];
    state.caseGraphs["1"] = {
      caseInfo: {
        caseId: 1n,
        originTx: 1n,
        openedAtTx: 5n,
        active: true,
        traced: false,
        cleared: false,
        tracedTxIds: [],
        originRecipient: THIEF,
        quarantineAddress: QUARANTINE,
      },
      transfers: [],
      cursors: {},
    };
    const second = renderTrace();
    expect(
      await screen.findByText("No public transfers in this case"),
    ).toBeTruthy();
    second.unmount();

    state.caseGraphs["1"] = null;
    renderTrace();
    expect(await screen.findByText("Case not found")).toBeTruthy();
  });

  it("shows a loading state while cases load", async () => {
    let resolveCases!: (value: TraceCase[]) => void;
    state.casesDeferred = new Promise((resolve) => {
      resolveCases = resolve;
    });
    renderTrace();

    expect(screen.getByText("Reading council cases")).toBeTruthy();
    state.casesDeferred = null;
    resolveCases([traceCase()]);
    expect(await screen.findByText(BANNER_ONE)).toBeTruthy();
  });

  it("shows keeper candidates, simulates, traces from any connected account, refreshes, and confirms Traced", async () => {
    state.account = {
      address: OTHER,
      isConnected: true,
      chainId: 97,
    };
    state.caseGraphs["1"] = keeperSource();
    let resolveSimulate!: (value: unknown) => void;
    state.simulateContract.mockReturnValue(
      new Promise((resolve) => {
        resolveSimulate = resolve;
      }),
    );
    let resolveWrite!: (value: string) => void;
    state.writeContract.mockReturnValue(
      new Promise((resolve) => {
        resolveWrite = resolve;
      }),
    );
    let resolveReceipt!: (value: { status: string; logs: unknown[] }) => void;
    state.waitForTransactionReceipt.mockReturnValue(
      new Promise((resolve) => {
        resolveReceipt = resolve;
      }),
    );

    renderTrace();
    const heading = await screen.findByRole("heading", { name: "Trace next" });
    const panel = heading.closest("section");
    expect(panel).toBeTruthy();
    if (!panel) throw new Error("missing keeper panel");
    expect(
      within(panel).getByText(
        "Anyone can advance the trace. The keeper only pays gas; no encrypted data is revealed to them.",
      ),
    ).toBeTruthy();
    expect(
      within(panel).getByText("0 traced of 2 candidate transfers"),
    ).toBeTruthy();
    expect(
      within(panel).getByRole("radio", { name: /Transfer #2/ }),
    ).toBeTruthy();
    expect(
      within(panel).getByRole("radio", { name: /Transfer #3/ }),
    ).toBeTruthy();
    expect(
      within(panel).queryByRole("radio", { name: /Transfer #5/ }),
    ).toBeNull();
    expect(
      (
        within(panel).getByRole("button", {
          name: "Trace next",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(panel.textContent).not.toMatch(
      /balance|amount|dirty|clean|tainted/i,
    );
    expect(panel.textContent).not.toContain(AMOUNT_HANDLE);
    expect(panel.textContent).not.toContain(DIRTY_HANDLE);

    fireEvent.click(within(panel).getByRole("button", { name: "Trace next" }));
    expect(
      await within(panel).findByText(
        "Confirm tracing transfer #2 in your wallet.",
      ),
    ).toBeTruthy();
    expect(state.simulateContract).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        address: TOKEN,
        functionName: "trace",
        args: [1n, 2n],
        chainId: 97,
      }),
    );
    expect(state.writeContract).not.toHaveBeenCalled();

    resolveSimulate({ request: {} });
    await waitFor(() => {
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          address: TOKEN,
          functionName: "trace",
          args: [1n, 2n],
          chainId: 97,
        }),
      );
    });

    resolveWrite(TX_HASH);
    expect(
      await within(panel).findByText(
        "Waiting for transfer #2 to confirm on-chain.",
      ),
    ).toBeTruthy();
    expect(state.writeContract).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        address: TOKEN,
        functionName: "trace",
        args: [1n, 2n],
        chainId: 97,
      }),
    );

    const readsBefore = state.graphReads;
    state.caseGraphs["1"] = keeperSource(
      { traced: true, tracedTxIds: [2n] },
      2n,
    );
    resolveReceipt({ status: "success", logs: [] });
    expect(
      await within(panel).findByText(
        "Traced(1, 2) confirmed on-chain. The graph and cursors refreshed.",
      ),
    ).toBeTruthy();
    await waitFor(() => {
      expect(state.graphReads).toBeGreaterThan(readsBefore);
    });
    await waitFor(() => {
      expect(
        within(panel).queryByRole("radio", { name: /Transfer #2/ }),
      ).toBeNull();
      expect(
        within(panel).getByRole("radio", { name: /Transfer #3/ }),
      ).toBeTruthy();
      expect(
        within(panel).getByText("1 traced of 2 candidate transfers"),
      ).toBeTruthy();
    });
  });

  it("lets the keeper pick an alternative eligible transfer", async () => {
    state.account = {
      address: EXCHANGE,
      isConnected: true,
      chainId: 97,
    };
    state.caseGraphs["1"] = keeperSource();
    renderTrace();
    const heading = await screen.findByRole("heading", { name: "Trace next" });
    const panel = heading.closest("section");
    if (!panel) throw new Error("missing keeper panel");

    fireEvent.click(within(panel).getByRole("radio", { name: /Transfer #3/ }));
    fireEvent.click(within(panel).getByRole("button", { name: "Trace next" }));

    await waitFor(() => {
      expect(state.simulateContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          functionName: "trace",
          args: [1n, 3n],
          chainId: 97,
        }),
      );
    });
  });

  it("shows simulation revert reasons and refreshes candidates after a race", async () => {
    state.account = {
      address: OTHER,
      isConnected: true,
      chainId: 97,
    };
    state.caseGraphs["1"] = keeperSource();
    state.simulateContract.mockRejectedValue({
      data: { errorName: "TransferSkipped" },
      shortMessage: "execution reverted: TransferSkipped",
    });
    renderTrace();
    const heading = await screen.findByRole("heading", { name: "Trace next" });
    const panel = heading.closest("section");
    if (!panel) throw new Error("missing keeper panel");
    const readsBefore = state.graphReads;

    state.caseGraphs["1"] = keeperSource(
      { traced: true, tracedTxIds: [2n] },
      2n,
    );
    fireEvent.click(within(panel).getByRole("button", { name: "Trace next" }));

    expect(
      await within(panel).findByText(
        /skips an earlier outgoing transfer from the same sender/,
      ),
    ).toBeTruthy();
    expect(within(panel).getByText("Trace failed")).toBeTruthy();
    expect(state.writeContract).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(state.graphReads).toBeGreaterThan(readsBefore);
      expect(
        within(panel).queryByRole("radio", { name: /Transfer #2/ }),
      ).toBeNull();
      expect(
        within(panel).getByRole("radio", { name: /Transfer #3/ }),
      ).toBeTruthy();
    });
  });

  it("shows out-of-order write failures with the revert reason and refreshes", async () => {
    state.account = {
      address: OTHER,
      isConnected: true,
      chainId: 97,
    };
    state.caseGraphs["1"] = keeperSource();
    state.writeContract.mockRejectedValue({
      data: { errorName: "TraceOutOfOrder" },
      shortMessage: "execution reverted: TraceOutOfOrder",
    });
    renderTrace();
    const heading = await screen.findByRole("heading", { name: "Trace next" });
    const panel = heading.closest("section");
    if (!panel) throw new Error("missing keeper panel");
    const readsBefore = state.graphReads;

    fireEvent.click(within(panel).getByRole("button", { name: "Trace next" }));

    expect(await within(panel).findByText(/out of order because/)).toBeTruthy();
    expect(
      within(panel).getByText(/Candidate transfers were refreshed/),
    ).toBeTruthy();
    await waitFor(() => {
      expect(state.graphReads).toBeGreaterThan(readsBefore);
    });
  });

  it("explains empty candidate states with a suggested next action", async () => {
    state.caseGraphs["1"] = {
      caseInfo: {
        caseId: 1n,
        originTx: 1n,
        openedAtTx: 10n,
        active: true,
        traced: true,
        cleared: false,
        tracedTxIds: [2n, 3n],
        originRecipient: THIEF,
        quarantineAddress: QUARANTINE,
      },
      transfers: [
        transfer(1n, VICTIM, THIEF),
        transfer(2n, THIEF, INTERMEDIARY),
        transfer(3n, INTERMEDIARY, EXCHANGE, 2n),
        transfer(4n, INTERMEDIARY, OTHER, 5n),
      ],
      cursors: {
        [THIEF.toLowerCase()]: 2n,
        [INTERMEDIARY.toLowerCase()]: 3n,
        [EXCHANGE.toLowerCase()]: 3n,
      },
    };
    renderTrace();
    const heading = await screen.findByRole("heading", { name: "Trace next" });
    const panel = heading.closest("section");
    if (!panel) throw new Error("missing keeper panel");
    expect(
      await within(panel).findByText("No eligible branch remains"),
    ).toBeTruthy();
    expect(
      within(panel).getByText(
        /none currently meet the case open and ordering rules/,
      ),
    ).toBeTruthy();
    expect(
      within(panel)
        .getByRole("link", { name: "Open council room" })
        .getAttribute("href"),
    ).toBe("/council");
    expect(
      within(panel).queryByRole("button", { name: "Trace next" }),
    ).toBeNull();

    cleanup();
    state.caseGraphs["1"] = keeperSource(
      { traced: true, tracedTxIds: [2n, 3n], openedAtTx: 5n },
      3n,
    );
    renderTrace();
    const allTracedHeading = await screen.findByRole("heading", {
      name: "Trace next",
    });
    const allTracedPanel = allTracedHeading.closest("section");
    if (!allTracedPanel) throw new Error("missing keeper panel");
    expect(
      await within(allTracedPanel).findByText("All candidate transfers traced"),
    ).toBeTruthy();
    expect(
      within(allTracedPanel)
        .getByRole("link", { name: "Open wallet" })
        .getAttribute("href"),
    ).toBe("/wallet");
  });

  it("disables tracing with a calm reason when disconnected or on the wrong chain", async () => {
    state.caseGraphs["1"] = keeperSource();
    const first = renderTrace();
    const heading = await screen.findByRole("heading", { name: "Trace next" });
    const panel = heading.closest("section");
    if (!panel) throw new Error("missing keeper panel");
    expect(
      (
        within(panel).getByRole("button", {
          name: "Trace next",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      within(panel).getByText(
        "Connect a wallet to trace. Any connected account can be the keeper; no council membership is required.",
      ),
    ).toBeTruthy();
    first.unmount();

    state.account = {
      address: OTHER,
      isConnected: true,
      chainId: 56,
    };
    state.caseGraphs["1"] = keeperSource();
    renderTrace();
    const wrongChainHeading = await screen.findByRole("heading", {
      name: "Trace next",
    });
    const wrongChainPanel = wrongChainHeading.closest("section");
    if (!wrongChainPanel) throw new Error("missing keeper panel");
    expect(
      (
        within(wrongChainPanel).getByRole("button", {
          name: "Trace next",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      within(wrongChainPanel).getByText(
        "Switch to BNB Smart Chain Testnet, chain 97, to submit a trace transaction.",
      ),
    ).toBeTruthy();
  });

  it("shows loading and retry states for RPC errors", async () => {
    let resolveGraph!: (value: TraceGraphSource | null) => void;
    state.graphDeferred = new Promise((resolve) => {
      resolveGraph = resolve;
    });
    renderTrace();

    expect(await screen.findByText("Reading public transfers")).toBeTruthy();
    resolveGraph(sourceOne());
    state.graphDeferred = null;
    expect(await screen.findByText(BANNER_ONE)).toBeTruthy();
    cleanup();

    state.casesError = new Error("rpc");
    renderTrace();
    expect(
      await screen.findByText("Could not read council cases"),
    ).toBeTruthy();
    state.casesError = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(BANNER_ONE)).toBeTruthy();
    expect(state.casesReads).toBeGreaterThanOrEqual(2);
    cleanup();

    state.cases = [traceCase()];
    state.graphError = new Error("rpc");
    renderTrace();
    expect(await screen.findByText("Could not read trace graph")).toBeTruthy();
    state.graphError = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(BANNER_ONE)).toBeTruthy();
  });
});

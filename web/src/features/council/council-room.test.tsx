import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  encodeAbiParameters,
  encodeEventTopics,
  getAddress,
  zeroAddress,
  type Hex,
  type Log,
} from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonaProvider } from "@/features/demo/persona-context";
import { personaStorageKey } from "@/features/demo/personas";
import { councilAbi } from "@/lib/contracts";
import { formatTimestamp } from "@/lib/format";
import type {
  CouncilCase,
  CouncilOverview,
  CouncilProposal,
  CouncilTransfer,
  CouncilUnwrapRequest,
} from "./council-data";
import { CouncilRoom } from "./council-room";

const COUNCIL = "0x6666666666666666666666666666666666666666";
const TOKEN = "0x3333333333333333333333333333333333333333";
const MEMBER_A = "0x1111111111111111111111111111111111111111";
const MEMBER_B = "0x2222222222222222222222222222222222222222";
const MEMBER_C = "0x4444444444444444444444444444444444444444";
const MEMBER_D = "0x5555555555555555555555555555555555555555";
const MEMBER_E = "0x7777777777777777777777777777777777777777";
const OBSERVER = "0x8888888888888888888888888888888888888888";
const REQUEST_A = `0x${"11".repeat(32)}` as Hex;
const REQUEST_B = `0x${"22".repeat(32)}` as Hex;
const REQUEST_C = `0x${"44".repeat(32)}` as Hex;
const HASH = `0x${"aa".repeat(32)}` as const;

const state = vi.hoisted(() => ({
  account: {
    address: undefined as string | undefined,
    isConnected: false,
    chainId: 97 as number | undefined,
  },
  councilAddress: "0x6666666666666666666666666666666666666666",
  tokenAddress: "0x3333333333333333333333333333333333333333",
  overviewReads: 0,
  proposalsReads: 0,
  casesReads: 0,
  unwrapsReads: 0,
  transfersReads: 0,
  caseSummaryReads: 0,
  overviewError: null as Error | null,
  proposalsError: null as Error | null,
  transfersError: null as Error | null,
  caseSummaryError: null as Error | null,
  unwrapsError: null as Error | null,
  overview: null as CouncilOverview | null,
  proposals: [] as CouncilProposal[],
  cases: [] as CouncilCase[],
  unwraps: [] as CouncilUnwrapRequest[],
  transfers: [] as CouncilTransfer[],
  caseSummary: [] as CouncilCase[],
  writeContract: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}));

vi.mock("wagmi", () => ({
  useAccount: () => state.account,
  useConfig: () => ({}),
}));

vi.mock("wagmi/actions", () => ({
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
        nodaToken: state.tokenAddress,
        council: state.councilAddress,
        quarantine: zeroAddress,
      };
    },
    deploymentStartBlock: 0n,
  };
});

vi.mock("./council-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./council-data")>();
  return {
    ...actual,
    readCouncilOverview: vi.fn(async () => {
      state.overviewReads += 1;
      if (state.overviewError) throw state.overviewError;
      return state.overview;
    }),
    readCouncilProposals: vi.fn(async () => {
      state.proposalsReads += 1;
      if (state.proposalsError) throw state.proposalsError;
      return state.proposals;
    }),
    readCouncilCases: vi.fn(async () => {
      state.casesReads += 1;
      return state.cases;
    }),
    readCouncilUnwrapRequests: vi.fn(async () => {
      state.unwrapsReads += 1;
      if (state.unwrapsError) throw state.unwrapsError;
      return state.unwraps;
    }),
    readCouncilTransfers: vi.fn(async () => {
      state.transfersReads += 1;
      if (state.transfersError) throw state.transfersError;
      return state.transfers;
    }),
    readCouncilCaseSummary: vi.fn(async () => {
      state.caseSummaryReads += 1;
      if (state.caseSummaryError) throw state.caseSummaryError;
      return state.caseSummary;
    }),
  };
});

function defaultOverview(): CouncilOverview {
  return {
    councilAddress: COUNCIL,
    memberCount: 5,
    thresholds: {
      OPEN_CASE: 2,
      CLEAR_CASE: 3,
      HOLD_UNWRAP: 2,
      RELEASE_UNWRAP: 2,
    },
    members: [MEMBER_A, MEMBER_B, MEMBER_C, MEMBER_D, MEMBER_E].map((address) =>
      getAddress(address),
    ),
  };
}

function proposal(overrides: Partial<CouncilProposal> = {}): CouncilProposal {
  return {
    proposalId: 1n,
    kind: "OPEN_CASE",
    target: 12n,
    proposer: getAddress(MEMBER_A),
    approvals: 1,
    threshold: 2,
    memberCount: 5,
    executed: false,
    cancelled: false,
    approvers: [getAddress(MEMBER_A)],
    ...overrides,
  };
}

function unwrapRequest(
  overrides: Partial<CouncilUnwrapRequest> = {},
): CouncilUnwrapRequest {
  return {
    requestId: REQUEST_A,
    target: BigInt(REQUEST_A),
    receiver: getAddress(MEMBER_A),
    requestedAt: 1_700_000_000,
    unlockAt: 1_700_000_600,
    held: false,
    status: "UNLOCKED",
    blockNumber: 1_100n,
    logIndex: 0,
    ...overrides,
  };
}

function renderCouncil() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PersonaProvider>
        <CouncilRoom />
      </PersonaProvider>
    </QueryClientProvider>,
  );
}

function transfer(overrides: Partial<CouncilTransfer> = {}): CouncilTransfer {
  return {
    transferId: 12n,
    from: getAddress(MEMBER_A),
    to: getAddress(MEMBER_B),
    prevOut: 0n,
    blockNumber: 1_500n,
    logIndex: 0,
    transactionHash: `0x${"cc".repeat(32)}`,
    timestamp: 1_700_000_100,
    caseId: 0n,
    ...overrides,
  };
}

function proposalCreatedLog(
  proposalId: bigint,
  target: bigint,
  proposer = MEMBER_A,
): Log {
  return {
    address: COUNCIL,
    data: encodeAbiParameters([{ type: "address" }], [getAddress(proposer)]),
    topics: encodeEventTopics({
      abi: councilAbi,
      eventName: "ProposalCreated",
      args: { proposalId, kind: 0, target },
    }),
    blockHash: HASH,
    blockNumber: 100n,
    logIndex: 0,
    transactionHash: HASH,
    transactionIndex: 0,
    removed: false,
  } as unknown as Log;
}

function connect(address = MEMBER_B, chainId = 97) {
  state.account = { address, isConnected: true, chainId };
}

beforeEach(() => {
  state.account = { address: undefined, isConnected: false, chainId: 97 };
  state.councilAddress = COUNCIL;
  state.tokenAddress = TOKEN;
  state.overviewReads = 0;
  state.proposalsReads = 0;
  state.casesReads = 0;
  state.unwrapsReads = 0;
  state.transfersReads = 0;
  state.caseSummaryReads = 0;
  state.overviewError = null;
  state.proposalsError = null;
  state.transfersError = null;
  state.caseSummaryError = null;
  state.unwrapsError = null;
  state.transfers = [];
  state.caseSummary = [];
  state.overview = defaultOverview();
  state.proposals = [
    proposal(),
    proposal({
      proposalId: 2n,
      kind: "CLEAR_CASE",
      target: 2n,
      proposer: getAddress(MEMBER_C),
      approvals: 3,
      threshold: 3,
      executed: true,
      approvers: [
        getAddress(MEMBER_A),
        getAddress(MEMBER_C),
        getAddress(MEMBER_D),
      ],
    }),
  ];
  state.cases = [
    {
      caseId: 2n,
      originTx: 9n,
      openedAtTx: 35n,
      active: true,
      traced: true,
      cleared: false,
    },
    {
      caseId: 1n,
      originTx: 9n,
      openedAtTx: 35n,
      active: true,
      traced: false,
      cleared: false,
    },
  ];
  state.unwraps = [
    unwrapRequest(),
    unwrapRequest({
      requestId: REQUEST_B,
      target: BigInt(REQUEST_B),
      receiver: getAddress(MEMBER_B),
      held: true,
      status: "HELD",
      blockNumber: 1_200n,
    }),
  ];
  state.writeContract = vi.fn(async () => HASH);
  state.waitForTransactionReceipt = vi.fn(async () => ({
    status: "success",
    logs: [],
  }));
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn(async () => undefined) },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("CouncilRoom unconfigured and read-only states", () => {
  it("shows contracts not configured when chain 97 addresses are missing", () => {
    state.councilAddress = zeroAddress;
    renderCouncil();

    expect(screen.getByText("Contracts not configured")).toBeTruthy();
    expect(screen.getByText(/Council or NodaToken/)).toBeTruthy();
    expect(state.overviewReads).toBe(0);
    expect(state.proposalsReads).toBe(0);
  });

  it("shows the public proposal list to a disconnected observer without write controls", async () => {
    renderCouncil();

    expect(
      await screen.findByText(/viewing the council room read-only/),
    ).toBeTruthy();
    expect(screen.getByText("Wallet not connected")).toBeTruthy();
    expect(await screen.findAllByText("Transfer #12")).toBeTruthy();
    expect(await screen.findAllByText("Case #2")).toBeTruthy();
    expect(screen.getAllByText("2 of 5").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Executed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Pending").length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("heading", { name: "Create proposal" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Create proposal/ }),
    ).toBeNull();
    expect(state.casesReads).toBe(0);
    await waitFor(() => expect(state.unwrapsReads).toBe(1));
  });

  it("shows a connected non-member the single observer notice and no write controls", async () => {
    connect(OBSERVER);
    renderCouncil();

    expect(await screen.findByText("Observer, read only")).toBeTruthy();
    expect(
      screen.getByText(
        "Only council members can propose or approve. The proposal list stays public.",
      ),
    ).toBeTruthy();
    expect(await screen.findAllByText("Transfer #12")).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "Create proposal" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(state.casesReads).toBe(0);
    await waitFor(() => expect(state.unwrapsReads).toBe(1));
  });

  it("warns a member on the wrong chain and hides write controls", async () => {
    connect(MEMBER_B, 1);
    renderCouncil();

    expect(await screen.findByText("Council member")).toBeTruthy();
    expect(
      await screen.findByText(/Switch to BNB Smart Chain Testnet, chain 97/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "Create proposal" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(state.casesReads).toBe(0);
  });

  it("shows a proposal read error and retries on request", async () => {
    state.proposalsError = new Error("rpc down");
    renderCouncil();

    expect(
      await screen.findByText("Could not read council proposals"),
    ).toBeTruthy();
    state.proposalsError = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findAllByText("Transfer #12")).toBeTruthy();
    expect(state.proposalsReads).toBeGreaterThanOrEqual(2);
  });
});

describe("CouncilRoom member approval", () => {
  it("approves a pending proposal into chain 97 and refreshes the public list", async () => {
    connect(MEMBER_B);
    renderCouncil();

    expect(await screen.findByText("Council member")).toBeTruthy();
    expect(await screen.findAllByText("Transfer #12")).toBeTruthy();
    await waitFor(() => expect(state.casesReads).toBe(1));
    await waitFor(() => expect(state.unwrapsReads).toBe(1));

    const readsBefore = state.proposalsReads;
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]);

    await waitFor(() =>
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          address: COUNCIL,
          functionName: "approve",
          args: [1n],
          chainId: 97,
        }),
      ),
    );
    expect(
      await screen.findByText(/Approval recorded for proposal #1/),
    ).toBeTruthy();
    expect(
      screen.getByText(/The proposal is still pending more approvals/),
    ).toBeTruthy();
    await waitFor(() =>
      expect(state.proposalsReads).toBeGreaterThan(readsBefore),
    );
    expect(state.writeContract).toHaveBeenCalledTimes(1);
  });

  it("shows a readable error when the contract rejects an approval", async () => {
    state.writeContract = vi.fn(async () => {
      throw {
        data: { errorName: "NotMember", data: "0x12345678" },
        shortMessage: "execution reverted",
      };
    });
    connect(MEMBER_B);
    renderCouncil();

    expect(await screen.findAllByText("Transfer #12")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]);

    expect(
      await screen.findByText("Only council members can propose or approve."),
    ).toBeTruthy();
    expect(screen.getByText("Approval failed")).toBeTruthy();
  });
});

describe("CouncilRoom member proposals", () => {
  it("creates an open case proposal from a transfer id", async () => {
    connect(MEMBER_B);
    renderCouncil();

    expect(
      await screen.findByRole("heading", { name: "Create proposal" }),
    ).toBeTruthy();
    const readsBefore = state.proposalsReads;
    fireEvent.change(screen.getByLabelText("Transfer id"), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create proposal" }));

    await waitFor(() =>
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          address: COUNCIL,
          functionName: "propose",
          args: [0, 12n],
          chainId: 97,
        }),
      ),
    );
    expect(
      await screen.findByText("Proposal submitted with your first approval."),
    ).toBeTruthy();
    await waitFor(() =>
      expect(state.proposalsReads).toBeGreaterThan(readsBefore),
    );
  });

  it("validates the open case transfer id before writing", async () => {
    connect(MEMBER_B);
    renderCouncil();

    await screen.findByRole("heading", { name: "Create proposal" });
    fireEvent.change(screen.getByLabelText("Transfer id"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create proposal" }));

    expect(
      await screen.findByText("Enter a transfer id greater than zero."),
    ).toBeTruthy();
    expect(state.writeContract).not.toHaveBeenCalled();
  });

  it("creates a clear case proposal from an untraced active case", async () => {
    connect(MEMBER_B);
    renderCouncil();

    await screen.findByRole("heading", { name: "Create proposal" });
    fireEvent.change(screen.getByLabelText("Proposal action"), {
      target: { value: "CLEAR_CASE" },
    });

    const select = (await screen.findByLabelText(
      "Active case",
    )) as HTMLSelectElement;
    expect(select.value).toBe("1");
    const tracedOption = screen.getByRole("option", {
      name: /Case #2 on transfer #9 \(tracing started\)/,
    });
    expect((tracedOption as HTMLOptionElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Create proposal" }));
    await waitFor(() =>
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          functionName: "propose",
          args: [1, 1n],
          chainId: 97,
        }),
      ),
    );
  });

  it("creates a release unwrap proposal using the held request target", async () => {
    connect(MEMBER_B);
    renderCouncil();

    await screen.findByRole("heading", { name: "Create proposal" });
    fireEvent.change(screen.getByLabelText("Proposal action"), {
      target: { value: "RELEASE_UNWRAP" },
    });

    const select = (await screen.findByLabelText(
      "Pending unwrap request",
    )) as HTMLSelectElement;
    expect(select.value.toLowerCase()).toBe(REQUEST_B.toLowerCase());

    fireEvent.click(screen.getByRole("button", { name: "Create proposal" }));
    await waitFor(() =>
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          functionName: "propose",
          args: [3, BigInt(REQUEST_B)],
          chainId: 97,
        }),
      ),
    );
  });

  it("disables proposal creation when there are no active clearable cases", async () => {
    state.cases = [
      {
        caseId: 2n,
        originTx: 9n,
        openedAtTx: 35n,
        active: true,
        traced: true,
        cleared: false,
      },
    ];
    connect(MEMBER_B);
    renderCouncil();

    await screen.findByRole("heading", { name: "Create proposal" });
    fireEvent.change(screen.getByLabelText("Proposal action"), {
      target: { value: "CLEAR_CASE" },
    });

    expect(
      (
        await screen.findAllByText(
          "Active cases have already started tracing and cannot be cleared.",
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(
      (
        screen.getByRole("button", {
          name: "Create proposal",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("disables proposal creation when there are no pending unwrap requests", async () => {
    state.unwraps = [];
    connect(MEMBER_B);
    renderCouncil();

    await screen.findByRole("heading", { name: "Create proposal" });
    fireEvent.change(screen.getByLabelText("Proposal action"), {
      target: { value: "HOLD_UNWRAP" },
    });

    expect(
      (await screen.findAllByText("No pending unwrap requests.")).length,
    ).toBeGreaterThan(0);
    expect(
      (
        screen.getByRole("button", {
          name: "Create proposal",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});

describe("CouncilRoom proposal target formatting", () => {
  it("renders unwrap proposal targets as short request ids", async () => {
    state.proposals = [
      proposal({
        proposalId: 3n,
        kind: "HOLD_UNWRAP",
        target: BigInt(REQUEST_A),
        threshold: 2,
      }),
    ];
    renderCouncil();

    const requestLabel = await screen.findAllByTitle(REQUEST_A);
    expect(requestLabel.length).toBeGreaterThan(0);
    expect(screen.getAllByText("Hold unwrap").length).toBeGreaterThan(0);
  });
});

describe("CouncilRoom transfer feed and case summary", () => {
  it("shows public transfer metadata, persona labels, and case status without private values", async () => {
    window.localStorage.setItem(
      personaStorageKey(97),
      JSON.stringify({ victim: MEMBER_A, thief: MEMBER_B }),
    );
    state.proposals = [];
    state.transfers = [
      transfer({
        transferId: 12n,
        from: getAddress(MEMBER_A),
        to: getAddress(MEMBER_B),
        prevOut: 10n,
        timestamp: 1_700_000_100,
        caseId: 1n,
      }),
      transfer({
        transferId: 11n,
        from: getAddress(MEMBER_B),
        to: getAddress(MEMBER_C),
        prevOut: 0n,
        timestamp: 1_700_000_000,
        caseId: 0n,
      }),
    ];
    renderCouncil();

    expect(
      await screen.findByText(
        "Opening a case applies taint to the recipient's remaining clean balance and registers any already-forwarded amount as debt to trace.",
      ),
    ).toBeTruthy();
    expect((await screen.findAllByText("Case opened")).length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText("Case #1").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Victim").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Thief").length).toBeGreaterThan(0);
    expect(screen.getAllByText("#10").length).toBeGreaterThan(0);
    expect(screen.getAllByText("None").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(formatTimestamp(1_700_000_100)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("No public transfers yet")).toBeNull();
    expect(screen.queryByRole("button", { name: "Open case" })).toBeNull();
  });

  it("loads more transfer rows in pages", async () => {
    state.proposals = [];
    state.transfers = Array.from({ length: 12 }, (_, index) =>
      transfer({
        transferId: BigInt(12 - index),
        blockNumber: BigInt(2_000 - index),
        timestamp: 1_700_000_000 + index,
      }),
    );
    renderCouncil();

    expect(
      await screen.findByText(/Showing 10 of 12 public transfers/),
    ).toBeTruthy();
    expect(screen.queryAllByText("#1")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(
      await screen.findByText(/Showing 12 of 12 public transfers/),
    ).toBeTruthy();
    expect(screen.getAllByText("#1").length).toBeGreaterThan(0);
  });

  it("lets a council member open a case from a transfer row and refreshes the public data", async () => {
    state.proposals = [];
    state.transfers = [transfer({ transferId: 20n })];
    state.waitForTransactionReceipt.mockResolvedValue({
      status: "success",
      logs: [proposalCreatedLog(3n, 20n, MEMBER_B)],
    });
    connect(MEMBER_B);
    renderCouncil();

    const openButton = (
      await screen.findAllByRole("button", {
        name: "Open case",
      })
    )[0];
    const transfersBefore = state.transfersReads;
    const proposalsBefore = state.proposalsReads;
    fireEvent.click(openButton);

    await waitFor(() =>
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          address: COUNCIL,
          functionName: "propose",
          args: [0, 20n],
          chainId: 97,
        }),
      ),
    );
    expect(
      await screen.findByText(
        "Proposal #3 created for transfer #20 with your first approval.",
      ),
    ).toBeTruthy();
    expect(
      (await screen.findAllByText("Proposal #3 pending")).length,
    ).toBeGreaterThan(0);
    await waitFor(() =>
      expect(state.transfersReads).toBeGreaterThan(transfersBefore),
    );
    await waitFor(() =>
      expect(state.proposalsReads).toBeGreaterThan(proposalsBefore),
    );
  });

  it("disables duplicate open case actions when a case already exists", async () => {
    state.proposals = [];
    state.transfers = [transfer({ transferId: 20n, caseId: 2n })];
    connect(MEMBER_B);
    renderCouncil();

    expect(
      (await screen.findAllByText("Case already exists")).length,
    ).toBeGreaterThan(0);
    const openButtons = (await screen.findAllByRole("button", {
      name: "Open case",
    })) as HTMLButtonElement[];
    expect(openButtons.length).toBeGreaterThan(0);
    for (const openButton of openButtons) {
      expect(openButton.disabled).toBe(true);
    }
    expect(screen.getAllByText("Case #2").length).toBeGreaterThan(0);
  });

  it("keeps the transfer feed read-only for non-council accounts", async () => {
    state.proposals = [];
    state.transfers = [transfer({ transferId: 20n })];
    connect(OBSERVER);
    renderCouncil();

    expect((await screen.findAllByText("#20")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Open case" })).toBeNull();
    expect(
      screen.getByText(
        "Only council members can propose opening a case. Public rows stay read-only for everyone else.",
      ),
    ).toBeTruthy();
  });

  it("reflects an opened case after refreshing the public transfer feed", async () => {
    state.proposals = [];
    state.transfers = [transfer({ transferId: 20n, caseId: 0n })];
    connect(MEMBER_B);
    renderCouncil();

    const openButtons = (await screen.findAllByRole("button", {
      name: "Open case",
    })) as HTMLButtonElement[];
    expect(openButtons[0].disabled).toBe(false);
    expect(screen.queryByText("Case opened")).toBeNull();

    state.transfers = [transfer({ transferId: 20n, caseId: 4n })];
    fireEvent.click(screen.getByRole("button", { name: "Refresh transfers" }));

    expect((await screen.findAllByText("Case opened")).length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText("Case #4").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Case already exists").length).toBeGreaterThan(
      0,
    );
    const refreshedButtons = (await screen.findAllByRole("button", {
      name: "Open case",
    })) as HTMLButtonElement[];
    for (const button of refreshedButtons) {
      expect(button.disabled).toBe(true);
    }
  });

  it("shows a transfer read error with retry", async () => {
    state.proposals = [];
    state.transfersError = new Error("rpc down");
    state.transfers = [transfer({ transferId: 20n })];
    renderCouncil();

    expect(
      await screen.findByText("Could not read public transfers"),
    ).toBeTruthy();
    state.transfersError = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findAllByText("#20")).length).toBeGreaterThan(0);
  });

  it("lists opened cases with active, traced, and trace map link states", async () => {
    state.proposals = [];
    state.caseSummary = [
      {
        caseId: 2n,
        originTx: 9n,
        openedAtTx: 35n,
        active: true,
        traced: true,
        cleared: false,
      },
      {
        caseId: 1n,
        originTx: 12n,
        openedAtTx: 40n,
        active: false,
        traced: false,
        cleared: true,
      },
    ];
    renderCouncil();

    expect((await screen.findAllByText("Active")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Traced").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Cleared").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Not traced").length).toBeGreaterThan(0);
    expect(screen.getAllByText("#35").length).toBeGreaterThan(0);
    expect(screen.getAllByText("#40").length).toBeGreaterThan(0);
    const traceLink = screen.getAllByRole("link", {
      name: "Open trace map for case #2",
    })[0];
    expect(traceLink.getAttribute("href")).toBe("/trace?case=2");
  });
});

describe("CouncilRoom clear case and pending unwraps", () => {
  it("lets a member propose clearing an untraced case and disables traced cases with the MVP explanation", async () => {
    state.proposals = [];
    state.caseSummary = [
      {
        caseId: 2n,
        originTx: 9n,
        openedAtTx: 35n,
        active: true,
        traced: true,
        cleared: false,
      },
      {
        caseId: 1n,
        originTx: 12n,
        openedAtTx: 40n,
        active: true,
        traced: false,
        cleared: false,
      },
    ];
    connect(MEMBER_B);
    renderCouncil();

    expect(
      (
        await screen.findAllByText(
          "A case cannot be cleared after tracing starts (MVP rule)",
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(
        "Clearing needs 3/5 approvals and stops the case record before tracing starts. Taint already applied cannot be selectively removed in the MVP.",
      ).length,
    ).toBeGreaterThan(0);

    const clearButtons = screen.getAllByRole("button", {
      name: "Propose clear",
    }) as HTMLButtonElement[];
    expect(clearButtons).toHaveLength(4);
    expect(clearButtons[0].disabled).toBe(true);
    expect(clearButtons[1].disabled).toBe(false);
    expect(clearButtons[2].disabled).toBe(true);
    expect(clearButtons[3].disabled).toBe(false);

    const caseSummaryReadsBefore = state.caseSummaryReads;
    const proposalsReadsBefore = state.proposalsReads;
    fireEvent.click(clearButtons[1]);

    await waitFor(() =>
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          address: COUNCIL,
          functionName: "propose",
          args: [1, 1n],
          chainId: 97,
        }),
      ),
    );
    expect(
      await screen.findByText(
        "Proposal created for case #1 with your first approval.",
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(state.caseSummaryReads).toBeGreaterThan(caseSummaryReadsBefore),
    );
    await waitFor(() =>
      expect(state.proposalsReads).toBeGreaterThan(proposalsReadsBefore),
    );
  });

  it("shows 3-approval threshold progress for a pending clear case proposal", async () => {
    state.proposals = [
      proposal({
        proposalId: 7n,
        kind: "CLEAR_CASE",
        target: 1n,
        approvals: 1,
        threshold: 3,
      }),
    ];
    state.caseSummary = [
      {
        caseId: 1n,
        originTx: 12n,
        openedAtTx: 40n,
        active: true,
        traced: false,
        cleared: false,
      },
    ];
    connect(MEMBER_B);
    renderCouncil();

    expect(
      (await screen.findAllByText("Clear proposal #7 pending")).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("Needs 3/5 to clear").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1/5 approved").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Propose clear" })).toBeNull();
  });

  it("reflects a cleared case status after the case list refreshes", async () => {
    state.proposals = [];
    state.caseSummary = [
      {
        caseId: 1n,
        originTx: 12n,
        openedAtTx: 40n,
        active: true,
        traced: false,
        cleared: false,
      },
    ];
    connect(MEMBER_B);
    renderCouncil();

    expect((await screen.findAllByText("Active")).length).toBeGreaterThan(0);

    state.caseSummary = [
      {
        caseId: 1n,
        originTx: 12n,
        openedAtTx: 40n,
        active: false,
        traced: false,
        cleared: true,
      },
    ];
    fireEvent.click(screen.getByRole("button", { name: "Refresh cases" }));

    expect((await screen.findAllByText("Cleared")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Case cleared").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Active")).toHaveLength(0);
  });

  it("shows pending unwrap metadata, timings, and the three status labels without amounts", async () => {
    state.proposals = [];
    state.unwraps = [
      unwrapRequest({
        requestId: REQUEST_A,
        target: BigInt(REQUEST_A),
        receiver: getAddress(MEMBER_A),
        status: "UNLOCKED",
      }),
      unwrapRequest({
        requestId: REQUEST_B,
        target: BigInt(REQUEST_B),
        receiver: getAddress(MEMBER_B),
        requestedAt: 1_700_000_100,
        unlockAt: 1_700_000_700,
        status: "WINDOW_OPEN",
      }),
      unwrapRequest({
        requestId: REQUEST_C,
        target: BigInt(REQUEST_C),
        receiver: getAddress(MEMBER_C),
        requestedAt: 1_700_000_200,
        unlockAt: 1_700_000_800,
        held: true,
        status: "HELD",
      }),
    ];
    renderCouncil();

    expect((await screen.findAllByText("Unlocked")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Window open").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Held by council").length).toBeGreaterThan(0);
    expect(screen.getAllByTitle(REQUEST_A).length).toBeGreaterThan(0);
    expect(screen.getAllByTitle(REQUEST_B).length).toBeGreaterThan(0);
    expect(screen.getAllByTitle(REQUEST_C).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(formatTimestamp(1_700_000_000)).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(formatTimestamp(1_700_000_700)).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(/Holding pauses finalize until the council releases it/),
    ).toBeTruthy();
    expect(
      screen.getByText(/It does not seize funds or reveal amounts/),
    ).toBeTruthy();
    expect(
      screen.getByText("Hold and release proposals need 2/5 approvals each."),
    ).toBeTruthy();
  });

  it("creates hold and release proposals on the token target from the pending unwraps panel", async () => {
    state.proposals = [];
    connect(MEMBER_B);
    renderCouncil();

    const holdButtons = await screen.findAllByRole("button", {
      name: "Propose hold",
    });
    fireEvent.click(holdButtons[0]);
    await waitFor(() =>
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          functionName: "propose",
          args: [2, BigInt(REQUEST_A)],
          chainId: 97,
        }),
      ),
    );
    expect(
      await screen.findByText(
        /Proposal created for unwrap .* with your first approval\./,
      ),
    ).toBeTruthy();

    const releaseButton = screen.getAllByRole("button", {
      name: "Propose release",
    })[0];
    fireEvent.click(releaseButton);
    await waitFor(() =>
      expect(state.writeContract).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          functionName: "propose",
          args: [3, BigInt(REQUEST_B)],
          chainId: 97,
        }),
      ),
    );
  });

  it("hides clear, hold, and release actions from non-members while keeping the data public", async () => {
    state.proposals = [];
    state.caseSummary = [
      {
        caseId: 1n,
        originTx: 12n,
        openedAtTx: 40n,
        active: true,
        traced: false,
        cleared: false,
      },
    ];
    connect(OBSERVER);
    renderCouncil();

    expect((await screen.findAllByText("Unlocked")).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(formatTimestamp(1_700_000_600)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Propose clear" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Propose hold" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Propose release" }),
    ).toBeNull();
  });

  it("shows a pending unwrap read error with retry", async () => {
    state.proposals = [];
    state.unwrapsError = new Error("rpc down");
    renderCouncil();

    expect(
      await screen.findByText("Could not read pending unwrap requests"),
    ).toBeTruthy();
    state.unwrapsError = null;
    const retry = screen.getAllByRole("button", { name: "Try again" })[0];
    fireEvent.click(retry);
    expect((await screen.findAllByText("Unlocked")).length).toBeGreaterThan(0);
  });
});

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
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonaProvider } from "@/features/demo/persona-context";
import { savePersonaAssignments } from "@/features/demo/personas";
import { nodaTokenAbi, usdcMockAbi } from "@/lib/contracts";
import { formatTimestamp, truncateHex } from "@/lib/format";
import { WalletOverview } from "./wallet-overview";
import {
  approveUsdcForWrap,
  describeWriteError,
  FAUCET_AMOUNT,
  finalizeUnwrap,
  InvalidVerifierError,
  mintFaucetUsdc,
  parseCleanProof,
  parseDirtyReturned,
  proveClean,
  ProveCleanRevertedError,
  requestUnwrap,
  returnDirty,
  sendConfidentialTransfer,
  UnwrapDecryptionError,
  validateTransferAmount,
  validateTransferRecipient,
  validateUnwrapAmount,
  validateVerifierAddress,
  wrapUsdc,
  WrongChainWriteError,
} from "./wallet-transactions";
import { clearValueToBoolean } from "./wallet-prove-clean";
import { formatUnwrapCountdown, formatUnwrapDelay } from "./wallet-unwrap";
import type {
  IncomingCleanProof,
  IncomingTransfer,
  PendingUnwrap,
  PublicTaintHint,
} from "./wallet-data";

const ADDRESS_A = "0x1111111111111111111111111111111111111111";
const ADDRESS_B = "0x2222222222222222222222222222222222222222";
const ADDRESS_TOKEN = "0x3333333333333333333333333333333333333333";
const ADDRESS_TOKEN_2 = "0x4444444444444444444444444444444444444444";
const ADDRESS_USDC = "0x5555555555555555555555555555555555555555";
const BALANCE_HANDLE =
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TOTAL_SUPPLY_HANDLE =
  "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const NEW_BALANCE_HANDLE =
  "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const ZERO_HANDLE =
  "0x0000000000000000000000000000000000000000000000000000000000000000";
const HASH_MINT =
  "0x1000000000000000000000000000000000000000000000000000000000000000";
const HASH_APPROVE =
  "0x2000000000000000000000000000000000000000000000000000000000000000";
const HASH_WRAP =
  "0x3000000000000000000000000000000000000000000000000000000000000000";
const HASH_TRANSFER =
  "0x4000000000000000000000000000000000000000000000000000000000000000";
const HASH_UNWRAP =
  "0x5000000000000000000000000000000000000000000000000000000000000000";
const HASH_FINALIZE =
  "0x6000000000000000000000000000000000000000000000000000000000000000";
const HASH_RETURN_DIRTY =
  "0x7000000000000000000000000000000000000000000000000000000000000000";
const HASH_PROOF =
  "0x8000000000000000000000000000000000000000000000000000000000000000";
const ADDRESS_QUARANTINE = "0x7777777777777777777777777777777777777777";
const ADDRESS_C = "0x8888888888888888888888888888888888888888";
const CLEAN_HANDLE =
  "0x9999999999999999999999999999999999999999999999999999999999999999";
const ENCRYPTED_AMOUNT =
  "0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const INPUT_PROOF =
  "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const DECRYPTION_PROOF =
  "0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
const REQUEST_ID_A = `0x${"12".repeat(32)}` as Hex;

type OverviewFixture = {
  name: string;
  symbol: string;
  decimals: number;
  rate: bigint;
  unwrapDelay: bigint;
  underlyingAddress: string;
  underlyingSymbol: string;
  usdcBalance: bigint;
  usdcAllowance: bigint;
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
  incomingReads: 0,
  incomingError: null as Error | null,
  incoming: [] as IncomingTransfer[],
  unwrapReads: 0,
  unwrapError: null as Error | null,
  unwraps: [] as PendingUnwrap[],
  taintHintReads: 0,
  taintHintError: null as Error | null,
  taintHint: null as PublicTaintHint | null,
  proofReads: 0,
  proofError: null as Error | null,
  incomingProofs: [] as IncomingCleanProof[],
  encrypt: vi.fn(),
  decryptPublic: vi.fn(),
  overview: {
    name: "Noda USDC",
    symbol: "nUSDC",
    decimals: 6,
    rate: 1n,
    unwrapDelay: 600n,
    underlyingAddress: "0x5555555555555555555555555555555555555555",
    underlyingSymbol: "USDC",
    usdcBalance: 1500000000n,
    usdcAllowance: 0n,
    balanceHandle:
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    totalSupplyHandle:
      "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  } as OverviewFixture,
  config: {} as unknown,
  writeContract: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
  switchChain: vi.fn(),
  noop: vi.fn(),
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
  useAccount: () => walletState.account,
  useConfig: () => walletState.config,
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

vi.mock("wagmi/actions", () => ({
  writeContract: (...args: unknown[]) => walletState.writeContract(...args),
  waitForTransactionReceipt: (...args: unknown[]) =>
    walletState.waitForTransactionReceipt(...args),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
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
  };
});

vi.mock("./wallet-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./wallet-data")>();
  return {
    ...actual,
    readWalletOverview: vi.fn(async () => {
      walletState.overviewReads += 1;
      if (walletState.overviewError) throw walletState.overviewError;
      return walletState.overview;
    }),
    readIncomingTransfers: vi.fn(async () => {
      walletState.incomingReads += 1;
      if (walletState.incomingError) throw walletState.incomingError;
      return walletState.incoming;
    }),
    readPendingUnwraps: vi.fn(async () => {
      walletState.unwrapReads += 1;
      if (walletState.unwrapError) throw walletState.unwrapError;
      return walletState.unwraps;
    }),
    readPublicTaintHint: vi.fn(async () => {
      walletState.taintHintReads += 1;
      if (walletState.taintHintError) throw walletState.taintHintError;
      return walletState.taintHint;
    }),
    readIncomingProofs: vi.fn(async () => {
      walletState.proofReads += 1;
      if (walletState.proofError) throw walletState.proofError;
      return walletState.incomingProofs;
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
  useEncrypt: () => ({
    mutateAsync: walletState.encrypt,
  }),
  useDecryptPublicValues: () => ({
    mutateAsync: walletState.decryptPublic,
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

function deferred<T>() {
  let resolve: (value: T | PromiseLike<T>) => void = () => {};
  let reject: (reason?: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderWallet() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = () => (
    <QueryClientProvider client={client}>
      <PersonaProvider>
        <WalletOverview />
      </PersonaProvider>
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

function loggedReceipt(
  transferId: bigint,
  from: Address = ADDRESS_A,
  to: Address = ADDRESS_B,
) {
  return {
    status: "success" as const,
    logs: [
      {
        address: ADDRESS_TOKEN,
        data: "0x" as const,
        topics: encodeEventTopics({
          abi: nodaTokenAbi,
          eventName: "Logged",
          args: { transferId, from, to },
        }),
        blockHash: HASH_TRANSFER,
        blockNumber: 100n,
        logIndex: 0,
        transactionHash: HASH_TRANSFER,
        transactionIndex: 0,
        removed: false,
      },
    ],
  };
}

function unwrapRequestedReceipt(
  requestId: Hex = REQUEST_ID_A,
  receiver: Address = ADDRESS_A,
) {
  return {
    status: "success" as const,
    logs: [
      {
        address: ADDRESS_TOKEN,
        data: encodeAbiParameters([{ type: "bytes32" }], [ENCRYPTED_AMOUNT]),
        topics: encodeEventTopics({
          abi: nodaTokenAbi,
          eventName: "UnwrapRequested",
          args: { receiver, unwrapRequestId: requestId },
        }),
        blockHash: HASH_UNWRAP,
        blockNumber: 100n,
        logIndex: 0,
        transactionHash: HASH_UNWRAP,
        transactionIndex: 0,
        removed: false,
      },
    ],
  };
}

function dirtyReturnedReceipt(
  transferId: bigint,
  from: Address = ADDRESS_A,
  quarantine: Address = ADDRESS_QUARANTINE,
) {
  return {
    status: "success" as const,
    logs: [
      {
        address: ADDRESS_TOKEN,
        data: "0x" as const,
        topics: encodeEventTopics({
          abi: nodaTokenAbi,
          eventName: "DirtyReturned",
          args: { transferId, from, quarantine },
        }),
        blockHash: HASH_RETURN_DIRTY,
        blockNumber: 100n,
        logIndex: 0,
        transactionHash: HASH_RETURN_DIRTY,
        transactionIndex: 0,
        removed: false,
      },
    ],
  };
}

function cleanProofReceipt({
  owner = ADDRESS_A,
  verifier = ADDRESS_B,
  clean = CLEAN_HANDLE,
  hash = HASH_PROOF,
}: {
  owner?: Address;
  verifier?: Address;
  clean?: Hex;
  hash?: Hex;
} = {}) {
  return {
    status: "success" as const,
    logs: [
      {
        address: ADDRESS_TOKEN,
        data: encodeAbiParameters([{ type: "bytes32" }], [clean]),
        topics: encodeEventTopics({
          abi: nodaTokenAbi,
          eventName: "CleanProof",
          args: { owner, verifier },
        }),
        blockHash: hash,
        blockNumber: 100n,
        logIndex: 0,
        transactionHash: hash,
        transactionIndex: 0,
        removed: false,
      },
    ],
  };
}

function pendingUnwrap({
  requestId = REQUEST_ID_A,
  receiver = ADDRESS_A,
  requestedAt,
  blockNumber = 100n,
  logIndex = 0,
  transactionHash = HASH_UNWRAP,
  held = false,
}: {
  requestId?: Hex;
  receiver?: Address;
  requestedAt: number;
  blockNumber?: bigint;
  logIndex?: number;
  transactionHash?: Hex;
  held?: boolean;
}): PendingUnwrap {
  return {
    requestId,
    receiver,
    requestedAt,
    blockNumber,
    logIndex,
    transactionHash,
    held,
  };
}

function activeStepLabel() {
  return (
    document.querySelector('[aria-current="step"]')?.textContent?.trim() ?? null
  );
}

beforeEach(() => {
  walletState.account = { address: undefined, isConnected: false, chainId: 97 };
  walletState.missing = [];
  walletState.tokenAddress = ADDRESS_TOKEN;
  walletState.usdcAddress = ADDRESS_USDC;
  walletState.overviewReads = 0;
  walletState.overviewError = null;
  walletState.incomingReads = 0;
  walletState.incomingError = null;
  walletState.incoming = [];
  walletState.unwrapReads = 0;
  walletState.unwrapError = null;
  walletState.unwraps = [];
  walletState.taintHintReads = 0;
  walletState.taintHintError = null;
  walletState.taintHint = null;
  walletState.proofReads = 0;
  walletState.proofError = null;
  walletState.incomingProofs = [];
  window.localStorage.clear();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn(async () => undefined) },
  });
  walletState.encrypt = vi.fn(async () => ({
    encryptedValues: [ENCRYPTED_AMOUNT],
    inputProof: INPUT_PROOF,
  }));
  walletState.decryptPublic = vi.fn(async () => ({
    clearValues: {},
    abiEncodedClearValues: "0x",
    decryptionProof: DECRYPTION_PROOF,
  }));
  walletState.overview = {
    name: "Noda USDC",
    symbol: "nUSDC",
    decimals: 6,
    rate: 1n,
    unwrapDelay: 600n,
    underlyingAddress: ADDRESS_USDC,
    underlyingSymbol: "USDC",
    usdcBalance: 1500000000n,
    usdcAllowance: 0n,
    balanceHandle: BALANCE_HANDLE,
    totalSupplyHandle: TOTAL_SUPPLY_HANDLE,
  };
  walletState.writeContract = vi.fn(async () => HASH_MINT);
  walletState.waitForTransactionReceipt = vi.fn(async () => ({
    status: "success",
  }));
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
    expect(screen.getAllByText("1,500").length).toBeGreaterThan(0);
    expect(screen.getByText("1:1")).toBeTruthy();
    expect(screen.getByTitle(BALANCE_HANDLE)).toBeTruthy();
    expect(screen.getByTitle(TOTAL_SUPPLY_HANDLE)).toBeTruthy();
    expect(screen.getByTitle(ADDRESS_USDC)).toBeTruthy();
    expect(screen.queryByText("1,234.56")).toBeNull();
    expect(walletState.grantPermit).not.toHaveBeenCalled();
    expect(walletState.decryptEnabled).toBe(false);
  });

  it("shows the pre-send clean reminder above the form without blocking it or prompting", async () => {
    connect();
    renderWallet();

    const reminder = await screen.findByLabelText("Before you send");
    expect(within(reminder).getByText(/Prove clean/)).toBeTruthy();
    expect(within(reminder).getByText(/never blocks a transfer/)).toBeTruthy();
    const heading = screen.getByRole("heading", {
      name: "Send confidential transfer",
    });
    expect(
      reminder.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText(/Taint leaves first/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send nUSDC" })).toBeTruthy();
    expect(await screen.findByText("No incoming transfers yet")).toBeTruthy();
    expect(walletState.encrypt).not.toHaveBeenCalled();
    expect(walletState.grantPermit).not.toHaveBeenCalled();
    expect(walletState.decryptEnabled).toBe(false);
  });

  it("rejects invalid recipients and malformed or zero amounts client-side before encrypting", async () => {
    connect();
    renderWallet();

    const recipient = await screen.findByLabelText("Recipient address");
    const amount = screen.getByLabelText("Amount to send (nUSDC)");
    const send = screen.getByRole("button", { name: "Send nUSDC" });
    fireEvent.click(send);
    expect(await screen.findByText("Enter a recipient address.")).toBeTruthy();
    expect(screen.getByText("Enter an amount to send.")).toBeTruthy();

    const recipientCases = [
      ["not-an-address", "Enter a valid wallet address."],
      [zeroAddress, "Enter a recipient address other than zero."],
      [
        ADDRESS_TOKEN,
        "The token contract cannot receive confidential transfers.",
      ],
    ];
    for (const [value, message] of recipientCases) {
      fireEvent.change(recipient, { target: { value } });
      expect(await screen.findByText(message)).toBeTruthy();
      fireEvent.click(send);
      expect(walletState.encrypt).not.toHaveBeenCalled();
      expect(walletState.writeContract).not.toHaveBeenCalled();
    }

    fireEvent.change(recipient, { target: { value: ADDRESS_B } });
    const amountCases = [
      ["0", "Enter an amount greater than zero."],
      ["-5", "Enter an amount greater than zero."],
      ["1.1234567", "Enter a valid amount with up to 6 decimals."],
      ["abc", "Enter a valid amount with up to 6 decimals."],
    ];
    for (const [value, message] of amountCases) {
      fireEvent.change(amount, { target: { value } });
      expect(await screen.findByText(message)).toBeTruthy();
      fireEvent.click(send);
      expect(walletState.encrypt).not.toHaveBeenCalled();
      expect(walletState.writeContract).not.toHaveBeenCalled();
    }
  });

  it("explains self-transfer and allows it", async () => {
    connect();
    renderWallet();

    const recipient = await screen.findByLabelText("Recipient address");
    fireEvent.change(recipient, { target: { value: ADDRESS_A } });
    expect(screen.getByText(/^Self-transfer:/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send nUSDC" })).toBeTruthy();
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

  it("mints 1,000 test USDC, disables while pending, and refreshes the public balance", async () => {
    connect();
    const writeDeferred = deferred<typeof HASH_MINT>();
    const receiptDeferred = deferred<{ status: "success" }>();
    walletState.writeContract = vi.fn(() => writeDeferred.promise);
    walletState.waitForTransactionReceipt = vi.fn(
      () => receiptDeferred.promise,
    );
    renderWallet();

    expect(
      await screen.findByText(/Testnet only\. No real value\./),
    ).toBeTruthy();
    const mintButton = screen.getByRole("button", {
      name: "Get test USDC",
    });
    fireEvent.click(mintButton);

    expect(walletState.writeContract).toHaveBeenCalledWith(walletState.config, {
      address: ADDRESS_USDC,
      abi: usdcMockAbi,
      functionName: "mint",
      args: [ADDRESS_A, FAUCET_AMOUNT],
      chainId: 97,
    });
    const walletButton = screen.getByRole("button", {
      name: "Confirm in wallet",
    }) as HTMLButtonElement;
    expect(walletButton.disabled).toBe(true);
    expect(
      screen.getByText("Confirm the mint transaction in your wallet"),
    ).toBeTruthy();

    writeDeferred.resolve(HASH_MINT);
    await waitFor(() =>
      expect(screen.getByText("Waiting for mint confirmation")).toBeTruthy(),
    );
    const mintingButton = screen.getByRole("button", {
      name: "Minting...",
    }) as HTMLButtonElement;
    expect(mintingButton.disabled).toBe(true);
    expect(walletState.waitForTransactionReceipt).toHaveBeenCalledWith(
      walletState.config,
      { hash: HASH_MINT, chainId: 97 },
    );

    walletState.overview = {
      ...walletState.overview,
      usdcBalance: 2500000000n,
    };
    receiptDeferred.resolve({ status: "success" });
    expect(await screen.findByText("1,000 USDC added")).toBeTruthy();
    await waitFor(() =>
      expect(walletState.overviewReads).toBeGreaterThanOrEqual(2),
    );
    expect(screen.getAllByText("2,500").length).toBeGreaterThan(0);
  });

  it("shows a mint error and allows retry", async () => {
    connect();
    walletState.writeContract = vi
      .fn()
      .mockRejectedValueOnce(new Error("User rejected the request."))
      .mockResolvedValueOnce(HASH_MINT);
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Get test USDC" }),
    );
    expect(await screen.findByText("Mint failed")).toBeTruthy();
    expect(
      screen.getByText("The wallet rejected the transaction."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Get test USDC" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Get test USDC" }));
    expect(await screen.findByText("1,000 USDC added")).toBeTruthy();
    expect(walletState.writeContract).toHaveBeenCalledTimes(2);
  });

  it("reports a reverted mint receipt", async () => {
    connect();
    walletState.writeContract = vi.fn(async () => HASH_MINT);
    walletState.waitForTransactionReceipt = vi.fn(async () => ({
      status: "reverted",
    }));
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Get test USDC" }),
    );
    expect(await screen.findByText("Mint failed")).toBeTruthy();
    expect(
      screen.getByText(
        "The transaction reverted on-chain. Check the amount and try again.",
      ),
    ).toBeTruthy();
  });

  it("rejects empty, zero, negative, malformed, and over-balance wrap amounts before any transaction", async () => {
    connect();
    renderWallet();

    const input = await screen.findByLabelText("Amount to wrap (USDC)");
    fireEvent.click(screen.getByRole("button", { name: "Wrap USDC" }));
    expect(await screen.findByText("Enter an amount to wrap.")).toBeTruthy();
    expect(walletState.writeContract).not.toHaveBeenCalled();

    const cases = [
      ["0", "Enter an amount greater than zero."],
      ["-5", "Enter an amount greater than zero."],
      ["1.1234567", "Enter a valid USDC amount with up to 6 decimals."],
      ["1500.000001", "Amount exceeds your public USDC balance."],
    ];
    for (const [value, message] of cases) {
      fireEvent.change(input, { target: { value } });
      expect(await screen.findByText(message)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Wrap USDC" }));
      expect(walletState.writeContract).not.toHaveBeenCalled();
    }
  });

  it("fills the full public balance with Wrap max and computes expected nUSDC from the contract rate", async () => {
    connect();
    walletState.overview = { ...walletState.overview, rate: 2n };
    renderWallet();

    const input = await screen.findByLabelText("Amount to wrap (USDC)");
    fireEvent.click(screen.getByRole("button", { name: "Wrap max" }));
    expect((input as HTMLInputElement).value).toBe("1500");

    fireEvent.change(input, { target: { value: "10" } });
    expect(screen.getByText("5 nUSDC")).toBeTruthy();
  });

  it("approves the exact amount only when needed, then wraps with visible step progress", async () => {
    connect();
    const writeQueue: Array<ReturnType<typeof deferred<string>>> = [];
    const receiptQueue: Array<
      ReturnType<typeof deferred<{ status: "success" }>>
    > = [];
    walletState.writeContract = vi.fn(() => {
      const next = deferred<string>();
      writeQueue.push(next);
      return next.promise;
    });
    walletState.waitForTransactionReceipt = vi.fn(() => {
      const next = deferred<{ status: "success" }>();
      receiptQueue.push(next);
      return next.promise;
    });
    renderWallet();

    const input = await screen.findByLabelText("Amount to wrap (USDC)");
    fireEvent.change(input, { target: { value: "100" } });
    expect(screen.getByText("Needed")).toBeTruthy();
    expect(screen.getByText("100 nUSDC")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Wrap USDC" }));

    await waitFor(() => expect(writeQueue).toHaveLength(1));
    expect(
      screen.getByText("Confirm the exact approval in your wallet"),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Approving...",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect((input as HTMLInputElement).disabled).toBe(true);
    expect(walletState.writeContract.mock.calls[0][1]).toEqual({
      address: ADDRESS_USDC,
      abi: usdcMockAbi,
      functionName: "approve",
      args: [ADDRESS_TOKEN, 100_000_000n],
      chainId: 97,
    });

    writeQueue[0].resolve(HASH_APPROVE);
    await waitFor(() => expect(receiptQueue).toHaveLength(1));
    expect(screen.getByText("Waiting for approval confirmation")).toBeTruthy();

    receiptQueue[0].resolve({ status: "success" });
    await waitFor(() => expect(writeQueue).toHaveLength(2));
    expect(
      screen.getByText("Confirm the wrap transaction in your wallet"),
    ).toBeTruthy();
    expect(screen.getByText("Approved")).toBeTruthy();
    expect(walletState.writeContract.mock.calls[1][1]).toEqual({
      address: ADDRESS_TOKEN,
      abi: nodaTokenAbi,
      functionName: "wrap",
      args: [ADDRESS_A, 100_000_000n],
      chainId: 97,
    });

    writeQueue[1].resolve(HASH_WRAP);
    await waitFor(() => expect(receiptQueue).toHaveLength(2));
    expect(screen.getByText("Waiting for wrap confirmation")).toBeTruthy();
    receiptQueue[1].resolve({ status: "success" });

    expect(await screen.findByText("Wrap confirmed")).toBeTruthy();
    expect(screen.getByText("Confirmed")).toBeTruthy();
    expect(screen.getByText(/Select Reveal balance/)).toBeTruthy();
    await waitFor(() =>
      expect(walletState.overviewReads).toBeGreaterThanOrEqual(2),
    );
  });

  it("skips approval when the current allowance already covers the amount", async () => {
    connect();
    walletState.overview = {
      ...walletState.overview,
      usdcAllowance: 500_000_000n,
    };
    walletState.writeContract = vi.fn(async () => HASH_WRAP);
    renderWallet();

    const input = await screen.findByLabelText("Amount to wrap (USDC)");
    fireEvent.change(input, { target: { value: "100" } });
    expect(screen.getByText("Not needed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Wrap USDC" }));

    expect(await screen.findByText("Wrap confirmed")).toBeTruthy();
    expect(walletState.writeContract).toHaveBeenCalledTimes(1);
    expect(walletState.writeContract.mock.calls[0][1]).toEqual({
      address: ADDRESS_TOKEN,
      abi: nodaTokenAbi,
      functionName: "wrap",
      args: [ADDRESS_A, 100_000_000n],
      chainId: 97,
    });
  });

  it("stops after an approval error and does not send wrap", async () => {
    connect();
    walletState.writeContract = vi.fn(async () => {
      throw new Error("User rejected the request.");
    });
    renderWallet();

    const input = await screen.findByLabelText("Amount to wrap (USDC)");
    fireEvent.change(input, { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Wrap USDC" }));

    expect(await screen.findByText("Approval failed")).toBeTruthy();
    expect(
      screen.getByText("The wallet rejected the transaction."),
    ).toBeTruthy();
    expect(walletState.writeContract).toHaveBeenCalledTimes(1);
    expect(walletState.writeContract.mock.calls[0][1]).toMatchObject({
      functionName: "approve",
    });
    expect(screen.getByRole("button", { name: "Wrap USDC" })).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByText("Waiting")).toBeTruthy();
  });

  it("shows a wrap error after approval and refreshes wallet data", async () => {
    connect();
    let callCount = 0;
    walletState.writeContract = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) return HASH_APPROVE;
      throw new Error("execution reverted");
    });
    renderWallet();

    const input = await screen.findByLabelText("Amount to wrap (USDC)");
    fireEvent.change(input, { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Wrap USDC" }));

    expect(await screen.findByText("Wrap failed")).toBeTruthy();
    expect(
      screen.getByText(
        "The transaction reverted on-chain. Check the amount and try again.",
      ),
    ).toBeTruthy();
    expect(walletState.writeContract).toHaveBeenCalledTimes(2);
    expect(
      walletState.writeContract.mock.calls.map(
        (call) => (call[1] as { functionName: string }).functionName,
      ),
    ).toEqual(["approve", "wrap"]);
    expect(screen.getByText("Approved")).toBeTruthy();
    await waitFor(() =>
      expect(walletState.overviewReads).toBeGreaterThanOrEqual(2),
    );
    expect(screen.getByRole("button", { name: "Wrap USDC" })).toBeTruthy();
  });

  it("guides the user to reveal the updated balance after a wrap and clears the stale revealed value", async () => {
    connect();
    walletState.overview = {
      ...walletState.overview,
      usdcAllowance: 100_000_000n,
    };
    walletState.decryptData = { [BALANCE_HANDLE]: 1234560000n };
    walletState.writeContract = vi.fn(async () => HASH_WRAP);
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("1,234.56")).toBeTruthy();

    walletState.overview = {
      ...walletState.overview,
      usdcBalance: 1400000000n,
      usdcAllowance: 0n,
      balanceHandle: NEW_BALANCE_HANDLE,
    };
    walletState.decryptData = { [NEW_BALANCE_HANDLE]: 1990000000n };

    const input = screen.getByLabelText("Amount to wrap (USDC)");
    fireEvent.change(input, { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Wrap USDC" }));

    expect(await screen.findByText("Wrap confirmed")).toBeTruthy();
    expect(screen.getByText(/Select Reveal balance/)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByLabelText("Encrypted value hidden")).toBeTruthy(),
    );
    expect(screen.queryByText("1,234.56")).toBeNull();
    expect(screen.getByTitle(NEW_BALANCE_HANDLE)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reveal balance" }));
    expect(await screen.findByText("1,990")).toBeTruthy();
  });

  it("encrypts and sends a confidential transfer with visible steps, parses Logged, clears the form, and prompts a fresh reveal", async () => {
    connect();
    walletState.decryptData = { [BALANCE_HANDLE]: 500_000000n };
    const encryptDeferred = deferred<{
      encryptedValues: string[];
      inputProof: string;
    }>();
    walletState.encrypt = vi.fn(() => encryptDeferred.promise);
    const writeDeferred = deferred<string>();
    const receiptDeferred = deferred<ReturnType<typeof loggedReceipt>>();
    walletState.writeContract = vi.fn(() => writeDeferred.promise);
    walletState.waitForTransactionReceipt = vi.fn(
      () => receiptDeferred.promise,
    );
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("500")).toBeTruthy();
    expect(walletState.decryptEnabled).toBe(true);

    const recipient = screen.getByLabelText("Recipient address");
    const amount = screen.getByLabelText("Amount to send (nUSDC)");
    fireEvent.change(recipient, { target: { value: ADDRESS_B } });
    fireEvent.change(amount, { target: { value: "12.345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Send nUSDC" }));

    expect(walletState.encrypt).toHaveBeenCalledWith({
      values: [{ type: "euint64", value: 12_345_678n }],
      contractAddress: ADDRESS_TOKEN,
      userAddress: ADDRESS_A,
    });
    expect(
      screen.getByText("Encrypting the amount in your browser"),
    ).toBeTruthy();
    expect(activeStepLabel()).toBe("Encrypting");
    expect(
      (
        screen.getByRole("button", {
          name: "Encrypting...",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    const progress = screen.getByRole("list", {
      name: "Transaction progress",
    });
    expect(within(progress).getByText("Encrypting")).toBeTruthy();
    expect(within(progress).getByText("Confirming")).toBeTruthy();
    expect(within(progress).getByText("Pending")).toBeTruthy();
    expect(within(progress).getByText("Confirmed")).toBeTruthy();
    expect(walletState.writeContract).not.toHaveBeenCalled();

    encryptDeferred.resolve({
      encryptedValues: [ENCRYPTED_AMOUNT],
      inputProof: INPUT_PROOF,
    });
    await waitFor(() =>
      expect(walletState.writeContract).toHaveBeenCalledWith(
        walletState.config,
        {
          address: ADDRESS_TOKEN,
          abi: nodaTokenAbi,
          functionName: "confidentialTransfer",
          args: [ADDRESS_B, ENCRYPTED_AMOUNT, INPUT_PROOF],
          chainId: 97,
        },
      ),
    );
    await waitFor(() => expect(activeStepLabel()).toBe("Confirming"));

    writeDeferred.resolve(HASH_TRANSFER);
    await waitFor(() => expect(activeStepLabel()).toBe("Pending"));
    expect(walletState.waitForTransactionReceipt).toHaveBeenCalledWith(
      walletState.config,
      { hash: HASH_TRANSFER, chainId: 97 },
    );

    receiptDeferred.resolve(loggedReceipt(7n));
    expect(await screen.findByText("Transfer confirmed")).toBeTruthy();
    expect(screen.getByText(/Transfer #7 recorded/)).toBeTruthy();
    const explorerLink = screen.getByRole("link", {
      name: "View transfer in public explorer",
    });
    expect(explorerLink.getAttribute("href")).toBe("/explorer?transfer=7");
    expect(within(progress).queryByText("Failed")).toBeNull();
    expect(activeStepLabel()).toBeNull();
    expect((recipient as HTMLInputElement).value).toBe("");
    expect((amount as HTMLInputElement).value).toBe("");
    expect(screen.getByText(/Select Reveal balance/)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByLabelText("Encrypted value hidden")).toBeTruthy(),
    );
    expect(walletState.decryptEnabled).toBe(false);
    expect(walletState.decryptRefetch).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(walletState.overviewReads).toBeGreaterThanOrEqual(2),
    );
    await waitFor(() =>
      expect(walletState.incomingReads).toBeGreaterThanOrEqual(2),
    );
  });

  it("warns when the amount exceeds the last revealed balance but still allows sending", async () => {
    connect();
    walletState.decryptData = { [BALANCE_HANDLE]: 250_500000n };
    walletState.writeContract = vi.fn(async () => HASH_TRANSFER);
    walletState.waitForTransactionReceipt = vi.fn(async () =>
      loggedReceipt(9n),
    );
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("250.5")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Recipient address"), {
      target: { value: ADDRESS_B },
    });
    fireEvent.change(screen.getByLabelText("Amount to send (nUSDC)"), {
      target: { value: "250.500001" },
    });
    expect(
      await screen.findByText(/more than your last revealed balance/),
    ).toBeTruthy();
    expect(screen.getByText(/the chain moves 0/)).toBeTruthy();
    const send = screen.getByRole("button", {
      name: "Send nUSDC",
    }) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    fireEvent.click(send);

    expect(await screen.findByText(/Transfer #9 recorded/)).toBeTruthy();
    expect(walletState.encrypt).toHaveBeenCalledWith({
      values: [{ type: "euint64", value: 250_500001n }],
      contractAddress: ADDRESS_TOKEN,
      userAddress: ADDRESS_A,
    });
  });

  it("shows a friendly message for ERC7984InvalidReceiver and keeps the form for retry", async () => {
    connect();
    walletState.writeContract = vi.fn(async () => {
      throw new Error("ERC7984InvalidReceiver(address)");
    });
    renderWallet();

    fireEvent.change(await screen.findByLabelText("Recipient address"), {
      target: { value: ADDRESS_B },
    });
    fireEvent.change(screen.getByLabelText("Amount to send (nUSDC)"), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send nUSDC" }));

    expect(await screen.findByText("Transfer failed")).toBeTruthy();
    expect(
      screen.getByText(
        "That recipient cannot receive confidential transfers. Use a different wallet address.",
      ),
    ).toBeTruthy();
    expect(activeStepLabel()).toBe("Failed");
    expect(
      (screen.getByLabelText("Recipient address") as HTMLInputElement).value,
    ).toBe(ADDRESS_B);
    expect(
      (screen.getByLabelText("Amount to send (nUSDC)") as HTMLInputElement)
        .value,
    ).toBe("10");
    expect(screen.getByRole("button", { name: "Send nUSDC" })).toBeTruthy();
    expect(walletState.decryptEnabled).toBe(false);
  });

  it("reports an encryption failure without sending and allows retry", async () => {
    connect();
    walletState.encrypt = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error("boom"), { code: "ENCRYPTION_FAILED" }),
      )
      .mockResolvedValueOnce({
        encryptedValues: [ENCRYPTED_AMOUNT],
        inputProof: INPUT_PROOF,
      });
    walletState.writeContract = vi.fn(async () => HASH_TRANSFER);
    walletState.waitForTransactionReceipt = vi.fn(async () =>
      loggedReceipt(5n),
    );
    renderWallet();

    fireEvent.change(await screen.findByLabelText("Recipient address"), {
      target: { value: ADDRESS_B },
    });
    fireEvent.change(screen.getByLabelText("Amount to send (nUSDC)"), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send nUSDC" }));

    expect(await screen.findByText("Transfer failed")).toBeTruthy();
    expect(
      screen.getByText("The browser could not encrypt the amount. Try again."),
    ).toBeTruthy();
    expect(activeStepLabel()).toBe("Failed");
    expect(walletState.writeContract).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Send nUSDC" }));
    expect(await screen.findByText(/Transfer #5 recorded/)).toBeTruthy();
    expect(walletState.encrypt).toHaveBeenCalledTimes(2);
    expect(walletState.writeContract).toHaveBeenCalledTimes(1);
  });

  it("lists incoming Logged transfers with explorer and screening links", async () => {
    connect();
    walletState.incoming = [
      {
        transferId: 12n,
        from: ADDRESS_B,
        to: ADDRESS_A,
        blockNumber: 200n,
        logIndex: 0,
        transactionHash: HASH_WRAP,
      },
      {
        transferId: 11n,
        from: ADDRESS_TOKEN_2,
        to: ADDRESS_A,
        blockNumber: 150n,
        logIndex: 1,
        transactionHash: HASH_TRANSFER,
      },
    ];
    renderWallet();

    expect(
      await screen.findByRole("heading", { name: "Incoming transfers" }),
    ).toBeTruthy();
    expect(await screen.findByText("Transfer #12")).toBeTruthy();
    expect(screen.getByText("Transfer #11")).toBeTruthy();
    const viewLinks = screen.getAllByRole("link", {
      name: /View transfer #/,
    });
    expect(viewLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/explorer?transfer=12",
      "/explorer?transfer=11",
    ]);
    const screenLinks = screen.getAllByRole("link", {
      name: /Screen transfer #/,
    });
    expect(screenLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/exchange",
      "/exchange",
    ]);
    expect(screen.queryByText("No incoming transfers yet")).toBeNull();
  });

  it("asserts chain 97 before sending any write", async () => {
    await expect(
      mintFaucetUsdc({
        config: walletState.config as never,
        chainId: 1,
        usdcAddress: ADDRESS_USDC,
        account: ADDRESS_A,
      }),
    ).rejects.toBeInstanceOf(WrongChainWriteError);
    await expect(
      approveUsdcForWrap({
        config: walletState.config as never,
        chainId: undefined,
        usdcAddress: ADDRESS_USDC,
        spender: ADDRESS_TOKEN,
        amount: 100_000_000n,
      }),
    ).rejects.toBeInstanceOf(WrongChainWriteError);
    await expect(
      wrapUsdc({
        config: walletState.config as never,
        chainId: 1,
        tokenAddress: ADDRESS_TOKEN,
        account: ADDRESS_A,
        amount: 100_000_000n,
      }),
    ).rejects.toBeInstanceOf(WrongChainWriteError);
    await expect(
      sendConfidentialTransfer({
        config: walletState.config as never,
        chainId: 31337,
        tokenAddress: ADDRESS_TOKEN,
        to: ADDRESS_B,
        encryptedAmount: ENCRYPTED_AMOUNT,
        inputProof: INPUT_PROOF,
      }),
    ).rejects.toBeInstanceOf(WrongChainWriteError);
    await expect(
      requestUnwrap({
        config: walletState.config as never,
        chainId: 1,
        tokenAddress: ADDRESS_TOKEN,
        account: ADDRESS_A,
        encryptedAmount: ENCRYPTED_AMOUNT,
        inputProof: INPUT_PROOF,
      }),
    ).rejects.toBeInstanceOf(WrongChainWriteError);
    await expect(
      finalizeUnwrap({
        config: walletState.config as never,
        chainId: 31337,
        tokenAddress: ADDRESS_TOKEN,
        requestId: REQUEST_ID_A,
        clearAmount: 100_000_000n,
        decryptionProof: DECRYPTION_PROOF,
      }),
    ).rejects.toBeInstanceOf(WrongChainWriteError);
    expect(walletState.writeContract).not.toHaveBeenCalled();
  });
});

describe("unwrap with delay", () => {
  it("rejects empty, zero, negative, malformed, and over-decimal amounts before encrypting", async () => {
    connect();
    renderWallet();

    const input = await screen.findByLabelText("Amount to unwrap (nUSDC)");
    fireEvent.click(screen.getByRole("button", { name: "Request unwrap" }));
    expect(await screen.findByText("Enter an amount to unwrap.")).toBeTruthy();
    expect(walletState.encrypt).not.toHaveBeenCalled();
    expect(walletState.writeContract).not.toHaveBeenCalled();

    const cases = [
      ["0", "Enter an amount greater than zero."],
      ["-5", "Enter an amount greater than zero."],
      ["1.1234567", "Enter a valid amount with up to 6 decimals."],
      ["abc", "Enter a valid amount with up to 6 decimals."],
    ];
    for (const [value, message] of cases) {
      fireEvent.change(input, { target: { value } });
      expect(await screen.findByText(message)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Request unwrap" }));
      expect(walletState.encrypt).not.toHaveBeenCalled();
      expect(walletState.writeContract).not.toHaveBeenCalled();
    }
  });

  it("shows the pending request with unlock time from the on-chain delay and disables finalize until then", async () => {
    connect();
    const nowSeconds = Math.floor(Date.now() / 1000);
    const requestedAt = nowSeconds - 10;
    walletState.overview = { ...walletState.overview, unwrapDelay: 125n };
    walletState.unwraps = [pendingUnwrap({ requestedAt })];
    renderWallet();

    expect(await screen.findByTitle(REQUEST_ID_A)).toBeTruthy();
    expect(screen.getByText(truncateHex(REQUEST_ID_A, 10, 8))).toBeTruthy();
    expect(
      screen.getByText(`Requested ${formatTimestamp(requestedAt)}`),
    ).toBeTruthy();
    expect(screen.getByText(formatTimestamp(requestedAt + 125))).toBeTruthy();
    expect(screen.getByText(/Waiting, unlocks in \d{2}:\d{2}/)).toBeTruthy();
    expect(screen.queryByText("Ready to finalize")).toBeNull();
    const finalize = screen.getByRole("button", {
      name: "Finalize unwrap",
    }) as HTMLButtonElement;
    expect(finalize.disabled).toBe(true);
    expect(walletState.decryptPublic).not.toHaveBeenCalled();
    expect(walletState.writeContract).not.toHaveBeenCalled();
  });

  it("refreshes the unlock countdown on a timer without refetching wallet data", async () => {
    connect();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    try {
      walletState.overview = { ...walletState.overview, unwrapDelay: 600n };
      walletState.unwraps = [pendingUnwrap({ requestedAt: 1_800_000_000 })];
      renderWallet();

      expect(await screen.findByText("Waiting, unlocks in 10:00")).toBeTruthy();
      const readsBefore = walletState.unwrapReads;
      nowSpy.mockReturnValue(1_800_000_001_000);
      await waitFor(
        () =>
          expect(screen.getByText("Waiting, unlocks in 09:59")).toBeTruthy(),
        { timeout: 2500 },
      );
      expect(walletState.unwrapReads).toBe(readsBefore);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("encrypts, requests unwrap with self as recipient, parses UnwrapRequested, and refreshes lists", async () => {
    connect();
    const encryptDeferred = deferred<{
      encryptedValues: string[];
      inputProof: string;
    }>();
    walletState.encrypt = vi.fn(() => encryptDeferred.promise);
    const writeDeferred = deferred<string>();
    const receiptDeferred =
      deferred<ReturnType<typeof unwrapRequestedReceipt>>();
    walletState.writeContract = vi.fn(() => writeDeferred.promise);
    walletState.waitForTransactionReceipt = vi.fn(
      () => receiptDeferred.promise,
    );
    renderWallet();

    const amount = await screen.findByLabelText("Amount to unwrap (nUSDC)");
    fireEvent.change(amount, { target: { value: "12.345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Request unwrap" }));

    expect(walletState.encrypt).toHaveBeenCalledWith({
      values: [{ type: "euint64", value: 12_345_678n }],
      contractAddress: ADDRESS_TOKEN,
      userAddress: ADDRESS_A,
    });
    expect(
      screen.getByText("Encrypting the amount in your browser"),
    ).toBeTruthy();
    expect(activeStepLabel()).toBe("Encrypting");
    expect(
      (
        screen.getByRole("button", {
          name: "Encrypting...",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(walletState.writeContract).not.toHaveBeenCalled();

    encryptDeferred.resolve({
      encryptedValues: [ENCRYPTED_AMOUNT],
      inputProof: INPUT_PROOF,
    });
    await waitFor(() =>
      expect(walletState.writeContract).toHaveBeenCalledWith(
        walletState.config,
        {
          address: ADDRESS_TOKEN,
          abi: nodaTokenAbi,
          functionName: "unwrap",
          args: [ADDRESS_A, ADDRESS_A, ENCRYPTED_AMOUNT, INPUT_PROOF],
          chainId: 97,
        },
      ),
    );
    await waitFor(() => expect(activeStepLabel()).toBe("Confirming"));
    expect(
      screen.getByText("Confirm the unwrap request in your wallet"),
    ).toBeTruthy();

    writeDeferred.resolve(HASH_UNWRAP);
    await waitFor(() => expect(activeStepLabel()).toBe("Pending"));
    expect(walletState.waitForTransactionReceipt).toHaveBeenCalledWith(
      walletState.config,
      { hash: HASH_UNWRAP, chainId: 97 },
    );

    walletState.unwraps = [
      pendingUnwrap({ requestedAt: Math.floor(Date.now() / 1000) }),
    ];
    receiptDeferred.resolve(unwrapRequestedReceipt());
    expect(await screen.findByText("Unwrap requested")).toBeTruthy();
    expect(screen.getByText(/is pending in the list below/)).toBeTruthy();
    expect(
      screen.getAllByText(truncateHex(REQUEST_ID_A, 10, 8)).length,
    ).toBeGreaterThanOrEqual(2);
    expect(activeStepLabel()).toBeNull();
    expect((amount as HTMLInputElement).value).toBe("");
    expect(screen.getByText(/Select Reveal balance/)).toBeTruthy();
    await waitFor(() =>
      expect(walletState.unwrapReads).toBeGreaterThanOrEqual(2),
    );
    await waitFor(() =>
      expect(walletState.overviewReads).toBeGreaterThanOrEqual(2),
    );
  });

  it("finalizes a matured unwrap with public decryption, releases USDC, and removes the request", async () => {
    connect();
    const nowSeconds = Math.floor(Date.now() / 1000);
    walletState.overview = {
      ...walletState.overview,
      unwrapDelay: 600n,
      usdcBalance: 1_500_000_000n,
    };
    walletState.unwraps = [pendingUnwrap({ requestedAt: nowSeconds - 1000 })];
    const decryptDeferred = deferred<{
      clearValues: Record<string, bigint>;
      abiEncodedClearValues: string;
      decryptionProof: string;
    }>();
    walletState.decryptPublic = vi.fn(() => decryptDeferred.promise);
    const writeDeferred = deferred<string>();
    const receiptDeferred = deferred<{ status: "success" }>();
    walletState.writeContract = vi.fn(() => writeDeferred.promise);
    walletState.waitForTransactionReceipt = vi.fn(
      () => receiptDeferred.promise,
    );
    renderWallet();

    expect(await screen.findByText("Ready to finalize")).toBeTruthy();
    const finalize = screen.getByRole("button", {
      name: "Finalize unwrap",
    }) as HTMLButtonElement;
    expect(finalize.disabled).toBe(false);
    fireEvent.click(finalize);

    expect(walletState.decryptPublic).toHaveBeenCalledWith([REQUEST_ID_A]);
    expect(
      (
        screen.getByRole("button", {
          name: "Decrypting...",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      screen.getByText("Decrypting the unwrap amount with the relayer."),
    ).toBeTruthy();

    decryptDeferred.resolve({
      clearValues: { [REQUEST_ID_A]: 250_000_000n },
      abiEncodedClearValues: "0x",
      decryptionProof: DECRYPTION_PROOF,
    });
    await waitFor(() =>
      expect(walletState.writeContract).toHaveBeenCalledWith(
        walletState.config,
        {
          address: ADDRESS_TOKEN,
          abi: nodaTokenAbi,
          functionName: "finalizeUnwrap",
          args: [REQUEST_ID_A, 250_000_000n, DECRYPTION_PROOF],
          chainId: 97,
        },
      ),
    );
    expect(
      screen.getByRole("button", { name: "Confirm in wallet" }),
    ).toBeTruthy();

    writeDeferred.resolve(HASH_FINALIZE);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Finalizing..." }),
      ).toBeTruthy(),
    );
    expect(walletState.waitForTransactionReceipt).toHaveBeenCalledWith(
      walletState.config,
      { hash: HASH_FINALIZE, chainId: 97 },
    );

    walletState.overview = {
      ...walletState.overview,
      usdcBalance: 1_750_000_000n,
    };
    walletState.unwraps = [];
    receiptDeferred.resolve({ status: "success" });

    expect(await screen.findByText("Unwrap finalized")).toBeTruthy();
    expect(
      screen.getByText(/250 nUSDC burned and 250 USDC released/),
    ).toBeTruthy();
    expect(screen.queryByText("Ready to finalize")).toBeNull();
    expect(await screen.findByText("No pending unwraps")).toBeTruthy();
    await waitFor(() =>
      expect(walletState.overviewReads).toBeGreaterThanOrEqual(2),
    );
    expect(screen.getAllByText("1,750").length).toBeGreaterThan(0);
  });

  it("handles a zero-burn finalize without breaking the list", async () => {
    connect();
    const nowSeconds = Math.floor(Date.now() / 1000);
    walletState.unwraps = [pendingUnwrap({ requestedAt: nowSeconds - 1000 })];
    walletState.decryptPublic = vi.fn(async () => ({
      clearValues: { [REQUEST_ID_A]: 0n },
      abiEncodedClearValues: "0x",
      decryptionProof: DECRYPTION_PROOF,
    }));
    walletState.writeContract = vi.fn(async () => HASH_FINALIZE);
    walletState.waitForTransactionReceipt = vi.fn(async () => ({
      status: "success",
    }));
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Finalize unwrap" }),
    );
    await waitFor(() =>
      expect(walletState.writeContract).toHaveBeenCalledWith(
        walletState.config,
        {
          address: ADDRESS_TOKEN,
          abi: nodaTokenAbi,
          functionName: "finalizeUnwrap",
          args: [REQUEST_ID_A, 0n, DECRYPTION_PROOF],
          chainId: 97,
        },
      ),
    );
    expect(await screen.findByText("Unwrap finalized")).toBeTruthy();
    expect(screen.getByText(/finalized with 0 USDC released/)).toBeTruthy();
    expect(screen.getByText(/nothing was burned/)).toBeTruthy();
    expect(screen.queryByText("Ready to finalize")).toBeNull();
    expect(screen.getByText("No pending unwraps")).toBeTruthy();
  });

  it("shows council-held requests with a retry status action and blocks finalize", async () => {
    connect();
    const nowSeconds = Math.floor(Date.now() / 1000);
    walletState.unwraps = [
      pendingUnwrap({ requestedAt: nowSeconds - 1000, held: true }),
    ];
    renderWallet();

    expect(await screen.findByText("Held by council")).toBeTruthy();
    expect(screen.getByText(/council placed this unwrap on hold/)).toBeTruthy();
    const finalize = screen.getByRole("button", {
      name: "Finalize unwrap",
    }) as HTMLButtonElement;
    expect(finalize.disabled).toBe(true);
    const readsBefore = walletState.unwrapReads;
    walletState.unwraps = [];
    fireEvent.click(screen.getByRole("button", { name: "Retry status" }));
    expect(await screen.findByText("No pending unwraps")).toBeTruthy();
    expect(walletState.unwrapReads).toBeGreaterThan(readsBefore);
    expect(walletState.decryptPublic).not.toHaveBeenCalled();
    expect(walletState.writeContract).not.toHaveBeenCalled();
  });

  it("surfaces the UnwrapHeld revert reason on finalize and offers retry", async () => {
    connect();
    const nowSeconds = Math.floor(Date.now() / 1000);
    walletState.unwraps = [pendingUnwrap({ requestedAt: nowSeconds - 1000 })];
    walletState.decryptPublic = vi.fn(async () => ({
      clearValues: { [REQUEST_ID_A]: 100_000_000n },
      abiEncodedClearValues: "0x",
      decryptionProof: DECRYPTION_PROOF,
    }));
    walletState.writeContract = vi.fn(async () => {
      throw {
        name: "ContractFunctionExecutionError",
        cause: { data: { errorName: "UnwrapHeld", args: [REQUEST_ID_A] } },
      };
    });
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Finalize unwrap" }),
    );
    expect(await screen.findByText("Finalize failed")).toBeTruthy();
    expect(screen.getByText(/UnwrapHeld/)).toBeTruthy();
    expect(screen.getByText(/Wait for the council to release/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText("Unwrap finalized")).toBeNull();
  });

  it("shows a pending unwrap read error with retry", async () => {
    connect();
    walletState.unwrapError = new Error("RPC down");
    renderWallet();

    expect(
      await screen.findByText("Could not read pending unwraps"),
    ).toBeTruthy();
    walletState.unwrapError = null;
    walletState.unwraps = [
      pendingUnwrap({
        requestedAt: Math.floor(Date.now() / 1000) - 1000,
      }),
    ];
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Ready to finalize")).toBeTruthy();
  });
});

describe("return dirty", () => {
  it("renders the clean my wallet explanation and exact action without asking for an amount or decrypting", async () => {
    connect();
    renderWallet();

    const card = await screen.findByRole("region", {
      name: "Clean my wallet",
    });
    expect(
      within(card).getByText(
        "If you received tainted funds, you can move the tainted portion to the quarantine address. You keep your clean funds.",
      ),
    ).toBeTruthy();
    expect(
      within(card).getByRole("button", { name: "Return dirty" }),
    ).toBeTruthy();
    expect(within(card).queryByRole("textbox")).toBeNull();
    expect(
      within(card).getByText(/never shows the tainted amount/),
    ).toBeTruthy();
    await waitFor(() =>
      expect(walletState.taintHintReads).toBeGreaterThanOrEqual(1),
    );
    expect(within(card).queryByText("Public trace hint")).toBeNull();
    expect(walletState.encrypt).not.toHaveBeenCalled();
    expect(walletState.decryptEnabled).toBe(false);
    expect(walletState.grantPermit).not.toHaveBeenCalled();
    expect(walletState.writeContract).not.toHaveBeenCalled();
  });

  it("calls returnDirty with chain 97, shows TxStatus steps, prevents double submit, parses DirtyReturned, and resets the revealed balance", async () => {
    connect();
    walletState.decryptData = { [BALANCE_HANDLE]: 500_000000n };
    const writeDeferred = deferred<string>();
    const receiptDeferred = deferred<ReturnType<typeof dirtyReturnedReceipt>>();
    walletState.writeContract = vi.fn(() => writeDeferred.promise);
    walletState.waitForTransactionReceipt = vi.fn(
      () => receiptDeferred.promise,
    );
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Reveal balance" }),
    );
    expect(await screen.findByText("500")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Return dirty" }));

    expect(walletState.writeContract).toHaveBeenCalledWith(walletState.config, {
      address: ADDRESS_TOKEN,
      abi: nodaTokenAbi,
      functionName: "returnDirty",
      args: [],
      chainId: 97,
    });
    expect(activeStepLabel()).toBe("Confirming");
    const confirming = screen.getByRole("button", {
      name: "Confirm in wallet",
    }) as HTMLButtonElement;
    expect(confirming.disabled).toBe(true);
    expect(
      screen.getByText("Confirm the Return dirty transaction in your wallet"),
    ).toBeTruthy();
    fireEvent.click(confirming);
    expect(walletState.writeContract).toHaveBeenCalledTimes(1);

    writeDeferred.resolve(HASH_RETURN_DIRTY);
    await waitFor(() => expect(activeStepLabel()).toBe("Pending"));
    expect(screen.getByRole("button", { name: "Returning..." })).toHaveProperty(
      "disabled",
      true,
    );
    expect(walletState.waitForTransactionReceipt).toHaveBeenCalledWith(
      walletState.config,
      { hash: HASH_RETURN_DIRTY, chainId: 97 },
    );

    receiptDeferred.resolve(dirtyReturnedReceipt(7n));
    expect(
      await screen.findByText(
        "Tainted funds moved to quarantine (transfer #7)",
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "View transfer in public explorer" })
        .getAttribute("href"),
    ).toBe("/explorer?transfer=7");
    expect(screen.getByText("Confirmed")).toBeTruthy();
    expect(activeStepLabel()).toBeNull();
    expect(screen.getByText(/Select Reveal balance/)).toBeTruthy();

    await waitFor(() =>
      expect(screen.getByLabelText("Encrypted value hidden")).toBeTruthy(),
    );
    expect(screen.queryByText("500")).toBeNull();
    expect(walletState.decryptEnabled).toBe(false);
    await waitFor(() =>
      expect(walletState.overviewReads).toBeGreaterThanOrEqual(2),
    );
    expect(screen.getByRole("button", { name: "Return dirty" })).toBeTruthy();
  });

  it("shows a clean wallet no-op success without an explorer link", async () => {
    connect();
    walletState.writeContract = vi.fn(async () => HASH_RETURN_DIRTY);
    walletState.waitForTransactionReceipt = vi.fn(async () => ({
      status: "success",
      logs: [],
    }));
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Return dirty" }),
    );

    expect(await screen.findByText("No tainted funds to return")).toBeTruthy();
    expect(screen.getByText("No tainted funds")).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "View transfer in public explorer" }),
    ).toBeNull();
    expect(screen.getByText("Confirmed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Return dirty" })).toBeTruthy();
  });

  it("surfaces a revert reason and allows retry", async () => {
    connect();
    walletState.writeContract = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("Execution reverted with reason: quarantine unavailable"),
      )
      .mockResolvedValueOnce(HASH_RETURN_DIRTY);
    walletState.waitForTransactionReceipt = vi.fn(async () =>
      dirtyReturnedReceipt(8n),
    );
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Return dirty" }),
    );

    expect(await screen.findByText("Return dirty failed")).toBeTruthy();
    expect(
      screen.getByText(
        "The contract rejected Return dirty: quarantine unavailable. Nothing was moved.",
      ),
    ).toBeTruthy();
    const retry = screen.getByRole("button", {
      name: "Return dirty",
    }) as HTMLButtonElement;
    expect(retry.disabled).toBe(false);

    fireEvent.click(retry);
    expect(
      await screen.findByText(
        "Tainted funds moved to quarantine (transfer #8)",
      ),
    ).toBeTruthy();
    expect(walletState.writeContract).toHaveBeenCalledTimes(2);
  });

  it("reports a reverted receipt with return dirty copy and keeps retry available", async () => {
    connect();
    walletState.writeContract = vi.fn(async () => HASH_RETURN_DIRTY);
    walletState.waitForTransactionReceipt = vi.fn(async () => ({
      status: "reverted",
    }));
    renderWallet();

    fireEvent.click(
      await screen.findByRole("button", { name: "Return dirty" }),
    );

    expect(await screen.findByText("Return dirty failed")).toBeTruthy();
    expect(
      screen.getByText(
        "The Return dirty transaction reverted on-chain. Nothing was moved. Try again.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Return dirty" })).toBeTruthy();
  });

  it("shows a public trace hint only when public case or trace data matches an incoming transfer", async () => {
    connect();
    walletState.taintHint = { transferId: 12n, source: "trace" };
    renderWallet();

    const card = await screen.findByRole("region", {
      name: "Clean my wallet",
    });
    expect(
      await within(card).findByText(
        /Incoming transfer #12 appears in a public trace/,
      ),
    ).toBeTruthy();
    expect(within(card).getByText("Public trace hint")).toBeTruthy();
    expect(within(card).getByText(/uses only public chain data/)).toBeTruthy();
  });

  it("parses DirtyReturned logs and returns null for clean no-op receipts", () => {
    expect(parseDirtyReturned(dirtyReturnedReceipt(7n).logs as never)).toEqual({
      from: ADDRESS_A,
      quarantine: ADDRESS_QUARANTINE,
      transferId: 7n,
    });
    expect(parseDirtyReturned([])).toBeNull();
    expect(parseDirtyReturned(loggedReceipt(9n).logs as never)).toBeNull();
  });

  it("asserts chain 97 before calling returnDirty", async () => {
    await expect(
      returnDirty({
        config: walletState.config as never,
        chainId: 31337,
        tokenAddress: ADDRESS_TOKEN,
      }),
    ).rejects.toBeInstanceOf(WrongChainWriteError);
    expect(walletState.writeContract).not.toHaveBeenCalled();
  });

  it("proves clean to a third-party verifier with TxStatus states and a copyable summary", async () => {
    connect();
    const writeDeferred = deferred<string>();
    const receiptDeferred = deferred<ReturnType<typeof cleanProofReceipt>>();
    walletState.writeContract = vi.fn(() => writeDeferred.promise);
    walletState.waitForTransactionReceipt = vi.fn(
      () => receiptDeferred.promise,
    );
    renderWallet();

    const card = await screen.findByRole("region", { name: "Prove clean" });
    expect(
      within(card).getByText(
        "Your verifier can decrypt only this yes/no answer. Nobody learns your balance or dirty amount. To check your own status, prove clean to your own address first.",
      ),
    ).toBeTruthy();
    expect(
      within(card).getByText(
        "This proof applies to the moment it was created. Only the verifier can decrypt the result.",
      ),
    ).toBeTruthy();
    expect(within(card).queryByText("1,500")).toBeNull();
    expect(within(card).queryByText("1,234.56")).toBeNull();

    const input = within(card).getByLabelText("Verifier address");
    fireEvent.change(input, { target: { value: ADDRESS_B } });
    fireEvent.click(within(card).getByRole("button", { name: "Prove clean" }));

    expect(walletState.writeContract).toHaveBeenCalledWith(walletState.config, {
      address: ADDRESS_TOKEN,
      abi: nodaTokenAbi,
      functionName: "proveClean",
      args: [ADDRESS_B],
      chainId: 97,
    });
    expect(activeStepLabel()).toBe("Confirming");
    const confirming = within(card).getByRole("button", {
      name: "Confirm in wallet",
    }) as HTMLButtonElement;
    expect(confirming.disabled).toBe(true);
    expect(
      within(card).getByText(
        "Confirm the Prove clean transaction in your wallet",
      ),
    ).toBeTruthy();
    fireEvent.click(confirming);
    expect(walletState.writeContract).toHaveBeenCalledTimes(1);

    writeDeferred.resolve(HASH_PROOF);
    await waitFor(() => expect(activeStepLabel()).toBe("Pending"));
    expect(
      within(card).getByRole("button", { name: "Proving..." }),
    ).toHaveProperty("disabled", true);
    expect(
      within(card).getByText("Waiting for proof confirmation"),
    ).toBeTruthy();
    expect(walletState.waitForTransactionReceipt).toHaveBeenCalledWith(
      walletState.config,
      { hash: HASH_PROOF, chainId: 97 },
    );

    receiptDeferred.resolve(
      cleanProofReceipt({ owner: ADDRESS_A, verifier: ADDRESS_B }),
    );
    expect(await within(card).findByText("Proof issued")).toBeTruthy();
    expect(within(card).getByText("Confirmed")).toBeTruthy();
    expect(within(card).getByTitle(ADDRESS_A)).toBeTruthy();
    expect(within(card).getByTitle(ADDRESS_B)).toBeTruthy();
    expect(within(card).getByTitle(CLEAN_HANDLE)).toBeTruthy();
    expect(within(card).getByTitle(HASH_PROOF)).toBeTruthy();
    expect(
      within(card).getByText(/You proved to another address/),
    ).toBeTruthy();
    expect(
      within(card).queryByRole("button", { name: "Decrypt result" }),
    ).toBeNull();
    expect(walletState.grantPermit).not.toHaveBeenCalled();
    expect(walletState.decryptEnabled).toBe(false);

    const clipboard = navigator.clipboard.writeText as ReturnType<typeof vi.fn>;
    fireEvent.click(
      within(card).getByRole("button", {
        name: `Copy address ${truncateHex(ADDRESS_A)}`,
      }),
    );
    expect(clipboard).toHaveBeenCalledWith(ADDRESS_A);
    fireEvent.click(
      within(card).getByRole("button", {
        name: `Copy address ${truncateHex(ADDRESS_B)}`,
      }),
    );
    expect(clipboard).toHaveBeenCalledWith(ADDRESS_B);
    fireEvent.click(
      within(card).getByRole("button", {
        name: `Copy handle ${truncateHex(CLEAN_HANDLE)}`,
      }),
    );
    expect(clipboard).toHaveBeenCalledWith(CLEAN_HANDLE);
    fireEvent.click(
      within(card).getByRole("button", {
        name: `Copy transaction hash ${truncateHex(HASH_PROOF)}`,
      }),
    );
    expect(clipboard).toHaveBeenCalledWith(HASH_PROOF);

    await waitFor(() =>
      expect(walletState.proofReads).toBeGreaterThanOrEqual(2),
    );
  });

  it("defaults the verifier to the Exchange persona in demo mode and fills the connected address on request", async () => {
    savePersonaAssignments(97, { exchange: ADDRESS_B });
    connect();
    renderWallet();

    const card = await screen.findByRole("region", { name: "Prove clean" });
    const input = within(card).getByLabelText(
      "Verifier address",
    ) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe(ADDRESS_B));

    fireEvent.click(
      within(card).getByRole("button", { name: "Use my address" }),
    );
    expect(input.value).toBe(ADDRESS_A);
    expect(within(card).getByText(/Self-proof:/)).toBeTruthy();
  });

  it("validates the verifier address and maps InvalidVerifier to friendly copy", async () => {
    connect();
    walletState.writeContract = vi.fn(async () => {
      throw { cause: { data: { errorName: "InvalidVerifier" } } };
    });
    renderWallet();

    const card = await screen.findByRole("region", { name: "Prove clean" });
    const input = within(card).getByLabelText("Verifier address");
    fireEvent.click(within(card).getByRole("button", { name: "Prove clean" }));
    expect(
      await within(card).findByText("Enter a verifier address."),
    ).toBeTruthy();
    expect(walletState.writeContract).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "not-an-address" } });
    expect(
      await within(card).findByText("Enter a valid wallet address."),
    ).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Prove clean" }));
    expect(walletState.writeContract).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: zeroAddress } });
    expect(
      await within(card).findByText(
        "Enter a verifier address other than zero.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Prove clean" }));
    expect(walletState.writeContract).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: ADDRESS_B } });
    fireEvent.click(within(card).getByRole("button", { name: "Prove clean" }));
    expect(await within(card).findByText("Prove clean failed")).toBeTruthy();
    expect(
      within(card).getByText(
        "The contract rejected the verifier with InvalidVerifier: enter a non-zero verifier address.",
      ),
    ).toBeTruthy();
    expect(
      within(card).getByRole("button", { name: "Prove clean" }),
    ).toBeTruthy();
  });

  it("allows an explicit decrypt after a self-proof success", async () => {
    connect();
    walletState.hasPermitData = true;
    walletState.decryptData = { [CLEAN_HANDLE]: true };
    walletState.writeContract = vi.fn(async () => HASH_PROOF);
    walletState.waitForTransactionReceipt = vi.fn(async () =>
      cleanProofReceipt({ owner: ADDRESS_A, verifier: ADDRESS_A }),
    );
    renderWallet();

    const card = await screen.findByRole("region", { name: "Prove clean" });
    fireEvent.click(
      within(card).getByRole("button", { name: "Use my address" }),
    );
    const input = within(card).getByLabelText(
      "Verifier address",
    ) as HTMLInputElement;
    expect(input.value).toBe(ADDRESS_A);
    fireEvent.click(within(card).getByRole("button", { name: "Prove clean" }));
    expect(await within(card).findByText("Proof issued")).toBeTruthy();
    expect(
      within(card).getByText(/Self-proof: this wallet is the verifier/),
    ).toBeTruthy();
    expect(within(card).queryByText("Clean result")).toBeNull();
    expect(walletState.decryptEnabled).toBe(false);
    expect(walletState.grantPermit).not.toHaveBeenCalled();

    fireEvent.click(
      within(card).getByRole("button", { name: "Decrypt result" }),
    );
    expect(await within(card).findByText("Clean result")).toBeTruthy();
    expect(
      within(card).getByText(/taint was within the dust limit/),
    ).toBeTruthy();
    expect(walletState.grantPermit).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(walletState.decryptInputs).toContainEqual({
        encryptedValue: CLEAN_HANDLE,
        contractAddress: ADDRESS_TOKEN,
      }),
    );
  });

  it("lists incoming proof events for the verifier and decrypts only after an explicit action", async () => {
    connect();
    walletState.hasPermitData = false;
    let resolveGrant: () => void = () => {};
    walletState.grantPermit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveGrant = resolve;
        }),
    );
    walletState.incomingProofs = [
      {
        owner: ADDRESS_B,
        verifier: ADDRESS_A,
        clean: CLEAN_HANDLE,
        blockNumber: 100n,
        logIndex: 0,
        transactionHash: HASH_PROOF,
      },
    ];
    const view = renderWallet();

    const card = await screen.findByRole("region", { name: "Prove clean" });
    const list = await within(card).findByRole("list", {
      name: "Incoming proofs",
    });
    const row = within(list).getAllByRole("listitem")[0];
    expect(within(row).getByTitle(ADDRESS_B)).toBeTruthy();
    expect(within(row).getByTitle(CLEAN_HANDLE)).toBeTruthy();
    expect(within(row).getByTitle(HASH_PROOF)).toBeTruthy();
    expect(within(row).getByText("Block 100")).toBeTruthy();
    expect(walletState.decryptEnabled).toBe(false);
    expect(walletState.grantPermit).not.toHaveBeenCalled();

    fireEvent.click(
      within(row).getByRole("button", { name: "Decrypt result" }),
    );
    await waitFor(() =>
      expect(walletState.grantPermit).toHaveBeenCalledWith([ADDRESS_TOKEN]),
    );
    expect(within(row).getByText("Waiting for permit signature")).toBeTruthy();
    expect(
      within(row).getByRole("button", { name: "Waiting for permit..." }),
    ).toHaveProperty("disabled", true);
    expect(walletState.decryptEnabled).toBe(false);

    resolveGrant();
    await waitFor(() =>
      expect(within(row).getByText("Decrypting proof")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(walletState.decryptInputs).toContainEqual({
        encryptedValue: CLEAN_HANDLE,
        contractAddress: ADDRESS_TOKEN,
      }),
    );

    walletState.decryptData = { [CLEAN_HANDLE]: true };
    view.rerender();
    expect(await within(row).findByText("Clean result")).toBeTruthy();
    expect(within(row).getByText(/within the dust limit/)).toBeTruthy();

    walletState.decryptData = { [CLEAN_HANDLE]: false };
    view.rerender();
    expect(await within(row).findByText("Tainted result")).toBeTruthy();
    expect(within(row).getByText(/above the dust limit/)).toBeTruthy();
  });

  it("shows a decrypt failure for a non-verifier and retries after recovery", async () => {
    connect();
    walletState.hasPermitData = true;
    walletState.incomingProofs = [
      {
        owner: ADDRESS_B,
        verifier: ADDRESS_A,
        clean: CLEAN_HANDLE,
        blockNumber: 100n,
        logIndex: 0,
        transactionHash: HASH_PROOF,
      },
    ];
    const view = renderWallet();

    const card = await screen.findByRole("region", { name: "Prove clean" });
    const list = await within(card).findByRole("list", {
      name: "Incoming proofs",
    });
    const row = within(list).getAllByRole("listitem")[0];
    fireEvent.click(
      within(row).getByRole("button", { name: "Decrypt result" }),
    );
    await waitFor(() =>
      expect(within(row).getByText("Decrypting proof")).toBeTruthy(),
    );

    walletState.decryptIsError = true;
    view.rerender();
    expect(
      await within(row).findByText("Could not decrypt proof"),
    ).toBeTruthy();
    expect(
      within(row).getByText(/Only the verifier can read the result/),
    ).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Try again" })).toBeTruthy();

    walletState.decryptRefetch.mockImplementation(async () => {
      walletState.decryptIsError = false;
      walletState.decryptData = { [CLEAN_HANDLE]: false };
      return {};
    });
    fireEvent.click(within(row).getByRole("button", { name: "Try again" }));
    expect(await within(row).findByText("Tainted result")).toBeTruthy();
    expect(walletState.decryptRefetch).toHaveBeenCalled();
  });

  it("shows incoming proof read errors with retry and an empty state", async () => {
    connect();
    walletState.proofError = new Error("RPC down");
    renderWallet();

    const card = await screen.findByRole("region", { name: "Prove clean" });
    expect(
      await within(card).findByText("Could not read incoming proofs"),
    ).toBeTruthy();
    walletState.proofError = null;
    fireEvent.click(within(card).getByRole("button", { name: "Try again" }));
    expect(
      await within(card).findByText("No incoming proofs yet"),
    ).toBeTruthy();
  });

  it("does not list or offer decryption for proofs where the connected account is not the verifier", async () => {
    connect(ADDRESS_C);
    walletState.incomingProofs = [
      {
        owner: ADDRESS_B,
        verifier: ADDRESS_A,
        clean: CLEAN_HANDLE,
        blockNumber: 100n,
        logIndex: 0,
        transactionHash: HASH_PROOF,
      },
    ];
    renderWallet();

    expect(await screen.findByText("No incoming proofs yet")).toBeTruthy();
    const card = screen.getByRole("region", { name: "Prove clean" });
    expect(
      within(card).queryByRole("list", { name: "Incoming proofs" }),
    ).toBeNull();
    expect(
      within(card).queryByRole("button", { name: "Decrypt result" }),
    ).toBeNull();
    expect(walletState.decryptEnabled).toBe(false);
    expect(walletState.grantPermit).not.toHaveBeenCalled();
  });
});

describe("prove clean helpers", () => {
  it("validates verifier addresses and normalizes casing", () => {
    expect(validateVerifierAddress("  ")).toEqual({
      address: null,
      error: "Enter a verifier address.",
    });
    expect(validateVerifierAddress("0x123").error).toBe(
      "Enter a valid wallet address.",
    );
    expect(validateVerifierAddress(zeroAddress).error).toBe(
      "Enter a verifier address other than zero.",
    );
    const lowercase = "0x00000000000000000000000000000000000000ab";
    const valid = validateVerifierAddress(`  ${lowercase}  `);
    expect(valid.error).toBeNull();
    expect(valid.address?.toLowerCase()).toBe(lowercase);
  });

  it("parses CleanProof logs and ignores empty or unrelated logs", () => {
    expect(parseCleanProof(cleanProofReceipt().logs as never)).toEqual({
      owner: ADDRESS_A,
      verifier: ADDRESS_B,
      clean: CLEAN_HANDLE,
    });
    expect(parseCleanProof([])).toBeNull();
    expect(parseCleanProof(undefined)).toBeNull();
    expect(parseCleanProof(loggedReceipt(2n).logs as never)).toBeNull();
  });

  it("asserts chain 97 and rejects a zero verifier before writing", async () => {
    await expect(
      proveClean({
        config: walletState.config as never,
        chainId: 31337,
        tokenAddress: ADDRESS_TOKEN,
        verifier: ADDRESS_B,
      }),
    ).rejects.toBeInstanceOf(WrongChainWriteError);
    await expect(
      proveClean({
        config: walletState.config as never,
        chainId: 97,
        tokenAddress: ADDRESS_TOKEN,
        verifier: zeroAddress,
      }),
    ).rejects.toBeInstanceOf(InvalidVerifierError);
    expect(walletState.writeContract).not.toHaveBeenCalled();
  });

  it("writes proveClean, returns the parsed proof, and maps receipt reverts", async () => {
    walletState.writeContract = vi.fn(async () => HASH_PROOF);
    walletState.waitForTransactionReceipt = vi.fn(async () =>
      cleanProofReceipt(),
    );
    const onSubmitted = vi.fn();

    const result = await proveClean({
      config: walletState.config as never,
      chainId: 97,
      tokenAddress: ADDRESS_TOKEN,
      verifier: ADDRESS_B,
      onSubmitted,
    });

    expect(walletState.writeContract).toHaveBeenCalledWith(walletState.config, {
      address: ADDRESS_TOKEN,
      abi: nodaTokenAbi,
      functionName: "proveClean",
      args: [ADDRESS_B],
      chainId: 97,
    });
    expect(onSubmitted).toHaveBeenCalledWith(HASH_PROOF);
    expect(result).toEqual({
      hash: HASH_PROOF,
      proof: {
        owner: ADDRESS_A,
        verifier: ADDRESS_B,
        clean: CLEAN_HANDLE,
      },
    });

    walletState.waitForTransactionReceipt = vi.fn(async () => ({
      status: "reverted",
    }));
    await expect(
      proveClean({
        config: walletState.config as never,
        chainId: 97,
        tokenAddress: ADDRESS_TOKEN,
        verifier: ADDRESS_B,
      }),
    ).rejects.toBeInstanceOf(ProveCleanRevertedError);
  });

  it("reads boolean proof results from common clear value shapes", () => {
    expect(clearValueToBoolean(true)).toBe(true);
    expect(clearValueToBoolean(false)).toBe(false);
    expect(clearValueToBoolean(1n)).toBe(true);
    expect(clearValueToBoolean(0n)).toBe(false);
    expect(clearValueToBoolean(1)).toBe(true);
    expect(clearValueToBoolean(0)).toBe(false);
    expect(clearValueToBoolean("TRUE")).toBe(true);
    expect(clearValueToBoolean("false")).toBe(false);
    expect(clearValueToBoolean("1")).toBe(true);
    expect(clearValueToBoolean("0")).toBe(false);
    expect(clearValueToBoolean(2n)).toBeNull();
    expect(clearValueToBoolean("maybe")).toBeNull();
    expect(clearValueToBoolean(undefined)).toBeNull();
    expect(clearValueToBoolean(null)).toBeNull();
  });
});

describe("transfer validation helpers", () => {
  it("accepts self-transfer and rejects empty, malformed, zero, and token recipients", () => {
    expect(validateTransferRecipient("  ", ADDRESS_TOKEN).error).toBe(
      "Enter a recipient address.",
    );
    expect(validateTransferRecipient("0x123", ADDRESS_TOKEN).error).toBe(
      "Enter a valid wallet address.",
    );
    expect(validateTransferRecipient(zeroAddress, ADDRESS_TOKEN).error).toBe(
      "Enter a recipient address other than zero.",
    );
    expect(validateTransferRecipient(ADDRESS_TOKEN, ADDRESS_TOKEN).error).toBe(
      "The token contract cannot receive confidential transfers.",
    );
    expect(validateTransferRecipient(ADDRESS_A, ADDRESS_TOKEN)).toEqual({
      address: ADDRESS_A,
      error: null,
    });
  });

  it("parses 6-decimal amounts and warns above the last revealed balance", () => {
    expect(validateTransferAmount("", null).error).toBe(
      "Enter an amount to send.",
    );
    expect(validateTransferAmount("0", null).error).toBe(
      "Enter an amount greater than zero.",
    );
    expect(validateTransferAmount("-1", null).error).toBe(
      "Enter an amount greater than zero.",
    );
    expect(validateTransferAmount("1.1234567", null).error).toBe(
      "Enter a valid amount with up to 6 decimals.",
    );
    expect(validateTransferAmount("18446744073710", null).error).toBe(
      "Enter an amount that fits the token's 64-bit range.",
    );
    expect(validateTransferAmount("1.25", null)).toEqual({
      amount: 1_250_000n,
      error: null,
      balanceWarning: null,
    });
    const over = validateTransferAmount("1.000001", 1_000_000n);
    expect(over.amount).toBe(1_000_001n);
    expect(over.error).toBeNull();
    expect(over.balanceWarning).toMatch(/the chain moves 0/);
  });

  it("maps nested ERC7984InvalidReceiver errors to a friendly message", () => {
    expect(
      describeWriteError({
        name: "ContractFunctionExecutionError",
        cause: {
          data: {
            errorName: "ERC7984InvalidReceiver",
            args: [ADDRESS_B],
          },
        },
      }),
    ).toBe(
      "That recipient cannot receive confidential transfers. Use a different wallet address.",
    );
  });
});

describe("unwrap validation and error helpers", () => {
  it("validates 6-decimal unwrap amounts and 64-bit bounds", () => {
    expect(validateUnwrapAmount("").error).toBe("Enter an amount to unwrap.");
    expect(validateUnwrapAmount("0").error).toBe(
      "Enter an amount greater than zero.",
    );
    expect(validateUnwrapAmount("-1").error).toBe(
      "Enter an amount greater than zero.",
    );
    expect(validateUnwrapAmount("1.1234567").error).toBe(
      "Enter a valid amount with up to 6 decimals.",
    );
    expect(validateUnwrapAmount("abc").error).toBe(
      "Enter a valid amount with up to 6 decimals.",
    );
    expect(validateUnwrapAmount("18446744073710").error).toBe(
      "Enter an amount that fits the token's 64-bit range.",
    );
    expect(validateUnwrapAmount("1.25")).toEqual({
      amount: 1_250_000n,
      error: null,
    });
  });

  it("maps unwrap revert reasons and decryption errors to exact next-step messages", () => {
    expect(
      describeWriteError({
        cause: { data: { errorName: "UnwrapHeld" } },
      }),
    ).toContain("UnwrapHeld");
    expect(
      describeWriteError({
        cause: { data: { errorName: "UnwrapNotYetFinalizable" } },
      }),
    ).toContain("UnwrapNotYetFinalizable");
    expect(
      describeWriteError({
        cause: { data: { errorName: "UnwrapNotFound" } },
      }),
    ).toContain("UnwrapNotFound");
    expect(
      describeWriteError({
        cause: { data: { errorName: "InvalidUnwrapRequest" } },
      }),
    ).toContain("not found or was already finalized");
    expect(describeWriteError(new UnwrapDecryptionError())).toBe(
      "The relayer could not decrypt the unwrap amount. Try again.",
    );
  });

  it("formats countdowns and on-chain delays", () => {
    expect(formatUnwrapCountdown(600)).toBe("10:00");
    expect(formatUnwrapCountdown(59)).toBe("00:59");
    expect(formatUnwrapCountdown(0)).toBe("00:00");
    expect(formatUnwrapCountdown(-5)).toBe("00:00");
    expect(formatUnwrapDelay(600)).toBe("10 minutes");
    expect(formatUnwrapDelay(125)).toBe("2m 5s");
    expect(formatUnwrapDelay(1)).toBe("1 second");
  });
});

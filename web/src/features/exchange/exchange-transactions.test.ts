import {
  encodeAbiParameters,
  encodeEventTopics,
  type Hex,
  type Log,
} from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nodaTokenAbi } from "@/lib/contracts";
import {
  describeScreeningError,
  parseScreenedEvent,
  screenTransfer,
  ScreeningTransactionRevertedError,
  ScreeningWrongChainError,
} from "./exchange-transactions";

const TOKEN = "0x3333333333333333333333333333333333333333";
const HASH = `0x${"aa".repeat(32)}` as const;
const CLEAN_HANDLE = `0x${"99".repeat(32)}` as Hex;
const ZERO_HANDLE = `0x${"00".repeat(32)}` as Hex;
const CONFIG = {} as never;

const writeContract = vi.hoisted(() => vi.fn());
const waitForTransactionReceipt = vi.hoisted(() => vi.fn());

vi.mock("wagmi/actions", () => ({
  writeContract: (...args: unknown[]) => writeContract(...args),
  waitForTransactionReceipt: (...args: unknown[]) =>
    waitForTransactionReceipt(...args),
}));

function screenedLog({
  txId = 12n,
  clean = CLEAN_HANDLE,
}: {
  txId?: bigint;
  clean?: Hex;
} = {}): Log {
  return {
    address: TOKEN,
    data: encodeAbiParameters([{ type: "bytes32" }], [clean]),
    topics: encodeEventTopics({
      abi: nodaTokenAbi,
      eventName: "Screened",
      args: { txId },
    }) as Log["topics"],
    blockHash: HASH,
    blockNumber: 100n,
    logIndex: 0,
    transactionHash: HASH,
    transactionIndex: 0,
    removed: false,
  };
}

beforeEach(() => {
  writeContract.mockReset();
  waitForTransactionReceipt.mockReset();
});

describe("parseScreenedEvent", () => {
  it("parses the tx id and encrypted result handle from the Screened event", () => {
    expect(parseScreenedEvent([screenedLog()])).toEqual({
      txId: 12n,
      clean: CLEAN_HANDLE,
    });
    expect(parseScreenedEvent([screenedLog()], 12n)).toEqual({
      txId: 12n,
      clean: CLEAN_HANDLE,
    });
  });

  it("rejects missing, mismatched, zero, and malformed events", () => {
    expect(parseScreenedEvent(undefined)).toBeNull();
    expect(parseScreenedEvent([])).toBeNull();
    expect(parseScreenedEvent([screenedLog()], 99n)).toBeNull();
    expect(
      parseScreenedEvent([screenedLog({ clean: ZERO_HANDLE })]),
    ).toBeNull();
    expect(
      parseScreenedEvent([
        { ...screenedLog(), data: "0x1234" } as unknown as Log,
      ]),
    ).toBeNull();
  });
});

describe("screenTransfer", () => {
  it("rejects a wrong chain before writing", async () => {
    await expect(
      screenTransfer({
        config: CONFIG,
        chainId: 31337,
        tokenAddress: TOKEN,
        txId: 12n,
      }),
    ).rejects.toBeInstanceOf(ScreeningWrongChainError);
    expect(writeContract).not.toHaveBeenCalled();
  });

  it("calls screenTransfer and parses the receipt event", async () => {
    writeContract.mockResolvedValue(HASH);
    waitForTransactionReceipt.mockResolvedValue({
      status: "success",
      blockNumber: 100n,
      logs: [screenedLog()],
    });
    const onSubmitted = vi.fn();

    const result = await screenTransfer({
      config: CONFIG,
      chainId: 97,
      tokenAddress: TOKEN,
      txId: 12n,
      onSubmitted,
    });

    expect(writeContract).toHaveBeenCalledWith(CONFIG, {
      address: TOKEN,
      abi: nodaTokenAbi,
      functionName: "screenTransfer",
      args: [12n],
      chainId: 97,
    });
    expect(waitForTransactionReceipt).toHaveBeenCalledWith(CONFIG, {
      hash: HASH,
      chainId: 97,
    });
    expect(onSubmitted).toHaveBeenCalledWith(HASH);
    expect(result).toEqual({
      hash: HASH,
      screened: { txId: 12n, clean: CLEAN_HANDLE },
      blockNumber: 100n,
    });
  });

  it("throws when the screening transaction reverts", async () => {
    writeContract.mockResolvedValue(HASH);
    waitForTransactionReceipt.mockResolvedValue({
      status: "reverted",
      blockNumber: 100n,
      logs: [],
    });

    await expect(
      screenTransfer({
        config: CONFIG,
        chainId: 97,
        tokenAddress: TOKEN,
        txId: 12n,
      }),
    ).rejects.toBeInstanceOf(ScreeningTransactionRevertedError);
  });
});

describe("describeScreeningError", () => {
  it("maps contract, wallet, and fallback errors to readable copy", () => {
    expect(describeScreeningError(new ScreeningWrongChainError())).toBe(
      "Switch to BNB Smart Chain Testnet, chain 97, before screening a deposit.",
    );
    expect(
      describeScreeningError(new ScreeningTransactionRevertedError()),
    ).toContain("screening transaction reverted on-chain");
    expect(
      describeScreeningError({
        cause: { data: { errorName: "NotTransferRecipient" } },
      }),
    ).toBe(
      "Only the deposit recipient can screen this transfer. Connect the exchange wallet and try again.",
    );
    expect(
      describeScreeningError({
        cause: { data: { errorName: "UnknownTransfer" } },
      }),
    ).toBe(
      "That transfer id does not exist on-chain. Refresh the deposits and try again.",
    );
    expect(describeScreeningError({ code: "SIGNING_REJECTED" })).toBe(
      "The wallet rejected the screening transaction.",
    );
    expect(
      describeScreeningError(new Error("insufficient funds for gas")),
    ).toBe("The wallet does not have enough testnet BNB for gas.");
    expect(
      describeScreeningError(
        new Error("execution reverted with reason string 'paused'"),
      ),
    ).toBe("The screening transaction reverted: paused.");
    expect(describeScreeningError(new Error("network down"))).toBe(
      "The screening transaction did not complete. Check your wallet and try again.",
    );
  });
});

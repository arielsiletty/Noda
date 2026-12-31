import { describe, expect, it, vi } from "vitest";
import { nodaTokenAbi, publicClient } from "@/lib/contracts";
import { readIncomingTransfers } from "./wallet-data";

const TOKEN = "0x3333333333333333333333333333333333333333";
const USER = "0x1111111111111111111111111111111111111111";
const SENDER_A = "0x2222222222222222222222222222222222222222";
const SENDER_B = "0x4444444444444444444444444444444444444444";
const HASH_A =
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const HASH_B =
  "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const HASH_C =
  "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

function loggedEvent({
  transferId,
  from,
  blockNumber,
  logIndex,
  transactionHash,
}: {
  transferId: unknown;
  from: string;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: string;
}) {
  return {
    args: { transferId, from, to: USER },
    blockNumber,
    logIndex,
    transactionHash,
  };
}

describe("readIncomingTransfers", () => {
  it("scans Logged events in chunks filtered by recipient and sorts newest first", async () => {
    const getBlockNumber = vi
      .spyOn(publicClient, "getBlockNumber")
      .mockResolvedValue(12_000n);
    const getContractEvents = vi
      .spyOn(publicClient, "getContractEvents")
      .mockResolvedValueOnce([
        loggedEvent({
          transferId: 10n,
          from: SENDER_A,
          blockNumber: 2_500n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
        loggedEvent({
          transferId: 11n,
          from: SENDER_B,
          blockNumber: 6_000n,
          logIndex: 2,
          transactionHash: HASH_B,
        }),
      ] as never)
      .mockResolvedValueOnce([
        loggedEvent({
          transferId: 12n,
          from: SENDER_A,
          blockNumber: 9_000n,
          logIndex: 1,
          transactionHash: HASH_C,
        }),
        loggedEvent({
          transferId: "malformed",
          from: SENDER_B,
          blockNumber: 9_100n,
          logIndex: 0,
          transactionHash: HASH_A,
        }),
      ] as never);

    const result = await readIncomingTransfers({
      account: USER,
      tokenAddress: TOKEN,
    });

    expect(getBlockNumber).toHaveBeenCalledTimes(1);
    expect(getContractEvents).toHaveBeenCalledTimes(2);
    expect(getContractEvents).toHaveBeenNthCalledWith(1, {
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "Logged",
      args: { to: USER },
      fromBlock: 2_001n,
      toBlock: 7_000n,
    });
    expect(getContractEvents).toHaveBeenNthCalledWith(2, {
      address: TOKEN,
      abi: nodaTokenAbi,
      eventName: "Logged",
      args: { to: USER },
      fromBlock: 7_001n,
      toBlock: 12_000n,
    });
    expect(result.map((transfer) => transfer.transferId)).toEqual([
      12n,
      11n,
      10n,
    ]);
    expect(result[0]).toEqual({
      transferId: 12n,
      from: SENDER_A,
      to: USER,
      blockNumber: 9_000n,
      logIndex: 1,
      transactionHash: HASH_C,
    });
  });

  it("orders same-block logs by log index and caps the list at 20", async () => {
    vi.spyOn(publicClient, "getBlockNumber").mockResolvedValue(100n);
    const events = Array.from({ length: 25 }, (_, index) =>
      loggedEvent({
        transferId: BigInt(index + 1),
        from: SENDER_A,
        blockNumber: 50n,
        logIndex: index,
        transactionHash: HASH_A,
      }),
    );
    vi.spyOn(publicClient, "getContractEvents").mockResolvedValueOnce(
      events as never,
    );

    const result = await readIncomingTransfers({
      account: USER,
      tokenAddress: TOKEN,
      lookbackBlocks: 100n,
    });

    expect(result).toHaveLength(20);
    expect(result[0].transferId).toBe(25n);
    expect(result[1].transferId).toBe(24n);
    expect(result[2].transferId).toBe(23n);
  });
});

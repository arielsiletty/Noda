import { describe, expect, it, vi } from "vitest";
import {
  compareLogsNewestFirst,
  resolveScanStart,
  scanEventChunks,
  scanLogChunks,
} from "./events";

describe("chain event scanning helpers", () => {
  it("resolves the scan start from a configured block or the lookback window", () => {
    expect(
      resolveScanStart({
        latest: 20_000n,
        fromBlock: 1_000n,
        lookbackBlocks: 5_000n,
      }),
    ).toBe(1_000n);
    expect(
      resolveScanStart({
        latest: 20_000n,
        fromBlock: null,
        lookbackBlocks: 5_000n,
      }),
    ).toBe(15_001n);
    expect(
      resolveScanStart({
        latest: 4_000n,
        fromBlock: 0n,
        lookbackBlocks: 5_000n,
      }),
    ).toBe(0n);
  });

  it("scans inclusive chunks and stops at the upper bound", async () => {
    const ranges: Array<{ fromBlock: bigint; toBlock: bigint }> = [];
    const seen = await scanEventChunks({
      fromBlock: 100n,
      toBlock: 260n,
      chunkBlocks: 50n,
      readChunk: async (range) => {
        ranges.push(range);
        return [Number(range.fromBlock), Number(range.toBlock)];
      },
    });

    expect(ranges).toEqual([
      { fromBlock: 100n, toBlock: 149n },
      { fromBlock: 150n, toBlock: 199n },
      { fromBlock: 200n, toBlock: 249n },
      { fromBlock: 250n, toBlock: 260n },
    ]);
    expect(seen).toEqual([100, 149, 150, 199, 200, 249, 250, 260]);
  });

  it("reads no chunks when the range is empty", async () => {
    const readChunk = vi.fn(async () => []);
    const onChunk = vi.fn(async () => undefined);
    await expect(
      scanEventChunks({
        fromBlock: 10n,
        toBlock: 9n,
        chunkBlocks: 5n,
        readChunk,
      }),
    ).resolves.toEqual([]);
    await scanLogChunks({
      fromBlock: 10n,
      toBlock: 9n,
      chunkBlocks: 5n,
      onChunk,
    });
    expect(readChunk).not.toHaveBeenCalled();
    expect(onChunk).not.toHaveBeenCalled();
  });

  it("orders logs newest first by block then log index", () => {
    expect(
      compareLogsNewestFirst(
        { blockNumber: 200n, logIndex: 1 },
        { blockNumber: 100n, logIndex: 9 },
      ),
    ).toBe(-1);
    expect(
      compareLogsNewestFirst(
        { blockNumber: 100n, logIndex: 2 },
        { blockNumber: 200n, logIndex: 0 },
      ),
    ).toBe(1);
    expect(
      compareLogsNewestFirst(
        { blockNumber: 100n, logIndex: 2 },
        { blockNumber: 100n, logIndex: 5 },
      ),
    ).toBe(3);
  });
});

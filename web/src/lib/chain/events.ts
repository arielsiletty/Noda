export type BlockRange = {
  fromBlock: bigint;
  toBlock: bigint;
};

export function resolveScanStart({
  latest,
  fromBlock,
  lookbackBlocks,
}: {
  latest: bigint;
  fromBlock?: bigint | null;
  lookbackBlocks: bigint;
}): bigint {
  if (fromBlock !== undefined && fromBlock !== null && fromBlock > 0n) {
    return fromBlock;
  }
  return latest > lookbackBlocks ? latest - lookbackBlocks + 1n : 0n;
}

export async function scanLogChunks({
  fromBlock,
  toBlock,
  chunkBlocks,
  onChunk,
}: {
  fromBlock: bigint;
  toBlock: bigint;
  chunkBlocks: bigint;
  onChunk: (range: BlockRange) => Promise<void> | void;
}): Promise<void> {
  if (fromBlock > toBlock) return;

  for (let cursor = fromBlock; cursor <= toBlock; cursor += chunkBlocks) {
    const chunkEnd = cursor + chunkBlocks - 1n;
    const rangeEnd = chunkEnd > toBlock ? toBlock : chunkEnd;
    await onChunk({ fromBlock: cursor, toBlock: rangeEnd });
    if (rangeEnd >= toBlock) break;
  }
}

export async function scanEventChunks<T>({
  fromBlock,
  toBlock,
  chunkBlocks,
  readChunk,
}: {
  fromBlock: bigint;
  toBlock: bigint;
  chunkBlocks: bigint;
  readChunk: (range: BlockRange) => Promise<readonly T[]>;
}): Promise<T[]> {
  const items: T[] = [];
  await scanLogChunks({
    fromBlock,
    toBlock,
    chunkBlocks,
    onChunk: async (range) => {
      const chunk = await readChunk(range);
      for (const item of chunk) {
        items.push(item);
      }
    },
  });
  return items;
}

export function compareLogsNewestFirst(
  left: { blockNumber: bigint; logIndex: number },
  right: { blockNumber: bigint; logIndex: number },
): number {
  if (left.blockNumber === right.blockNumber) {
    return right.logIndex - left.logIndex;
  }
  return left.blockNumber > right.blockNumber ? -1 : 1;
}

import type { Address } from "viem";
import { getAddress } from "viem";
import { describe, expect, it } from "vitest";
import {
  buildTraceGraph,
  formatTraceBanner,
  type TraceCaseInfo,
  type TraceTransfer,
} from "./trace-graph";

const VICTIM = getAddress("0x1111111111111111111111111111111111111111");
const THIEF = getAddress("0x2222222222222222222222222222222222222222");
const INTERMEDIARY = getAddress("0x3333333333333333333333333333333333333333");
const EXCHANGE = getAddress("0x4444444444444444444444444444444444444444");
const OTHER = getAddress("0x5555555555555555555555555555555555555555");
const UNRELATED = getAddress("0x6666666666666666666666666666666666666666");
const QUARANTINE = getAddress("0x7777777777777777777777777777777777777777");
const TX_HASH = `0x${"aa".repeat(32)}` as const;

function transfer(
  transferId: bigint,
  from: Address,
  to: Address,
  prevOut = 0n,
): TraceTransfer {
  return {
    transferId,
    from,
    to,
    prevOut,
    blockNumber: 1_000n + transferId,
    transactionHash: TX_HASH,
  };
}

function caseInfo(overrides: Partial<TraceCaseInfo> = {}): TraceCaseInfo {
  return {
    caseId: 1n,
    originTx: 1n,
    openedAtTx: 5n,
    active: true,
    traced: true,
    tracedTxIds: [2n, 3n],
    originRecipient: THIEF,
    quarantineAddress: QUARANTINE,
    ...overrides,
  };
}

describe("buildTraceGraph", () => {
  it("builds nodes and directed edges for a three-hop case from public state", () => {
    const transfers = [
      transfer(1n, VICTIM, THIEF),
      transfer(2n, THIEF, INTERMEDIARY),
      transfer(3n, INTERMEDIARY, EXCHANGE),
      transfer(4n, INTERMEDIARY, OTHER, 3n),
      transfer(5n, UNRELATED, VICTIM),
    ];
    const cursors = {
      [THIEF.toLowerCase()]: 1n,
      [INTERMEDIARY.toLowerCase()]: 2n,
      [EXCHANGE.toLowerCase()]: 3n,
    };

    const graph = buildTraceGraph(transfers, caseInfo(), cursors);

    expect(graph.edges.map((edge) => edge.transferId)).toEqual([
      1n,
      2n,
      3n,
      4n,
    ]);
    expect(graph.edges.map((edge) => edge.status)).toEqual([
      "origin",
      "traced",
      "traced",
      "untraced",
    ]);
    expect(graph.edges[0]).toMatchObject({
      isOrigin: true,
      traced: false,
    });
    expect(graph.edges[1]).toMatchObject({
      traced: true,
      marker: "Traced out: tx #2",
    });
    expect(graph.edges[2]).toMatchObject({
      traced: true,
      marker: "Traced out: tx #3",
    });
    expect(graph.edges[3]).toMatchObject({
      traced: false,
      marker: null,
      prevOut: 3n,
    });

    const node = (address: Address) =>
      graph.nodes.find((entry) => entry.id === address.toLowerCase());

    expect(node(VICTIM)).toMatchObject({ onTrace: false, status: "public" });
    expect(node(THIEF)).toMatchObject({
      onTrace: true,
      status: "on-trace",
      role: "origin",
      cursor: 1n,
    });
    expect(node(INTERMEDIARY)).toMatchObject({
      onTrace: true,
      status: "on-trace",
      cursor: 2n,
      outgoingTransferIds: [3n, 4n],
    });
    expect(node(EXCHANGE)).toMatchObject({
      onTrace: true,
      status: "on-trace",
      cursor: 3n,
    });
    expect(node(OTHER)).toMatchObject({ onTrace: false, status: "public" });
    expect(node(UNRELATED)).toBeUndefined();
    expect(
      graph.nodes.find((entry) => entry.id === "quarantine"),
    ).toMatchObject({
      label: "Quarantine",
      role: "quarantine",
      onTrace: false,
      address: QUARANTINE,
    });
  });

  it("merges transfers to the quarantine address into the quarantine node", () => {
    const graph = buildTraceGraph(
      [transfer(1n, VICTIM, THIEF), transfer(2n, THIEF, QUARANTINE)],
      caseInfo({ tracedTxIds: [] }),
      { [THIEF]: 1n },
    );

    const quarantineNodes = graph.nodes.filter(
      (node) => node.role === "quarantine",
    );
    expect(quarantineNodes).toHaveLength(1);
    expect(quarantineNodes[0]).toMatchObject({
      id: "quarantine",
      label: "Quarantine",
      address: QUARANTINE,
    });
    const edge = graph.edges.find((entry) => entry.transferId === 2n);
    expect(edge).toMatchObject({ from: THIEF.toLowerCase(), to: "quarantine" });
    expect(edge?.status).toBe("untraced");
  });

  it("keeps layout stable across repeated builds and renders", () => {
    const transfers = [
      transfer(1n, VICTIM, THIEF),
      transfer(2n, THIEF, INTERMEDIARY),
      transfer(3n, INTERMEDIARY, EXCHANGE),
      transfer(4n, INTERMEDIARY, OTHER, 3n),
    ];
    const cursors = {
      [THIEF]: 1n,
      [INTERMEDIARY]: 2n,
      [EXCHANGE]: 3n,
    };

    const first = buildTraceGraph(transfers, caseInfo(), cursors);
    const second = buildTraceGraph(
      [...transfers].reverse(),
      caseInfo(),
      cursors,
    );

    expect(first).toEqual(second);
    expect(first.nodes.length).toBeGreaterThan(0);
    expect(first.width).toBeGreaterThan(0);
    expect(first.height).toBeGreaterThan(0);
    for (const node of first.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
  });

  it("marks the graph cleared when the case is not active", () => {
    const graph = buildTraceGraph(
      [transfer(1n, VICTIM, THIEF)],
      caseInfo({
        active: false,
        traced: false,
        tracedTxIds: [],
      }),
      {},
    );

    expect(graph.cleared).toBe(true);
    expect(formatTraceBanner(graph)).toBe("Case cleared (before trace)");
  });

  it("exposes no amount, balance, dirty, debt, screening, or proof fields", () => {
    const graph = buildTraceGraph(
      [
        transfer(1n, VICTIM, THIEF),
        transfer(2n, THIEF, INTERMEDIARY),
        transfer(3n, INTERMEDIARY, EXCHANGE),
        transfer(4n, INTERMEDIARY, QUARANTINE, 3n),
      ],
      caseInfo(),
      { [THIEF]: 1n, [INTERMEDIARY]: 2n, [EXCHANGE]: 3n },
    );

    expect(graph.nodes.length).toBeGreaterThan(0);
    expect(graph.edges.length).toBeGreaterThan(0);

    const keys: string[] = [];
    const walk = (value: unknown) => {
      if (Array.isArray(value)) {
        value.forEach(walk);
        return;
      }
      if (value && typeof value === "object") {
        for (const [key, nested] of Object.entries(value)) {
          keys.push(key);
          walk(nested);
        }
      }
    };
    walk(graph);

    const forbiddenKey =
      /amount|balance|dirty|debt|screening|proof|plaintext|quantity/i;
    expect(keys.filter((key) => forbiddenKey.test(key))).toEqual([]);
    const serialized = JSON.stringify(graph, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value,
    );
    expect(serialized).not.toMatch(forbiddenKey);
  });

  it("formats the active case banner with the traced transfer count", () => {
    const graph = buildTraceGraph(
      [
        transfer(1n, VICTIM, THIEF),
        transfer(2n, THIEF, INTERMEDIARY),
        transfer(3n, INTERMEDIARY, EXCHANGE),
      ],
      caseInfo(),
      {
        [THIEF]: 1n,
        [INTERMEDIARY]: 2n,
        [EXCHANGE]: 3n,
      },
    );

    expect(formatTraceBanner(graph)).toBe(
      "Case #1 on transfer #1 - active, 2 traced transfers, opened at transfer #5",
    );
  });
});

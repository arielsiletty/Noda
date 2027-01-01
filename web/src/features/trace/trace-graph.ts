import type { Address, Hash } from "viem";

export type TraceTransfer = {
  transferId: bigint;
  from: Address;
  to: Address;
  prevOut: bigint;
  blockNumber: bigint | null;
  transactionHash: Hash | null;
};

export type TraceCaseInfo = {
  caseId: bigint;
  originTx: bigint;
  openedAtTx: bigint;
  active: boolean;
  traced: boolean;
  cleared?: boolean;
  tracedTxIds: readonly bigint[];
  originRecipient?: Address | null;
  quarantineAddress?: Address | null;
};

export type TraceCursors = Readonly<Record<string, bigint>>;

export type TraceNodeRole = "origin" | "address" | "quarantine";

export type TraceNodeStatus = "on-trace" | "public";

export type TraceNode = {
  id: string;
  address: Address | null;
  label: string;
  role: TraceNodeRole;
  onTrace: boolean;
  status: TraceNodeStatus;
  cursor: bigint;
  layer: number;
  x: number;
  y: number;
  outgoingTransferIds: bigint[];
  incomingTransferIds: bigint[];
};

export type TraceEdgeStatus = "origin" | "traced" | "untraced";

export type TraceEdge = {
  id: string;
  transferId: bigint;
  from: string;
  to: string;
  fromAddress: Address;
  toAddress: Address;
  prevOut: bigint;
  blockNumber: bigint | null;
  transactionHash: Hash | null;
  status: TraceEdgeStatus;
  traced: boolean;
  isOrigin: boolean;
  marker: string | null;
};

export type TraceGraph = {
  caseId: bigint;
  originTx: bigint;
  openedAtTx: bigint;
  active: boolean;
  traced: boolean;
  cleared: boolean;
  nodes: TraceNode[];
  edges: TraceEdge[];
  tracedTransferIds: bigint[];
  width: number;
  height: number;
  layerCount: number;
};

const QUARANTINE_ID = "quarantine";
const PADDING_X = 112;
const PADDING_Y = 84;
const LAYER_WIDTH = 224;
const ROW_HEIGHT = 148;

type NormalizedTransfer = TraceTransfer;

function normalizeAddress(value: string): string {
  return value.toLowerCase();
}

function nodeIdForAddress(address: string, quarantineAddress?: string | null) {
  const normalized = normalizeAddress(address);
  if (quarantineAddress && normalizeAddress(quarantineAddress) === normalized) {
    return QUARANTINE_ID;
  }
  return normalized;
}

function sortTransfers(
  transfers: readonly TraceTransfer[],
): NormalizedTransfer[] {
  const byId = new Map<string, NormalizedTransfer>();
  for (const transfer of transfers) {
    if (transfer.transferId <= 0n) continue;
    const key = transfer.transferId.toString();
    if (!byId.has(key)) {
      byId.set(key, transfer);
    }
  }
  return Array.from(byId.values()).sort((left, right) =>
    left.transferId < right.transferId
      ? -1
      : left.transferId > right.transferId
        ? 1
        : 0,
  );
}

function buildLayers(
  nodeIds: string[],
  edges: TraceEdge[],
  originNodeId: string | null,
  quarantineNodeId: string,
): Map<string, number> {
  const outgoing = new Map<string, string[]>();
  const degree = new Map<string, number>();
  for (const id of nodeIds) {
    outgoing.set(id, []);
    degree.set(id, 0);
  }
  for (const edge of edges) {
    const targets = outgoing.get(edge.from);
    if (targets && !targets.includes(edge.to)) {
      targets.push(edge.to);
      targets.sort();
    }
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }

  const layers = new Map<string, number>();

  function visit(startId: string, startLayer: number) {
    if (layers.has(startId)) return;
    const queue: string[] = [startId];
    layers.set(startId, startLayer);
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) break;
      const currentLayer = layers.get(current) ?? startLayer;
      const nextIds = outgoing.get(current) ?? [];
      for (const nextId of nextIds) {
        if (layers.has(nextId)) continue;
        layers.set(nextId, currentLayer + 1);
        queue.push(nextId);
      }
    }
  }

  if (originNodeId && layers.has(originNodeId) === false) {
    visit(originNodeId, 0);
  }
  for (const id of [...nodeIds].sort()) {
    if (!layers.has(id)) {
      visit(id, 0);
    }
  }

  if (
    nodeIds.length > 1 &&
    layers.has(quarantineNodeId) &&
    (degree.get(quarantineNodeId) ?? 0) === 0
  ) {
    let maxLayer = 0;
    for (const layer of layers.values()) {
      maxLayer = Math.max(maxLayer, layer);
    }
    layers.set(quarantineNodeId, maxLayer + 1);
  }

  return layers;
}

export function formatTraceBanner(
  graph: Pick<
    TraceGraph,
    "caseId" | "originTx" | "openedAtTx" | "active" | "cleared" | "edges"
  >,
): string {
  if (!graph.active || graph.cleared) {
    return "Case cleared (before trace)";
  }
  const tracedCount = graph.edges.filter(
    (edge) => edge.status === "traced",
  ).length;
  const label = tracedCount === 1 ? "transfer" : "transfers";
  return `Case #${graph.caseId.toString()} on transfer #${graph.originTx.toString()} - active, ${tracedCount} traced ${label}, opened at transfer #${graph.openedAtTx.toString()}`;
}

export function buildTraceGraph(
  transfers: readonly TraceTransfer[],
  caseInfo: TraceCaseInfo,
  cursors: TraceCursors,
): TraceGraph {
  const sortedTransfers = sortTransfers(transfers);
  const transferById = new Map<string, NormalizedTransfer>(
    sortedTransfers.map((transfer) => [
      transfer.transferId.toString(),
      transfer,
    ]),
  );

  const cursorByAddress = new Map<string, bigint>();
  for (const [address, cursor] of Object.entries(cursors)) {
    cursorByAddress.set(normalizeAddress(address), cursor);
  }

  const tracedIds = new Set<string>();
  for (const id of caseInfo.tracedTxIds) {
    if (id > 0n) tracedIds.add(id.toString());
  }

  const originTransfer = transferById.get(caseInfo.originTx.toString());
  const originRecipient =
    caseInfo.originRecipient ?? originTransfer?.to ?? null;
  const quarantineAddress = caseInfo.quarantineAddress ?? null;
  const quarantineId =
    quarantineAddress !== null
      ? nodeIdForAddress(quarantineAddress, quarantineAddress)
      : QUARANTINE_ID;

  const onTraceByAddress = new Map<string, boolean>();
  for (const [address, cursor] of cursorByAddress) {
    onTraceByAddress.set(address, cursor !== 0n);
  }
  const isOnTrace = (address: string) =>
    onTraceByAddress.get(normalizeAddress(address)) === true;

  const edges: TraceEdge[] = [];
  for (const transfer of sortedTransfers) {
    const idKey = transfer.transferId.toString();
    const isOrigin = transfer.transferId === caseInfo.originTx;
    const isTraced = tracedIds.has(idKey);
    const fromOnTrace = isOnTrace(transfer.from);
    if (!isOrigin && !isTraced && !fromOnTrace) continue;

    const status: TraceEdgeStatus = isTraced
      ? "traced"
      : isOrigin
        ? "origin"
        : "untraced";
    edges.push({
      id: `edge-${idKey}`,
      transferId: transfer.transferId,
      from: nodeIdForAddress(transfer.from, quarantineAddress),
      to: nodeIdForAddress(transfer.to, quarantineAddress),
      fromAddress: transfer.from,
      toAddress: transfer.to,
      prevOut: transfer.prevOut,
      blockNumber: transfer.blockNumber,
      transactionHash: transfer.transactionHash,
      status,
      traced: isTraced,
      isOrigin,
      marker: isTraced ? `Traced out: tx #${idKey}` : null,
    });
  }

  type DraftNode = {
    id: string;
    address: Address | null;
    role: TraceNodeRole;
    outgoingTransferIds: bigint[];
    incomingTransferIds: bigint[];
  };

  const drafts = new Map<string, DraftNode>();

  function addNode(id: string, address: Address | null, role: TraceNodeRole) {
    if (drafts.has(id)) return;
    drafts.set(id, {
      id,
      address,
      role,
      outgoingTransferIds: [],
      incomingTransferIds: [],
    });
  }

  addNode(quarantineId, quarantineAddress, "quarantine");

  if (originRecipient) {
    const originId = nodeIdForAddress(originRecipient, quarantineAddress);
    addNode(originId, originRecipient, "origin");
  }

  for (const [address, cursor] of cursorByAddress) {
    if (cursor === 0n) continue;
    const id = nodeIdForAddress(address, quarantineAddress);
    addNode(id, address as Address, "address");
  }

  for (const edge of edges) {
    addNode(edge.from, edge.fromAddress, "address");
    addNode(edge.to, edge.toAddress, "address");
    drafts.get(edge.from)?.outgoingTransferIds.push(edge.transferId);
    drafts.get(edge.to)?.incomingTransferIds.push(edge.transferId);
  }

  if (originRecipient) {
    const originId = nodeIdForAddress(originRecipient, quarantineAddress);
    const originNode = drafts.get(originId);
    if (originNode && originNode.role !== "quarantine") {
      originNode.role = "origin";
    }
  }

  const originNodeId = originRecipient
    ? nodeIdForAddress(originRecipient, quarantineAddress)
    : null;

  const layers = buildLayers(
    Array.from(drafts.keys()),
    edges,
    originNodeId,
    quarantineId,
  );

  const grouped = new Map<number, DraftNode[]>();
  for (const node of drafts.values()) {
    const layer = layers.get(node.id) ?? 0;
    const group = grouped.get(layer) ?? [];
    group.push(node);
    grouped.set(layer, group);
  }

  function nodeSortKey(node: DraftNode): [number, number, string] {
    const roleOrder =
      node.role === "origin" ? 0 : node.role === "quarantine" ? 2 : 1;
    const transferIds = [
      ...node.incomingTransferIds,
      ...node.outgoingTransferIds,
    ].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
    const firstTransfer =
      transferIds.length > 0 ? Number(transferIds[0] % 1_000_000n) : 1_000_000;
    return [roleOrder, firstTransfer, node.id];
  }

  for (const group of grouped.values()) {
    group.sort((left, right) => {
      const leftKey = nodeSortKey(left);
      const rightKey = nodeSortKey(right);
      if (leftKey[0] !== rightKey[0]) return leftKey[0] - rightKey[0];
      if (leftKey[1] !== rightKey[1]) return leftKey[1] - rightKey[1];
      return leftKey[2] < rightKey[2] ? -1 : leftKey[2] > rightKey[2] ? 1 : 0;
    });
  }

  const layerNumbers = Array.from(grouped.keys()).sort(
    (left, right) => left - right,
  );
  const maxLayer =
    layerNumbers.length > 0 ? layerNumbers[layerNumbers.length - 1] : 0;
  const maxRows = Math.max(
    1,
    ...Array.from(grouped.values()).map((group) => group.length),
  );

  const width = Math.max(360, maxLayer * LAYER_WIDTH + PADDING_X * 2);
  const height = Math.max(240, (maxRows - 1) * ROW_HEIGHT + PADDING_Y * 2 + 64);

  const nodes: TraceNode[] = [];
  for (const layer of layerNumbers) {
    const group = grouped.get(layer) ?? [];
    const verticalOffset = ((maxRows - group.length) * ROW_HEIGHT) / 2;
    group.forEach((draft, index) => {
      const addressKey = draft.address ? normalizeAddress(draft.address) : null;
      const onTrace = addressKey ? isOnTrace(addressKey) : false;
      const cursor = addressKey ? (cursorByAddress.get(addressKey) ?? 0n) : 0n;
      const label =
        draft.role === "quarantine"
          ? "Quarantine"
          : draft.role === "origin"
            ? "Origin wallet"
            : "Wallet";
      nodes.push({
        id: draft.id,
        address: draft.address,
        label,
        role: draft.role,
        onTrace,
        status: onTrace ? "on-trace" : "public",
        cursor,
        layer,
        x: PADDING_X + layer * LAYER_WIDTH,
        y: PADDING_Y + verticalOffset + index * ROW_HEIGHT,
        outgoingTransferIds: [...draft.outgoingTransferIds].sort((a, b) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
        incomingTransferIds: [...draft.incomingTransferIds].sort((a, b) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      });
    });
  }

  const tracedTransferIds = Array.from(tracedIds)
    .map((value) => BigInt(value))
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));

  return {
    caseId: caseInfo.caseId,
    originTx: caseInfo.originTx,
    openedAtTx: caseInfo.openedAtTx,
    active: caseInfo.active,
    traced: caseInfo.traced,
    cleared: caseInfo.cleared ?? !caseInfo.active,
    nodes,
    edges,
    tracedTransferIds,
    width,
    height,
    layerCount: layerNumbers.length,
  };
}

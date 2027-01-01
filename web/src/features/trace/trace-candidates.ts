import type { Address } from "viem";
import type { TraceCaseInfo, TraceCursors, TraceTransfer } from "./trace-graph";

export type TraceEligibilityStatus =
  | "ok"
  | "case-inactive"
  | "unknown-transfer"
  | "address-not-on-trace"
  | "trace-out-of-order"
  | "transfer-skipped"
  | "transfer-after-case-open";

export type TraceEmptyReason =
  "case-inactive" | "no-preopen-outgoing" | "all-traced" | "branch-exhausted";

export type TraceEmptyState = {
  reason: TraceEmptyReason;
  title: string;
  description: string;
  actionHref: string;
  actionLabel: string;
};

export type TraceProgress = {
  traced: number;
  total: number;
};

type TraceSourceInput = {
  transfers: readonly TraceTransfer[];
  caseInfo: TraceCaseInfo;
  cursors: TraceCursors;
};

function normalizeAddress(address: string): string {
  return address.toLowerCase();
}

function normalizeCursors(cursors: TraceCursors): Map<string, bigint> {
  const map = new Map<string, bigint>();
  for (const [address, cursor] of Object.entries(cursors)) {
    map.set(normalizeAddress(address), cursor);
  }
  return map;
}

function cursorFor(cursorMap: Map<string, bigint>, address: Address): bigint {
  return cursorMap.get(normalizeAddress(address)) ?? 0n;
}

function sortTransfers(transfers: readonly TraceTransfer[]): TraceTransfer[] {
  const byId = new Map<string, TraceTransfer>();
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

function validateNormalized(
  transfer: TraceTransfer,
  caseInfo: TraceCaseInfo,
  cursorMap: Map<string, bigint>,
): TraceEligibilityStatus {
  if (!caseInfo.active) return "case-inactive";
  if (transfer.transferId <= 0n) return "unknown-transfer";

  const senderCursor = cursorFor(cursorMap, transfer.from);
  if (senderCursor === 0n) return "address-not-on-trace";
  if (transfer.transferId <= senderCursor) return "trace-out-of-order";
  if (transfer.prevOut > senderCursor) return "transfer-skipped";
  if (transfer.transferId >= caseInfo.openedAtTx) {
    return "transfer-after-case-open";
  }
  return "ok";
}

export function validateTraceTransfer({
  transfer,
  caseInfo,
  cursors,
}: {
  transfer: TraceTransfer;
  caseInfo: TraceCaseInfo;
  cursors: TraceCursors;
}): TraceEligibilityStatus {
  return validateNormalized(transfer, caseInfo, normalizeCursors(cursors));
}

export function findTraceCandidates({
  transfers,
  caseInfo,
  cursors,
}: TraceSourceInput): TraceTransfer[] {
  if (!caseInfo.active) return [];
  const sorted = sortTransfers(transfers);
  const cursorMap = normalizeCursors(cursors);
  return sorted.filter(
    (transfer) => validateNormalized(transfer, caseInfo, cursorMap) === "ok",
  );
}

function tracedIdSet(caseInfo: TraceCaseInfo): Set<string> {
  const ids = new Set<string>();
  for (const id of caseInfo.tracedTxIds) {
    if (id > 0n) ids.add(id.toString());
  }
  return ids;
}

function setSeed(seeds: Map<string, bigint>, address: Address, txId: bigint) {
  if (txId <= 0n) return;
  const key = normalizeAddress(address);
  const current = seeds.get(key);
  if (current === undefined || txId < current) {
    seeds.set(key, txId);
  }
}

function buildInitialCursorSeeds(
  sorted: readonly TraceTransfer[],
  caseInfo: TraceCaseInfo,
  tracedIds: Set<string>,
): Map<string, bigint> {
  const seeds = new Map<string, bigint>();
  const origin = sorted.find(
    (transfer) => transfer.transferId === caseInfo.originTx,
  );
  const originRecipient = caseInfo.originRecipient ?? origin?.to ?? null;
  if (originRecipient) {
    setSeed(seeds, originRecipient, caseInfo.originTx);
  }
  for (const transfer of sorted) {
    if (tracedIds.has(transfer.transferId.toString())) {
      setSeed(seeds, transfer.to, transfer.transferId);
    }
  }
  return seeds;
}

function isReachableCandidate({
  transfer,
  caseInfo,
  cursorMap,
  seeds,
}: {
  transfer: TraceTransfer;
  caseInfo: TraceCaseInfo;
  cursorMap: Map<string, bigint>;
  seeds: Map<string, bigint>;
}): boolean {
  if (transfer.transferId <= 0n) return false;
  if (transfer.transferId >= caseInfo.openedAtTx) return false;
  if (cursorFor(cursorMap, transfer.from) === 0n) return false;
  const seed = seeds.get(normalizeAddress(transfer.from));
  if (seed === undefined || transfer.transferId <= seed) return false;
  return true;
}

export function countTraceProgress({
  transfers,
  caseInfo,
  cursors,
}: TraceSourceInput): TraceProgress {
  if (!caseInfo.active) return { traced: 0, total: 0 };
  const sorted = sortTransfers(transfers);
  const tracedIds = tracedIdSet(caseInfo);
  const cursorMap = normalizeCursors(cursors);
  const seeds = buildInitialCursorSeeds(sorted, caseInfo, tracedIds);
  let total = 0;
  let traced = 0;
  for (const transfer of sorted) {
    if (!isReachableCandidate({ transfer, caseInfo, cursorMap, seeds })) {
      continue;
    }
    total += 1;
    if (tracedIds.has(transfer.transferId.toString())) traced += 1;
  }
  return { traced, total };
}

export function describeTraceEmptyState({
  transfers,
  caseInfo,
  cursors,
}: TraceSourceInput): TraceEmptyState {
  if (!caseInfo.active) {
    return {
      reason: "case-inactive",
      title: "Case is not active",
      description:
        "This case was cleared before trace started. Cleared cases cannot be traced. Open a new case on a later transfer from the council room, or ask the recipient to return dirty funds.",
      actionHref: "/council",
      actionLabel: "Open council room",
    };
  }

  const sorted = sortTransfers(transfers);
  const tracedIds = tracedIdSet(caseInfo);
  const cursorMap = normalizeCursors(cursors);
  const seeds = buildInitialCursorSeeds(sorted, caseInfo, tracedIds);
  const onTraceTransfers = sorted.filter(
    (transfer) => cursorFor(cursorMap, transfer.from) !== 0n,
  );
  const preOpenOnTrace = onTraceTransfers.filter(
    (transfer) => transfer.transferId < caseInfo.openedAtTx,
  );
  const postOpenOnTrace = onTraceTransfers.filter(
    (transfer) => transfer.transferId >= caseInfo.openedAtTx,
  );

  if (preOpenOnTrace.length === 0) {
    return {
      reason: "no-preopen-outgoing",
      title: "No pre-open transfer to trace",
      description:
        postOpenOnTrace.length > 0
          ? "On-trace wallets only sent transfers after this case opened. Transfers logged after the case opened cannot be traced by it. Open a new case on a later transfer, or ask the recipient to return dirty funds."
          : "No outgoing transfer from an on-trace wallet was logged before this case opened. Open a new case on a later transfer, or ask the recipient to return dirty funds.",
      actionHref: "/council",
      actionLabel: "Open council room",
    };
  }

  const inScope = sorted.filter((transfer) =>
    isReachableCandidate({ transfer, caseInfo, cursorMap, seeds }),
  );
  const tracedInScope = inScope.filter((transfer) =>
    tracedIds.has(transfer.transferId.toString()),
  );
  const untracedInScope = inScope.filter(
    (transfer) => !tracedIds.has(transfer.transferId.toString()),
  );

  if (untracedInScope.length === 0) {
    if (tracedInScope.length > 0) {
      return {
        reason: "all-traced",
        title: "All candidate transfers traced",
        description:
          "Every candidate transfer for this case has been traced. Ask the recipient to return dirty funds from the wallet, or open a new case on a later transfer.",
        actionHref: "/wallet",
        actionLabel: "Open wallet",
      };
    }
    return {
      reason: "branch-exhausted",
      title: "No eligible branch remains",
      description:
        "Outgoing transfers exist, but all were logged before their sender joined this trace and cannot be traced in order. Ask the recipient to return dirty funds from the wallet, or open a new case on a later transfer.",
      actionHref: "/council",
      actionLabel: "Open council room",
    };
  }

  return {
    reason: "branch-exhausted",
    title: "No eligible branch remains",
    description:
      "Untraced transfers remain, but none currently meet the case open and ordering rules. Some were skipped or logged before their sender joined the trace. Ask the recipient to return dirty funds from the wallet, or open a new case on a later transfer.",
    actionHref: "/council",
    actionLabel: "Open council room",
  };
}

"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useMemo,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import type { Address } from "viem";
import { ScreenHeader } from "@/components/screen-header";
import {
  AddressBadge,
  Button,
  ButtonLink,
  EmptyState,
  ErrorNotice,
  Spinner,
  StatusPill,
  TableView,
  Tabs,
  TracePanel,
  type TableColumn,
} from "@/components/ui";
import { usePersona } from "@/features/demo/persona-context";
import {
  findPersonaByAddress,
  getPersona,
  type PersonaAssignments,
} from "@/features/demo/personas";
import {
  BSC_TESTNET_ID,
  contractAddresses,
  deploymentStartBlock,
  isConfiguredAddress,
} from "@/lib/contracts";
import { truncateAddress, truncateHex } from "@/lib/format";
import {
  readTraceCaseGraph,
  readTraceCases,
  type TraceCase,
} from "./trace-data";
import {
  buildTraceGraph,
  formatTraceBanner,
  type TraceEdge,
  type TraceGraph,
  type TraceNode,
} from "./trace-graph";
import { TraceKeeperPanel } from "./trace-keeper-panel";

type TraceSelection =
  | { caseKey: string; kind: "node"; id: string }
  | { caseKey: string; kind: "edge"; id: string }
  | null;

const BRAND_INK = "#8e6704";
const ACCENT = "#fdda25";
const INK = "#1c1917";
const INK_MUTED = "#79716b";
const RULE = "#dbd6d4";
const SURFACE = "#ffffff";
const CANVAS = "#ffffff";

function personaFor(
  address: string | null | undefined,
  assignments: PersonaAssignments,
): string | null {
  if (!address) return null;
  const id = findPersonaByAddress(assignments, address);
  return id ? getPersona(id).label : null;
}

function formatCaseOption(traceCase: TraceCase): string {
  const state = traceCase.cleared
    ? "cleared"
    : traceCase.traced
      ? "active, traced"
      : "active";
  return `Case #${traceCase.caseId.toString()} on transfer #${traceCase.originTx.toString()} - ${state}`;
}

function handleActivate(
  event: ReactKeyboardEvent<SVGGElement>,
  action: () => void,
) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    action();
  }
}

function cubicPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number,
) {
  const inverse = 1 - t;
  const a = inverse * inverse * inverse;
  const b = 3 * inverse * inverse * t;
  const c = 3 * inverse * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

function edgeGeometry(from: TraceNode, to: TraceNode, transferId: bigint) {
  const radius = 30;
  const seed = Number(transferId % 3n);

  if (from.id === to.id) {
    const start = { x: from.x + 14, y: from.y - 24 };
    const end = { x: from.x + 26, y: from.y + 6 };
    const c1 = { x: from.x + 78, y: from.y - 76 };
    const c2 = { x: from.x + 88 + seed * 8, y: from.y + 34 };
    return {
      d: `M ${start.x} ${start.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`,
      label: { x: from.x + 70 + seed * 6, y: from.y - 38 },
    };
  }

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy) || 1;
  const ux = dx / distance;
  const uy = dy / distance;
  const start = { x: from.x + ux * radius, y: from.y + uy * radius };
  const end = { x: to.x - ux * radius, y: to.y - uy * radius };

  let c1;
  let c2;
  if (Math.abs(dx) < 36) {
    const bend = 64 + seed * 18;
    c1 = { x: start.x + bend, y: start.y };
    c2 = { x: end.x + bend, y: end.y };
  } else if (dx < 0) {
    const bend = 52 + seed * 14;
    c1 = { x: start.x - bend, y: start.y - bend };
    c2 = { x: end.x + bend, y: end.y - bend };
  } else {
    const offset = seed * 10;
    const reach = Math.max(42, Math.abs(dx) * 0.35);
    c1 = { x: start.x + reach, y: start.y - offset };
    c2 = { x: end.x - reach, y: end.y - offset };
  }

  const label = cubicPoint(start, c1, c2, end, 0.5);
  return {
    d: `M ${start.x} ${start.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`,
    label,
  };
}

function AddressCell({
  address,
  assignments,
}: {
  address: Address;
  assignments: PersonaAssignments;
}) {
  const label = personaFor(address, assignments);
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <AddressBadge address={address} showCopy={false} />
      {label ? <span className="text-xs text-ink-muted">{label}</span> : null}
    </div>
  );
}

function TraceLegend({ caseId }: { caseId: bigint }) {
  return (
    <div className="flex flex-col gap-2 border-t border-rule pt-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-0.5 w-6 bg-brand-ink" />
          Origin or keeper-traced
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-px w-6 border-t border-dashed border-ink-muted/70"
          />
          Untraced or out of scope
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 rounded-full bg-brand-ink"
          />
          {`On trace (case #${caseId.toString()})`}
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 rounded-full border border-rule bg-surface"
          />
          Neutral wallet
        </span>
      </div>
      <p className="text-sm text-ink-muted">
        Amounts are encrypted and never shown here. This map only shows public
        transfer links and which links have been processed by a keeper.
      </p>
    </div>
  );
}

function TraceGraphCanvas({
  graph,
  assignments,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
}: {
  graph: TraceGraph;
  assignments: PersonaAssignments;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (id: string) => void;
  onSelectEdge: (id: string) => void;
}) {
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [focusedEdgeId, setFocusedEdgeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const nodesById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes],
  );

  return (
    <div className="overflow-x-auto rounded-card border border-rule bg-surface p-2 shadow-card">
      <svg
        role="group"
        aria-label="Public transfer trace graph"
        viewBox={`0 0 ${graph.width} ${graph.height}`}
        width={graph.width}
        height={graph.height}
        className="block h-auto max-w-none"
        style={{ minWidth: graph.width }}
      >
        <defs>
          <marker
            id="trace-arrow-active"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 9 5 L 0 9 z" fill={BRAND_INK} />
          </marker>
          <marker
            id="trace-arrow-muted"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 9 5 L 0 9 z" fill={INK_MUTED} fillOpacity="0.55" />
          </marker>
        </defs>

        {graph.edges.map((edge) => {
          const from = nodesById.get(edge.from);
          const to = nodesById.get(edge.to);
          if (!from || !to) return null;
          const geometry = edgeGeometry(from, to, edge.transferId);
          const active = edge.traced || edge.isOrigin;
          const selected = selectedEdgeId === edge.id;
          const focused = focusedEdgeId === edge.id;
          const hovered = hoveredEdgeId === edge.id;
          const label = `Transfer #${edge.transferId.toString()} from ${truncateAddress(
            edge.fromAddress,
          )} to ${truncateAddress(edge.toAddress)}${active ? ", traced or origin" : ", untraced"}`;
          const prevLabel =
            edge.prevOut > 0n
              ? `#${edge.transferId.toString()} / prev #${edge.prevOut.toString()}`
              : `#${edge.transferId.toString()}`;
          const markerLabel = edge.isOrigin ? "Origin transfer" : edge.marker;

          return (
            <g
              key={edge.id}
              role="button"
              tabIndex={0}
              aria-label={label}
              aria-pressed={selected}
              onClick={() => onSelectEdge(edge.id)}
              onKeyDown={(event) =>
                handleActivate(event, () => onSelectEdge(edge.id))
              }
              onFocus={() => setFocusedEdgeId(edge.id)}
              onBlur={() =>
                setFocusedEdgeId((current) =>
                  current === edge.id ? null : current,
                )
              }
              onMouseEnter={() => setHoveredEdgeId(edge.id)}
              onMouseLeave={() =>
                setHoveredEdgeId((current) =>
                  current === edge.id ? null : current,
                )
              }
              className="cursor-pointer"
            >
              <path
                d={geometry.d}
                fill="none"
                stroke="transparent"
                strokeWidth={16}
              />
              <path
                d={geometry.d}
                fill="none"
                stroke={active ? BRAND_INK : INK_MUTED}
                strokeOpacity={active ? 1 : 0.5}
                strokeWidth={
                  selected || focused || hovered ? 3 : active ? 2 : 1.5
                }
                strokeDasharray={active ? undefined : "6 6"}
                markerEnd={
                  active
                    ? "url(#trace-arrow-active)"
                    : "url(#trace-arrow-muted)"
                }
                className="transition-[stroke-width] duration-150 ease-out motion-reduce:transition-none"
              />
              <text
                x={geometry.label.x}
                y={geometry.label.y}
                textAnchor="middle"
                fill={INK}
                stroke={CANVAS}
                strokeWidth={4}
                paintOrder="stroke"
                className="text-[11px] font-medium"
              >
                {prevLabel}
              </text>
              {markerLabel ? (
                <text
                  x={geometry.label.x}
                  y={geometry.label.y + 14}
                  textAnchor="middle"
                  fill={active ? BRAND_INK : INK_MUTED}
                  stroke={CANVAS}
                  strokeWidth={4}
                  paintOrder="stroke"
                  className="text-[10px] font-medium"
                >
                  {markerLabel}
                </text>
              ) : null}
            </g>
          );
        })}

        {graph.nodes.map((node) => {
          const selected = selectedNodeId === node.id;
          const focused = focusedNodeId === node.id;
          const hovered = hoveredNodeId === node.id;
          const persona = personaFor(node.address, assignments);
          const title =
            node.role === "quarantine" ? node.label : (persona ?? node.label);
          const shortAddress = node.address
            ? truncateAddress(node.address)
            : "Not configured";
          const statusLabel = node.onTrace
            ? `On trace (case #${graph.caseId.toString()})`
            : "Not on trace";
          const ariaLabel = `${title}, ${shortAddress}, ${statusLabel}`;

          return (
            <g
              key={node.id}
              role="button"
              tabIndex={0}
              aria-label={ariaLabel}
              aria-pressed={selected}
              onClick={() => onSelectNode(node.id)}
              onKeyDown={(event) =>
                handleActivate(event, () => onSelectNode(node.id))
              }
              onFocus={() => setFocusedNodeId(node.id)}
              onBlur={() =>
                setFocusedNodeId((current) =>
                  current === node.id ? null : current,
                )
              }
              onMouseEnter={() => setHoveredNodeId(node.id)}
              onMouseLeave={() =>
                setHoveredNodeId((current) =>
                  current === node.id ? null : current,
                )
              }
              className="cursor-pointer"
            >
              {selected || focused || hovered ? (
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={34}
                  fill="none"
                  stroke={BRAND_INK}
                  strokeWidth={2}
                />
              ) : null}
              <circle
                cx={node.x}
                cy={node.y}
                r={28}
                fill={node.onTrace ? ACCENT : SURFACE}
                stroke={node.onTrace ? BRAND_INK : RULE}
                strokeWidth={node.onTrace ? 2 : 1}
                className="transition-colors duration-150 ease-out motion-reduce:transition-none"
              />
              {node.onTrace ? (
                <circle cx={node.x} cy={node.y} r={4} fill={BRAND_INK} />
              ) : null}
              <text
                x={node.x}
                y={node.y + 46}
                textAnchor="middle"
                fill={INK}
                className="text-xs font-semibold"
              >
                {title}
              </text>
              <text
                x={node.x}
                y={node.y + 60}
                textAnchor="middle"
                fill={INK_MUTED}
                className="font-mono text-[10px]"
              >
                {shortAddress}
              </text>
              {node.onTrace ? (
                <text
                  x={node.x}
                  y={node.y + 74}
                  textAnchor="middle"
                  fill={BRAND_INK}
                  className="text-[10px] font-medium"
                >
                  {`On trace (case #${graph.caseId.toString()})`}
                </text>
              ) : null}
              <title>{ariaLabel}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function TraceListView({
  graph,
  assignments,
  onSelectEdge,
}: {
  graph: TraceGraph;
  assignments: PersonaAssignments;
  onSelectEdge: (id: string) => void;
}) {
  const columns: Array<TableColumn<TraceEdge>> = [
    {
      key: "transfer",
      header: "Transfer",
      render: (edge) => (
        <span className="font-semibold text-ink tabular-nums">
          #{edge.transferId.toString()}
        </span>
      ),
    },
    {
      key: "from",
      header: "From",
      render: (edge) => (
        <AddressCell address={edge.fromAddress} assignments={assignments} />
      ),
    },
    {
      key: "to",
      header: "To",
      render: (edge) => {
        const quarantineNode = graph.nodes.find(
          (node) => node.role === "quarantine" && node.id === edge.to,
        );
        if (quarantineNode) {
          return <span className="text-sm text-ink">Quarantine</span>;
        }
        return (
          <AddressCell address={edge.toAddress} assignments={assignments} />
        );
      },
    },
    {
      key: "prevOut",
      header: "Prev out",
      render: (edge) =>
        edge.prevOut === 0n ? (
          <span className="text-ink-muted">None</span>
        ) : (
          <span className="tabular-nums">#{edge.prevOut.toString()}</span>
        ),
    },
    {
      key: "status",
      header: "Public status",
      render: (edge) => (
        <StatusPill tone={edge.traced || edge.isOrigin ? "brand" : "neutral"}>
          {edge.isOrigin
            ? "Origin transfer"
            : edge.traced
              ? `Traced out: tx #${edge.transferId.toString()}`
              : "Untraced"}
        </StatusPill>
      ),
    },
    {
      key: "details",
      header: "Details",
      render: (edge) => (
        <Button
          variant="quiet"
          onClick={() => onSelectEdge(edge.id)}
          aria-label={`Inspect transfer #${edge.transferId.toString()}`}
        >
          Inspect
        </Button>
      ),
    },
  ];

  return (
    <TableView
      caption="Trace transfers"
      columns={columns}
      rows={graph.edges}
      getRowKey={(row) => row.id}
      empty={
        <EmptyState
          variant="plain"
          title="No transfers in this case"
          description="Public Logged transfers for this case appear here."
        />
      }
    />
  );
}

function NodePanelItems({
  node,
  graph,
  assignments,
}: {
  node: TraceNode;
  graph: TraceGraph;
  assignments: PersonaAssignments;
}) {
  const persona = personaFor(node.address, assignments);
  const items: Array<{ label: string; value: ReactNode }> = [];

  if (node.address) {
    items.push({
      label: "Address",
      value: <AddressBadge address={node.address} />,
    });
  } else {
    items.push({
      label: "Address",
      value: "Quarantine address is not configured.",
    });
  }

  if (persona) {
    items.push({ label: "Demo persona", value: persona });
  }

  if (node.onTrace) {
    items.push({
      label: "On-trace cursor",
      value: (
        <span className="tabular-nums">{`Transfer #${node.cursor.toString()}`}</span>
      ),
    });
  }

  items.push({
    label: "Outgoing transfer ids",
    value:
      node.outgoingTransferIds.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {node.outgoingTransferIds.map((transferId) => (
            <li key={transferId.toString()} className="tabular-nums">
              {`Transfer #${transferId.toString()}`}
            </li>
          ))}
        </ul>
      ) : (
        "No public outgoing transfers in this map."
      ),
  });

  if (node.role === "origin") {
    items.push({
      label: "Case role",
      value: `Origin recipient for case #${graph.caseId.toString()}`,
    });
  }

  return items;
}

function EdgePanelItems({
  edge,
  graph,
  assignments,
}: {
  edge: TraceEdge;
  graph: TraceGraph;
  assignments: PersonaAssignments;
}) {
  const fromPersona = personaFor(edge.fromAddress, assignments);
  const toQuarantine = graph.nodes.some(
    (node) => node.role === "quarantine" && node.id === edge.to,
  );
  const toPersona = toQuarantine
    ? "Quarantine"
    : personaFor(edge.toAddress, assignments);

  return [
    {
      label: "Transfer id",
      value: (
        <span className="font-semibold tabular-nums">
          #{edge.transferId.toString()}
        </span>
      ),
    },
    {
      label: "From",
      value: (
        <div className="flex flex-col gap-1">
          <AddressBadge address={edge.fromAddress} />
          {fromPersona ? (
            <span className="text-xs text-ink-muted">{fromPersona}</span>
          ) : null}
        </div>
      ),
    },
    {
      label: "To",
      value: toQuarantine ? (
        <span className="text-sm text-ink">Quarantine</span>
      ) : (
        <div className="flex flex-col gap-1">
          <AddressBadge address={edge.toAddress} />
          {toPersona ? (
            <span className="text-xs text-ink-muted">{toPersona}</span>
          ) : null}
        </div>
      ),
    },
    {
      label: "Prev out",
      value:
        edge.prevOut === 0n ? (
          <span className="text-ink-muted">None</span>
        ) : (
          <span className="tabular-nums">#{edge.prevOut.toString()}</span>
        ),
    },
    {
      label: "Block",
      value:
        edge.blockNumber === null ? (
          <span className="text-ink-muted">Unavailable</span>
        ) : (
          <span className="tabular-nums">#{edge.blockNumber.toString()}</span>
        ),
    },
    {
      label: "Transaction",
      value:
        edge.transactionHash === null ? (
          <span className="text-ink-muted">Unavailable</span>
        ) : (
          <span
            className="font-mono text-sm break-all text-ink"
            title={edge.transactionHash}
          >
            {truncateHex(edge.transactionHash, 10, 8)}
          </span>
        ),
    },
  ];
}

function TraceMapContent({
  tokenAddress,
  initialCaseId,
}: {
  tokenAddress: Address;
  initialCaseId?: string;
}) {
  const queryClient = useQueryClient();
  const { assignments } = usePersona();
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(
    initialCaseId ?? null,
  );
  const [selection, setSelection] = useState<TraceSelection>(null);
  const quarantineAddress = isConfiguredAddress(contractAddresses.quarantine)
    ? contractAddresses.quarantine
    : null;

  const casesQuery = useQuery({
    queryKey: ["trace-cases", BSC_TESTNET_ID, tokenAddress],
    queryFn: () =>
      readTraceCases({
        tokenAddress,
        fromBlock: deploymentStartBlock,
      }),
    staleTime: 15_000,
  });

  const cases = useMemo(() => casesQuery.data ?? [], [casesQuery.data]);
  const selectedCase = useMemo(() => {
    if (cases.length === 0) return null;
    if (selectedCaseId) {
      const match = cases.find(
        (traceCase) => traceCase.caseId.toString() === selectedCaseId,
      );
      if (match) return match;
    }
    return cases[0];
  }, [cases, selectedCaseId]);
  const selectedCaseKey = selectedCase?.caseId.toString() ?? "";
  const activeSelection =
    selection && selection.caseKey === selectedCaseKey ? selection : null;

  const graphQuery = useQuery({
    queryKey: [
      "trace-graph",
      BSC_TESTNET_ID,
      tokenAddress,
      selectedCaseKey || "none",
    ],
    queryFn: () => {
      if (!selectedCase) {
        throw new Error("No case selected");
      }
      return readTraceCaseGraph({
        tokenAddress,
        quarantineAddress,
        caseId: selectedCase.caseId,
        fromBlock: deploymentStartBlock,
      });
    },
    enabled: Boolean(selectedCase),
    staleTime: 15_000,
  });

  const source = graphQuery.data;
  const graph = useMemo(
    () =>
      source
        ? buildTraceGraph(source.transfers, source.caseInfo, source.cursors)
        : null,
    [source],
  );

  async function refreshTraceData() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["trace-cases", BSC_TESTNET_ID, tokenAddress],
      }),
      queryClient.invalidateQueries({
        queryKey: ["trace-graph", BSC_TESTNET_ID, tokenAddress],
      }),
    ]);
  }

  const selectedNode =
    activeSelection?.kind === "node" && graph
      ? (graph.nodes.find((node) => node.id === activeSelection.id) ?? null)
      : null;
  const selectedEdge =
    activeSelection?.kind === "edge" && graph
      ? (graph.edges.find((edge) => edge.id === activeSelection.id) ?? null)
      : null;

  function selectCase(value: string) {
    setSelectedCaseId(value);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("case", value);
      window.history.replaceState(
        null,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  }

  function renderPanel() {
    if (selectedNode && graph) {
      const persona = personaFor(selectedNode.address, assignments);
      const title =
        selectedNode.role === "quarantine"
          ? "Quarantine"
          : (persona ?? selectedNode.label);
      const status = (
        <div className="flex flex-wrap gap-1.5">
          <StatusPill tone={selectedNode.onTrace ? "brand" : "neutral"}>
            {selectedNode.onTrace
              ? `On trace (case #${graph.caseId.toString()})`
              : "Not on trace"}
          </StatusPill>
          {selectedNode.role === "origin" ? (
            <StatusPill tone="neutral">Origin wallet</StatusPill>
          ) : null}
        </div>
      );
      return (
        <TracePanel
          eyebrow="Public node metadata"
          title={title}
          status={status}
          items={NodePanelItems({
            node: selectedNode,
            graph,
            assignments,
          })}
          onClose={() => setSelection(null)}
          className="fixed inset-x-0 bottom-0 z-30 max-h-[70vh] overflow-y-auto lg:static lg:max-h-none"
        />
      );
    }

    if (selectedEdge && graph) {
      const status = (
        <StatusPill
          tone={
            selectedEdge.traced || selectedEdge.isOrigin ? "brand" : "neutral"
          }
        >
          {selectedEdge.isOrigin
            ? "Origin transfer"
            : selectedEdge.traced
              ? `Traced out: tx #${selectedEdge.transferId.toString()}`
              : "Untraced"}
        </StatusPill>
      );
      return (
        <TracePanel
          eyebrow="Public transfer metadata"
          title={`Transfer #${selectedEdge.transferId.toString()}`}
          status={status}
          items={EdgePanelItems({
            edge: selectedEdge,
            graph,
            assignments,
          })}
          onClose={() => setSelection(null)}
          className="fixed inset-x-0 bottom-0 z-30 max-h-[70vh] overflow-y-auto lg:static lg:max-h-none"
        />
      );
    }

    return (
      <TracePanel
        eyebrow="Public metadata"
        title="No node selected"
        items={[]}
        emptyMessage="Select a node or edge to inspect its address, public status, and outgoing transfer ids."
        className="hidden lg:block"
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <ScreenHeader
        title="Trace Map"
        description="Follow public transfer links for a case. Amounts and private dirty status never appear here."
      />

      {casesQuery.isPending ? (
        <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
          <Spinner label="Reading council cases" />
        </div>
      ) : casesQuery.isError ? (
        <ErrorNotice
          title="Could not read council cases"
          action={
            <Button
              variant="secondary"
              onClick={() => void casesQuery.refetch()}
              disabled={casesQuery.isFetching}
            >
              {casesQuery.isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The case events did not load from chain 97. Check the RPC connection
          and try again.
        </ErrorNotice>
      ) : cases.length === 0 ? (
        <EmptyState
          title="No cases opened yet"
          description="A case appears here after the council opens one on a public transfer."
          action={
            <ButtonLink href="/council" variant="secondary">
              Open council room
            </ButtonLink>
          }
        />
      ) : (
        <section aria-label="Trace map" className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-1.5 sm:max-w-lg">
            <label
              htmlFor="trace-case"
              className="text-sm font-medium text-ink"
            >
              Case
            </label>
            <select
              id="trace-case"
              value={selectedCase?.caseId.toString() ?? ""}
              onChange={(event) => selectCase(event.target.value)}
              className="min-h-11 w-full rounded-control border border-rule bg-surface px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              {cases.map((traceCase) => (
                <option
                  key={traceCase.caseId.toString()}
                  value={traceCase.caseId.toString()}
                >
                  {formatCaseOption(traceCase)}
                </option>
              ))}
            </select>
          </div>

          {graphQuery.isPending ? (
            <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
              <Spinner label="Reading public transfers" />
            </div>
          ) : graphQuery.isError ? (
            <ErrorNotice
              title="Could not read trace graph"
              action={
                <Button
                  variant="secondary"
                  onClick={() => void graphQuery.refetch()}
                  disabled={graphQuery.isFetching}
                >
                  {graphQuery.isFetching ? "Retrying..." : "Try again"}
                </Button>
              }
            >
              The public transfer events did not load from chain 97. Check the
              RPC connection and try again.
            </ErrorNotice>
          ) : !graph ? (
            <EmptyState
              title="Case not found"
              description="No case matches this id on chain 97. Choose another case from the list."
            />
          ) : (
            <>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id="map-heading"
                    className="text-xl font-semibold text-ink"
                  >
                    Transfer graph
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={graph.active ? "brand" : "neutral"}>
                      {graph.active ? "Case active" : "Case cleared"}
                    </StatusPill>
                    {graph.traced ? (
                      <StatusPill tone="wait">Tracing started</StatusPill>
                    ) : null}
                  </div>
                </div>
                <p className="rounded-card border border-brand-ink/20 bg-surface-tint px-4 py-3 text-sm font-medium text-ink">
                  {formatTraceBanner(graph)}
                </p>
              </div>

              {source ? (
                <TraceKeeperPanel
                  key={selectedCaseKey}
                  tokenAddress={tokenAddress}
                  source={source}
                  assignments={assignments}
                  onRefresh={refreshTraceData}
                />
              ) : null}

              {graph.edges.length === 0 ? (
                <div className="flex flex-col gap-4">
                  <EmptyState
                    title="No public transfers in this case"
                    description="Public Logged transfers for this case appear here after the origin transfer is logged."
                  />
                  <TraceLegend caseId={graph.caseId} />
                </div>
              ) : (
                <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
                  <div className="flex min-w-0 flex-col gap-4">
                    <Tabs
                      ariaLabel="Trace view"
                      items={[
                        {
                          id: "graph",
                          label: "Graph",
                          content: (
                            <TraceGraphCanvas
                              graph={graph}
                              assignments={assignments}
                              selectedNodeId={
                                activeSelection?.kind === "node"
                                  ? activeSelection.id
                                  : null
                              }
                              selectedEdgeId={
                                activeSelection?.kind === "edge"
                                  ? activeSelection.id
                                  : null
                              }
                              onSelectNode={(id) =>
                                setSelection({
                                  caseKey: selectedCaseKey,
                                  kind: "node",
                                  id,
                                })
                              }
                              onSelectEdge={(id) =>
                                setSelection({
                                  caseKey: selectedCaseKey,
                                  kind: "edge",
                                  id,
                                })
                              }
                            />
                          ),
                        },
                        {
                          id: "list",
                          label: "List view",
                          content: (
                            <TraceListView
                              graph={graph}
                              assignments={assignments}
                              onSelectEdge={(id) =>
                                setSelection({
                                  caseKey: selectedCaseKey,
                                  kind: "edge",
                                  id,
                                })
                              }
                            />
                          ),
                        },
                      ]}
                    />
                    <TraceLegend caseId={graph.caseId} />
                  </div>

                  <div className="lg:sticky lg:top-6">{renderPanel()}</div>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

export function TraceMap({ initialCaseId }: { initialCaseId?: string }) {
  const tokenAddress = contractAddresses.nodaToken;
  if (!isConfiguredAddress(tokenAddress)) {
    return (
      <div className="flex flex-col gap-8">
        <ScreenHeader
          title="Trace Map"
          description="Follow public transfer links for a case. Amounts and private dirty status never appear here."
        />
        <EmptyState
          title="Contracts not configured"
          description="Chain 97 deployment addresses are missing for NodaToken. Deploy the contracts, run scripts/sync-contracts, and rebuild the web app."
          action={
            <Button
              variant="secondary"
              onClick={() => window.location.reload()}
            >
              Reload
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <TraceMapContent
      tokenAddress={tokenAddress}
      initialCaseId={initialCaseId}
    />
  );
}

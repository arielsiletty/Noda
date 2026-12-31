import type { Metadata } from "next";
import { ScreenHeader } from "@/components/screen-header";
import {
  EmptyState,
  StatusPill,
  TableView,
  Tabs,
  TracePanel,
  type TableColumn,
} from "@/components/ui";

export const metadata: Metadata = {
  title: "Trace Map",
};

type TransferRow = {
  id: string;
  from: string;
  to: string;
  status: string;
};

const transferColumns: Array<TableColumn<TransferRow>> = [
  { key: "id", header: "Transfer", render: (row) => row.id },
  { key: "from", header: "From", render: (row) => row.from },
  { key: "to", header: "To", render: (row) => row.to },
  { key: "status", header: "Public status", render: (row) => row.status },
];

export default function TracePage() {
  return (
    <div className="flex flex-col gap-8">
      <ScreenHeader
        title="Trace Map"
        description="Follow public transfer links for an active case. Amounts and private dirty status never appear here."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section
          aria-labelledby="map-heading"
          className="flex min-w-0 flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="map-heading" className="text-xl font-semibold text-ink">
              Transfer graph
            </h2>
            <StatusPill tone="neutral">No case selected</StatusPill>
          </div>

          <Tabs
            ariaLabel="Trace view"
            items={[
              {
                id: "graph",
                label: "Graph",
                content: (
                  <div className="flex min-h-72 flex-col items-center justify-center gap-2 rounded-card border border-rule bg-canvas p-6 text-center sm:min-h-96">
                    <p className="text-base font-semibold text-ink">
                      No active case loaded
                    </p>
                    <p className="max-w-md text-sm text-ink-muted">
                      Open a case from the Council Room to draw its public
                      transfer path. Traced links use the ink stain color, and
                      untraced links stay neutral.
                    </p>
                  </div>
                ),
              },
              {
                id: "list",
                label: "List view",
                content: (
                  <TableView
                    caption="Trace transfers"
                    columns={transferColumns}
                    rows={[]}
                    getRowKey={(row) => row.id}
                    empty={
                      <EmptyState
                        variant="plain"
                        title="No transfers in this case"
                        description="Public transfer rows appear here when an active case is loaded."
                      />
                    }
                  />
                ),
              },
            ]}
          />

          <p className="text-sm text-ink-muted">
            Amounts are encrypted and never shown here. This map only shows
            public transfer links and which links have been processed by a
            keeper.
          </p>
        </section>

        <TracePanel
          eyebrow="Public metadata"
          title="No node selected"
          items={[]}
          emptyMessage="Select a node or edge to inspect its address, public status, and outgoing transfer ids."
        />
      </div>
    </div>
  );
}

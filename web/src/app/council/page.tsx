import type { Metadata } from "next";
import { ScreenHeader } from "@/components/screen-header";
import {
  EmptyState,
  QuorumMeter,
  TableView,
  type TableColumn,
} from "@/components/ui";
import { InfoIcon } from "@/components/ui/icons";

export const metadata: Metadata = {
  title: "Council Room",
};

type ProposalRow = {
  id: string;
  action: string;
  target: string;
  approvals: string;
  status: string;
};

const columns: Array<TableColumn<ProposalRow>> = [
  { key: "action", header: "Action", render: (row) => row.action },
  { key: "target", header: "Target", render: (row) => row.target },
  {
    key: "approvals",
    header: "Approvals",
    render: (row) => <span className="tabular-nums">{row.approvals}</span>,
  },
  { key: "status", header: "Status", render: (row) => row.status },
];

export default function CouncilPage() {
  return (
    <div className="flex flex-col gap-8">
      <ScreenHeader
        title="Council Room"
        description="Five council members approve cases and unwrap holds with published thresholds."
      />

      <div className="flex items-start gap-3 rounded-card border border-rule bg-canvas p-4">
        <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
        <p className="text-sm text-ink">
          Read-only for non-council accounts. Only council member wallets can
          create proposals or approve them.
        </p>
      </div>

      <section
        aria-labelledby="thresholds-heading"
        className="flex flex-col gap-4"
      >
        <h2 id="thresholds-heading" className="text-xl font-semibold text-ink">
          Approval thresholds
        </h2>
        <div className="grid gap-6 rounded-card border border-rule bg-canvas p-4 sm:grid-cols-2 sm:p-6">
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium text-ink">Open a case</p>
            <QuorumMeter
              approvals={0}
              threshold={2}
              total={5}
              label="Open case threshold example"
            />
            <p className="text-sm text-ink-muted">
              A new proposal starts at 0/5 approvals. It opens a case at 2/5.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:border-l sm:border-rule sm:pl-6">
            <p className="text-sm font-medium text-ink">Clear a case</p>
            <QuorumMeter
              approvals={0}
              threshold={3}
              total={5}
              label="Clear case threshold example"
            />
            <p className="text-sm text-ink-muted">
              Clearing a case requires 3/5 approvals before any trace starts.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="proposals-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="proposals-heading" className="text-xl font-semibold text-ink">
            Proposals
          </h2>
          <p className="text-sm text-ink-muted">
            Hold and release unwraps also require 2/5.
          </p>
        </div>
        <TableView
          caption="Council proposals"
          columns={columns}
          rows={[]}
          getRowKey={(row) => row.id}
          empty={
            <EmptyState
              variant="plain"
              title="No proposals yet"
              description="Council proposals appear here after a transfer is selected and the council contract is configured."
            />
          }
        />
      </section>
    </div>
  );
}

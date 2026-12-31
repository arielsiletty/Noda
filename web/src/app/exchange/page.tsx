import type { Metadata } from "next";
import { ScreenHeader } from "@/components/screen-header";
import { EmptyState, Lamp, TableView, type TableColumn } from "@/components/ui";

export const metadata: Metadata = {
  title: "Exchange Desk",
};

type DepositRow = {
  id: string;
  sender: string;
  time: string;
  action: string;
};

const depositColumns: Array<TableColumn<DepositRow>> = [
  { key: "id", header: "Transfer", render: (row) => row.id },
  { key: "sender", header: "Sender", render: (row) => row.sender },
  { key: "time", header: "Time", render: (row) => row.time },
  { key: "action", header: "Action", render: (row) => row.action },
];

type ProofRow = {
  id: string;
  owner: string;
  received: string;
  action: string;
};

const proofColumns: Array<TableColumn<ProofRow>> = [
  { key: "id", header: "Proof", render: (row) => row.id },
  { key: "owner", header: "Owner", render: (row) => row.owner },
  { key: "received", header: "Received", render: (row) => row.received },
  { key: "action", header: "Action", render: (row) => row.action },
];

export default function ExchangePage() {
  return (
    <div className="flex flex-col gap-8">
      <ScreenHeader
        title="Exchange Desk"
        description="Screen incoming deposits and review clean proofs without seeing encrypted amounts."
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <section
            aria-labelledby="deposits-heading"
            className="flex flex-col gap-4"
          >
            <h2
              id="deposits-heading"
              className="text-xl font-semibold text-ink"
            >
              Incoming deposits
            </h2>
            <TableView
              caption="Incoming deposits"
              columns={depositColumns}
              rows={[]}
              getRowKey={(row) => row.id}
              empty={
                <EmptyState
                  variant="plain"
                  title="No deposits loaded"
                  description="Deposits to the exchange address appear here from public transfer events. Screening stays hidden until you choose it."
                />
              }
            />
          </section>

          <section
            aria-labelledby="proofs-heading"
            className="flex flex-col gap-4"
          >
            <h2 id="proofs-heading" className="text-xl font-semibold text-ink">
              Clean proof inbox
            </h2>
            <TableView
              caption="Clean proof inbox"
              columns={proofColumns}
              rows={[]}
              getRowKey={(row) => row.id}
              empty={
                <EmptyState
                  variant="plain"
                  title="No clean proofs yet"
                  description="Clean proofs shared with the exchange verifier address appear here without an amount."
                />
              }
            />
          </section>
        </div>

        <section
          aria-labelledby="lamp-heading"
          className="order-first flex flex-col gap-3 lg:order-last"
        >
          <h2 id="lamp-heading" className="text-xl font-semibold text-ink">
            Screening lamp
          </h2>
          <Lamp status="idle" />
        </section>
      </div>
    </div>
  );
}

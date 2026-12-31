import type { Metadata } from "next";
import { ScreenHeader } from "@/components/screen-header";
import { EmptyState, TableView, Tabs, type TableColumn } from "@/components/ui";

export const metadata: Metadata = {
  title: "Public View",
};

type TransferRow = {
  id: string;
  from: string;
  to: string;
  amountHandle: string;
  dirtyHandle: string;
  time: string;
};

const transferColumns: Array<TableColumn<TransferRow>> = [
  { key: "id", header: "Transfer", render: (row) => row.id },
  { key: "from", header: "From", render: (row) => row.from },
  { key: "to", header: "To", render: (row) => row.to },
  {
    key: "amountHandle",
    header: "Amount handle",
    render: (row) => row.amountHandle,
  },
  {
    key: "dirtyHandle",
    header: "Dirty handle",
    render: (row) => row.dirtyHandle,
  },
  { key: "time", header: "Time", render: (row) => row.time },
];

type CaseRow = {
  id: string;
  originTx: string;
  openedAtTx: string;
  status: string;
};

const caseColumns: Array<TableColumn<CaseRow>> = [
  { key: "id", header: "Case", render: (row) => row.id },
  { key: "originTx", header: "Origin transfer", render: (row) => row.originTx },
  {
    key: "openedAtTx",
    header: "Opened at transfer",
    render: (row) => row.openedAtTx,
  },
  { key: "status", header: "Status", render: (row) => row.status },
];

type UnwrapRow = {
  id: string;
  receiver: string;
  time: string;
  status: string;
};

const unwrapColumns: Array<TableColumn<UnwrapRow>> = [
  { key: "id", header: "Request", render: (row) => row.id },
  { key: "receiver", header: "Receiver", render: (row) => row.receiver },
  { key: "time", header: "Time", render: (row) => row.time },
  { key: "status", header: "Status", render: (row) => row.status },
];

type TokenRow = {
  token: string;
  address: string;
  underlying: string;
  rate: string;
};

const tokenColumns: Array<TableColumn<TokenRow>> = [
  { key: "token", header: "Token", render: (row) => row.token },
  { key: "address", header: "Address", render: (row) => row.address },
  { key: "underlying", header: "Underlying", render: (row) => row.underlying },
  { key: "rate", header: "Rate", render: (row) => row.rate },
];

export default function ExplorerPage() {
  return (
    <div className="flex flex-col gap-8">
      <ScreenHeader
        title="Public View"
        description="Public transfer links, cases, unwraps, and encrypted handles. No balances or private status."
      />

      <section aria-label="Public ledger">
        <Tabs
          ariaLabel="Public ledger sections"
          items={[
            {
              id: "transfers",
              label: "Transfers",
              content: (
                <TableView
                  caption="Public transfers"
                  columns={transferColumns}
                  rows={[]}
                  getRowKey={(row) => row.id}
                  empty={
                    <EmptyState
                      variant="plain"
                      title="No transfers logged yet"
                      description="Public transfer records appear here once the token contracts are configured and transfers are logged."
                    />
                  }
                />
              ),
            },
            {
              id: "cases",
              label: "Cases",
              content: (
                <TableView
                  caption="Public cases"
                  columns={caseColumns}
                  rows={[]}
                  getRowKey={(row) => row.id}
                  empty={
                    <EmptyState
                      variant="plain"
                      title="No cases opened yet"
                      description="Case metadata appears here when the council opens a case on a transfer."
                    />
                  }
                />
              ),
            },
            {
              id: "unwraps",
              label: "Unwraps",
              content: (
                <TableView
                  caption="Public unwrap requests"
                  columns={unwrapColumns}
                  rows={[]}
                  getRowKey={(row) => row.id}
                  empty={
                    <EmptyState
                      variant="plain"
                      title="No unwrap requests yet"
                      description="Public unwrap request and finalization events appear here without encrypted pre-finalize amounts."
                    />
                  }
                />
              ),
            },
            {
              id: "tokens",
              label: "Tokens",
              content: (
                <TableView
                  caption="Token metadata"
                  columns={tokenColumns}
                  rows={[]}
                  getRowKey={(row) => row.token}
                  empty={
                    <EmptyState
                      variant="plain"
                      title="Token metadata not configured"
                      description="Token addresses, underlying asset, and wrap rate appear here once contract configuration is available."
                    />
                  }
                />
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}

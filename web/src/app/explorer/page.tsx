import type { Metadata } from "next";
import { ExplorerView, parseExplorerSearchParams } from "@/features/explorer";

export const metadata: Metadata = {
  title: "Public View",
};

export default async function ExplorerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const state = parseExplorerSearchParams(params ?? {});
  const stateKey = `${state.tab}:${state.transferId?.toString() ?? state.transferParam ?? "all"}`;
  return (
    <ExplorerView
      key={stateKey}
      initialTransferId={state.transferId?.toString() ?? null}
      initialTransferError={state.transferError}
      initialTab={state.tab}
    />
  );
}

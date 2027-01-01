import type { Metadata } from "next";
import { TraceMap } from "@/features/trace";

export const metadata: Metadata = {
  title: "Trace Map",
};

export default async function TracePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawCase = Array.isArray(params.case) ? params.case[0] : params.case;
  const initialCaseId =
    typeof rawCase === "string" && /^[1-9]\d*$/.test(rawCase)
      ? rawCase
      : undefined;

  return <TraceMap initialCaseId={initialCaseId} />;
}

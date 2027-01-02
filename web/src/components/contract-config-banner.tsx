import { InfoIcon } from "@/components/ui/icons";
import { CONTRACT_LABELS, getMissingContractKeys } from "@/lib/contracts";

export function ContractConfigBanner() {
  const missing = getMissingContractKeys();
  if (missing.length === 0) return null;

  return (
    <div
      role="alert"
      className="relative z-10 mx-auto w-full max-w-5xl px-4 pt-4 md:px-8"
    >
      <div className="flex items-start gap-3 rounded-2xl border border-status-wait/25 bg-highlight-soft px-4 py-3 shadow-card">
        <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-status-wait" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold text-ink">Contracts not configured</p>
          <p className="mt-1 text-ink-muted">
            Chain 97 deployment addresses are missing for{" "}
            <span className="font-medium text-ink">
              {missing.map((key) => CONTRACT_LABELS[key]).join(", ")}
            </span>
            . Deploy the contracts to BNB Smart Chain, run{" "}
            <code className="font-mono text-xs text-ink">
              scripts/sync-contracts
            </code>
            , and rebuild the web app.
          </p>
        </div>
      </div>
    </div>
  );
}

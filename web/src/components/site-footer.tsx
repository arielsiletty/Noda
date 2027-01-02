import { STACK_ITEMS, StackLogo } from "@/components/brand/stack-logos";
import {
  CONTRACT_LABELS,
  contractAddresses,
  isConfiguredAddress,
  type ContractAddresses,
} from "@/lib/contracts";

const BSCSCAN_TESTNET_URL = "https://testnet.bscscan.com";

const FOOTER_CONTRACT_KEYS = ["usdcMock", "nodaToken", "council"] as const;

type FooterContractKey = (typeof FOOTER_CONTRACT_KEYS)[number];

type FooterContractAddresses = Pick<ContractAddresses, FooterContractKey>;

export function SiteFooter({
  addresses = contractAddresses,
}: {
  addresses?: FooterContractAddresses;
} = {}) {
  const contracts = FOOTER_CONTRACT_KEYS.flatMap((key) => {
    const address = addresses[key];
    return isConfiguredAddress(address)
      ? [{ key, address, label: CONTRACT_LABELS[key] }]
      : [];
  });

  return (
    <footer className="mt-10 border-t border-rule py-8 text-sm text-ink-muted">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-6">
          <p>Noda Ikut is a demonstration build. No real value is involved.</p>
          <p>Network: BNB Smart Chain (97)</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span>Built with</span>
          <ul
            aria-label="Technology stack"
            className="flex flex-wrap items-center gap-x-4 gap-y-2"
          >
            {STACK_ITEMS.map((item) => (
              <li key={item.key}>
                <a
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${item.name} (opens in a new tab)`}
                  className="inline-flex min-h-7 items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors duration-150 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
                >
                  <StackLogo item={item} size={18} />
                  {item.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
        {contracts.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>Contracts on BscScan:</span>
            <ul
              aria-label="Contract links on BscScan"
              className="flex flex-wrap items-center gap-x-4"
            >
              {contracts.map((contract) => (
                <li key={contract.key}>
                  <a
                    href={`${BSCSCAN_TESTNET_URL}/address/${contract.address}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`View ${contract.label} contract on BscScan (opens in a new tab)`}
                    title={contract.address}
                    className="inline-flex min-h-11 items-center font-medium text-brand-ink underline underline-offset-4 transition-colors duration-150 hover:text-brand-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
                  >
                    {contract.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </footer>
  );
}

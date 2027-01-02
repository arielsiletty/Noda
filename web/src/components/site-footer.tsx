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
    <footer className="border-t border-rule bg-canvas">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-4 py-6 text-sm text-ink-muted sm:px-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-6">
          <p>Noda Ikut is a testnet prototype. No real value is involved.</p>
          <p>Network: BNB Smart Chain Testnet (97)</p>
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
                    className="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-2 transition-colors duration-150 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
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

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  account: {
    address: "0x1111111111111111111111111111111111111111" as string | undefined,
    chainId: 97 as number | undefined,
  },
  contracts: {
    nodaToken: "0x3333333333333333333333333333333333333333",
    council: "0x2222222222222222222222222222222222222222",
    usdcMock: "0x5555555555555555555555555555555555555555",
  },
}));

vi.mock("wagmi", () => ({
  useAccount: () => harness.account,
}));

vi.mock("@/lib/contracts", () => ({
  contractAddresses: harness.contracts,
}));

import {
  DecryptionCacheReset,
  decryptionScopeKey,
} from "./decryption-state-reset";

const DECRYPTION_KEY = [
  "zama.decryption",
  { encryptedValue: "0xabc", contractAddress: harness.contracts.nodaToken },
];

function renderReset(queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <DecryptionCacheReset />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  harness.account.address = "0x1111111111111111111111111111111111111111";
  harness.account.chainId = 97;
  harness.contracts.nodaToken = "0x3333333333333333333333333333333333333333";
  harness.contracts.council = "0x2222222222222222222222222222222222222222";
  harness.contracts.usdcMock = "0x5555555555555555555555555555555555555555";
});

afterEach(cleanup);

describe("DecryptionCacheReset", () => {
  it("clears cached decrypted values on account, chain, and contract changes", () => {
    const queryClient = new QueryClient();
    const view = renderReset(queryClient);

    queryClient.setQueryData(DECRYPTION_KEY, 1234560000n);
    queryClient.setQueryData(["wallet-overview"], "public metadata");
    expect(queryClient.getQueryData(DECRYPTION_KEY)).toBe(1234560000n);

    harness.account.address = "0x9999999999999999999999999999999999999999";
    view.rerender(
      <QueryClientProvider client={queryClient}>
        <DecryptionCacheReset />
      </QueryClientProvider>,
    );
    expect(queryClient.getQueryData(DECRYPTION_KEY)).toBeUndefined();
    expect(queryClient.getQueryData(["wallet-overview"])).toBe(
      "public metadata",
    );

    queryClient.setQueryData(DECRYPTION_KEY, 42n);
    harness.account.chainId = 31337;
    view.rerender(
      <QueryClientProvider client={queryClient}>
        <DecryptionCacheReset />
      </QueryClientProvider>,
    );
    expect(queryClient.getQueryData(DECRYPTION_KEY)).toBeUndefined();

    queryClient.setQueryData(DECRYPTION_KEY, 7n);
    harness.contracts.nodaToken = "0x4444444444444444444444444444444444444444";
    view.rerender(
      <QueryClientProvider client={queryClient}>
        <DecryptionCacheReset />
      </QueryClientProvider>,
    );
    expect(queryClient.getQueryData(DECRYPTION_KEY)).toBeUndefined();
  });

  it("keeps the decrypted cache while the scope is unchanged", () => {
    const queryClient = new QueryClient();
    const view = renderReset(queryClient);
    queryClient.setQueryData(DECRYPTION_KEY, 99n);

    harness.account.address = harness.account.address?.toUpperCase();
    view.rerender(
      <QueryClientProvider client={queryClient}>
        <DecryptionCacheReset />
      </QueryClientProvider>,
    );

    expect(queryClient.getQueryData(DECRYPTION_KEY)).toBe(99n);
  });

  it("builds a case-insensitive scope key that includes all contracts", () => {
    const base = decryptionScopeKey({
      chainId: 97,
      address: "0xABCDEF0000000000000000000000000000000000",
      tokenAddress: harness.contracts.nodaToken,
      councilAddress: harness.contracts.council,
      usdcAddress: harness.contracts.usdcMock,
    });
    expect(base).toBe(base.toLowerCase());

    const variants = [
      decryptionScopeKey({
        chainId: 97,
        address: "0xABCDEF0000000000000000000000000000000001",
        tokenAddress: harness.contracts.nodaToken,
        councilAddress: harness.contracts.council,
        usdcAddress: harness.contracts.usdcMock,
      }),
      decryptionScopeKey({
        chainId: 31337,
        address: "0xABCDEF0000000000000000000000000000000000",
        tokenAddress: harness.contracts.nodaToken,
        councilAddress: harness.contracts.council,
        usdcAddress: harness.contracts.usdcMock,
      }),
      decryptionScopeKey({
        chainId: 97,
        address: "0xABCDEF0000000000000000000000000000000000",
        tokenAddress: "0x4444444444444444444444444444444444444444",
        councilAddress: harness.contracts.council,
        usdcAddress: harness.contracts.usdcMock,
      }),
      decryptionScopeKey({
        chainId: 97,
        address: "0xABCDEF0000000000000000000000000000000000",
        tokenAddress: harness.contracts.nodaToken,
        councilAddress: "0x4444444444444444444444444444444444444444",
        usdcAddress: harness.contracts.usdcMock,
      }),
      decryptionScopeKey({
        chainId: 97,
        address: "0xABCDEF0000000000000000000000000000000000",
        tokenAddress: harness.contracts.nodaToken,
        councilAddress: harness.contracts.council,
        usdcAddress: "0x4444444444444444444444444444444444444444",
      }),
    ];
    for (const variant of variants) {
      expect(variant).not.toBe(base);
    }
  });
});

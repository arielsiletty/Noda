import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const missing = vi.hoisted(() => ({
  keys: [] as Array<"usdcMock" | "nodaToken" | "council" | "quarantine">,
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    getMissingContractKeys: () => missing.keys,
  };
});

import { ContractConfigBanner } from "./contract-config-banner";

afterEach(() => {
  cleanup();
  missing.keys = [];
});

describe("ContractConfigBanner", () => {
  it("renders nothing when every contract address is configured", () => {
    render(<ContractConfigBanner />);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a clear banner with the missing contract names", () => {
    missing.keys = ["usdcMock", "council"];

    render(<ContractConfigBanner />);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Contracts not configured");
    expect(alert.textContent).toContain("USDCMock, Council");
    expect(alert.textContent).toContain(
      "Deploy the contracts to BNB Smart Chain Testnet",
    );
  });
});

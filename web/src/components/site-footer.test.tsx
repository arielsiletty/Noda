import { cleanup, render, screen, within } from "@testing-library/react";
import { zeroAddress } from "viem";
import { afterEach, describe, expect, it } from "vitest";
import { SiteFooter } from "./site-footer";

const ADDRESSES = {
  usdcMock: "0x1111111111111111111111111111111111111111",
  nodaToken: "0x2222222222222222222222222222222222222222",
  council: "0x3333333333333333333333333333333333333333",
} as const;

afterEach(cleanup);

describe("SiteFooter", () => {
  it("shows the network indicator and testnet disclaimer", () => {
    render(<SiteFooter addresses={ADDRESSES} />);

    expect(
      screen.getByText("Network: BNB Smart Chain Testnet (97)"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Noda Ikut is a testnet prototype. No real value is involved.",
      ),
    ).toBeTruthy();
  });

  it("links each configured contract to BscScan", () => {
    render(<SiteFooter addresses={ADDRESSES} />);

    const list = screen.getByRole("list", {
      name: "Contract links on BscScan",
    });
    const links = within(list).getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual([
      "USDCMock",
      "NodaToken",
      "Council",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      `https://testnet.bscscan.com/address/${ADDRESSES.usdcMock}`,
      `https://testnet.bscscan.com/address/${ADDRESSES.nodaToken}`,
      `https://testnet.bscscan.com/address/${ADDRESSES.council}`,
    ]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noreferrer");
    }

    expect(
      screen
        .getByRole("link", {
          name: "View Council contract on BscScan (opens in a new tab)",
        })
        .getAttribute("href"),
    ).toBe(`https://testnet.bscscan.com/address/${ADDRESSES.council}`);
  });

  it("omits missing or zero-address contract links", () => {
    render(
      <SiteFooter
        addresses={{
          usdcMock: zeroAddress,
          nodaToken: ADDRESSES.nodaToken,
          council: zeroAddress,
        }}
      />,
    );

    expect(screen.getByText("Contracts on BscScan:")).toBeTruthy();
    expect(
      screen
        .getByRole("link", {
          name: "View NodaToken contract on BscScan (opens in a new tab)",
        })
        .getAttribute("href"),
    ).toBe(`https://testnet.bscscan.com/address/${ADDRESSES.nodaToken}`);
    expect(
      screen.queryByRole("link", {
        name: "View USDCMock contract on BscScan (opens in a new tab)",
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", {
        name: "View Council contract on BscScan (opens in a new tab)",
      }),
    ).toBeNull();
  });

  it("hides the contract row when no addresses are configured", () => {
    render(
      <SiteFooter
        addresses={{
          usdcMock: zeroAddress,
          nodaToken: zeroAddress,
          council: zeroAddress,
        }}
      />,
    );

    expect(screen.queryByText("Contracts on BscScan:")).toBeNull();
    expect(
      screen.queryByRole("list", { name: "Contract links on BscScan" }),
    ).toBeNull();
  });
});

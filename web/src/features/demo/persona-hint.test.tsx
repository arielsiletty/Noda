import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PersonaProvider } from "./persona-context";
import { PersonaHint } from "./persona-hint";
import { personaStorageKey } from "./personas";

const ADDRESS_A = "0x1111111111111111111111111111111111111111";
const ADDRESS_B = "0x2222222222222222222222222222222222222222";

type MockConnection = {
  address?: string;
  chainId?: number;
  connector?: {
    getProvider?: () => Promise<unknown>;
  };
};

const wagmiState = vi.hoisted(() => ({
  value: {
    address: undefined,
    chainId: 97,
    connector: undefined,
  } as MockConnection,
}));

vi.mock("wagmi", () => ({
  useAccount: () => wagmiState.value,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/wallet",
}));

function setConnection(next: MockConnection) {
  wagmiState.value = next;
}

function renderHint() {
  return render(
    <PersonaProvider>
      <PersonaHint />
    </PersonaProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  setConnection({ address: undefined, chainId: 97, connector: undefined });
});

afterEach(() => {
  cleanup();
});

describe("PersonaHint", () => {
  it("tells the viewer when a connected wallet is not a demo persona", () => {
    setConnection({ address: ADDRESS_B, chainId: 97 });
    renderHint();

    expect(
      screen.getByText(/Connected wallet is not a demo persona/),
    ).toBeTruthy();
    expect(screen.queryByText(/No persona selected/)).toBeNull();
  });

  it("prompts for a persona when no wallet is connected", () => {
    renderHint();

    expect(screen.getByText(/No persona selected/)).toBeTruthy();
  });

  it("shows the assigned persona and screen guidance", () => {
    window.localStorage.setItem(
      personaStorageKey(97),
      JSON.stringify({ victim: ADDRESS_A }),
    );
    setConnection({ address: ADDRESS_A, chainId: 97 });
    renderHint();

    expect(screen.getByText("Victim")).toBeTruthy();
    expect(screen.getByText(/Wrap USDC/)).toBeTruthy();
  });
});

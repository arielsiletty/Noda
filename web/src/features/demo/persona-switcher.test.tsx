import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { PersonaProvider, usePersona } from "./persona-context";
import { PersonaSwitcher } from "./persona-switcher";
import { personaStorageKey } from "./personas";

const ADDRESS_A = "0x1111111111111111111111111111111111111111";
const ADDRESS_B = "0x2222222222222222222222222222222222222222";
const ADDRESS_D = "0x4444444444444444444444444444444444444444";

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

function setConnection(next: MockConnection) {
  wagmiState.value = next;
}

function renderSwitcher() {
  return render(
    <PersonaProvider>
      <PersonaSwitcher />
    </PersonaProvider>,
  );
}

function SessionProbe() {
  const { sessionKey, personaId } = usePersona();
  return (
    <output data-testid="session-probe">{`${personaId ?? "none"}:${sessionKey}`}</output>
  );
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  window.localStorage.clear();
  setConnection({ address: undefined, chainId: 97, connector: undefined });
});

afterEach(() => {
  cleanup();
});

describe("PersonaSwitcher", () => {
  it("assigns the connected address and rejects a duplicate assignment", () => {
    setConnection({ address: ADDRESS_A, chainId: 97 });
    renderSwitcher();

    fireEvent.click(screen.getByRole("button", { name: "Demo personas" }));
    const dialog = screen.getByRole("dialog") as HTMLDialogElement;
    expect(dialog.open).toBe(true);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Assign current address to Victim",
      }),
    );

    expect(screen.getByRole("status").textContent).toContain(
      "Victim uses 0x1111...1111.",
    );
    expect(
      JSON.parse(window.localStorage.getItem(personaStorageKey(97))!),
    ).toEqual({
      victim: ADDRESS_A,
    });
    expect(screen.getByRole("button", { name: "Victim" })).toBeTruthy();
    expect(screen.getAllByText("0x1111...1111").length).toBeGreaterThan(0);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Assign current address to Thief",
      }),
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "This address is already assigned to Victim. Remove that assignment first.",
    );
    expect(
      JSON.parse(window.localStorage.getItem(personaStorageKey(97))!),
    ).toEqual({
      victim: ADDRESS_A,
    });
  });

  it("persists per chain and follows the active account", async () => {
    setConnection({ address: ADDRESS_A, chainId: 97 });
    const first = renderSwitcher();
    fireEvent.click(screen.getByRole("button", { name: "Demo personas" }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Assign current address to Victim",
      }),
    );
    first.unmount();

    window.localStorage.setItem(
      personaStorageKey(31337),
      JSON.stringify({ exchange: ADDRESS_D }),
    );

    setConnection({ address: ADDRESS_A, chainId: 97 });
    const view = renderSwitcher();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Victim" })).toBeTruthy(),
    );

    setConnection({ address: ADDRESS_B, chainId: 97 });
    view.rerender(
      <PersonaProvider>
        <PersonaSwitcher />
      </PersonaProvider>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Demo personas" }),
      ).toBeTruthy(),
    );

    setConnection({ address: ADDRESS_D, chainId: 31337 });
    view.rerender(
      <PersonaProvider>
        <PersonaSwitcher />
      </PersonaProvider>,
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Exchange" })).toBeTruthy(),
    );
  });

  it("resets persona-derived session state on account and chain change", async () => {
    setConnection({ address: ADDRESS_A, chainId: 97 });
    const view = render(
      <PersonaProvider>
        <SessionProbe />
      </PersonaProvider>,
    );

    expect(screen.getByTestId("session-probe").textContent).toBe(
      "none:97:0x1111111111111111111111111111111111111111",
    );

    setConnection({ address: ADDRESS_B, chainId: 97 });
    view.rerender(
      <PersonaProvider>
        <SessionProbe />
      </PersonaProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("session-probe").textContent).toBe(
        "none:97:0x2222222222222222222222222222222222222222",
      ),
    );

    setConnection({ address: ADDRESS_B, chainId: 31337 });
    view.rerender(
      <PersonaProvider>
        <SessionProbe />
      </PersonaProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("session-probe").textContent).toBe(
        "none:31337:0x2222222222222222222222222222222222222222",
      ),
    );

    setConnection({ address: ADDRESS_B, chainId: 1 });
    view.rerender(
      <PersonaProvider>
        <SessionProbe />
      </PersonaProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("session-probe").textContent).toBe(
        "none:1:0x2222222222222222222222222222222222222222",
      ),
    );

    setConnection({ address: ADDRESS_B, chainId: 56 });
    view.rerender(
      <PersonaProvider>
        <SessionProbe />
      </PersonaProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("session-probe").textContent).toBe(
        "none:56:0x2222222222222222222222222222222222222222",
      ),
    );
  });

  it("disables persona assignment outside demo chains", () => {
    setConnection({ address: ADDRESS_A, chainId: 1 });
    renderSwitcher();

    fireEvent.click(screen.getByRole("button", { name: "Demo personas" }));

    expect(
      screen.getByText(/Demo personas work on BNB Smart Chain Testnet/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Assign current address/ }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Select .* persona/ }),
    ).toBeNull();
  });

  it("instructs and asks the wallet to switch when an assigned account is another address", async () => {
    window.localStorage.setItem(
      personaStorageKey(97),
      JSON.stringify({ victim: ADDRESS_A, thief: ADDRESS_B }),
    );
    const request = vi.fn().mockResolvedValue({});
    const getProvider = vi.fn().mockResolvedValue({ request });
    setConnection({
      address: ADDRESS_A,
      chainId: 97,
      connector: { getProvider },
    });
    renderSwitcher();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Victim" })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Victim" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Select Thief persona" }),
    );

    expect(
      screen.getByText(/This persona is assigned to/).textContent,
    ).toContain("0x2222...2222");
    expect(screen.getByRole("button", { name: "Victim" })).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Ask wallet to switch to Thief account",
      }),
    );

    await waitFor(() => expect(getProvider).toHaveBeenCalledTimes(1));
    expect(request).toHaveBeenCalledWith({
      method: "wallet_requestPermissions",
      params: [{ eth_accounts: {} }],
    });
    expect((await screen.findByRole("status")).textContent).toContain(
      "Choose the assigned account in your wallet.",
    );
  });

  it("removes an assignment and closes the dialog", async () => {
    window.localStorage.setItem(
      personaStorageKey(97),
      JSON.stringify({ victim: ADDRESS_A }),
    );
    setConnection({ address: ADDRESS_A, chainId: 97 });
    renderSwitcher();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Victim" })).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Victim" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Victim assignment" }),
    );

    expect(window.localStorage.getItem(personaStorageKey(97))).toBe("{}");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Demo personas" }),
      ).toBeTruthy(),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Close demo personas" }),
    );
    await waitFor(() =>
      expect(document.querySelector("dialog")?.open).toBe(false),
    );
  });
});

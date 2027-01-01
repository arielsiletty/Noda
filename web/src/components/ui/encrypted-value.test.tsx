import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EncryptedValue } from "./encrypted-value";

afterEach(cleanup);

const PLAINTEXT = "1,234,567.89";

describe("EncryptedValue", () => {
  it("never renders the supplied plaintext while hidden", () => {
    render(
      <EncryptedValue
        state="hidden"
        value={PLAINTEXT}
        suffix="nUSDC"
        onReveal={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Encrypted value hidden").textContent).toBe(
      "••••••",
    );
    expect(screen.queryByText(PLAINTEXT)).toBeNull();
    expect(document.body.textContent).not.toContain(PLAINTEXT);
    expect(screen.getByRole("button", { name: "Reveal" })).toBeTruthy();
  });

  it("never renders the supplied plaintext while pending or failed", () => {
    const view = render(
      <EncryptedValue
        state="pending"
        value={PLAINTEXT}
        pendingLabel="Decryption pending"
      />,
    );

    expect(screen.getByText("••••••")).toBeTruthy();
    expect(screen.getByText("Decryption pending")).toBeTruthy();
    expect(view.container.textContent).not.toContain(PLAINTEXT);

    view.rerender(
      <EncryptedValue
        state="error"
        value={PLAINTEXT}
        onReveal={vi.fn()}
        errorMessage="Relayer unavailable."
      />,
    );

    expect(screen.getByText("••••••")).toBeTruthy();
    expect(screen.getByText("Decryption failed")).toBeTruthy();
    expect(screen.getByText("Relayer unavailable.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(view.container.textContent).not.toContain(PLAINTEXT);
  });

  it("shows the value only when revealed and wires reveal and hide actions", () => {
    const onReveal = vi.fn();
    const onHide = vi.fn();
    const view = render(
      <EncryptedValue state="hidden" value={PLAINTEXT} onReveal={onReveal} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    expect(onReveal).toHaveBeenCalledTimes(1);

    view.rerender(
      <EncryptedValue
        state="revealed"
        value={PLAINTEXT}
        suffix="nUSDC"
        onHide={onHide}
      />,
    );

    expect(screen.getByText(PLAINTEXT)).toBeTruthy();
    expect(screen.getByText("nUSDC")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it("does not offer a reveal action for unusable handles", () => {
    render(<EncryptedValue state="hidden" suffix="nUSDC" />);

    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
    expect(screen.getByLabelText("Encrypted value hidden")).toBeTruthy();
  });
});

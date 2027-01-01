import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  TxStatus,
  type TxStatusState,
  type TxStatusVariant,
} from "./tx-status";

afterEach(cleanup);

const STEP_LABELS: Record<TxStatusVariant, string[]> = {
  decryption: ["Encrypting", "Confirming", "Pending decryption", "Done"],
  transfer: ["Encrypting", "Confirming", "Pending", "Confirmed"],
  action: ["Confirming", "Pending", "Confirmed"],
  screening: ["Confirming", "Pending decryption", "Done"],
};

function stepText(): string[] {
  return Array.from(
    document.querySelectorAll(
      'ol[aria-label="Transaction progress"] > li > span:last-child > span:last-child',
    ),
    (node) => node.textContent ?? "",
  );
}

function currentStep(): string | null {
  return document.querySelector('[aria-current="step"]')?.textContent ?? null;
}

describe("TxStatus", () => {
  it.each(Object.entries(STEP_LABELS) as Array<[TxStatusVariant, string[]]>)(
    "renders every step label for the %s variant",
    (variant, labels) => {
      render(<TxStatus variant={variant} state="confirming" />);
      expect(screen.getByLabelText("Transaction progress")).toBeTruthy();
      expect(stepText()).toEqual(labels);
    },
  );

  it.each<[TxStatusVariant, TxStatusState, string]>([
    ["decryption", "encrypting", "Encrypting"],
    ["decryption", "confirming", "Confirming"],
    ["decryption", "pending", "Pending decryption"],
    ["decryption", "pending-decryption", "Pending decryption"],
    ["decryption", "done", "Done"],
    ["transfer", "encrypting", "Encrypting"],
    ["transfer", "confirming", "Confirming"],
    ["transfer", "pending", "Pending"],
    ["transfer", "pending-decryption", "Pending"],
    ["transfer", "done", "Confirmed"],
    ["action", "confirming", "Confirming"],
    ["action", "pending", "Pending"],
    ["action", "done", "Confirmed"],
    ["screening", "confirming", "Confirming"],
    ["screening", "pending", "Pending decryption"],
    ["screening", "pending-decryption", "Pending decryption"],
    ["screening", "done", "Done"],
  ])("marks the active step for %s %s", (variant, state, activeLabel) => {
    render(<TxStatus variant={variant} state={state} />);
    if (state === "done") {
      expect(currentStep()).toBeNull();
    } else {
      expect(currentStep()).toBe(activeLabel);
    }
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each<[TxStatusVariant, "encrypting" | "confirming" | "pending", string]>([
    ["decryption", "encrypting", "Encrypting"],
    ["decryption", "confirming", "Confirming"],
    ["decryption", "pending", "Pending decryption"],
    ["transfer", "encrypting", "Encrypting"],
    ["transfer", "confirming", "Confirming"],
    ["transfer", "pending", "Pending"],
    ["action", "confirming", "Confirming"],
    ["action", "pending", "Pending"],
    ["screening", "confirming", "Confirming"],
    ["screening", "pending", "Pending decryption"],
  ])(
    "marks the failed step and shows the error for %s failed at %s",
    (variant, failedAt, failedLabel) => {
      render(
        <TxStatus
          variant={variant}
          state="failed"
          failedAt={failedAt}
          error="Wallet rejected the transaction."
          errorTitle="Action failed"
        />,
      );
      expect(currentStep()).not.toBeNull();
      const failedStep = document.querySelector('[aria-current="step"]');
      expect(failedStep?.textContent).toBe("Failed");
      expect(stepText().filter((label) => label === "Failed")).toHaveLength(1);
      expect(failedLabel.length).toBeGreaterThan(0);
      expect(screen.getByRole("alert").textContent).toContain("Action failed");
      expect(screen.getByText("Wallet rejected the transaction.")).toBeTruthy();
    },
  );

  it("renders a default failure message when no error text is provided", () => {
    render(
      <TxStatus variant="transfer" state="failed" failedAt="confirming" />,
    );

    expect(screen.getByText("Transaction failed")).toBeTruthy();
    expect(
      screen.getByText(
        "The transaction did not complete. Check your wallet and try again.",
      ),
    ).toBeTruthy();
  });
});

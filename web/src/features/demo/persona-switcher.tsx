"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AddressBadge, Button, StatusPill } from "@/components/ui";
import { BlockedIcon, CloseIcon, InfoIcon } from "@/components/ui/icons";
import { truncateHex } from "@/lib/format";
import { PersonaMark } from "./persona-mark";
import { usePersona } from "./persona-context";
import {
  DEMO_NO_VALUE_LABEL,
  PERSONAS,
  findPersonaByAddress,
  getPersona,
  sameDemoAddress,
  type PersonaId,
} from "./personas";

type Feedback = {
  personaId: PersonaId;
  tone: "error" | "info";
  message: string;
};

export function PersonaSwitcher() {
  const {
    persona,
    personaId,
    selectedPersonaId,
    address,
    chainId,
    demoEnabled,
    assignments,
    setPersona,
    assignAddress,
    clearAssignment,
    requestAccountSwitch,
  } = usePersona();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [switchPromptFor, setSwitchPromptFor] = useState<PersonaId | null>(
    null,
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const closeDialog = () => {
    setOpen(false);
    setFeedback(null);
    setSwitchPromptFor(null);
  };

  const personaAddress = personaId ? assignments[personaId] : undefined;
  const displayAddress = personaAddress ?? address;
  const currentAssignedPersonaId = findPersonaByAddress(assignments, address);

  const handleAssign = (id: PersonaId) => {
    const result = assignAddress(id);
    if (!result.ok) {
      if (result.reason === "duplicate" && result.personaId) {
        setFeedback({
          personaId: id,
          tone: "error",
          message: `This address is already assigned to ${getPersona(result.personaId).label}. Remove that assignment first.`,
        });
      } else if (result.reason === "wrong-chain") {
        setFeedback({
          personaId: id,
          tone: "error",
          message:
            "Switch your wallet to chain 97 or localhost 31337 to assign an account.",
        });
      } else if (result.reason === "no-address") {
        setFeedback({
          personaId: id,
          tone: "error",
          message: "Connect a wallet before assigning an account.",
        });
      } else {
        setFeedback({
          personaId: id,
          tone: "error",
          message: "The connected address is not a valid EVM address.",
        });
      }
      return;
    }

    setFeedback({
      personaId: id,
      tone: "info",
      message: `${getPersona(id).label} uses ${truncateHex(result.address)}.`,
    });
  };

  const handleSelect = (id: PersonaId) => {
    setPersona(id);
    setSwitchPromptFor(null);
    setFeedback(null);
  };

  const handleRemove = (id: PersonaId) => {
    clearAssignment(id);
    setFeedback(null);
    setSwitchPromptFor(null);
  };

  const handleRequestSwitch = async (id: PersonaId) => {
    const requested = await requestAccountSwitch();
    setSwitchPromptFor(id);
    setFeedback({
      personaId: id,
      tone: "info",
      message: requested
        ? "Choose the assigned account in your wallet. This page follows the active account."
        : "Switch to the assigned account in your wallet. This page follows the active account.",
    });
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-rule bg-surface px-3 text-sm font-medium text-ink transition-colors duration-150 hover:bg-surface-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
      >
        {persona ? (
          <PersonaMark persona={persona} className="h-4 w-4 shrink-0" />
        ) : (
          <InfoIcon className="h-4 w-4 shrink-0 text-ink-muted" />
        )}
        <span>{persona ? persona.label : "Demo personas"}</span>
      </button>
      {persona && displayAddress ? (
        <AddressBadge address={displayAddress} showCopy={false} />
      ) : null}

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onCancel={(event) => {
          event.preventDefault();
          closeDialog();
        }}
        onClose={() => {
          if (open) closeDialog();
        }}
        className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-card border border-rule bg-surface p-0 text-ink shadow-raised backdrop:bg-ink/30 backdrop:backdrop-blur-sm"
      >
        <div className="flex max-h-[min(48rem,calc(100vh-2rem))] flex-col gap-4 overflow-y-auto p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-2">
              <h2 id={titleId} className="text-xl font-semibold text-ink">
                Demo personas
              </h2>
              <p id={descriptionId} className="text-sm text-ink-muted">
                Assign accounts to the four demo roles. Personas follow the
                active wallet account.
              </p>
            </div>
            <button
              type="button"
              onClick={closeDialog}
              aria-label="Close demo personas"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control border border-rule bg-surface text-ink-muted transition-colors duration-150 hover:bg-surface-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:transition-none"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="neutral">{DEMO_NO_VALUE_LABEL}</StatusPill>
            <StatusPill tone="neutral">
              {chainId ? `Chain ${chainId}` : "Wallet not connected"}
            </StatusPill>
          </div>

          {!demoEnabled ? (
            <div className="flex items-start gap-2 rounded-card border border-rule bg-surface p-3 text-sm text-ink shadow-card">
              <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
              <p>
                Demo personas work on BNB Smart Chain (chain 97) or localhost
                (chain 31337). Switch networks in your wallet to assign
                accounts.
              </p>
            </div>
          ) : !address ? (
            <div className="flex items-start gap-2 rounded-card border border-rule bg-surface p-3 text-sm text-ink shadow-card">
              <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
              <p>
                Connect a wallet on chain 97, then assign the current account to
                each persona one at a time.
              </p>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">
              Current account:{" "}
              <span className="font-mono text-ink">{truncateHex(address)}</span>
              . Switch accounts in your wallet to map the other personas.
            </p>
          )}

          <ul className="divide-y divide-rule border-y border-rule">
            {PERSONAS.map((item) => {
              const assigned = assignments[item.id];
              const isCurrent = personaId === item.id;
              const isSelected =
                selectedPersonaId === item.id &&
                (Boolean(assigned) || !currentAssignedPersonaId);
              const canSelect =
                demoEnabled &&
                !isCurrent &&
                !isSelected &&
                (Boolean(assigned) || !currentAssignedPersonaId);
              const matchesActive =
                Boolean(assigned && address) &&
                sameDemoAddress(assigned, address);
              const needsSwitch =
                Boolean(assigned && address) && !matchesActive;
              const rowFeedback =
                feedback?.personaId === item.id ? feedback : null;
              const showSwitchPrompt = isSelected && needsSwitch;

              return (
                <li key={item.id} className="flex flex-col gap-3 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <PersonaMark
                        persona={item}
                        className="mt-0.5 h-4 w-4 shrink-0"
                      />
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold text-ink">
                          {item.label}
                        </h3>
                        <p className="text-sm text-ink-muted">
                          {item.description}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {isCurrent ? (
                        <StatusPill tone="brand">Current persona</StatusPill>
                      ) : null}
                      {needsSwitch ? (
                        <StatusPill tone="wait">Switch account</StatusPill>
                      ) : matchesActive ? (
                        <StatusPill tone="clean">Active account</StatusPill>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="text-sm font-medium text-ink-muted">
                      Assigned account
                    </span>
                    {assigned ? (
                      <AddressBadge address={assigned} showCopy={false} />
                    ) : (
                      <span className="text-sm text-ink-muted">
                        No address assigned
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {demoEnabled && address ? (
                      <Button
                        variant="secondary"
                        onClick={() => handleAssign(item.id)}
                        disabled={matchesActive}
                        aria-label={`Assign current address to ${item.label}`}
                      >
                        {matchesActive
                          ? "Assigned to current address"
                          : "Assign current address"}
                      </Button>
                    ) : null}
                    {canSelect ? (
                      <Button
                        variant="secondary"
                        onClick={() => handleSelect(item.id)}
                        aria-label={`Select ${item.label} persona`}
                      >
                        Select persona
                      </Button>
                    ) : null}
                    {demoEnabled && assigned ? (
                      <Button
                        variant="quiet"
                        onClick={() => handleRemove(item.id)}
                        aria-label={`Remove ${item.label} assignment`}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>

                  {showSwitchPrompt ? (
                    <div className="flex flex-col gap-2 rounded-card border border-rule bg-surface p-3 text-sm text-ink shadow-card">
                      <p>
                        This persona is assigned to{" "}
                        <span className="font-mono">
                          {truncateHex(assigned ?? "")}
                        </span>
                        . Switch to that account in your wallet. The persona
                        updates when that account is active.
                      </p>
                      <div>
                        <Button
                          variant="secondary"
                          onClick={() => handleRequestSwitch(item.id)}
                          aria-label={`Ask wallet to switch to ${item.label} account`}
                        >
                          {switchPromptFor === item.id
                            ? "Ask wallet again"
                            : "Ask wallet to switch account"}
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {rowFeedback?.tone === "error" ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 text-sm text-ink"
                    >
                      <BlockedIcon className="mt-0.5 h-4 w-4 shrink-0 text-status-dirty" />
                      <span>
                        <span className="font-semibold text-status-dirty">
                          Address not assigned.{" "}
                        </span>
                        {rowFeedback.message}
                      </span>
                    </div>
                  ) : null}
                  {rowFeedback?.tone === "info" ? (
                    <p role="status" className="text-sm text-ink-muted">
                      {rowFeedback.message}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <p className="text-sm text-ink-muted">
            Mappings are saved in this browser per chain. No private keys or
            mnemonics are stored. Remove an assignment to move an address to
            another persona.
          </p>
        </div>
      </dialog>
    </div>
  );
}

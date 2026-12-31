"use client";

import { usePathname } from "next/navigation";
import { StatusPill } from "@/components/ui";
import { PersonaMark } from "./persona-mark";
import { usePersona } from "./persona-context";
import { DEMO_NO_VALUE_LABEL, getPersonaGuidance } from "./personas";

export function PersonaHint() {
  const { persona, demoEnabled, chainId } = usePersona();
  const pathname = usePathname();

  return (
    <div className="border-b border-rule bg-canvas">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm sm:px-6">
        <StatusPill tone="neutral">{DEMO_NO_VALUE_LABEL}</StatusPill>
        {persona ? (
          <>
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              <PersonaMark persona={persona} className="h-4 w-4 shrink-0" />
              {persona.label}
            </span>
            <span className="min-w-0 text-ink-muted">
              {getPersonaGuidance(persona, pathname)}
            </span>
          </>
        ) : demoEnabled ? (
          <span className="text-ink-muted">
            No persona selected. Open Demo personas to assign the active
            account.
          </span>
        ) : chainId === undefined ? (
          <span className="text-ink-muted">
            Open Demo personas to assign a testnet account.
          </span>
        ) : (
          <span className="text-ink-muted">
            Demo personas are available on chain 97 or localhost 31337.
          </span>
        )}
      </div>
    </div>
  );
}

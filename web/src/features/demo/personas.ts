import { getAddress, isAddress } from "viem";

export const PERSONA_IDS = [
  "victim",
  "thief",
  "intermediary",
  "exchange",
] as const;

export type PersonaId = (typeof PERSONA_IDS)[number];

export type PersonaAccent = "brand" | "deep" | "ink" | "muted";

export type PersonaIconName = PersonaId;

export type ScreenId =
  "home" | "wallet" | "council" | "trace" | "exchange" | "explorer";

export type PersonaDefinition = {
  id: PersonaId;
  label: string;
  description: string;
  accent: PersonaAccent;
  icon: PersonaIconName;
  guidance: string;
  screenGuidance: Partial<Record<ScreenId, string>>;
};

export type PersonaAssignments = Partial<Record<PersonaId, string>>;

export const DEMO_NO_VALUE_LABEL = "Testnet demo, no real value";
export const PERSONA_STORAGE_PREFIX = "noda:demo-personas:v1";
export const DEMO_CHAIN_IDS = [97, 31337] as const;

export const PERSONAS: readonly PersonaDefinition[] = [
  {
    id: "victim",
    label: "Victim",
    description:
      "Holds the funds that start the demo trail before the first transfer.",
    accent: "brand",
    icon: "victim",
    guidance:
      "Wrap test USDC, send the opening transfer to the Thief, and follow the public trail.",
    screenGuidance: {
      wallet:
        "Wrap test USDC and send the opening transfer to the Thief account.",
      council:
        "This account is not a council member. Proposals stay read-only here.",
      trace:
        "Trace the public transfer path that starts from this wallet's opening transfer.",
      exchange:
        "Only the Exchange account screens incoming deposits. Switch to that account for this screen.",
      explorer:
        "Public rows show transfer links and encrypted handles, never balances or amounts.",
    },
  },
  {
    id: "thief",
    label: "Thief",
    description:
      "Receives the opening transfer and splits it toward other accounts.",
    accent: "deep",
    icon: "thief",
    guidance:
      "Receive funds from the Victim, then forward part of them to the Intermediary or Exchange.",
    screenGuidance: {
      wallet:
        "Receive the opening transfer and forward part of it to the Intermediary.",
      council:
        "Cases opened on your transfers appear here for council approval.",
      trace:
        "Follow outgoing transfers from this account on the public trace map.",
      exchange:
        "This account is not the Exchange recipient. Switch to the Exchange account to screen deposits.",
      explorer:
        "This address appears on public transfers and case links without private status.",
    },
  },
  {
    id: "intermediary",
    label: "Intermediary",
    description:
      "Passes funds across extra hops so the trace has a path to follow.",
    accent: "ink",
    icon: "intermediary",
    guidance:
      "Move funds between the Thief and the Exchange so trace hops stay visible.",
    screenGuidance: {
      wallet:
        "Send received funds onward to the Exchange account to add another trace hop.",
      council:
        "Watch proposals and case status on this account in read-only mode.",
      trace: "Trace the next eligible outgoing transfer from this account.",
      exchange:
        "Only the Exchange account screens deposits. Switch to the Exchange account for this screen.",
      explorer:
        "Public rows link this account to incoming and outgoing transfers.",
    },
  },
  {
    id: "exchange",
    label: "Exchange",
    description:
      "Receives exchange deposits, screens them, and reviews clean proofs.",
    accent: "muted",
    icon: "exchange",
    guidance:
      "Screen incoming deposits and review clean proofs without seeing encrypted amounts.",
    screenGuidance: {
      wallet:
        "Hold exchange deposits and share a clean proof with this account as the verifier.",
      council: "Watch council proposals on this account in read-only mode.",
      trace:
        "Follow public transfer links that lead into the exchange deposit address.",
      exchange:
        "Screen each incoming deposit, then review clean proofs in the inbox.",
      explorer:
        "Public rows show exchange deposit links and encrypted handles, never amounts.",
    },
  },
] as const;

const personaById = new Map<PersonaId, PersonaDefinition>(
  PERSONAS.map((persona) => [persona.id, persona]),
);

export function getPersona(id: PersonaId): PersonaDefinition {
  const persona = personaById.get(id);
  if (!persona) {
    throw new Error(`Unknown persona: ${id}`);
  }
  return persona;
}

export function isDemoChain(chainId: number | undefined | null): boolean {
  return chainId === 97 || chainId === 31337;
}

export function screenIdForPath(pathname: string): ScreenId {
  if (pathname === "/wallet" || pathname.startsWith("/wallet/")) {
    return "wallet";
  }
  if (pathname === "/council" || pathname.startsWith("/council/")) {
    return "council";
  }
  if (pathname === "/trace" || pathname.startsWith("/trace/")) {
    return "trace";
  }
  if (pathname === "/exchange" || pathname.startsWith("/exchange/")) {
    return "exchange";
  }
  if (pathname === "/explorer" || pathname.startsWith("/explorer/")) {
    return "explorer";
  }
  return "home";
}

export function getPersonaGuidance(
  persona: PersonaDefinition,
  pathname: string,
): string {
  return persona.screenGuidance[screenIdForPath(pathname)] ?? persona.guidance;
}

export function normalizeDemoAddress(
  value: string | null | undefined,
): string | null {
  if (!value || !isAddress(value)) {
    return null;
  }
  return getAddress(value);
}

export function sameDemoAddress(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const normalizedLeft = normalizeDemoAddress(left);
  const normalizedRight = normalizeDemoAddress(right);
  return Boolean(
    normalizedLeft &&
    normalizedRight &&
    normalizedLeft.toLowerCase() === normalizedRight.toLowerCase(),
  );
}

export function personaStorageKey(chainId: number): string {
  return `${PERSONA_STORAGE_PREFIX}:${chainId}`;
}

export function findPersonaByAddress(
  assignments: PersonaAssignments,
  address: string | null | undefined,
): PersonaId | undefined {
  const normalized = normalizeDemoAddress(address);
  if (!normalized) {
    return undefined;
  }
  const target = normalized.toLowerCase();
  return PERSONA_IDS.find((id) => {
    const assigned = assignments[id];
    return assigned ? assigned.toLowerCase() === target : false;
  });
}

export function sanitizePersonaAssignments(input: unknown): PersonaAssignments {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }

  const record = input as Record<string, unknown>;
  const result: PersonaAssignments = {};

  for (const id of PERSONA_IDS) {
    const value = record[id];
    if (typeof value !== "string") {
      continue;
    }
    const address = normalizeDemoAddress(value);
    if (!address || findPersonaByAddress(result, address)) {
      continue;
    }
    result[id] = address;
  }

  return result;
}

export function loadPersonaAssignments(chainId: number): PersonaAssignments {
  if (typeof window === "undefined") {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(personaStorageKey(chainId));
    if (!raw) {
      return {};
    }
    return sanitizePersonaAssignments(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

export function savePersonaAssignments(
  chainId: number,
  assignments: PersonaAssignments,
): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(
      personaStorageKey(chainId),
      JSON.stringify(sanitizePersonaAssignments(assignments)),
    );
  } catch {
    // Storage can be unavailable in private browsing modes.
  }
}

export type AssignAddressResult =
  | {
      ok: true;
      address: string;
      assignments: PersonaAssignments;
    }
  | {
      ok: false;
      reason: "invalid-address" | "duplicate";
      address?: string;
      personaId?: PersonaId;
    };

export function assignPersonaAddress(
  assignments: PersonaAssignments,
  personaId: PersonaId,
  rawAddress: string | null | undefined,
): AssignAddressResult {
  const address = normalizeDemoAddress(rawAddress);
  if (!address) {
    return { ok: false, reason: "invalid-address" };
  }

  const existing = findPersonaByAddress(assignments, address);
  if (existing && existing !== personaId) {
    return {
      ok: false,
      reason: "duplicate",
      address,
      personaId: existing,
    };
  }

  return {
    ok: true,
    address,
    assignments: { ...assignments, [personaId]: address },
  };
}

export function clearPersonaAddress(
  assignments: PersonaAssignments,
  personaId: PersonaId,
): PersonaAssignments {
  const next = { ...assignments };
  delete next[personaId];
  return next;
}

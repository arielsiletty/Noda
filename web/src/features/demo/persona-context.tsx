"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useAccount } from "wagmi";
import {
  PERSONA_STORAGE_PREFIX,
  assignPersonaAddress,
  clearPersonaAddress,
  findPersonaByAddress,
  getPersona,
  isDemoChain,
  normalizeDemoAddress,
  personaStorageKey,
  sameDemoAddress,
  sanitizePersonaAssignments,
  savePersonaAssignments,
  type PersonaAssignments,
  type PersonaDefinition,
  type PersonaId,
} from "./personas";

export type AssignAddressOutcome =
  | { ok: true; address: string }
  | {
      ok: false;
      reason: "invalid-address" | "duplicate" | "wrong-chain" | "no-address";
      personaId?: PersonaId;
      address?: string;
    };

export type PersonaContextValue = {
  persona: PersonaDefinition | null;
  personaId: PersonaId | null;
  selectedPersonaId: PersonaId | null;
  address: string | null;
  chainId: number | undefined;
  demoEnabled: boolean;
  assignments: PersonaAssignments;
  sessionKey: string;
  setPersona: (personaId: PersonaId) => void;
  assignAddress: (
    personaId: PersonaId,
    address?: string | null,
  ) => AssignAddressOutcome;
  clearAssignment: (personaId: PersonaId) => void;
  requestAccountSwitch: () => Promise<boolean>;
};

const EMPTY_ASSIGNMENTS: PersonaAssignments = {};
const assignmentListeners = new Set<() => void>();
const snapshotCache = new Map<
  number,
  { raw: string; value: PersonaAssignments }
>();

function readStoredAssignments(chainId: number): PersonaAssignments {
  if (typeof window === "undefined") {
    return EMPTY_ASSIGNMENTS;
  }
  try {
    const raw = window.localStorage.getItem(personaStorageKey(chainId)) ?? "";
    const cached = snapshotCache.get(chainId);
    if (cached && cached.raw === raw) {
      return cached.value;
    }
    const value = raw
      ? sanitizePersonaAssignments(JSON.parse(raw) as unknown)
      : EMPTY_ASSIGNMENTS;
    snapshotCache.set(chainId, { raw, value });
    return value;
  } catch {
    return EMPTY_ASSIGNMENTS;
  }
}

function getAssignmentsSnapshot(
  chainId: number | undefined,
): PersonaAssignments {
  if (chainId === undefined) {
    return EMPTY_ASSIGNMENTS;
  }
  return readStoredAssignments(chainId);
}

function getServerAssignmentsSnapshot(): PersonaAssignments {
  return EMPTY_ASSIGNMENTS;
}

function subscribeAssignments(listener: () => void): () => void {
  assignmentListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      assignmentListeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(PERSONA_STORAGE_PREFIX)) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    assignmentListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function notifyAssignments() {
  for (const listener of assignmentListeners) {
    listener();
  }
}

type PersonaSelection = {
  personaId: PersonaId;
  chainId: number;
  address: string | null;
};

const PersonaContext = createContext<PersonaContextValue | null>(null);

export function PersonaProvider({ children }: { children: ReactNode }) {
  const { address: connectedAddress, chainId, connector } = useAccount();
  const address =
    normalizeDemoAddress(connectedAddress) ?? connectedAddress ?? null;
  const demoEnabled = isDemoChain(chainId);
  const activeChainId = demoEnabled ? chainId : undefined;

  const assignments = useSyncExternalStore(
    subscribeAssignments,
    () => getAssignmentsSnapshot(activeChainId),
    getServerAssignmentsSnapshot,
  );
  const [selection, setSelection] = useState<PersonaSelection | null>(null);

  const selectedPersonaId =
    selection &&
    activeChainId !== undefined &&
    selection.chainId === activeChainId &&
    selection.address === address
      ? selection.personaId
      : null;

  const sessionKey = `${chainId ?? "none"}:${address?.toLowerCase() ?? "none"}`;

  const assignAddress = useCallback(
    (
      personaId: PersonaId,
      rawAddress?: string | null,
    ): AssignAddressOutcome => {
      if (activeChainId === undefined) {
        return { ok: false, reason: "wrong-chain" };
      }
      const target = rawAddress ?? address;
      if (!target) {
        return { ok: false, reason: "no-address" };
      }

      const result = assignPersonaAddress(assignments, personaId, target);
      if (!result.ok) {
        return {
          ok: false,
          reason: result.reason,
          personaId: result.personaId,
          address: result.address,
        };
      }

      savePersonaAssignments(activeChainId, result.assignments);
      notifyAssignments();
      if (address && sameDemoAddress(address, result.address)) {
        setSelection({ personaId, chainId: activeChainId, address });
      }
      return { ok: true, address: result.address };
    },
    [activeChainId, address, assignments],
  );

  const clearAssignment = useCallback(
    (personaId: PersonaId) => {
      if (activeChainId === undefined) {
        return;
      }
      const previous = assignments[personaId];
      const next = clearPersonaAddress(assignments, personaId);
      savePersonaAssignments(activeChainId, next);
      notifyAssignments();
      if (
        selection?.personaId === personaId &&
        selection.chainId === activeChainId &&
        address &&
        sameDemoAddress(address, previous)
      ) {
        setSelection(null);
      }
    },
    [activeChainId, address, assignments, selection],
  );

  const setPersona = useCallback(
    (personaId: PersonaId) => {
      if (!demoEnabled || chainId === undefined) {
        return;
      }
      setSelection({ personaId, chainId, address });
    },
    [address, chainId, demoEnabled],
  );

  const requestAccountSwitch = useCallback(async () => {
    if (!connector) {
      return false;
    }
    try {
      const provider = await connector.getProvider();
      const request = (
        provider as {
          request?: (args: {
            method: string;
            params?: unknown[];
          }) => Promise<unknown>;
        }
      )?.request;
      if (typeof request !== "function") {
        return false;
      }
      await request.call(provider, {
        method: "wallet_requestPermissions",
        params: [{ eth_accounts: {} }],
      });
      return true;
    } catch {
      return false;
    }
  }, [connector]);

  const value = useMemo<PersonaContextValue>(() => {
    const addressPersonaId = demoEnabled
      ? findPersonaByAddress(assignments, address)
      : undefined;
    const selectedAssignment = selectedPersonaId
      ? assignments[selectedPersonaId]
      : undefined;
    const selectedCanBeActive = Boolean(
      selectedPersonaId &&
      (!selectedAssignment ||
        (address && sameDemoAddress(selectedAssignment, address))),
    );
    const personaId = demoEnabled
      ? (addressPersonaId ?? (selectedCanBeActive ? selectedPersonaId : null))
      : null;
    const persona = personaId ? getPersona(personaId) : null;

    return {
      persona,
      personaId,
      selectedPersonaId,
      address,
      chainId,
      demoEnabled,
      assignments,
      sessionKey,
      setPersona,
      assignAddress,
      clearAssignment,
      requestAccountSwitch,
    };
  }, [
    address,
    assignAddress,
    assignments,
    chainId,
    clearAssignment,
    demoEnabled,
    requestAccountSwitch,
    selectedPersonaId,
    sessionKey,
    setPersona,
  ]);

  return (
    <PersonaContext.Provider value={value}>{children}</PersonaContext.Provider>
  );
}

export function usePersona(): PersonaContextValue {
  const context = useContext(PersonaContext);
  if (!context) {
    throw new Error("usePersona must be used inside PersonaProvider");
  }
  return context;
}

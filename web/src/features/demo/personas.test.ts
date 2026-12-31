import { beforeEach, describe, expect, it } from "vitest";
import { getAddress } from "viem";
import {
  PERSONAS,
  assignPersonaAddress,
  clearPersonaAddress,
  findPersonaByAddress,
  getPersona,
  getPersonaGuidance,
  isDemoChain,
  loadPersonaAssignments,
  normalizeDemoAddress,
  personaStorageKey,
  sameDemoAddress,
  sanitizePersonaAssignments,
  savePersonaAssignments,
} from "./personas";

const ADDRESS_A = "0x1111111111111111111111111111111111111111";
const ADDRESS_B = "0x2222222222222222222222222222222222222222";
const ADDRESS_C = "0x3333333333333333333333333333333333333333";

beforeEach(() => {
  window.localStorage.clear();
});

describe("demo persona definitions", () => {
  it("defines four labeled personas with English guidance", () => {
    expect(PERSONAS.map((persona) => persona.id)).toEqual([
      "victim",
      "thief",
      "intermediary",
      "exchange",
    ]);
    expect(PERSONAS.map((persona) => persona.label)).toEqual([
      "Victim",
      "Thief",
      "Intermediary",
      "Exchange",
    ]);
    for (const persona of PERSONAS) {
      expect(persona.description.length).toBeGreaterThan(10);
      expect(persona.guidance.length).toBeGreaterThan(10);
      expect(persona.accent).toBeTruthy();
      expect(persona.icon).toBe(persona.id);
    }
  });

  it("returns screen-specific guidance with a default fallback", () => {
    const exchange = getPersona("exchange");
    expect(getPersonaGuidance(exchange, "/exchange")).toContain(
      "Screen each incoming deposit",
    );
    expect(getPersonaGuidance(exchange, "/wallet")).toContain(
      "exchange deposits",
    );
    expect(getPersonaGuidance(exchange, "/unknown")).toBe(exchange.guidance);
  });

  it("enables demo mode only on chain 97 and localhost 31337", () => {
    expect(isDemoChain(97)).toBe(true);
    expect(isDemoChain(31337)).toBe(true);
    expect(isDemoChain(1)).toBe(false);
    expect(isDemoChain(56)).toBe(false);
    expect(isDemoChain(undefined)).toBe(false);
  });
});

describe("persona address assignment", () => {
  it("assigns an address and rejects assigning it to a second persona", () => {
    const first = assignPersonaAddress({}, "victim", ADDRESS_A);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const duplicate = assignPersonaAddress(
      first.assignments,
      "thief",
      ADDRESS_A.toLowerCase(),
    );
    expect(duplicate).toEqual({
      ok: false,
      reason: "duplicate",
      address: normalizeDemoAddress(ADDRESS_A),
      personaId: "victim",
    });

    const reassign = assignPersonaAddress(
      first.assignments,
      "victim",
      ADDRESS_A,
    );
    expect(reassign.ok).toBe(true);
    if (!reassign.ok) return;
    expect(reassign.assignments).toEqual({
      victim: normalizeDemoAddress(ADDRESS_A),
    });
  });

  it("rejects invalid addresses and clears one persona mapping", () => {
    expect(assignPersonaAddress({}, "thief", "not-an-address")).toEqual({
      ok: false,
      reason: "invalid-address",
    });

    const assignments = {
      victim: normalizeDemoAddress(ADDRESS_A)!,
      thief: normalizeDemoAddress(ADDRESS_B)!,
    };
    const cleared = clearPersonaAddress(assignments, "victim");
    expect(cleared).toEqual({ thief: assignments.thief });
    expect(findPersonaByAddress(cleared, ADDRESS_A)).toBeUndefined();
    expect(findPersonaByAddress(cleared, ADDRESS_B)).toBe("thief");
  });

  it("compares addresses case-insensitively", () => {
    const mixedCase = getAddress("0xabcdef0000000000000000000000000000000001");
    expect(sameDemoAddress(mixedCase, mixedCase.toLowerCase())).toBe(true);
    expect(sameDemoAddress(ADDRESS_A, ADDRESS_B)).toBe(false);
    expect(sameDemoAddress(ADDRESS_A, null)).toBe(false);
  });

  it("sanitizes stored data and keeps only the first duplicate", () => {
    const sanitized = sanitizePersonaAssignments({
      victim: ADDRESS_A,
      thief: ADDRESS_A.toLowerCase(),
      intermediary: ADDRESS_B,
      exchange: "bad",
      privateKey: "0xsecret",
      mnemonic: "secret words here",
    });
    expect(sanitized).toEqual({
      victim: normalizeDemoAddress(ADDRESS_A),
      intermediary: normalizeDemoAddress(ADDRESS_B),
    });
    expect(Object.keys(sanitized)).toEqual(["victim", "intermediary"]);
  });
});

describe("per-chain persona persistence", () => {
  it("stores address mappings in localStorage per chain", () => {
    savePersonaAssignments(97, {
      victim: normalizeDemoAddress(ADDRESS_A)!,
    });
    savePersonaAssignments(31337, {
      victim: normalizeDemoAddress(ADDRESS_B)!,
      exchange: normalizeDemoAddress(ADDRESS_C)!,
    });

    expect(loadPersonaAssignments(97)).toEqual({
      victim: normalizeDemoAddress(ADDRESS_A),
    });
    expect(loadPersonaAssignments(31337)).toEqual({
      victim: normalizeDemoAddress(ADDRESS_B),
      exchange: normalizeDemoAddress(ADDRESS_C),
    });
    expect(loadPersonaAssignments(56)).toEqual({});
    expect(personaStorageKey(97)).toBe("noda:demo-personas:v1:97");
  });

  it("stores only persona keys and addresses, never secrets", () => {
    savePersonaAssignments(97, {
      victim: normalizeDemoAddress(ADDRESS_A)!,
      // Extra fields are dropped by sanitization.
      ...({ privateKey: "0xdeadbeef", mnemonic: "one two three" } as object),
    });
    const raw = window.localStorage.getItem(personaStorageKey(97)) ?? "";
    expect(JSON.parse(raw)).toEqual({
      victim: normalizeDemoAddress(ADDRESS_A),
    });
    expect(raw).not.toContain("deadbeef");
    expect(raw).not.toContain("mnemonic");
    expect(raw).not.toContain("one two three");
  });

  it("returns an empty mapping for malformed storage", () => {
    window.localStorage.setItem(personaStorageKey(97), "{not json");
    expect(loadPersonaAssignments(97)).toEqual({});
  });
});

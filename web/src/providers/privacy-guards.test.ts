import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(process.cwd(), "src");

function listSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(full);
    if (!/\.(ts|tsx)$/.test(entry.name)) return [];
    if (/\.test\.(ts|tsx)$/.test(entry.name)) return [];
    return [full];
  });
}

function relative(file: string): string {
  return path.relative(SRC, file).split(path.sep).join("/");
}

const allFiles = listSourceFiles(SRC);

const ZAMA_IMPORT =
  /(?:from\s*["']@zama-fhe\/|import\s*\(\s*["']@zama-fhe\/|require\s*\(\s*["']@zama-fhe\/)/;
const DECRYPT_OR_PERMIT_CALL =
  /\b(?:useDecryptValues|useDecryptPublicValues|useGrantPermit|useHasPermit|useEncrypt)\s*\(/;
const WALLET_ZAMA_IMPORT =
  /from\s+["'](?:@\/features\/wallet\/wallet-zama|\.\/wallet-zama)["']/;

describe("privacy source guards", () => {
  it("limits @zama-fhe imports to the dedicated wallet wrapper and route provider", () => {
    const importers = allFiles
      .filter((file) => ZAMA_IMPORT.test(fs.readFileSync(file, "utf8")))
      .map(relative)
      .sort();

    expect(importers).toEqual([
      "features/wallet/wallet-zama.ts",
      "providers/zama-provider.tsx",
    ]);
  });

  it("keeps public routes free of Zama imports and decryption hooks", () => {
    const publicPrefixes = [
      "app/explorer/",
      "app/trace/",
      "app/council/",
      "features/explorer/",
      "features/trace/",
      "features/council/",
      "providers/providers.tsx",
    ];
    const offenders = allFiles
      .filter((file) =>
        publicPrefixes.some(
          (prefix) =>
            relative(file).startsWith(prefix) || relative(file) === prefix,
        ),
      )
      .filter((file) => {
        const source = fs.readFileSync(file, "utf8");
        return (
          ZAMA_IMPORT.test(source) ||
          WALLET_ZAMA_IMPORT.test(source) ||
          DECRYPT_OR_PERMIT_CALL.test(source) ||
          source.includes("ZamaFeatureProvider")
        );
      })
      .map(relative);

    expect(offenders).toEqual([]);
  });

  it("loads the Zama provider only on routes that decrypt or encrypt", () => {
    const walletPage = fs.readFileSync(
      path.join(SRC, "app/wallet/page.tsx"),
      "utf8",
    );
    const exchangePage = fs.readFileSync(
      path.join(SRC, "app/exchange/page.tsx"),
      "utf8",
    );
    expect(walletPage).toContain("ZamaFeatureProvider");
    expect(exchangePage).toContain("ZamaFeatureProvider");
  });

  it("prevents public navigation from prefetching Zama route chunks", () => {
    const nav = fs.readFileSync(
      path.join(SRC, "components/main-nav.tsx"),
      "utf8",
    );
    expect(nav).toContain('link.href === "/wallet"');
    expect(nav).toContain('link.href === "/exchange"');
    expect(nav).toContain("prefetch=");

    const home = fs.readFileSync(path.join(SRC, "app/page.tsx"), "utf8");
    expect(home).toMatch(/href="\/wallet"[\s\S]{0,120}prefetch=\{false\}/);
  });

  it("allows only NEXT_PUBLIC_ environment variables in app source", () => {
    const names = new Set<string>();
    for (const file of allFiles) {
      const source = fs.readFileSync(file, "utf8");
      for (const match of source.matchAll(
        /process\.env(?:\.([A-Z0-9_]+)|\[\s*["']([A-Z0-9_]+)["']\s*\])/g,
      )) {
        const name = match[1] ?? match[2];
        if (name) names.add(name);
      }
    }

    expect(
      [...names].filter((name) => !name.startsWith("NEXT_PUBLIC_")),
    ).toEqual([]);
    expect(names.has("NEXT_PUBLIC_BSC_TESTNET_RPC_URL")).toBe(true);
  });
});

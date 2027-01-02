import fs from "node:fs";
import path from "node:path";

function parseEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const values: Record<string, string> = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

/**
 * Loads local demo credentials for Synpress without logging or printing any
 * secret. Existing process environment variables take precedence over files.
 */
export function loadDemoEnv(): Record<string, string> {
  const cwd = process.cwd();
  const webRoot = fs.existsSync(path.join(cwd, "package.json"))
    ? cwd
    : path.resolve(cwd, "..");
  const root = path.dirname(webRoot);
  const fileValues = {
    ...parseEnvFile(path.join(root, ".env")),
    ...parseEnvFile(path.join(webRoot, ".env.local")),
    ...parseEnvFile(path.join(webRoot, ".env")),
  };
  return { ...fileValues, ...process.env } as Record<string, string>;
}

export function requireEnv(
  env: Record<string, string>,
  key: string,
  hint: string,
): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(
      `Missing ${key}. ${hint} Add it to the ignored root .env or the shell environment.`,
    );
  }
  return value;
}

export function normalizePrivateKey(value: string): `0x${string}` {
  const trimmed = value.trim();
  return (trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`) as `0x${string}`;
}

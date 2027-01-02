import path from "node:path";
import { defineConfig } from "@playwright/test";
import { loadDemoEnv } from "./load-env";

const here = path.resolve(process.cwd(), "scripts/synpress");
const env = loadDemoEnv();

export default defineConfig({
  testDir: here,
  testMatch: "demo.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 22 * 60 * 1000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  outputDir: path.resolve(here, "../../.demo-capture/synpress-results"),
  use: {
    baseURL: env.SYNPRESS_BASE_URL ?? "http://127.0.0.1:3000",
    viewport: { width: 1280, height: 720 },
    video: "on",
    trace: "retain-on-failure",
    actionTimeout: 60_000,
    navigationTimeout: 90_000,
  },
});

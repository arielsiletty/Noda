# Noda Web

Next.js App Router workspace for the Noda confidential USDC demo on BNB Smart Chain testnet (chain 97).

## Requirements

- Node.js 22 or newer (validated on `22.24.0`).
- npm 10 or newer.

## Versions

Versions are pinned to the combination selected in the Task 01 compatibility spike:

| Package                                   | Version            |
| ----------------------------------------- | ------------------ |
| `next`                                    | `16.5.3`           |
| `react`, `react-dom`                      | `19.3.1`           |
| `typescript`                              | `5.9.3`            |
| `tailwindcss`, `@tailwindcss/postcss`     | `4.3.5`            |
| `wagmi`                                   | `3.7.12`           |
| `viem`                                    | `2.58.16`          |
| `@tanstack/react-query`                   | `5.108.8`          |
| `@zama-fhe/sdk`                           | `3.10.0`           |
| `@zama-fhe/react-sdk`                     | `3.10.0`           |
| `eslint`, `eslint-config-next`            | `9.39.5`, `16.5.3` |
| `prettier`, `prettier-plugin-tailwindcss` | `3.10.3`, `0.8.1`  |

TypeScript is pinned to `5.9.3`, the latest stable release accepted by the `eslint-config-next@16.5.3` toolchain (`typescript-eslint@8.56.0` accepts TypeScript below `6.0.0`). TypeScript `7.1.2` remains in use in `contracts/` and is the version in the official Zama example, but it conflicts with the lint stack required for this workspace.

The stable `3.10.0` Zama SDK channel is used because it supports Node 22. The `4.0.0-alpha.29` channel requires Node 26; see `docs/submission/2026-12-30-fhevm-compatibility-spike.md` for the fallback plan.

## Scripts

Run commands from `web/`:

| Script      | Command              | Purpose                                 |
| ----------- | -------------------- | --------------------------------------- |
| `dev`       | `next dev`           | Start the local development server      |
| `build`     | `next build`         | Create the production build             |
| `start`     | `next start`         | Serve the production build              |
| `lint`      | `eslint .`           | Run ESLint with the Next.js flat config |
| `typecheck` | `tsc --noEmit`       | Check strict TypeScript types           |
| `format`    | `prettier --write .` | Format source and docs                  |

## Environment

Copy `.env.example` to `.env.local` and set the BSC testnet RPC endpoint:

```bash
cp .env.example .env.local
```

`NEXT_PUBLIC_BSC_TESTNET_RPC_URL` is the only public environment variable at this stage. When unset, reads fall back to `https://bsc-testnet.bnbchain.org`, which is rate limited and suitable for a read-only demo only. Never commit `.env.local`.

## Folder structure

```text
web/
  public/logo.png        # unchanged copy of assets/logo.png
  src/
    app/                 # routes and root layout (Server Components by default)
      wallet/            # /wallet
      council/           # /council
      trace/             # /trace
      exchange/          # /exchange
      explorer/          # /explorer
    components/          # shell, navigation, and screen helpers
      ui/                # shared design-system components
    features/            # feature-specific components and hooks per screen
    config/deployments/  # generated chain 97 address JSON
    lib/                 # contract configuration, formatters, ABIs
      contracts/         # generated ABIs, typed addresses, viem client and helpers
    providers/           # client-only wagmi, React Query, and Zama providers
```

The five route pages are honest T7.3 scaffolds that preview the paper-ledger patterns; Tasks 08 to 10 replace the empty states with live contract data and actions.

## Providers and wallet connection

`src/providers/providers.tsx` is a Client Component that wraps the app in wagmi (chain 97, injected connector, `NEXT_PUBLIC_BSC_TESTNET_RPC_URL` or the `https://bsc-testnet.bnbchain.org` fallback), React Query, and `ZamaProvider` with the `@zama-fhe/sdk/chains` BSC testnet preset and the `web()` relayer. The root layout stays a Server Component and only renders `<Providers>`. All `@zama-fhe/*` imports live inside the `"use client"` provider file.

`src/components/connect-button.tsx` handles connect, disconnect, wrong-network detection, and switching to BNB Smart Chain Testnet (chain 97), using the shared `AddressBadge`, `Button`, `ErrorNotice`, and `StatusPill` components. The root layout mounts the application shell with the network pill, wallet control, five-route navigation, and a `data-slot="persona-switcher"` mount point for T7.5. The Zama provider initialization does not request an `eth_requestAccounts` prompt on page load.

## Design system

`src/app/globals.css` defines the paper-ledger theme tokens with Tailwind CSS 4: `#fafafa` canvas, `#ffffff` surface, `#dddddd` rule, ink and muted text, brand ink, lime accent, and semantic clean/dirty/wait status colors, plus the 12/14/16/20/28/40 type scale and 8px/4px radii. `src/app/layout.tsx` loads Public Sans for UI and IBM Plex Mono for addresses, handles, and hashes through `next/font/google`.

Shared components live in `src/components/ui/`: `Button`, `Card`, `Input`, `AddressBadge`, `HandleBadge`, `StatusPill`, `TxStatus`, `EmptyState`, `Spinner`, `ErrorNotice`, `ConfirmDialog`, `Tabs`, `TableView`, `QuorumMeter`, `Lamp`, `EncryptedValue`, and `TracePanel`. The design rules and delivery gate live in `docs/design/web-ui.md`.

`src/components/app-shell.tsx` and `src/components/main-nav.tsx` provide the top bar, skip link, active-route navigation for `/wallet`, `/council`, `/trace`, `/exchange`, and `/explorer`, and the testnet footer disclaimer. `public/logo.png` is the unchanged brand asset copied from `assets/logo.png`.

## Contract configuration and ABIs

All contract addresses and ABIs come from `src/lib/contracts/`; no component hardcodes an address.

- `src/config/deployments/bscTestnet.json` holds `usdcMock`, `nodaToken`, `council`, and `quarantine` for chain 97. The committed placeholder uses zero addresses until deployment.
- `scripts/sync-contracts` (run from the repository root) reads `contracts/ignition/deployments/chain-97/deployed_addresses.json`, resolves the `USDCMock`, `NodaToken`, and `Council` outputs plus the quarantine address (`--quarantine`, `QUARANTINE_ADDRESS`, a `#Quarantine` output, or `contracts/ignition/parameters/bscTestnet.json`), and writes `web/src/config/deployments/bscTestnet.json`. It fails loudly on missing or invalid addresses. `./scripts/sync-contracts --placeholder` writes the zero-address placeholder.
- `contracts/scripts/export-abis.ts` generates `src/lib/contracts/abis/nodaToken.ts`, `council.ts`, and `usdcMock.ts` from the Hardhat artifacts as `as const` ABI objects. Run `cd contracts && npm run build && npm run export:abis`; reruns produce identical files, so ABI drift is visible in git diff.
- `src/lib/contracts/addresses.ts` validates the deployment JSON, exposes `contractAddresses`, `getMissingContractKeys()`, `contractsConfigured`, and `requireContractAddress()`. `src/lib/contracts/client.ts` defines `BSC_TESTNET_ID = 97`, the shared `publicClient`, and typed `getNodaTokenContract()`, `getCouncilContract()`, and `getUsdcMockContract()` helpers. `src/lib/contracts/index.ts` is the barrel export.
- `src/components/contract-config-banner.tsx` is mounted in the application shell. When any required address is zero or invalid it renders a `Contracts not configured` banner naming the missing contracts and the sync command instead of crashing.
- `src/lib/format.ts` provides six-decimal token amount formatting and parsing, address and handle truncation, and UTC date formatting helpers.

## Security headers

`next.config.ts` sets these response headers for every route:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security: max-age=63072000`

Zama's security model documents COOP and COEP as an optional performance setting: they enable `SharedArrayBuffer` for multi-threaded FHE, while the SDK falls back to single-threaded WASM when they are absent. The chosen BSC testnet relayer allows cross-origin POST requests (`access-control-allow-origin: *` on `/v2/input-proof`), and the injected wallet connector does not rely on cross-origin iframes. If a later wallet flow breaks under cross-origin isolation, remove the two headers to restore single-threaded mode; encryption still works.

No Content-Security-Policy is set in `next.config.ts`; if one is added later it needs a per-request nonce in middleware so Next.js hydration scripts can run.

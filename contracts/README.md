# Noda Ikut Contracts

Hardhat 3 workspace for the Noda Ikut confidential token contracts on BNB Smart Chain testnet (chain ID 97) and local FHEVM mock networks.

## Requirements

- Node.js `>=22.23.4` with npm.
- Hardhat 3 projects are ESM-only (`"type": "module"`).

## Setup

```sh
npm install
```

The project pins `@fhevm/solidity` `0.14.9` and `@openzeppelin/confidential-contracts` `0.5.3`. An npm override maps the OpenZeppelin peer dependency to the root `@fhevm/solidity` version; do not install with `--legacy-peer-deps`.

## Scripts

| Script               | Command                                      | Purpose                                                               |
| -------------------- | -------------------------------------------- | --------------------------------------------------------------------- |
| `npm run build`      | `hardhat build`                              | Compile the Solidity contracts.                                       |
| `npm test`           | `hardhat test`                               | Run the full Hardhat test suite.                                      |
| `npm run test:spike` | `hardhat test test/spike/SpikeProbe.test.ts` | Run only the FHEVM compatibility spike tests.                         |
| `npm run lint`       | `prettier --check .`                         | Check Solidity, TypeScript, JSON, Markdown, and YAML formatting.      |
| `npm run format`     | `prettier --write .`                         | Format the workspace with Prettier (with `prettier-plugin-solidity`). |
| `npm run clean`      | `hardhat clean`                              | Remove build artifacts and cache.                                     |
| `npm run node`       | `hardhat node`                               | Start the local development node on chain ID 31337.                   |
| `npm run typecheck`  | `hardhat build && tsc --noEmit`              | Typecheck the TypeScript config, scripts, and tests.                  |

## Test helpers

Shared fixtures live in `test/helpers/`:

- `fhevmFixture.ts` — creates a fresh `network.create()` connection with named wallets (`deployer`, `alice`, `bob`, `carol`, five `councilMembers`, `exchange`) and a viem public client.
- `encryption.ts` — typed wrappers around `fhevm.helpers.encryptUint64`, `decryptUint64`, and `decryptBool`.
- `deploy.ts` — deterministic deployment helpers, starting with `USDCMock` (`deployUSDCMock` / `deployFoundation`).

## Environment

Copy `.env.example` to `.env` and set `BSC_TESTNET_RPC_URL`. Never commit `.env` or private keys. Prefer the Hardhat keystore for `BSC_TESTNET_PRIVATE_KEY`:

```sh
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
```

## Networks

- `localhost`: local Hardhat node, chain ID `31337`.
- `bscTestnet`: BNB Smart Chain testnet, chain ID `97`. Provide `BSC_TESTNET_RPC_URL` and `BSC_TESTNET_PRIVATE_KEY` through the Hardhat keystore or environment variables (`npx hardhat keystore set ...`). Secrets must never be committed.

## CI

`.github/workflows/ci.yml` runs on Node 22: `npm ci`, `npm run lint`, then `npm run build && npm test` in `contracts/`.

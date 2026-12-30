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

| Script                 | Command                                                                      | Purpose                                                               |
| ---------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `npm run build`        | `hardhat build`                                                              | Compile the Solidity contracts.                                       |
| `npm test`             | `hardhat test`                                                               | Run the full Hardhat test suite.                                      |
| `npm run test:spike`   | `hardhat test test/spike/SpikeProbe.test.ts`                                 | Run only the FHEVM compatibility spike tests.                         |
| `npm run bench`        | `hardhat test test/NodaToken.benchmarks.test.ts`                             | Run the local gas and HCU benchmark report.                           |
| `npm run lint`         | `prettier --check .`                                                         | Check Solidity, TypeScript, JSON, Markdown, and YAML formatting.      |
| `npm run format`       | `prettier --write .`                                                         | Format the workspace with Prettier (with `prettier-plugin-solidity`). |
| `npm run clean`        | `hardhat clean`                                                              | Remove build artifacts and cache.                                     |
| `npm run node`         | `hardhat node`                                                               | Start the local development node on chain ID 31337.                   |
| `npm run deploy:local` | `hardhat ignition deploy ignition/modules/Foundation.ts --network localhost` | Deploy `USDCMock` and `SpikeProbe` to the local node.                 |
| `npm run smoke:local`  | `hardhat run scripts/smoke.ts`                                               | Read the local deployment addresses and check the deployed contracts. |
| `npm run typecheck`    | `hardhat build && tsc --noEmit`                                              | Typecheck the TypeScript config, scripts, and tests.                  |

## Test helpers

Shared fixtures live in `test/helpers/`:

- `fhevmFixture.ts` — creates a fresh `network.create()` connection with named wallets (`deployer`, `alice`, `bob`, `carol`, five `councilMembers`, `exchange`) and a viem public client; it also syncs the next block timestamp to wall-clock time when the isolated chain clock lags so FHEVM mock decryption permits remain valid during long test runs.
- `encryption.ts` — typed wrappers around `fhevm.helpers.encryptUint64`, `decryptUint64`, and `decryptBool`.
- `deploy.ts` — deterministic deployment helpers, starting with `USDCMock` (`deployUSDCMock` / `deployFoundation`).

## Council governance

`Council` (`contracts/contracts/Council.sol`) is a fixed five-member approval contract with no owner, admin, or mutable membership. Its constructor requires exactly five distinct non-zero addresses and stores them in constructor order; `getMembers()` and `isMember(address)` expose the public roster. Proposal ids are monotonic from `1`, and each proposal kind has a fixed threshold: `OPEN_CASE` needs 2 of 5 approvals, `CLEAR_CASE` needs 3 of 5, and `HOLD_UNWRAP` / `RELEASE_UNWRAP` each need 2 of 5.

Any member can `propose(kind, target)`. Creating a proposal records the proposer's approval as approval 1 and emits `ProposalCreated` followed by `ProposalApproved`. Other members call `approve(proposalId)` at most once each; every approval emits `ProposalApproved`, and when the kind's threshold is reached the council marks the proposal executed, emits `ProposalExecuted`, and calls the bound token (`openCase`, `clearCase`, `holdUnwrap`, or `releaseUnwrap`). `OPEN_CASE` targets must fit in `uint64` (origin transfer ids); the other kinds accept the full `uint256` range so a `bytes32` unwrap request id can be passed as `uint256(bytes32)`. Non-members revert `NotMember`; unknown ids revert `ProposalNotFound`; duplicate approvals revert `AlreadyApproved` with the member address; any approval on an executed proposal reverts `ProposalClosed`.

Because `NodaToken`'s constructor needs the council address, `Council` starts unbound. Any member can call `setNodaToken(token)` exactly once; zero addresses revert `ZeroAddress`, repeat calls revert `TokenAlreadyBound(currentToken)`, and success emits `TokenBound`. Proposals can be created before binding, but reaching a threshold before binding reverts `TokenNotBound`. Execution follows checks-effects-interactions: `executed = true` is written before the external token call, and any token revert rolls back the triggering approval and execution mark, so a failed call surfaces its error and can be retried. `proposalStatus(proposalId)` returns `(kind, target, approvals, threshold, executed, cancelled, approvers)`; the `cancelled` flag is always false in this MVP because proposal cancellation is intentionally omitted.

`test/Council.test.ts` (8 tests, using the test-only `CouncilTargetStub` under `contracts/test/`) covers constructor validation, member roster and thresholds, one-time token binding, proposer auto-approval and threshold execution, double/non-member/missing-proposal rejections, 3/5 clear and 2/5 hold/release routing with full-width `bytes32` targets, `TokenNotBound` rollback and retry, `OPEN_CASE` uint64 target bounds, and atomic rollback when the token call reverts. `NodaToken` does not yet expose `openCase` / `clearCase`; real Council ↔ token integration lands with Tasks 04.2–04.5.

## NodaToken behavior

`NodaToken` wraps `USDCMock` as a confidential token with a per-wallet encrypted dirty balance and a public transfer log. Transfers follow the dirty-first rule: taint leaves the sender before clean funds, self-transfers leave dirty unchanged, and burns are clamped to the clean balance. Mints add clean balance only. Every non-mint/non-burn transfer is logged through `Logged(transferId, from, to)` and readable with `getTransfer` / `lastOut` / `transferCount`, including zero-amount, over-balance, and self-transfers with initialized zero handles when nothing moves.

`wrap(to, amount)` pulls USDCMock from the caller at a 1:1 rate (`rate() == 1`, `decimals() == 6`), mints the confidential balance to the chosen `to`, and emits `ConfidentialTransfer` from the zero address without writing a transfer log entry. The recipient is the only party with persistent decrypt access to the minted balance handle. Missing or insufficient approvals and over-balance wraps revert with USDCMock's own ERC20 errors (bubbled by `SafeERC20`). Wrapped balances start clean; verifying that through the internal dirty state requires the test-only `NodaTokenDirtyHarness` until the Task 04 case flows exist.

`unwrap(from, to, amount)` burns only clean balance: when a request is at most `balance - dirty`, exactly that amount is burned, and any request above the clean balance (including any positive request from a fully tainted wallet) burns zero. Burning never changes the sender's dirty amount, never writes a transfer log entry, and keeps `dirty <= balance`. Every request records its block timestamp and increments `pendingUnwrapCount`. `finalizeUnwrap` reverts `UnwrapNotFound(id)` for unknown or already finalized requests, `UnwrapNotYetFinalizable(availableAt)` before `requestedAt + unwrapDelay`, and `UnwrapHeld(id)` while the council has placed a hold. On success it clears the request delay/hold metadata and decrements `pendingUnwrapCount` before verifying the public decryption proof and paying `cleartextAmount * rate()` underlying tokens to the request receiver; the inherited request metadata is deleted as part of finalization.

`holdUnwrap(id)` and `releaseUnwrap(id)` are callable only by the immutable `council` address (non-council reverts `OnlyCouncil(caller)`), require a pending request (`UnwrapNotFound` for unknown or already finalized ids), and emit `UnwrapHeldByCouncil` / `UnwrapReleasedByCouncil`. Both `unwrap` overloads route through the same internal `_unwrap` override, so both are subject to the delay and council hold.

`returnDirty()` sends the caller's entire encrypted dirty balance to the immutable `quarantine` address through the standard transfer path and returns the logged transfer id. A never-tainted clean wallet whose dirty handle is uninitialized is a silent no-op returning `0` (no transfer, no log entry, no event). Once the dirty handle exists, the transfer runs even if its encrypted value is zero, so a repeated call (or an initialized-zero wallet) appends a zero-amount log entry rather than branching on ciphertext. On a tainted wallet, the dirty-first rule and the `dirty <= balance` invariant move exactly the dirty amount: the caller's dirty becomes zero, quarantine receives that taint, `DirtyReturned(from, quarantine, transferId)` and OZ `ConfidentialTransfer` are emitted, and the `Transfer` log entry advances the caller's `prevOut`/`lastOut` chain. The contract grants quarantine no ACL on dirty state, so quarantined taint can never be unwrapped (even an operator-initiated unwrap from quarantine burns at most its clean balance under the all-or-nothing clamp).

`test/NodaToken.unwrapGuard.test.ts` covers the clean, partially tainted, and fully tainted matrix plus finalize underlying payouts through the mock public-decryption helper. `test/NodaToken.unwrapDelay.test.ts` covers the exact `requestedAt + unwrapDelay` boundary, payout and metadata deletion after finalization, council-only hold/release and unknown-id errors, both `unwrap` overloads, and two consecutive rejected (zero-burn) unwraps staying collision-free: the mock assigns a fresh nonzero ciphertext handle to each zero burn, so both requests remain pending and finalizable without bricking the wrapper. `test/NodaToken.returnDirty.test.ts` covers dirty balance transfer and taint conservation, log/prevOut chaining, dirty-handle ACL denial, post-return clean unwrap, never-tainted no-op vs initialized-zero logging, and operator-initiated unwrap attempts against quarantine.

`test/NodaToken.unwrapAttacks.test.ts` covers the four unwrap attack scenarios end-to-end: fully tainted unwrap paying zero, held pre-report unwrap reverting `UnwrapHeld` until council release, over-clean partial-taint rejection followed by exact-clean burn leaving only taint, and repeated zero-burn requests staying collision-free before a later clean unwrap after `returnDirty`. It also covers return-dirty-then-unwrap and dirty conservation across wallets and quarantine. Under the all-or-nothing clamp (PRD U5 / T3.1), a partially tainted wallet (800 balance, 300 dirty) requesting 800 burns 0 rather than clamping to 500; requesting exactly 500 burns 500 and leaves 300/300. `test/NodaToken.invariants.test.ts` adds a seeded invariant-3 property loop over randomized wallet states (including clean, fully tainted, and partial-taint edges), checking that burn is at most the clean balance, over-clean requests burn 0, the maximum burnable equals `balance - dirty`, finalize payouts equal burn × rate, and total dirty is conserved across wallets and quarantine.

All four `confidentialTransferAndCall` / `confidentialTransferFromAndCall` overloads are intentionally disabled in the MVP and revert with `TransferAndCallDisabled()`: the inherited refund path can pull a recipient's pre-existing taint back to the sender under the dirty-first rule. Use `confidentialTransfer` or `confidentialTransferFrom` instead.

`test/NodaToken.invariants.test.ts` checks the core invariants (`dirty <= balance` for every wallet and transfer-only taint conservation) across deterministic split, mixing, back-and-forth, zero/self/over-balance scenarios and a seeded 100-step randomized sequence over five wallets. Taint is seeded through the test-only `NodaTokenDirtyHarness` until Task 04 provides real case flows.

## Gas and HCU benchmarks

`npm run bench` runs `test/NodaToken.benchmarks.test.ts`. The test measures receipt `gasUsed` and `@fhevm/hardhat-plugin-v3` `fhevm.computeTransactionHCU` (a local receipt walker over `FHEVMExecutor` operator events using the vendored v0.14 price table) for the inherited plain ERC-7984 baseline (`contracts/test/ERC7984Baseline.sol`, test-only), NodaToken wrap cold/warm, dirty-first transfer cold/warm, clean unwrap request/finalize, and `returnDirty`, asserting the analytical HCU totals and depth values. Local mock gas is not a coprocessor latency measurement and does not include BSC testnet overhead; the analytical HCU budget for the not-yet-implemented `openCase` and `trace` paths is documented in the Task 03 submission log and must be re-measured once Tasks 04–05 land.

## Environment

Copy `.env.example` to `.env` and set `BSC_TESTNET_RPC_URL`. Never commit `.env` or private keys. Prefer the Hardhat keystore for `BSC_TESTNET_PRIVATE_KEY`:

```sh
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
```

## Networks

- `localhost`: local Hardhat node, chain ID `31337`.
- `bscTestnet`: BNB Smart Chain testnet, chain ID `97`. Provide `BSC_TESTNET_RPC_URL` and `BSC_TESTNET_PRIVATE_KEY` through the Hardhat keystore or environment variables (`npx hardhat keystore set ...`). Secrets must never be committed.

## Local node and Ignition deployment

Use two terminals from `contracts/` to smoke-test the deployment path on chain ID `31337`:

```sh
# Terminal 1: start the local node (leave it running)
npx hardhat node
```

The FHEVM plugin prepares the cleartext mock stack before the node starts accepting requests and prints a line like `fhevm: cleartext FHEVM stack on 'node' (chainId 31337) ... verified`. Add `-vvv` to list the mock contract addresses.

```sh
# Terminal 2: deploy USDCMock and SpikeProbe, then verify the deployment
npx hardhat ignition deploy ignition/modules/Foundation.ts --network localhost
npx hardhat run scripts/smoke.ts
```

`npm run deploy:local` and `npm run smoke:local` are aliases for the two commands above. Ignition writes the deployment output to `ignition/deployments/chain-31337/deployed_addresses.json` (ignored by git). The smoke script reads `FoundationModule#USDCMock` and `FoundationModule#SpikeProbe` from that file, checks chain ID `31337`, calls read functions on both contracts, and verifies the probe's FHEVM coprocessor configuration against the local mock stack.

To redeploy from scratch on the same node, pass `--reset`:

```sh
npx hardhat ignition deploy ignition/modules/Foundation.ts --network localhost --reset
```

## CI

`.github/workflows/ci.yml` runs on Node 22: `npm ci`, `npm run lint`, then `npm run build && npm test` in `contracts/`.

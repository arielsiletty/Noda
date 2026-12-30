# AGENTS.md — Noda Ikut Engineering Rules

This file is the operating manual for every human or AI agent working in this repository. Read it completely before changing anything.

## 1. Project

**Noda Ikut** is a confidential ERC-7984 token (Zama FHEVM) for the BNB Privacy Hackathon (Zama track, Confidential Onchain Finance). Every wallet has two encrypted numbers: `balance` and `dirty` (the tainted part of the balance). When funds are reported stolen, taint attaches to the amount and travels with every transfer without revealing any value. An exchange only learns **clean** or **tainted**.

- Network: BNB Smart Chain testnet (chain ID 97).
- Core stack: Solidity + Hardhat 3 + `@fhevm/solidity` + OpenZeppelin Confidential Contracts on the contract side; Next.js App Router + wagmi + viem + `@zama-fhe/sdk` on the web side.
- Source of truth for product requirements: local `PRD.md` (ignored by git).
- Task breakdown and work log: local `docs/` (ignored by git).

## 2. Language policy

- **English only** in: source code (identifiers, comments, NatSpec), tests, commit messages, branches, PR titles, repository documentation (README, SECURITY, AGENTS.md), web UI copy, error messages, and the ignored planning docs under `docs/` and `PRD.md` edits if any.
- **Indonesian** is allowed only in chat responses to the repository owner.
- Never mix languages inside a single artifact.

## 3. Ignored local workspace (`docs/` and `PRD.md`)

`docs/` and `PRD.md` are listed in `.gitignore`. They are internal working documents and must never be committed or pushed.

```text
docs/
  task/
    task-01-foundation/
      README.md
      01-....md
    task-02-..../
  submission/
    README.md
    YYYY-MM-DD-<slug>.md
```

- Each `docs/task/task-XX-*/` folder is one task. `README.md` is the task brief; numbered `*.md` files are small feature-level subtasks.
- Each feature file has a status line (`todo`, `in progress`, `done`, `blocked`). Update it when work starts and when it finishes.
- Each work session appends/creates a dated log entry in `docs/submission/`. The log records: what was done, files changed, verification performed (commands + results), decisions and rationale, blockers, and next step.
- If implementation reality contradicts a task file or `PRD.md`, record the correction in the submission log and update the task file in the same session.

## 4. Repository layout

```text
contracts/     Hardhat 3 + FHEVM project (Solidity, tests, Ignition modules, scripts)
web/           Next.js App Router application (wagmi, viem, Zama SDK, Tailwind CSS)
.github/       CI workflows (lint, typecheck, tests)
AGENTS.md      This file
.gitignore     Ignores build output, secrets, and local docs/
```

Each package (`contracts/`, `web/`) owns its `package.json` and lockfile. Keep them self-contained; do not merge them into one package.

## 5. Branching and Git workflow

- `main` is the only branch that exists on `origin` (`git@github.com:arielsiletty/Noda.git`).
- Never push any branch other than `main`. Never force-push `main`.
- All work happens on short-lived **local** branches created from an up-to-date `main`:
  - `feat/<scope>` for new functionality (e.g. `feat/noda-token-dirty-core`)
  - `fix/<scope>` for bug fixes
  - `test/<scope>` for test-only work
  - `refactor/<scope>` for behavior-preserving restructuring
  - `chore/<scope>` for tooling, dependencies, repository setup
  - `docs/<scope>` for committed repository documentation
- Scope is short kebab-case and describes the slice, not the task number (avoid names such as `task-01` or `u00`).
- One branch = one coherent slice. Keep commits small and reviewable.
- Finish a slice by merging into `main` locally:
  ```sh
  git checkout main
  git merge --no-ff <branch> -m "merge: <short description>"
  git branch -d <branch>
  git push origin main
  ```
- Sync with `origin/main` (`git fetch origin && git rebase origin/main`) before merging. Do not rewrite history of `main`.
- Only commit when the relevant checks pass. Never commit ignored paths (`docs/`, `PRD.md`) or secrets.

## 6. Commit messages (Conventional Commits)

Format: `<type>(<scope>): <summary>`

- Allowed types: `feat`, `fix`, `test`, `refactor`, `perf`, `docs`, `build`, `ci`, `chore`, `style`.
- Summary: imperative mood, lowercase, no trailing period, at most 72 characters. Example: `feat(token): enforce dirty-first transfer rule`.
- Scopes are optional but recommended with this project's vocabulary: `token`, `cases`, `trace`, `council`, `unwrap`, `screening`, `contracts`, `web`, `wallet`, `exchange`, `infra`, `deps`, `config`.
- Body (optional, wrapped at 72 columns) explains **why**, not what.
- Breaking changes use `!` after type/scope and a `BREAKING CHANGE:` footer.
- **Forbidden:** meaningless messages such as `u00`, `task1-done`, `wip`, `update`, `fix`, `final`; messages that reference ignored task numbers only; emojis; Indonesian text.
- Examples:
  - `chore(infra): configure hardhat 3 fhevm workspace`
  - `feat(token): add encrypted dirty balance and transfer log`
  - `test(unwrap): cover clean-only unwrap guard and zero unwrap collision`

## 7. Engineering standards

### General
- Clean code over clever code. Small functions, explicit names, no dead code, no commented-out code, no magic numbers (named constants).
- Every non-trivial decision gets a short comment explaining **why**; contracts use full NatSpec.
- No secrets, private keys, API keys, or RPC credentials in source, docs, tests, or commit history. Use Hardhat keystore/config variables and `.env.local` (ignored).
- Keep the repository buildable at every commit on `main`.

### Solidity / FHEVM
- Pin versions per the verified matrix in `docs/task/task-01-foundation/02-fhevm-compatibility-spike.md`. Do not let `latest` resolve `@fhevm/solidity` to 0.13.x.
- Inherit chain configuration from `@fhevm/solidity/config/ZamaConfig.sol` (`ZamaBscConfig` or `ZamaMultiChainConfig`); never hardcode protocol addresses.
- Build on OpenZeppelin `ERC7984` / `ERC7984ERC20Wrapper`; never reimplement encrypted balances, allowances, or transfers.
- Always `FHE.allowThis` on handles you store and `FHE.allow` only on handles a specific account is entitled to decrypt. Lazily initialize every `euint64` storage slot (`FHE.isInitialized` before use).
- Never branch on encrypted values. Use `FHE.select`. Never revert based on a secret.
- Respect HCU caps (20,000,000 per transaction, 5,000,000 depth by default) and measure every new code path.
- Use custom errors, checks-effects-interactions, and guard callbacks/reentrancy.
- Tests use Hardhat 3 + `@fhevm/hardhat-plugin-v3` mock helpers only in test code; production contracts never rely on test-only decryption.

### TypeScript / Next.js
- TypeScript strict; no `any`; no unused exports.
- App Router: `@zama-fhe/react-sdk`, `web()`, and wallet hooks live only in `"use client"` files. Never initialize the SDK in server components or shared modules that run on the server.
- Permits/decryptions require an explicit user action; never prompt for a wallet signature on page load.
- Reset any decrypted state when the account, chain, or contract changes.
- Use `bigint` base units; read `decimals()` and `rate()` from the deployed contracts.
- All user-facing copy is English; UI states cover pending, success, and error for every transaction and decryption.

### Verification before commit
- Contracts: `npm run build && npm test` in `contracts/` (plus lint/format when configured).
- Web: `npm run typecheck && npm run lint && npm run build` in `web/`.
- Any changed behavior gets a test. Any bug fix gets a regression test.

## 8. Task execution protocol

1. Read `PRD.md`, `docs/task/` (the target task README and feature files), and the relevant installed sources/types.
2. Confirm the target task with the user, then create a local branch per Section 5.
3. Implement the smallest complete feature file; mark it `in progress` in its doc.
4. Run the checks in Section 7; fix failures before moving on.
5. Update the feature doc status to `done` and append a `docs/submission/` log entry.
6. Commit with a Conventional Commit, merge locally into `main`, and push `main`.
7. Report the result to the user and wait for approval before starting the next task.

## 9. Research and documentation tools

- Use the `zama-docs` MCP server (`https://docs.zama.org/protocol/~gitbook/mcp`) for current Zama protocol, Solidity, Hardhat, and SDK documentation. Verify the protocol version/network status before relying on a feature.
- Use Context7 MCP when reachable for library docs; if it is unavailable, rely on installed package sources and official docs fetched directly, and record the gap in the submission log.
- Check installed package source/type declarations (`node_modules/...`) and `npm view <pkg> dist-tags` before using version-specific APIs. The Zama docs change often; do not trust memory.
- Cite the page or package version in the feature doc when it drove a design decision.

## 10. Security and confidentiality rules

- `dirty[a] <= balance[a]` holds after every operation.
- Total dirty (wallets + quarantine + trace debts) is conserved across transfers, tracing, and returns; it changes only when a case is opened or cleared.
- Tainted balance can never be unwrapped to the public token.
- No one — including the council — can decrypt another user's balance or dirty amount. The council only sees public case/trace data.
- The trace map and public explorer must never render encrypted amounts or dirty statuses the viewer is not entitled to read.
- Report wrong or incomplete behavior honestly in `docs/submission/`; do not mark a feature `done` with skipped tests.

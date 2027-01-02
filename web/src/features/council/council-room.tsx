"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { Address } from "viem";
import { useAccount, useConfig } from "wagmi";
import { ScreenHeader } from "@/components/screen-header";
import {
  AddressBadge,
  Button,
  ButtonLink,
  EmptyState,
  ErrorNotice,
  Input,
  QuorumMeter,
  Spinner,
  StatusPill,
  TableView,
  TxStatus,
  type StatusTone,
  type TableColumn,
} from "@/components/ui";
import {
  BlockedIcon,
  CheckIcon,
  InfoIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
} from "@/components/ui/icons";
import { usePersona } from "@/features/demo/persona-context";
import {
  findPersonaByAddress,
  getPersona,
  type PersonaAssignments,
} from "@/features/demo/personas";
import {
  BSC_TESTNET_ID,
  contractAddresses,
  deploymentStartBlock,
  isConfiguredAddress,
} from "@/lib/contracts";
import { formatTimestamp, truncateHex } from "@/lib/format";
import {
  COUNCIL_UNWRAP_STATUS_LABELS,
  PROPOSAL_KINDS,
  PROPOSAL_KIND_LABELS,
  PROPOSAL_KIND_NEEDED_VERB,
  readCouncilCases,
  readCouncilCaseSummary,
  readCouncilOverview,
  readCouncilProposals,
  readCouncilTransfers,
  readCouncilUnwrapRequests,
  targetToRequestId,
  type CouncilCase,
  type CouncilOverview,
  type CouncilProposal,
  type CouncilTransfer,
  type CouncilUnwrapRequest,
  type CouncilUnwrapStatus,
  type ProposalKindName,
} from "./council-data";
import {
  approveCouncilProposal,
  describeCouncilError,
  proposeCouncilAction,
  validateTransferTarget,
  validateUnwrapTarget,
} from "./council-transactions";

type CreateFlow =
  | { phase: "idle" }
  | { phase: "confirming" }
  | { phase: "pending" }
  | { phase: "success"; proposalId: bigint | null }
  | {
      phase: "error";
      stage: "confirming" | "pending";
      message: string;
    };

type ApproveFlow =
  | { phase: "idle" }
  | { phase: "confirming"; proposalId: bigint }
  | { phase: "pending"; proposalId: bigint }
  | { phase: "success"; proposalId: bigint; executed: boolean }
  | {
      phase: "error";
      proposalId: bigint;
      stage: "confirming" | "pending";
      message: string;
    };

type OpenCaseFlow =
  | { phase: "idle" }
  | { phase: "confirming"; transferId: bigint }
  | { phase: "pending"; transferId: bigint }
  | { phase: "success"; transferId: bigint; proposalId: bigint | null }
  | {
      phase: "error";
      transferId: bigint;
      stage: "confirming" | "pending";
      message: string;
    };

type RowProposalFlow =
  | { phase: "idle" }
  | {
      phase: "confirming" | "pending";
      key: string;
      kind: ProposalKindName;
      target: bigint;
    }
  | {
      phase: "success";
      key: string;
      kind: ProposalKindName;
      target: bigint;
      proposalId: bigint | null;
    }
  | {
      phase: "error";
      key: string;
      kind: ProposalKindName;
      target: bigint;
      stage: "confirming" | "pending";
      message: string;
    };

const UNWRAP_STATUS_TONES: Record<CouncilUnwrapStatus, StatusTone> = {
  WINDOW_OPEN: "wait",
  UNLOCKED: "clean",
  HELD: "dirty",
};

const TRANSFER_PAGE_SIZE = 10;

const PROPOSAL_KIND_HINTS: Record<ProposalKindName, string> = {
  OPEN_CASE:
    "Opening a case applies taint to the recipient's remaining clean balance and registers any already-forwarded amount as debt to trace.",
  CLEAR_CASE:
    "Clearing stops the case record before tracing starts. Taint already applied cannot be selectively removed in the MVP.",
  HOLD_UNWRAP:
    "Holding pauses finalize until the council releases it. It does not seize funds or reveal amounts.",
  RELEASE_UNWRAP:
    "Releasing removes the council hold so the pending unwrap can be finalized after its delay.",
};

function sameAddress(left: string | undefined, right: string): boolean {
  return Boolean(left && left.toLowerCase() === right.toLowerCase());
}

function isPendingStage(stage: "confirming" | "pending"): boolean {
  return stage === "pending";
}

function rowProposalKey(kind: ProposalKindName, target: bigint): string {
  return `${kind}:${target.toString()}`;
}

function useRowProposal({
  councilAddress,
  onRefresh,
}: {
  councilAddress: Address;
  onRefresh: () => Promise<unknown>;
}) {
  const config = useConfig();
  const { chainId } = useAccount();
  const [flow, setFlow] = useState<RowProposalFlow>({ phase: "idle" });
  const stageRef = useRef<"confirming" | "pending">("confirming");
  const busy = flow.phase === "confirming" || flow.phase === "pending";

  async function propose(kind: ProposalKindName, target: bigint, key: string) {
    if (busy) return;
    stageRef.current = "confirming";
    setFlow({ phase: "confirming", key, kind, target });
    try {
      const result = await proposeCouncilAction({
        config,
        chainId,
        councilAddress,
        kind,
        target,
        onSubmitted: () => {
          stageRef.current = "pending";
          setFlow({ phase: "pending", key, kind, target });
        },
      });
      setFlow({
        phase: "success",
        key,
        kind,
        target,
        proposalId: result.proposal?.proposalId ?? null,
      });
      await onRefresh();
    } catch (error) {
      const stage = stageRef.current;
      setFlow({
        phase: "error",
        key,
        kind,
        target,
        stage,
        message: describeCouncilError(error),
      });
      if (isPendingStage(stage)) void onRefresh();
    }
  }

  return { flow, busy, propose };
}

function rowProposalTargetLabel(kind: ProposalKindName, target: bigint) {
  if (kind === "CLEAR_CASE") return `case #${target.toString()}`;
  return `unwrap ${truncateHex(targetToRequestId(target), 10, 6)}`;
}

function RowProposalFeedback({
  flow,
  overview,
}: {
  flow: RowProposalFlow;
  overview: CouncilOverview | undefined;
}) {
  if (flow.phase === "idle") return null;
  const kindLabel = PROPOSAL_KIND_LABELS[flow.kind].toLowerCase();
  const targetLabel = rowProposalTargetLabel(flow.kind, flow.target);
  const threshold = overview?.thresholds[flow.kind] ?? 0;
  const memberCount = overview?.memberCount ?? 0;
  const txStatus = (
    <TxStatus
      variant="action"
      state={
        flow.phase === "success"
          ? "done"
          : flow.phase === "error"
            ? "failed"
            : flow.phase
      }
      failedAt={flow.phase === "error" ? flow.stage : undefined}
      error={flow.phase === "error" ? flow.message : undefined}
      errorTitle={`${PROPOSAL_KIND_LABELS[flow.kind]} failed`}
    />
  );

  return (
    <div className="flex flex-col gap-2 border-t border-rule pt-4">
      {flow.phase === "confirming" ? (
        <p className="text-sm text-ink">
          {`Confirm the ${kindLabel} proposal for ${targetLabel} in your wallet.`}
        </p>
      ) : null}
      {flow.phase === "pending" ? (
        <p className="text-sm text-ink">
          {`Waiting for the ${kindLabel} proposal transaction to confirm.`}
        </p>
      ) : null}
      {flow.phase === "success" ? (
        <div role="status" className="flex flex-col gap-1">
          <p className="text-sm font-medium text-ink">
            {flow.proposalId !== null
              ? `Proposal #${flow.proposalId.toString()} created for ${targetLabel} with your first approval.`
              : `Proposal created for ${targetLabel} with your first approval.`}
          </p>
          <p className="text-sm text-ink-muted">
            {`Needs ${threshold}/${memberCount} approvals to ${PROPOSAL_KIND_NEEDED_VERB[flow.kind]}. The list refreshes automatically and executes when the threshold is reached.`}
          </p>
        </div>
      ) : null}
      {txStatus}
    </div>
  );
}

function formatProposalTarget(kind: ProposalKindName, target: bigint) {
  if (kind === "OPEN_CASE") {
    return <span className="tabular-nums">Transfer #{target.toString()}</span>;
  }
  if (kind === "CLEAR_CASE") {
    return <span className="tabular-nums">Case #{target.toString()}</span>;
  }
  const requestId = targetToRequestId(target);
  return (
    <span className="font-mono text-sm break-all text-ink" title={requestId}>
      {truncateHex(requestId, 10, 6)}
    </span>
  );
}

function SelectField({
  id,
  label,
  hint,
  value,
  onChange,
  disabled,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-describedby={hintId}
        className="min-h-11 w-full rounded-control border border-rule bg-surface px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-not-allowed disabled:opacity-60"
      >
        {children}
      </select>
      {hint ? (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function MemberBadge({
  isConnected,
  account,
  overview,
  isPending,
  isError,
}: {
  isConnected: boolean;
  account: Address | undefined;
  overview: CouncilOverview | undefined;
  isPending: boolean;
  isError: boolean;
}) {
  if (!isConnected || !account) {
    return <StatusPill tone="neutral">Wallet not connected</StatusPill>;
  }
  if (isPending) {
    return <StatusPill tone="neutral">Checking membership</StatusPill>;
  }
  if (isError || !overview) {
    return <StatusPill tone="neutral">Membership unavailable</StatusPill>;
  }
  const isMember = overview.members.some((member) =>
    sameAddress(account, member),
  );
  return isMember ? (
    <StatusPill tone="brand">Council member</StatusPill>
  ) : (
    <StatusPill tone="neutral">Observer, read only</StatusPill>
  );
}

function ThresholdStrip({ overview }: { overview: CouncilOverview }) {
  const items: Array<{ kind: ProposalKindName; label: string }> = [
    { kind: "OPEN_CASE", label: "Open a case" },
    { kind: "CLEAR_CASE", label: "Clear a case" },
    { kind: "HOLD_UNWRAP", label: "Hold an unwrap" },
    { kind: "RELEASE_UNWRAP", label: "Release an unwrap" },
  ];

  return (
    <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-card border border-rule bg-rule shadow-card sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.kind}
          className="flex flex-col gap-1 bg-surface-tint p-4"
        >
          <dt className="text-sm font-medium text-ink">{item.label}</dt>
          <dd className="text-xl font-semibold text-ink tabular-nums">
            {overview.thresholds[item.kind]} of {overview.memberCount}
          </dd>
          <p className="text-xs text-ink-muted">
            approvals with the connected member wallet
          </p>
        </div>
      ))}
    </dl>
  );
}

function ProposalTable({
  proposals,
  account,
  canWrite,
  approving,
  approveBusy,
  onApprove,
}: {
  proposals: CouncilProposal[];
  account: Address | undefined;
  canWrite: boolean;
  approving: bigint | null;
  approveBusy: boolean;
  onApprove: (proposalId: bigint) => void;
}) {
  const columns: Array<TableColumn<CouncilProposal>> = [
    {
      key: "proposal",
      header: "Proposal",
      render: (proposal) => (
        <div className="flex min-w-[96px] flex-col gap-1">
          <span className="font-semibold text-ink tabular-nums">
            #{proposal.proposalId.toString()}
          </span>
          <span className="text-xs text-ink-muted">by</span>
          <AddressBadge address={proposal.proposer} showCopy={false} />
        </div>
      ),
    },
    {
      key: "action",
      header: "Action",
      render: (proposal) => (
        <span className="font-medium text-ink">
          {PROPOSAL_KIND_LABELS[proposal.kind]}
        </span>
      ),
    },
    {
      key: "target",
      header: "Target",
      render: (proposal) =>
        formatProposalTarget(proposal.kind, proposal.target),
    },
    {
      key: "approvals",
      header: "Approvals",
      render: (proposal) => (
        <div className="flex max-w-xs min-w-[180px] flex-col gap-2">
          <QuorumMeter
            approvals={proposal.approvals}
            threshold={proposal.threshold}
            total={proposal.memberCount}
            label={`Proposal ${proposal.proposalId.toString()} quorum`}
            neededLabel={`Needs ${proposal.threshold}/${proposal.memberCount} to ${PROPOSAL_KIND_NEEDED_VERB[proposal.kind]}`}
            metLabel="Threshold met"
          />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-xs text-ink-muted">Approved by</span>
            {proposal.approvers.map((approver) => (
              <AddressBadge
                key={approver}
                address={approver}
                showCopy={false}
              />
            ))}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (proposal) => {
        if (proposal.cancelled) {
          return <StatusPill tone="neutral">Cancelled</StatusPill>;
        }
        return proposal.executed ? (
          <StatusPill tone="clean">Executed</StatusPill>
        ) : (
          <StatusPill tone="wait">Pending</StatusPill>
        );
      },
    },
  ];

  if (canWrite) {
    columns.push({
      key: "action-button",
      header: "Decision",
      render: (proposal) => {
        if (proposal.executed || proposal.cancelled) {
          return <span className="text-sm text-ink-muted">Closed</span>;
        }
        const hasApproved = proposal.approvers.some((approver) =>
          sameAddress(account, approver),
        );
        if (hasApproved) {
          return (
            <div className="flex flex-col items-start gap-1">
              <Button
                variant="secondary"
                disabled
                title="You already approved this proposal"
              >
                <CheckIcon className="h-3.5 w-3.5" />
                Approved
              </Button>
              <p className="text-xs text-ink-muted">
                You already approved this proposal.
              </p>
            </div>
          );
        }
        const isApproving = approving === proposal.proposalId;
        return (
          <Button
            variant="secondary"
            onClick={() => onApprove(proposal.proposalId)}
            disabled={approveBusy}
            aria-busy={isApproving}
            title={
              approveBusy && !isApproving
                ? "Wait for the current approval transaction to finish"
                : undefined
            }
          >
            <CheckIcon className="h-3.5 w-3.5" />
            {isApproving ? "Approving..." : "Approve"}
          </Button>
        );
      },
    });
  }

  return (
    <TableView
      caption="Council proposals"
      columns={columns}
      rows={proposals}
      getRowKey={(row) => row.proposalId.toString()}
      empty={
        <EmptyState
          variant="plain"
          title="No proposals yet"
          description="Council proposals appear here after a member creates the first one."
        />
      }
    />
  );
}

function CreateProposalCard({
  councilAddress,
  overview,
  cases,
  casesPending,
  casesError,
  onRetryCases,
  unwraps,
  unwrapsPending,
  unwrapsError,
  onRetryUnwraps,
  onRefresh,
}: {
  councilAddress: Address;
  overview: CouncilOverview;
  cases: CouncilCase[];
  casesPending: boolean;
  casesError: boolean;
  onRetryCases: () => void;
  unwraps: CouncilUnwrapRequest[];
  unwrapsPending: boolean;
  unwrapsError: boolean;
  onRetryUnwraps: () => void;
  onRefresh: () => Promise<unknown>;
}) {
  const config = useConfig();
  const { chainId } = useAccount();
  const [kind, setKind] = useState<ProposalKindName>("OPEN_CASE");
  const [transferIdInput, setTransferIdInput] = useState("");
  const [caseIdInput, setCaseIdInput] = useState("");
  const [unwrapIdInput, setUnwrapIdInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [flow, setFlow] = useState<CreateFlow>({ phase: "idle" });
  const stageRef = useRef<"confirming" | "pending">("confirming");

  const activeCases = useMemo(
    () => cases.filter((councilCase) => councilCase.active),
    [cases],
  );
  const clearableCases = useMemo(
    () => activeCases.filter((councilCase) => !councilCase.traced),
    [activeCases],
  );
  const selectedCaseId = activeCases.some(
    (councilCase) =>
      !councilCase.traced && councilCase.caseId.toString() === caseIdInput,
  )
    ? caseIdInput
    : (clearableCases[0]?.caseId.toString() ?? "");

  const defaultUnwrapId =
    (kind === "RELEASE_UNWRAP"
      ? unwraps.find((unwrap) => unwrap.held)?.requestId
      : undefined) ??
    unwraps[0]?.requestId ??
    "";
  const selectedUnwrapId = unwraps.some(
    (unwrap) => unwrap.requestId === unwrapIdInput,
  )
    ? unwrapIdInput
    : defaultUnwrapId;

  const busy = flow.phase === "confirming" || flow.phase === "pending";

  let unavailableReason: string | null = null;
  if (kind === "CLEAR_CASE") {
    if (casesPending) {
      unavailableReason = "Loading active cases.";
    } else if (casesError) {
      unavailableReason = "Could not read active cases. Retry the read.";
    } else if (activeCases.length === 0) {
      unavailableReason = "No active cases to clear yet. Open a case first.";
    } else if (clearableCases.length === 0) {
      unavailableReason =
        "Active cases have already started tracing and cannot be cleared.";
    }
  } else if (kind === "HOLD_UNWRAP" || kind === "RELEASE_UNWRAP") {
    if (unwrapsPending) {
      unavailableReason = "Loading pending unwrap requests.";
    } else if (unwrapsError) {
      unavailableReason =
        "Could not read pending unwrap requests. Retry the read.";
    } else if (unwraps.length === 0) {
      unavailableReason = "No pending unwrap requests.";
    }
  }

  function resetFlowOnEdit() {
    if (busy) return;
    setFormError(null);
    if (flow.phase !== "idle") setFlow({ phase: "idle" });
  }

  async function onCreateProposal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || unavailableReason) return;

    let target: bigint | null = null;
    if (kind === "OPEN_CASE") {
      const validated = validateTransferTarget(transferIdInput);
      if (validated.error || validated.target === null) {
        setFormError(validated.error ?? "Enter a transfer id.");
        return;
      }
      target = validated.target;
    } else if (kind === "CLEAR_CASE") {
      const selected = clearableCases.find(
        (councilCase) => councilCase.caseId.toString() === selectedCaseId,
      );
      if (!selected) {
        setFormError(
          activeCases.length > 0
            ? "Select an active case that has not started tracing."
            : "No active cases to clear yet.",
        );
        return;
      }
      target = selected.caseId;
    } else {
      const validated = validateUnwrapTarget(selectedUnwrapId);
      if (validated.error || validated.target === null) {
        setFormError(validated.error ?? "Select a pending unwrap request.");
        return;
      }
      target = validated.target;
    }

    setFormError(null);
    stageRef.current = "confirming";
    setFlow({ phase: "confirming" });

    try {
      const result = await proposeCouncilAction({
        config,
        chainId,
        councilAddress,
        kind,
        target,
        onSubmitted: () => {
          stageRef.current = "pending";
          setFlow({ phase: "pending" });
        },
      });
      setFlow({
        phase: "success",
        proposalId: result.proposal?.proposalId ?? null,
      });
      if (kind === "OPEN_CASE") setTransferIdInput("");
      await onRefresh();
    } catch (error) {
      const stage = stageRef.current;
      setFlow({
        phase: "error",
        stage,
        message: describeCouncilError(error),
      });
      if (isPendingStage(stage)) void onRefresh();
    }
  }

  const submitLabel = busy
    ? flow.phase === "confirming"
      ? "Confirm in wallet"
      : "Submitting proposal..."
    : "Create proposal";
  const threshold = overview.thresholds[kind];
  const targetHint =
    kind === "OPEN_CASE"
      ? `Needs ${threshold}/${overview.memberCount} approvals. Creating it records your approval as the first one.`
      : `${PROPOSAL_KIND_HINTS[kind]} Needs ${threshold}/${overview.memberCount} approvals; creating it records your approval as the first one.`;

  const txStatus = (() => {
    if (flow.phase === "idle") return null;
    if (flow.phase === "success") {
      return <TxStatus variant="action" state="done" />;
    }
    if (flow.phase === "error") {
      return (
        <TxStatus
          variant="action"
          state="failed"
          failedAt={flow.stage}
          error={flow.message}
          errorTitle="Proposal failed"
        />
      );
    }
    return <TxStatus variant="action" state={flow.phase} />;
  })();

  return (
    <section
      aria-labelledby="create-proposal-heading"
      className="flex flex-col gap-5 rounded-card border border-rule bg-surface p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="create-proposal-heading"
          className="text-base font-semibold text-ink"
        >
          Create proposal
        </h2>
        <p className="max-w-2xl text-sm text-ink-muted">
          Council members start a proposal and record the first approval. The
          proposal executes automatically when the threshold is reached.
        </p>
      </div>

      <form onSubmit={onCreateProposal} className="flex flex-col gap-4">
        <SelectField
          id="proposal-kind"
          label="Proposal action"
          value={kind}
          onChange={(value) => {
            setKind(value as ProposalKindName);
            resetFlowOnEdit();
          }}
          disabled={busy}
        >
          {PROPOSAL_KINDS.map((option) => (
            <option key={option} value={option}>
              {PROPOSAL_KIND_LABELS[option]}
            </option>
          ))}
        </SelectField>

        {kind === "OPEN_CASE" ? (
          <Input
            id="open-case-transfer-id"
            label="Transfer id"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            placeholder="e.g. 12"
            value={transferIdInput}
            onChange={(event) => {
              setTransferIdInput(event.target.value);
              resetFlowOnEdit();
            }}
            disabled={busy}
            hint="Use the public transfer id from the wallet incoming transfers or the public explorer."
            containerClassName="max-w-md"
          />
        ) : null}

        {kind === "CLEAR_CASE" ? (
          <div className="flex flex-col gap-2">
            {casesPending ? (
              <Spinner label="Reading active cases" />
            ) : casesError ? (
              <ErrorNotice
                title="Could not read active cases"
                action={
                  <Button variant="secondary" onClick={onRetryCases}>
                    Try again
                  </Button>
                }
              >
                The token contract did not return the active case list. Retry
                the read.
              </ErrorNotice>
            ) : activeCases.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No active cases to clear yet. Open a case first.
              </p>
            ) : clearableCases.length === 0 ? (
              <p className="text-sm text-ink-muted">
                Active cases have already started tracing and cannot be cleared.
              </p>
            ) : (
              <SelectField
                id="clear-case-id"
                label="Active case"
                value={selectedCaseId}
                onChange={(value) => {
                  setCaseIdInput(value);
                  resetFlowOnEdit();
                }}
                disabled={busy}
                hint="Clearing stops the case record before tracing starts. Taint already applied is not selectively removed in the MVP."
              >
                {activeCases.map((councilCase) => (
                  <option
                    key={councilCase.caseId.toString()}
                    value={councilCase.caseId.toString()}
                    disabled={councilCase.traced}
                  >
                    {`Case #${councilCase.caseId.toString()} on transfer #${councilCase.originTx.toString()}${
                      councilCase.traced ? " (tracing started)" : ""
                    }`}
                  </option>
                ))}
              </SelectField>
            )}
          </div>
        ) : null}

        {kind === "HOLD_UNWRAP" || kind === "RELEASE_UNWRAP" ? (
          <div className="flex flex-col gap-2">
            {unwrapsPending ? (
              <Spinner label="Reading pending unwrap requests" />
            ) : unwrapsError ? (
              <ErrorNotice
                title="Could not read pending unwrap requests"
                action={
                  <Button variant="secondary" onClick={onRetryUnwraps}>
                    Try again
                  </Button>
                }
              >
                The token contract did not return pending unwrap requests. Retry
                the read.
              </ErrorNotice>
            ) : unwraps.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No pending unwrap requests.
              </p>
            ) : (
              <SelectField
                id="unwrap-request-id"
                label="Pending unwrap request"
                value={selectedUnwrapId}
                onChange={(value) => {
                  setUnwrapIdInput(value);
                  resetFlowOnEdit();
                }}
                disabled={busy}
                hint={targetHint}
              >
                {unwraps.map((unwrap) => (
                  <option key={unwrap.requestId} value={unwrap.requestId}>
                    {`${truncateHex(unwrap.requestId, 10, 6)} from ${truncateHex(
                      unwrap.receiver,
                    )}${unwrap.held ? ", held" : ""}`}
                  </option>
                ))}
              </SelectField>
            )}
          </div>
        ) : null}

        {kind === "OPEN_CASE" ? (
          <p className="text-sm text-ink-muted">{targetHint}</p>
        ) : null}

        {formError ? (
          <p role="alert" className="text-sm text-status-dirty">
            {formError}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="primary"
            disabled={busy || Boolean(unavailableReason)}
            aria-busy={busy}
            title={unavailableReason ?? undefined}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            {submitLabel}
          </Button>
          {unavailableReason ? (
            <p className="text-sm text-ink-muted">{unavailableReason}</p>
          ) : null}
        </div>
      </form>

      {txStatus}

      {flow.phase === "success" ? (
        <div
          role="status"
          className="flex flex-col gap-1 border-t border-rule pt-4"
        >
          <p className="text-sm font-medium text-ink">
            {flow.proposalId !== null
              ? `Proposal #${flow.proposalId.toString()} created with your first approval.`
              : "Proposal submitted with your first approval."}
          </p>
          <p className="text-sm text-ink-muted">
            The proposal list refreshes automatically. It executes when enough
            council members approve.
          </p>
        </div>
      ) : null}

      <p className="border-t border-rule pt-4 text-xs text-ink-muted">
        Council actions use public proposal targets and never decrypt balances
        or amounts.
      </p>
    </section>
  );
}

function PersonAddress({
  address,
  assignments,
}: {
  address: Address;
  assignments: PersonaAssignments;
}) {
  const personaId = findPersonaByAddress(assignments, address);
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <AddressBadge address={address} showCopy={false} />
      {personaId ? (
        <span className="text-xs text-ink-muted">
          {getPersona(personaId).label}
        </span>
      ) : null}
    </div>
  );
}

function TransferFeedSection({
  transfers,
  isPending,
  isError,
  isFetching,
  onRetry,
  onRefresh,
  canWrite,
  assignments,
  pendingProposalByTransfer,
  openCaseFlow,
  onOpenCase,
}: {
  transfers: CouncilTransfer[];
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
  onRefresh: () => void;
  canWrite: boolean;
  assignments: PersonaAssignments;
  pendingProposalByTransfer: Map<string, bigint>;
  openCaseFlow: OpenCaseFlow;
  onOpenCase: (transferId: bigint) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(TRANSFER_PAGE_SIZE);
  const visibleTransfers = transfers.slice(0, visibleCount);
  const remaining = transfers.length - visibleTransfers.length;
  const openCaseBusy =
    openCaseFlow.phase === "confirming" || openCaseFlow.phase === "pending";
  const openingTransferId =
    openCaseFlow.phase === "confirming" || openCaseFlow.phase === "pending"
      ? openCaseFlow.transferId
      : null;

  const columns: Array<TableColumn<CouncilTransfer>> = [
    {
      key: "transfer",
      header: "Transfer",
      render: (transfer) => (
        <span className="font-semibold text-ink tabular-nums">
          #{transfer.transferId.toString()}
        </span>
      ),
    },
    {
      key: "from",
      header: "From",
      render: (transfer) => (
        <PersonAddress address={transfer.from} assignments={assignments} />
      ),
    },
    {
      key: "to",
      header: "To",
      render: (transfer) => (
        <PersonAddress address={transfer.to} assignments={assignments} />
      ),
    },
    {
      key: "prevOut",
      header: "Prev out",
      render: (transfer) =>
        transfer.prevOut === 0n ? (
          <span className="text-ink-muted">None</span>
        ) : (
          <span className="tabular-nums">#{transfer.prevOut.toString()}</span>
        ),
    },
    {
      key: "time",
      header: "Time",
      render: (transfer) => (
        <span className="text-sm text-ink-muted">
          {formatTimestamp(transfer.timestamp)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (transfer) => {
        if (transfer.caseId !== 0n) {
          return (
            <div className="flex flex-wrap gap-1.5">
              <StatusPill tone="brand">Case opened</StatusPill>
              <StatusPill tone="neutral">
                {`Case #${transfer.caseId.toString()}`}
              </StatusPill>
            </div>
          );
        }
        const pendingProposal = pendingProposalByTransfer.get(
          transfer.transferId.toString(),
        );
        if (pendingProposal !== undefined) {
          return (
            <StatusPill tone="wait">
              {`Proposal #${pendingProposal.toString()} pending`}
            </StatusPill>
          );
        }
        return null;
      },
    },
  ];

  if (canWrite) {
    columns.push({
      key: "decision",
      header: "Decision",
      render: (transfer) => {
        if (transfer.caseId !== 0n) {
          return (
            <div className="flex flex-col items-start gap-1">
              <Button
                variant="secondary"
                disabled
                title="A case is already open on this transfer"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Open case
              </Button>
              <p className="text-xs text-ink-muted">Case already exists</p>
            </div>
          );
        }
        const pendingProposal = pendingProposalByTransfer.get(
          transfer.transferId.toString(),
        );
        if (pendingProposal !== undefined) {
          return (
            <div className="flex flex-col items-start gap-1">
              <Button
                variant="secondary"
                disabled
                title="A proposal is already pending for this transfer"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Open case
              </Button>
              <p className="text-xs text-ink-muted">Awaiting approvals</p>
            </div>
          );
        }
        const isOpening = openingTransferId === transfer.transferId;
        return (
          <Button
            variant="secondary"
            onClick={() => onOpenCase(transfer.transferId)}
            disabled={openCaseBusy}
            aria-busy={isOpening}
            title={
              openCaseBusy && !isOpening
                ? "Wait for the current open case transaction to finish"
                : undefined
            }
          >
            <PlusIcon className="h-3.5 w-3.5" />
            {isOpening ? "Opening..." : "Open case"}
          </Button>
        );
      },
    });
  }

  const openCaseStatus = (() => {
    if (openCaseFlow.phase === "idle") return null;
    const txStatus = (
      <TxStatus
        variant="action"
        state={
          openCaseFlow.phase === "success"
            ? "done"
            : openCaseFlow.phase === "error"
              ? "failed"
              : openCaseFlow.phase
        }
        failedAt={
          openCaseFlow.phase === "error" ? openCaseFlow.stage : undefined
        }
        error={
          openCaseFlow.phase === "error" ? openCaseFlow.message : undefined
        }
        errorTitle="Open case failed"
      />
    );
    return (
      <div className="flex flex-col gap-2 border-t border-rule pt-4">
        {openCaseFlow.phase === "confirming" ? (
          <p className="text-sm text-ink">
            Confirm the open case proposal for transfer #
            {openCaseFlow.transferId.toString()} in your wallet.
          </p>
        ) : null}
        {openCaseFlow.phase === "pending" ? (
          <p className="text-sm text-ink">
            Waiting for the open case proposal transaction to confirm.
          </p>
        ) : null}
        {openCaseFlow.phase === "success" ? (
          <div role="status" className="flex flex-col gap-1">
            <p className="text-sm font-medium text-ink">
              {openCaseFlow.proposalId !== null
                ? `Proposal #${openCaseFlow.proposalId.toString()} created for transfer #${openCaseFlow.transferId.toString()} with your first approval.`
                : `Proposal created for transfer #${openCaseFlow.transferId.toString()} with your first approval.`}
            </p>
            <p className="text-sm text-ink-muted">
              The proposal list refreshes automatically. It executes when enough
              council members approve.
            </p>
          </div>
        ) : null}
        {txStatus}
      </div>
    );
  })();

  return (
    <section
      aria-labelledby="transfers-heading"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="transfers-heading" className="text-xl font-semibold text-ink">
          Transfers
        </h2>
        <div className="flex items-center gap-3">
          <p className="text-sm text-ink-muted">
            Public transfer log, read from token events.
          </p>
          <Button variant="quiet" onClick={onRefresh} disabled={isFetching}>
            {isFetching ? "Refreshing..." : "Refresh transfers"}
          </Button>
        </div>
      </div>
      <p className="max-w-3xl text-sm text-ink-muted">
        Opening a case applies taint to the recipient&apos;s remaining clean
        balance and registers any already-forwarded amount as debt to trace.
      </p>

      {isPending ? (
        <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
          <Spinner label="Reading public transfers" />
        </div>
      ) : isError ? (
        <ErrorNotice
          title="Could not read public transfers"
          action={
            <Button variant="secondary" onClick={onRetry} disabled={isFetching}>
              {isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The transfer events did not load from chain 97. Check the RPC
          connection and try again.
        </ErrorNotice>
      ) : (
        <div className="flex flex-col gap-4">
          <TableView
            caption="Public transfers"
            columns={columns}
            rows={visibleTransfers}
            getRowKey={(row) => row.transferId.toString()}
            empty={
              <EmptyState
                variant="plain"
                title="No public transfers yet"
                description="Transfers appear here after a wallet sends a confidential transfer on chain 97."
              />
            }
          />
          {transfers.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-muted">
                Showing {visibleTransfers.length} of {transfers.length} public
                transfers.
              </p>
              {remaining > 0 ? (
                <Button
                  variant="secondary"
                  onClick={() =>
                    setVisibleCount((count) => count + TRANSFER_PAGE_SIZE)
                  }
                >
                  Load more
                </Button>
              ) : null}
            </div>
          ) : null}
          {openCaseStatus}
        </div>
      )}
      {!canWrite ? (
        <p className="border-t border-rule pt-4 text-xs text-ink-muted">
          Only council members can propose opening a case. Public rows stay
          read-only for everyone else.
        </p>
      ) : (
        <p className="border-t border-rule pt-4 text-xs text-ink-muted">
          Transfers show public ids, addresses, and links only. Encrypted
          amounts and dirty values are never read or shown.
        </p>
      )}
    </section>
  );
}

function CaseSummarySection({
  cases,
  isPending,
  isError,
  isFetching,
  onRetry,
  onRefresh,
  canWrite,
  councilAddress,
  overview,
  pendingClearByCase,
}: {
  cases: CouncilCase[];
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
  onRefresh: () => Promise<unknown>;
  canWrite: boolean;
  councilAddress: Address;
  overview: CouncilOverview | undefined;
  pendingClearByCase: Map<string, CouncilProposal>;
}) {
  const { flow, busy, propose } = useRowProposal({
    councilAddress,
    onRefresh,
  });
  const columns: Array<TableColumn<CouncilCase>> = [
    {
      key: "case",
      header: "Case",
      render: (councilCase) => (
        <span className="font-semibold text-ink tabular-nums">
          #{councilCase.caseId.toString()}
        </span>
      ),
    },
    {
      key: "origin",
      header: "Origin transfer",
      render: (councilCase) => (
        <span className="tabular-nums">#{councilCase.originTx.toString()}</span>
      ),
    },
    {
      key: "openedAt",
      header: "Opened at transfer",
      render: (councilCase) => (
        <span className="tabular-nums">
          #{councilCase.openedAtTx.toString()}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (councilCase) => (
        <div className="flex flex-wrap gap-1.5">
          <StatusPill tone={councilCase.active ? "brand" : "neutral"}>
            {councilCase.active ? "Active" : "Cleared"}
          </StatusPill>
          <StatusPill tone={councilCase.traced ? "clean" : "wait"}>
            {councilCase.traced ? "Traced" : "Not traced"}
          </StatusPill>
        </div>
      ),
    },
    {
      key: "trace",
      header: "Trace map",
      render: (councilCase) => (
        <ButtonLink
          variant="secondary"
          href={`/trace?case=${councilCase.caseId.toString()}`}
          aria-label={`Open trace map for case #${councilCase.caseId.toString()}`}
        >
          Open trace map
        </ButtonLink>
      ),
    },
  ];

  if (canWrite) {
    columns.push({
      key: "clear",
      header: "Clear case",
      render: (councilCase) => {
        if (!councilCase.active) {
          return <span className="text-sm text-ink-muted">Case cleared</span>;
        }
        if (councilCase.traced) {
          return (
            <div className="flex max-w-xs flex-col items-start gap-1">
              <Button
                variant="secondary"
                disabled
                title="A case cannot be cleared after tracing starts (MVP rule)"
              >
                <BlockedIcon className="h-3.5 w-3.5" />
                Propose clear
              </Button>
              <p className="text-xs text-ink-muted">
                A case cannot be cleared after tracing starts (MVP rule)
              </p>
            </div>
          );
        }
        const key = rowProposalKey("CLEAR_CASE", councilCase.caseId);
        const pending = pendingClearByCase.get(councilCase.caseId.toString());
        if (pending) {
          return (
            <div className="flex max-w-xs min-w-[220px] flex-col gap-2">
              <StatusPill tone="wait">
                {`Clear proposal #${pending.proposalId.toString()} pending`}
              </StatusPill>
              <QuorumMeter
                approvals={pending.approvals}
                threshold={pending.threshold}
                total={pending.memberCount}
                label={`Proposal ${pending.proposalId.toString()} quorum`}
                neededLabel={`Needs ${pending.threshold}/${pending.memberCount} to clear`}
              />
            </div>
          );
        }
        if (flow.phase === "success" && flow.key === key) {
          return (
            <StatusPill tone="wait">
              {flow.proposalId !== null
                ? `Clear proposal #${flow.proposalId.toString()} pending`
                : "Clear proposal submitted"}
            </StatusPill>
          );
        }
        const isClearing =
          busy &&
          (flow.phase === "confirming" || flow.phase === "pending") &&
          flow.key === key;
        return (
          <Button
            variant="secondary"
            onClick={() => void propose("CLEAR_CASE", councilCase.caseId, key)}
            disabled={busy}
            aria-busy={isClearing}
            title={
              busy && !isClearing
                ? "Wait for the current council transaction to finish"
                : undefined
            }
          >
            <BlockedIcon className="h-3.5 w-3.5" />
            {isClearing ? "Proposing..." : "Propose clear"}
          </Button>
        );
      },
    });
  }

  return (
    <section aria-labelledby="cases-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="cases-heading" className="text-xl font-semibold text-ink">
          Cases
        </h2>
        <div className="flex items-center gap-3">
          <p className="text-sm text-ink-muted">
            Opened from public transfer events.
          </p>
          <Button variant="quiet" onClick={onRefresh} disabled={isFetching}>
            {isFetching ? "Refreshing..." : "Refresh cases"}
          </Button>
        </div>
      </div>
      <p className="max-w-3xl text-sm text-ink-muted">
        {overview
          ? `Clearing needs ${overview.thresholds.CLEAR_CASE}/${overview.memberCount} approvals and stops the case record before tracing starts. Taint already applied cannot be selectively removed in the MVP.`
          : "Clearing stops the case record before tracing starts. Taint already applied cannot be selectively removed in the MVP."}
      </p>

      {isPending ? (
        <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
          <Spinner label="Reading council cases" />
        </div>
      ) : isError ? (
        <ErrorNotice
          title="Could not read case summary"
          action={
            <Button variant="secondary" onClick={onRetry} disabled={isFetching}>
              {isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The case events did not load from chain 97. Check the RPC connection
          and try again.
        </ErrorNotice>
      ) : (
        <div className="flex flex-col gap-4">
          <TableView
            caption="Council cases"
            columns={columns}
            rows={cases}
            getRowKey={(row) => row.caseId.toString()}
            empty={
              <EmptyState
                variant="plain"
                title="No cases opened yet"
                description="A case appears here after council members approve an open-case proposal on a public transfer."
              />
            }
          />
          {canWrite ? (
            <RowProposalFeedback flow={flow} overview={overview} />
          ) : null}
        </div>
      )}
    </section>
  );
}

function PendingUnwrapsSection({
  requests,
  isPending,
  isError,
  isFetching,
  onRetry,
  onRefresh,
  canWrite,
  councilAddress,
  overview,
  assignments,
  pendingProposalByKey,
}: {
  requests: CouncilUnwrapRequest[];
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
  onRefresh: () => Promise<unknown>;
  canWrite: boolean;
  councilAddress: Address;
  overview: CouncilOverview | undefined;
  assignments: PersonaAssignments;
  pendingProposalByKey: Map<string, CouncilProposal>;
}) {
  const { flow, busy, propose } = useRowProposal({
    councilAddress,
    onRefresh,
  });
  const columns: Array<TableColumn<CouncilUnwrapRequest>> = [
    {
      key: "request",
      header: "Request",
      render: (request) => (
        <span
          className="font-mono text-sm break-all text-ink"
          title={request.requestId}
        >
          {truncateHex(request.requestId, 10, 6)}
        </span>
      ),
    },
    {
      key: "receiver",
      header: "Receiver",
      render: (request) => (
        <PersonAddress address={request.receiver} assignments={assignments} />
      ),
    },
    {
      key: "requested",
      header: "Requested",
      render: (request) => (
        <span className="text-sm text-ink-muted">
          {formatTimestamp(request.requestedAt)}
        </span>
      ),
    },
    {
      key: "unlock",
      header: "Unlock time",
      render: (request) => (
        <span className="text-sm text-ink tabular-nums">
          {formatTimestamp(request.unlockAt)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (request) => (
        <StatusPill tone={UNWRAP_STATUS_TONES[request.status]}>
          {COUNCIL_UNWRAP_STATUS_LABELS[request.status]}
        </StatusPill>
      ),
    },
  ];

  if (canWrite) {
    columns.push({
      key: "action",
      header: "Council action",
      render: (request) => {
        const kind: ProposalKindName = request.held
          ? "RELEASE_UNWRAP"
          : "HOLD_UNWRAP";
        const key = rowProposalKey(kind, request.target);
        const pending = pendingProposalByKey.get(key);
        if (pending) {
          return (
            <div className="flex max-w-xs min-w-[220px] flex-col gap-2">
              <StatusPill tone="wait">
                {`${PROPOSAL_KIND_LABELS[kind]} proposal #${pending.proposalId.toString()} pending`}
              </StatusPill>
              <QuorumMeter
                approvals={pending.approvals}
                threshold={pending.threshold}
                total={pending.memberCount}
                label={`Proposal ${pending.proposalId.toString()} quorum`}
                neededLabel={`Needs ${pending.threshold}/${pending.memberCount} to ${PROPOSAL_KIND_NEEDED_VERB[kind]}`}
              />
            </div>
          );
        }
        if (flow.phase === "success" && flow.key === key) {
          return (
            <StatusPill tone="wait">
              {flow.proposalId !== null
                ? `${PROPOSAL_KIND_LABELS[kind]} proposal #${flow.proposalId.toString()} pending`
                : `${PROPOSAL_KIND_LABELS[kind]} proposal submitted`}
            </StatusPill>
          );
        }
        const isActing =
          busy &&
          (flow.phase === "confirming" || flow.phase === "pending") &&
          flow.key === key;
        return (
          <Button
            variant="secondary"
            onClick={() => void propose(kind, request.target, key)}
            disabled={busy}
            aria-busy={isActing}
            title={
              busy && !isActing
                ? "Wait for the current council transaction to finish"
                : undefined
            }
          >
            {kind === "HOLD_UNWRAP" ? (
              <PauseIcon className="h-3.5 w-3.5" />
            ) : (
              <PlayIcon className="h-3.5 w-3.5" />
            )}
            {isActing
              ? "Proposing..."
              : kind === "HOLD_UNWRAP"
                ? "Propose hold"
                : "Propose release"}
          </Button>
        );
      },
    });
  }

  return (
    <section
      aria-labelledby="pending-unwraps-heading"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="pending-unwraps-heading"
          className="text-xl font-semibold text-ink"
        >
          Pending unwraps
        </h2>
        <div className="flex items-center gap-3">
          <p className="text-sm text-ink-muted">
            Public request ids, receivers, and timings.
          </p>
          <Button variant="quiet" onClick={onRefresh} disabled={isFetching}>
            {isFetching ? "Refreshing..." : "Refresh requests"}
          </Button>
        </div>
      </div>
      <p className="max-w-3xl text-sm text-ink-muted">
        Holding pauses finalize until the council releases it. It does not seize
        funds or reveal amounts. Unwrap amounts remain encrypted and are never
        shown here.
      </p>
      {overview ? (
        <p className="max-w-3xl text-sm text-ink-muted">
          {`Hold and release proposals need ${overview.thresholds.HOLD_UNWRAP}/${overview.memberCount} approvals each.`}
        </p>
      ) : null}
      <p className="max-w-3xl text-xs text-ink-muted">
        Unlock time is the request time plus the contract unwrap delay. Status
        compares against the latest block time; the wallet enforces the exact
        unlock time when finalizing.
      </p>

      {isPending ? (
        <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
          <Spinner label="Reading pending unwrap requests" />
        </div>
      ) : isError ? (
        <ErrorNotice
          title="Could not read pending unwrap requests"
          action={
            <Button variant="secondary" onClick={onRetry} disabled={isFetching}>
              {isFetching ? "Retrying..." : "Try again"}
            </Button>
          }
        >
          The unwrap request events did not load from chain 97. Check the RPC
          connection and try again.
        </ErrorNotice>
      ) : (
        <div className="flex flex-col gap-4">
          <TableView
            caption="Pending unwrap requests"
            columns={columns}
            rows={requests}
            getRowKey={(row) => row.requestId}
            empty={
              <EmptyState
                variant="plain"
                title="No pending unwrap requests"
                description="Requests appear here after a wallet asks to unwrap and before the request is finalized."
              />
            }
          />
          {canWrite ? (
            <RowProposalFeedback flow={flow} overview={overview} />
          ) : null}
        </div>
      )}
    </section>
  );
}

function CouncilContent({
  councilAddress,
  tokenAddress,
}: {
  councilAddress: Address;
  tokenAddress: Address;
}) {
  const queryClient = useQueryClient();
  const config = useConfig();
  const { assignments } = usePersona();
  const { address: account, isConnected, chainId } = useAccount();
  const [approveFlow, setApproveFlow] = useState<ApproveFlow>({
    phase: "idle",
  });
  const approveStageRef = useRef<"confirming" | "pending">("confirming");
  const [openCaseFlow, setOpenCaseFlow] = useState<OpenCaseFlow>({
    phase: "idle",
  });
  const openCaseStageRef = useRef<"confirming" | "pending">("confirming");

  const overviewQuery = useQuery({
    queryKey: ["council-overview", BSC_TESTNET_ID, councilAddress],
    queryFn: () => readCouncilOverview({ councilAddress }),
    staleTime: 30_000,
  });

  const proposalsQuery = useQuery({
    queryKey: ["council-proposals", BSC_TESTNET_ID, councilAddress],
    queryFn: () =>
      readCouncilProposals({
        councilAddress,
        fromBlock: deploymentStartBlock,
      }),
    staleTime: 15_000,
  });

  const overview = overviewQuery.data;
  const isMember = Boolean(
    overview?.members.some((member) => sameAddress(account, member)),
  );
  const canWrite = Boolean(
    isConnected && account && chainId === BSC_TESTNET_ID && isMember,
  );

  const casesQuery = useQuery({
    queryKey: ["council-cases", BSC_TESTNET_ID, tokenAddress],
    queryFn: () => readCouncilCases({ tokenAddress }),
    staleTime: 15_000,
    enabled: canWrite,
  });

  const unwrapsQuery = useQuery({
    queryKey: ["council-unwraps", BSC_TESTNET_ID, tokenAddress],
    queryFn: () =>
      readCouncilUnwrapRequests({
        tokenAddress,
        fromBlock: deploymentStartBlock,
      }),
    staleTime: 15_000,
  });

  const transfersQuery = useQuery({
    queryKey: ["council-transfers", BSC_TESTNET_ID, tokenAddress],
    queryFn: () =>
      readCouncilTransfers({
        tokenAddress,
        fromBlock: deploymentStartBlock,
      }),
    staleTime: 15_000,
  });

  const caseSummaryQuery = useQuery({
    queryKey: ["council-case-summary", BSC_TESTNET_ID, tokenAddress],
    queryFn: () =>
      readCouncilCaseSummary({
        tokenAddress,
        fromBlock: deploymentStartBlock,
      }),
    staleTime: 15_000,
  });

  const pendingProposalByTransfer = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const proposal of proposalsQuery.data ?? []) {
      if (proposal.kind !== "OPEN_CASE") continue;
      if (proposal.executed || proposal.cancelled) continue;
      const key = proposal.target.toString();
      const existing = map.get(key);
      if (existing === undefined || proposal.proposalId > existing) {
        map.set(key, proposal.proposalId);
      }
    }
    if (openCaseFlow.phase === "success" && openCaseFlow.proposalId !== null) {
      map.set(openCaseFlow.transferId.toString(), openCaseFlow.proposalId);
    }
    return map;
  }, [proposalsQuery.data, openCaseFlow]);

  const pendingClearByCase = useMemo(() => {
    const map = new Map<string, CouncilProposal>();
    for (const proposal of proposalsQuery.data ?? []) {
      if (proposal.kind !== "CLEAR_CASE") continue;
      if (proposal.executed || proposal.cancelled) continue;
      const key = proposal.target.toString();
      const existing = map.get(key);
      if (existing === undefined || proposal.proposalId > existing.proposalId) {
        map.set(key, proposal);
      }
    }
    return map;
  }, [proposalsQuery.data]);

  const pendingUnwrapProposalByKey = useMemo(() => {
    const map = new Map<string, CouncilProposal>();
    for (const proposal of proposalsQuery.data ?? []) {
      if (
        proposal.kind !== "HOLD_UNWRAP" &&
        proposal.kind !== "RELEASE_UNWRAP"
      ) {
        continue;
      }
      if (proposal.executed || proposal.cancelled) continue;
      const key = rowProposalKey(proposal.kind, proposal.target);
      const existing = map.get(key);
      if (existing === undefined || proposal.proposalId > existing.proposalId) {
        map.set(key, proposal);
      }
    }
    return map;
  }, [proposalsQuery.data]);

  async function refreshCouncilData() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["council-proposals", BSC_TESTNET_ID, councilAddress],
      }),
      queryClient.invalidateQueries({
        queryKey: ["council-cases", BSC_TESTNET_ID, tokenAddress],
      }),
      queryClient.invalidateQueries({
        queryKey: ["council-unwraps", BSC_TESTNET_ID, tokenAddress],
      }),
      queryClient.invalidateQueries({
        queryKey: ["council-transfers", BSC_TESTNET_ID, tokenAddress],
      }),
      queryClient.invalidateQueries({
        queryKey: ["council-case-summary", BSC_TESTNET_ID, tokenAddress],
      }),
    ]);
  }

  async function onOpenCase(transferId: bigint) {
    if (!canWrite || !account) return;
    if (
      openCaseFlow.phase === "confirming" ||
      openCaseFlow.phase === "pending"
    ) {
      return;
    }
    openCaseStageRef.current = "confirming";
    setOpenCaseFlow({ phase: "confirming", transferId });
    try {
      const result = await proposeCouncilAction({
        config,
        chainId,
        councilAddress,
        kind: "OPEN_CASE",
        target: transferId,
        onSubmitted: () => {
          openCaseStageRef.current = "pending";
          setOpenCaseFlow({ phase: "pending", transferId });
        },
      });
      setOpenCaseFlow({
        phase: "success",
        transferId,
        proposalId: result.proposal?.proposalId ?? null,
      });
      await refreshCouncilData();
    } catch (error) {
      const stage = openCaseStageRef.current;
      setOpenCaseFlow({
        phase: "error",
        transferId,
        stage,
        message: describeCouncilError(error),
      });
      if (isPendingStage(stage)) void refreshCouncilData();
    }
  }

  async function onApprove(proposalId: bigint) {
    if (!canWrite || !account) return;
    if (approveFlow.phase === "confirming" || approveFlow.phase === "pending") {
      return;
    }
    approveStageRef.current = "confirming";
    setApproveFlow({ phase: "confirming", proposalId });
    try {
      const result = await approveCouncilProposal({
        config,
        chainId,
        councilAddress,
        proposalId,
        onSubmitted: () => {
          approveStageRef.current = "pending";
          setApproveFlow({ phase: "pending", proposalId });
        },
      });
      setApproveFlow({
        phase: "success",
        proposalId,
        executed: result.executed,
      });
      await refreshCouncilData();
    } catch (error) {
      const stage = approveStageRef.current;
      setApproveFlow({
        phase: "error",
        proposalId,
        stage,
        message: describeCouncilError(error),
      });
      if (isPendingStage(stage)) void refreshCouncilData();
    }
  }

  const approveBusy =
    approveFlow.phase === "confirming" || approveFlow.phase === "pending";
  const approvingId =
    approveFlow.phase === "confirming" || approveFlow.phase === "pending"
      ? approveFlow.proposalId
      : null;

  let readOnlyNotice: ReactNode = null;
  if (!isConnected || !account) {
    readOnlyNotice = (
      <div className="flex items-start gap-3 rounded-card border border-rule bg-surface p-4 shadow-card">
        <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
        <p className="text-sm text-ink">
          You are viewing the council room read-only. Connect a council member
          wallet to propose or approve. The proposal list stays public.
        </p>
      </div>
    );
  } else if (overview) {
    if (!isMember) {
      readOnlyNotice = (
        <div className="flex items-start gap-3 rounded-card border border-rule bg-surface p-4 shadow-card">
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
          <p className="text-sm text-ink">
            Only council members can propose or approve. The proposal list stays
            public.
          </p>
        </div>
      );
    } else if (chainId !== BSC_TESTNET_ID) {
      readOnlyNotice = (
        <div className="flex items-start gap-3 rounded-card border border-rule bg-surface p-4 shadow-card">
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
          <p className="text-sm text-ink">
            Switch to BNB Smart Chain, chain 97, to propose or approve with this
            council member wallet.
          </p>
        </div>
      );
    }
  }

  const approveStatus = (() => {
    if (approveFlow.phase === "idle") return null;
    const txStatus = (
      <TxStatus
        variant="action"
        state={
          approveFlow.phase === "success"
            ? "done"
            : approveFlow.phase === "error"
              ? "failed"
              : approveFlow.phase
        }
        failedAt={approveFlow.phase === "error" ? approveFlow.stage : undefined}
        error={approveFlow.phase === "error" ? approveFlow.message : undefined}
        errorTitle="Approval failed"
      />
    );
    return (
      <div className="flex flex-col gap-2 border-t border-rule pt-4">
        {approveFlow.phase === "confirming" ? (
          <p className="text-sm text-ink">
            Confirm the approval for proposal #
            {approveFlow.proposalId.toString()} in your wallet.
          </p>
        ) : null}
        {approveFlow.phase === "pending" ? (
          <p className="text-sm text-ink">
            Waiting for the approval transaction to confirm.
          </p>
        ) : null}
        {approveFlow.phase === "success" ? (
          <p role="status" className="text-sm text-ink">
            {`Approval recorded for proposal #${approveFlow.proposalId.toString()}. ${
              approveFlow.executed
                ? "The threshold was reached and the proposal executed on-chain."
                : "The proposal is still pending more approvals."
            }`}
          </p>
        ) : null}
        {txStatus}
      </div>
    );
  })();

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <ScreenHeader
            title="Council Room"
            description="Five council members approve cases and unwrap holds with published thresholds."
          />
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <MemberBadge
              isConnected={isConnected}
              account={account}
              overview={overview}
              isPending={overviewQuery.isPending}
              isError={overviewQuery.isError}
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-ink-muted">Council contract</span>
              <AddressBadge address={councilAddress} />
            </div>
          </div>
        </div>
        {readOnlyNotice}
      </div>

      <section
        aria-labelledby="thresholds-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="thresholds-heading"
            className="text-xl font-semibold text-ink"
          >
            Approval thresholds
          </h2>
          <p className="text-sm text-ink-muted">
            Read from the council contract constants.
          </p>
        </div>
        {overviewQuery.isPending ? (
          <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
            <Spinner label="Reading council contract" />
          </div>
        ) : overviewQuery.isError || !overview ? (
          <ErrorNotice
            title="Could not read council contract"
            action={
              <Button
                variant="secondary"
                onClick={() => overviewQuery.refetch()}
                disabled={overviewQuery.isFetching}
              >
                {overviewQuery.isFetching ? "Retrying..." : "Try again"}
              </Button>
            }
          >
            The council contract did not respond on chain 97. Check the RPC
            connection and try again.
          </ErrorNotice>
        ) : (
          <ThresholdStrip overview={overview} />
        )}
      </section>

      {canWrite && overview ? (
        <CreateProposalCard
          councilAddress={councilAddress}
          overview={overview}
          cases={casesQuery.data ?? []}
          casesPending={casesQuery.isPending}
          casesError={casesQuery.isError}
          onRetryCases={() => void casesQuery.refetch()}
          unwraps={unwrapsQuery.data ?? []}
          unwrapsPending={unwrapsQuery.isPending}
          unwrapsError={unwrapsQuery.isError}
          onRetryUnwraps={() => void unwrapsQuery.refetch()}
          onRefresh={refreshCouncilData}
        />
      ) : null}

      <section
        aria-labelledby="proposals-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="proposals-heading" className="text-xl font-semibold text-ink">
            Proposals
          </h2>
          <div className="flex items-center gap-3">
            <p className="text-sm text-ink-muted">
              Public governance, read from council events.
            </p>
            <Button
              variant="quiet"
              onClick={() => void proposalsQuery.refetch()}
              disabled={proposalsQuery.isFetching}
            >
              {proposalsQuery.isFetching ? "Refreshing..." : "Refresh list"}
            </Button>
          </div>
        </div>

        {proposalsQuery.isPending ? (
          <div className="rounded-card border border-rule bg-surface p-6 shadow-card">
            <Spinner label="Reading council proposals" />
          </div>
        ) : proposalsQuery.isError ? (
          <ErrorNotice
            title="Could not read council proposals"
            action={
              <Button
                variant="secondary"
                onClick={() => proposalsQuery.refetch()}
                disabled={proposalsQuery.isFetching}
              >
                {proposalsQuery.isFetching ? "Retrying..." : "Try again"}
              </Button>
            }
          >
            The proposal events did not load from chain 97. Check the RPC
            connection and try again.
          </ErrorNotice>
        ) : (
          <div className="flex flex-col gap-4">
            <ProposalTable
              proposals={proposalsQuery.data ?? []}
              account={account}
              canWrite={canWrite}
              approving={approvingId}
              approveBusy={approveBusy}
              onApprove={(proposalId) => void onApprove(proposalId)}
            />
            {approveStatus}
          </div>
        )}
      </section>

      <TransferFeedSection
        transfers={transfersQuery.data ?? []}
        isPending={transfersQuery.isPending}
        isError={transfersQuery.isError}
        isFetching={transfersQuery.isFetching}
        onRetry={() => void transfersQuery.refetch()}
        onRefresh={() => void transfersQuery.refetch()}
        canWrite={canWrite}
        assignments={assignments}
        pendingProposalByTransfer={pendingProposalByTransfer}
        openCaseFlow={openCaseFlow}
        onOpenCase={(transferId) => void onOpenCase(transferId)}
      />

      <CaseSummarySection
        cases={caseSummaryQuery.data ?? []}
        isPending={caseSummaryQuery.isPending}
        isError={caseSummaryQuery.isError}
        isFetching={caseSummaryQuery.isFetching}
        onRetry={() => void caseSummaryQuery.refetch()}
        onRefresh={refreshCouncilData}
        canWrite={canWrite}
        councilAddress={councilAddress}
        overview={overview}
        pendingClearByCase={pendingClearByCase}
      />

      <PendingUnwrapsSection
        requests={unwrapsQuery.data ?? []}
        isPending={unwrapsQuery.isPending}
        isError={unwrapsQuery.isError}
        isFetching={unwrapsQuery.isFetching}
        onRetry={() => void unwrapsQuery.refetch()}
        onRefresh={refreshCouncilData}
        canWrite={canWrite}
        councilAddress={councilAddress}
        overview={overview}
        assignments={assignments}
        pendingProposalByKey={pendingUnwrapProposalByKey}
      />
    </div>
  );
}

export function CouncilRoom() {
  const councilAddress = contractAddresses.council;
  const tokenAddress = contractAddresses.nodaToken;
  const configured =
    isConfiguredAddress(councilAddress) && isConfiguredAddress(tokenAddress);

  if (!configured) {
    return (
      <div className="flex flex-col gap-8">
        <ScreenHeader
          title="Council Room"
          description="Five council members approve cases and unwrap holds with published thresholds."
        />
        <EmptyState
          title="Contracts not configured"
          description="Chain 97 deployment addresses are missing for Council or NodaToken. Deploy the contracts, run scripts/sync-contracts, and rebuild the web app."
          action={
            <Button
              variant="secondary"
              onClick={() => window.location.reload()}
            >
              Reload page
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <CouncilContent
      key={`${councilAddress}:${tokenAddress}`}
      councilAddress={councilAddress}
      tokenAddress={tokenAddress}
    />
  );
}

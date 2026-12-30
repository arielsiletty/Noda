// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title INodaToken
/// @notice Minimal governance-facing interface that {Council} calls on the NodaToken contract.
interface INodaToken {
    /// @notice Opens a case on a logged origin transfer and returns the new case id.
    function openCase(uint64 originTx) external returns (uint256 caseId);

    /// @notice Clears an active case that has not been traced yet.
    function clearCase(uint256 caseId) external;

    /// @notice Places a pending unwrap request on hold.
    function holdUnwrap(bytes32 unwrapRequestId) external;

    /// @notice Releases a held unwrap request.
    function releaseUnwrap(bytes32 unwrapRequestId) external;
}

/// @title Council
/// @notice Fixed five-member multi-party approval contract for NodaToken case and unwrap governance.
/// @dev Membership is immutable after deployment and there is no owner or admin. Every proposal kind
///      has a fixed threshold:
///      - `OPEN_CASE`: 2 of 5 approvals;
///      - `CLEAR_CASE`: 3 of 5 approvals;
///      - `HOLD_UNWRAP`: 2 of 5 approvals;
///      - `RELEASE_UNWRAP`: 2 of 5 approvals.
///      The proposer's approval is recorded when the proposal is created. Any further member can
///      approve once, and the proposal executes automatically as soon as its threshold is reached.
///      All state changes are applied before the external token call, and a failed token call
///      reverts the entire approval transaction so proposals can never be marked executed without
///      the token action succeeding.
contract Council {
    /// @notice Number of fixed council seats.
    uint256 public constant MEMBER_COUNT = 5;

    /// @notice Approvals required to execute an `OPEN_CASE` proposal.
    uint256 public constant OPEN_THRESHOLD = 2;

    /// @notice Approvals required to execute a `CLEAR_CASE` proposal.
    uint256 public constant CLEAR_THRESHOLD = 3;

    /// @notice Approvals required to execute a `HOLD_UNWRAP` proposal.
    uint256 public constant HOLD_THRESHOLD = 2;

    /// @notice Approvals required to execute a `RELEASE_UNWRAP` proposal.
    uint256 public constant RELEASE_THRESHOLD = 2;

    /// @notice Kinds of governance actions the council can approve.
    enum ProposalKind {
        OPEN_CASE,
        CLEAR_CASE,
        HOLD_UNWRAP,
        RELEASE_UNWRAP
    }

    /// @notice A governance proposal and its member approvals.
    /// @dev `approvedBy` is private and exposed only through {proposalStatus}.
    struct Proposal {
        ProposalKind kind;
        uint256 target;
        uint256 approvals;
        bool executed;
        bool cancelled;
        mapping(address member => bool) approvedBy;
    }

    /// @notice Thrown when a non-member tries to propose, approve, or bind the token.
    error NotMember(address caller);

    /// @notice Thrown when the constructor member list is not five distinct non-zero addresses.
    error InvalidMemberSet();

    /// @notice Thrown when a required address is zero.
    error ZeroAddress();

    /// @notice Thrown when a proposal cannot be targeted by the requested kind.
    error InvalidTarget(uint256 target);

    /// @notice Thrown when a proposal id does not exist.
    error ProposalNotFound(uint256 proposalId);

    /// @notice Thrown when a member tries to approve a proposal they already approved.
    error AlreadyApproved(uint256 proposalId, address member);

    /// @notice Thrown when a proposal is already executed or cancelled.
    error ProposalClosed(uint256 proposalId);

    /// @notice Thrown when execution is attempted before the kind's threshold is reached.
    error ThresholdNotMet(uint256 proposalId, uint256 approvals, uint256 threshold);

    /// @notice Thrown when the one-time token binding has already been set.
    error TokenAlreadyBound(address token);

    /// @notice Thrown when a proposal reaches its threshold before a token is bound.
    error TokenNotBound();

    /// @notice Emitted when a member creates a proposal.
    event ProposalCreated(
        uint256 indexed proposalId,
        ProposalKind indexed kind,
        uint256 indexed target,
        address proposer
    );

    /// @notice Emitted for the proposer's initial approval and every subsequent member approval.
    event ProposalApproved(uint256 indexed proposalId, address indexed member, uint256 approvals);

    /// @notice Emitted immediately before the bound token is called for an executed proposal.
    event ProposalExecuted(
        uint256 indexed proposalId,
        ProposalKind indexed kind,
        uint256 indexed target
    );

    /// @notice Emitted when the council binds its token contract once.
    event TokenBound(address indexed token);

    /// @notice Number of proposals created so far (proposal ids start at 1).
    uint256 public proposalCount;

    /// @notice The token contract governed by this council; zero until bound once.
    INodaToken public nodaToken;

    /// @dev Fixed council seats in constructor order.
    address[5] private _members;

    /// @notice Whether `account` is one of the five immutable council members.
    mapping(address account => bool) public isMember;

    /// @dev Proposals indexed by their monotonic id (ids start at 1).
    mapping(uint256 proposalId => Proposal) private _proposals;

    /// @dev Restricts a function to the five immutable council members.
    modifier onlyMember() {
        if (!isMember[msg.sender]) {
            revert NotMember(msg.sender);
        }
        _;
    }

    /// @param initialMembers Exactly five distinct non-zero council member addresses.
    constructor(address[] memory initialMembers) {
        if (initialMembers.length != MEMBER_COUNT) {
            revert InvalidMemberSet();
        }

        for (uint256 i = 0; i < MEMBER_COUNT; ++i) {
            address member = initialMembers[i];
            if (member == address(0)) {
                revert ZeroAddress();
            }
            if (isMember[member]) {
                revert InvalidMemberSet();
            }
            isMember[member] = true;
            _members[i] = member;
        }
    }

    /// @notice Returns the five council members in constructor order.
    function getMembers() external view returns (address[] memory members) {
        members = new address[](MEMBER_COUNT);
        for (uint256 i = 0; i < MEMBER_COUNT; ++i) {
            members[i] = _members[i];
        }
    }

    /// @notice Returns the approval threshold for `kind`.
    function thresholdOf(ProposalKind kind) public pure returns (uint256) {
        if (kind == ProposalKind.OPEN_CASE) {
            return OPEN_THRESHOLD;
        }
        if (kind == ProposalKind.CLEAR_CASE) {
            return CLEAR_THRESHOLD;
        }
        if (kind == ProposalKind.HOLD_UNWRAP) {
            return HOLD_THRESHOLD;
        }
        return RELEASE_THRESHOLD;
    }

    /// @notice Binds the NodaToken contract once, callable by any council member while unset.
    /// @dev The binding is intentionally one-time and irreversible; there is no admin to rebind it.
    function setNodaToken(INodaToken token) external onlyMember {
        if (address(token) == address(0)) {
            revert ZeroAddress();
        }
        if (address(nodaToken) != address(0)) {
            revert TokenAlreadyBound(address(nodaToken));
        }

        nodaToken = token;
        emit TokenBound(address(token));
    }

    /// @notice Creates a proposal and records the proposer's approval as the first approval.
    /// @dev For `OPEN_CASE`, `target` is the origin transfer id and must fit in `uint64`.
    ///      Other kinds accept the full `uint256` range (unwrap targets are `uint256(bytes32)`).
    /// @return proposalId The monotonic id assigned to the new proposal.
    function propose(
        ProposalKind kind,
        uint256 target
    ) external onlyMember returns (uint256 proposalId) {
        if (kind == ProposalKind.OPEN_CASE && target > type(uint64).max) {
            revert InvalidTarget(target);
        }

        proposalId = ++proposalCount;
        Proposal storage proposal = _proposals[proposalId];
        proposal.kind = kind;
        proposal.target = target;
        proposal.approvals = 1;
        proposal.approvedBy[msg.sender] = true;

        emit ProposalCreated(proposalId, kind, target, msg.sender);
        emit ProposalApproved(proposalId, msg.sender, 1);

        // All current thresholds are at least two, so this only guards a future threshold of one.
        if (proposal.approvals >= thresholdOf(kind)) {
            _execute(proposalId, proposal);
        }
    }

    /// @notice Records the caller's approval and executes the proposal when its threshold is reached.
    /// @dev A member may approve each proposal at most once. Proposals execute automatically, so
    ///      proposals already executed (or cancelled) reject further approvals.
    function approve(uint256 proposalId) external onlyMember {
        Proposal storage proposal = _getProposal(proposalId);
        if (proposal.executed || proposal.cancelled) {
            revert ProposalClosed(proposalId);
        }
        if (proposal.approvedBy[msg.sender]) {
            revert AlreadyApproved(proposalId, msg.sender);
        }

        uint256 nextApprovals = proposal.approvals + 1;
        proposal.approvals = nextApprovals;
        proposal.approvedBy[msg.sender] = true;
        emit ProposalApproved(proposalId, msg.sender, nextApprovals);

        if (nextApprovals >= thresholdOf(proposal.kind)) {
            _execute(proposalId, proposal);
        }
    }

    /// @notice Returns public proposal metadata, its threshold, and the ordered approver list.
    /// @dev Reverts with {ProposalNotFound} for id 0 or ids above {proposalCount}.
    function proposalStatus(
        uint256 proposalId
    )
        external
        view
        returns (
            ProposalKind kind,
            uint256 target,
            uint256 approvals,
            uint256 threshold,
            bool executed,
            bool cancelled,
            address[] memory approvers
        )
    {
        Proposal storage proposal = _getProposal(proposalId);
        kind = proposal.kind;
        target = proposal.target;
        approvals = proposal.approvals;
        threshold = thresholdOf(kind);
        executed = proposal.executed;
        cancelled = proposal.cancelled;

        approvers = new address[](approvals);
        uint256 cursor = 0;
        for (uint256 i = 0; i < MEMBER_COUNT; ++i) {
            address member = _members[i];
            if (proposal.approvedBy[member]) {
                approvers[cursor] = member;
                ++cursor;
            }
        }
    }

    /// @dev Returns the stored proposal or reverts when the id does not exist.
    function _getProposal(uint256 proposalId) internal view returns (Proposal storage) {
        if (proposalId == 0 || proposalId > proposalCount) {
            revert ProposalNotFound(proposalId);
        }
        return _proposals[proposalId];
    }

    /// @dev Marks the proposal executed before calling the bound token, then dispatches by kind.
    ///      Reverts bubble up from the token and roll back the marking and the triggering approval.
    function _execute(uint256 proposalId, Proposal storage proposal) internal {
        uint256 threshold = thresholdOf(proposal.kind);
        if (proposal.approvals < threshold) {
            revert ThresholdNotMet(proposalId, proposal.approvals, threshold);
        }
        if (address(nodaToken) == address(0)) {
            revert TokenNotBound();
        }

        ProposalKind kind = proposal.kind;
        uint256 target = proposal.target;
        proposal.executed = true;
        emit ProposalExecuted(proposalId, kind, target);

        if (kind == ProposalKind.OPEN_CASE) {
            nodaToken.openCase(uint64(target));
        } else if (kind == ProposalKind.CLEAR_CASE) {
            nodaToken.clearCase(target);
        } else if (kind == ProposalKind.HOLD_UNWRAP) {
            nodaToken.holdUnwrap(bytes32(target));
        } else {
            nodaToken.releaseUnwrap(bytes32(target));
        }
    }
}

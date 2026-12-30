// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {INodaToken} from "../Council.sol";

/// @title CouncilTargetStub
/// @notice Test-only token target recording the calls made by {Council}.
/// @dev Never deploy this contract to production.
contract CouncilTargetStub is INodaToken {
    error StubRevert();

    uint256 public caseCount;
    uint256 public openCalls;
    uint256 public clearCalls;
    uint256 public holdCalls;
    uint256 public releaseCalls;
    uint64 public lastOriginTx;
    uint256 public lastCaseId;
    bytes32 public lastUnwrapRequestId;
    bool public shouldRevert;

    /// @notice Toggles whether all four governed entry points revert with {StubRevert}.
    function setShouldRevert(bool value) external {
        shouldRevert = value;
    }

    /// @inheritdoc INodaToken
    function openCase(uint64 originTx) external returns (uint256 caseId) {
        if (shouldRevert) {
            revert StubRevert();
        }
        openCalls += 1;
        lastOriginTx = originTx;
        caseId = ++caseCount;
        lastCaseId = caseId;
    }

    /// @inheritdoc INodaToken
    function clearCase(uint256 caseId) external {
        if (shouldRevert) {
            revert StubRevert();
        }
        clearCalls += 1;
        lastCaseId = caseId;
    }

    /// @inheritdoc INodaToken
    function holdUnwrap(bytes32 unwrapRequestId) external {
        if (shouldRevert) {
            revert StubRevert();
        }
        holdCalls += 1;
        lastUnwrapRequestId = unwrapRequestId;
    }

    /// @inheritdoc INodaToken
    function releaseUnwrap(bytes32 unwrapRequestId) external {
        if (shouldRevert) {
            revert StubRevert();
        }
        releaseCalls += 1;
        lastUnwrapRequestId = unwrapRequestId;
    }
}

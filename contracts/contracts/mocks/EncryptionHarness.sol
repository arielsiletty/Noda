// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title EncryptionHarness
/// @notice Test-only contract used by the shared FHEVM test helpers.
/// @dev Stores an encrypted `euint64` and `ebool`, granting the caller read access so the
///      TypeScript helpers can exercise user encryption and decryption. Never deploy in production.
contract EncryptionHarness is ZamaBscConfig {
    euint64 private _uint64Value;
    ebool private _flagValue;

    /// @notice Stores an externally encrypted `uint64` and allows the caller to decrypt it.
    function setUint64(externalEuint64 input, bytes calldata inputProof) external {
        euint64 value = FHE.fromExternal(input, inputProof);
        _uint64Value = value;
        FHE.allowThis(value);
        FHE.allow(value, msg.sender);
    }

    /// @notice Stores an encrypted boolean derived from `value` and allows the caller to decrypt it.
    function setFlag(bool value) external {
        ebool flag = FHE.asEbool(value);
        _flagValue = flag;
        FHE.allowThis(flag);
        FHE.allow(flag, msg.sender);
    }

    /// @notice Returns the stored encrypted `uint64` handle.
    function uint64Value() external view returns (euint64) {
        return _uint64Value;
    }

    /// @notice Returns the stored encrypted boolean handle.
    function flagValue() external view returns (ebool) {
        return _flagValue;
    }
}

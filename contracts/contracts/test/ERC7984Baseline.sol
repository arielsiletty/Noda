// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @title ERC7984Baseline
/// @notice Test-only plain ERC-7984 token used to benchmark the inherited transfer baseline.
/// @dev Never deploy this contract to production.
contract ERC7984Baseline is ERC7984, ZamaBscConfig {
    constructor() ERC7984("Baseline", "BASE", "") ZamaBscConfig() {}

    /// @notice Mints a plaintext amount to `to` so transfers can be benchmarked against a warm balance.
    function mint(address to, uint64 amount) external returns (euint64) {
        return _mint(to, FHE.asEuint64(amount));
    }
}

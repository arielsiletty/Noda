// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title SpikeUnderlying
/// @notice Minimal 6-decimal ERC-20 used only by the Task 01 compatibility spike.
contract SpikeUnderlying is ERC20 {
    constructor() ERC20("Spike USDC", "sUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

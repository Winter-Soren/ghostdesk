// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice What QAgentMerkleVault calls on a leaf's `allowedTarget` (EntropyRebateHook in production).
interface IEntropyBackrun {
    /// @notice Pulls `spendAmountUsdc` USDC from the caller (pre-approved), runs the backrun described by `data`,
    /// and transfers the stake plus the agent's profit share back to the caller.
    /// @dev The caller measures what came back by its own USDC balance, never by a returned number.
    function executeEntropyBackrun(uint32 agentId, uint256 spendAmountUsdc, bytes calldata data) external;
}

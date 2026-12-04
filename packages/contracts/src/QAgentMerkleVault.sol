// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {WotsVerifier} from "./WotsVerifier.sol";
import {IEntropyBackrun} from "./interfaces/IEntropyBackrun.sol";

/// @title QAgentMerkleVault
/// @notice Holds each worker agent's USDC behind a 64-leaf WOTS+ Merkle root. A leaf signs one execution intent and
/// is burned; a valid signature over a different intent on a burned leaf proves the leaf secrets were cloned and
/// freezes the vault until the CEO guillotines it.
/// @dev Authorization is the WOTS+ proof alone, so anyone (the ceo-daemon gas relayer) may submit executions.
contract QAgentMerkleVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice One worker's execution request; its `intentHash` is the WOTS+ message.
    struct ExecutionIntent {
        uint32 agentId;
        uint16 leafIndex;
        address target;
        uint256 spendAmount;
        uint256 minProfit;
        uint64 deadline;
        bytes data;
    }

    struct AgentVault {
        bytes32 root;
        /// @dev Bit i set: leaf i is spent (or swept by the guillotine).
        uint64 burnedLeaves;
        bool frozen;
    }

    IERC20 public immutable usdc;

    mapping(uint32 agentId => AgentVault) public vaults;
    /// @notice USDC (6 decimals) the agent can spend; the sum over agents equals this contract's USDC balance.
    mapping(uint32 agentId => uint256 usdc6) public agentUsdcBalance;
    /// @notice The intent each burned leaf signed, so an identical replay is told apart from a clone.
    mapping(uint32 agentId => mapping(uint16 leafIndex => bytes32 intentHash)) public spentIntent;

    event VaultCreated(uint32 indexed agentId, bytes32 root);
    event Deposited(uint32 indexed agentId, address indexed from, uint256 amountUsdc);
    event WotsExecuted(
        uint32 indexed agentId,
        uint16 indexed leafIndex,
        bytes32 intentHash,
        address target,
        uint256 spendAmountUsdc,
        uint256 returnedUsdc
    );
    event CloneReplayDetected(uint32 indexed agentId, uint16 indexed leafIndex, bytes32 intentHash);
    event Guillotined(uint32 indexed agentId, uint256 sweptUsdc);

    error ZeroRoot();
    error VaultExists(uint32 agentId);
    error UnknownVault(uint32 agentId);
    error VaultFrozen(uint32 agentId);
    error InvalidWotsSignature(uint32 agentId, uint16 leafIndex);
    error LeafAlreadyBurned(uint32 agentId, uint16 leafIndex);
    error TargetNotAllowed(address target, address allowedTarget);
    error SpendAboveLeafCap(uint256 spendAmount, uint256 maxSpendUsdc);
    error IntentExpired(uint256 deadline, uint256 nowTs);
    error InsufficientAgentBalance(uint256 spendAmount, uint256 balance);
    error InsufficientReturn(uint256 returnedUsdc, uint256 requiredUsdc);

    /// @param usdc_ Settlement token (Base Sepolia USDC, from Deploy.s.sol).
    /// @param ceo Owner: creates vaults and runs the guillotine; receives swept balances.
    constructor(IERC20 usdc_, address ceo) Ownable(ceo) {
        usdc = usdc_;
    }

    /// @notice Registers an agent's WOTS+ Merkle root (from its Photon Genesis seed). Once per agent.
    function createVault(uint32 agentId, bytes32 root) external onlyOwner {
        if (root == bytes32(0)) revert ZeroRoot();
        if (vaults[agentId].root != bytes32(0)) revert VaultExists(agentId);
        vaults[agentId].root = root;
        emit VaultCreated(agentId, root);
    }

    /// @notice Funds an agent's balance from the caller's USDC (approved beforehand).
    function deposit(uint32 agentId, uint256 amountUsdc) external nonReentrant {
        if (vaults[agentId].root == bytes32(0)) revert UnknownVault(agentId);
        agentUsdcBalance[agentId] += amountUsdc;
        usdc.safeTransferFrom(msg.sender, address(this), amountUsdc);
        emit Deposited(agentId, msg.sender, amountUsdc);
    }

    /// @notice The WOTS+ message for an intent, bound to this chain and vault so a signature cannot move elsewhere.
    /// @dev keccak256(abi.encode(chainid, vault, agentId, leafIndex, target, spendAmount, minProfit, deadline,
    /// keccak256(data))). Off-chain signers recompute exactly this.
    function intentHash(ExecutionIntent calldata intent) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                block.chainid,
                address(this),
                intent.agentId,
                intent.leafIndex,
                intent.target,
                intent.spendAmount,
                intent.minProfit,
                intent.deadline,
                keccak256(intent.data)
            )
        );
    }

    /// @notice Spends `intent.spendAmount` of the agent's USDC through its leaf's allowed target, burning the leaf.
    /// @dev Reverts unless the target returns at least spendAmount + minProfit. A valid signature over a new intent
    /// on a burned leaf does not revert: it freezes the vault (the freeze must persist) and returns false.
    /// @return executed False only when a clone replay was detected and the vault frozen.
    function executeWithWots(
        ExecutionIntent calldata intent,
        WotsVerifier.LeafPolicy calldata policy,
        bytes calldata signature,
        bytes32[] calldata proof
    ) external nonReentrant returns (bool executed) {
        bytes32 message = _authorize(intent, policy, signature, proof);
        uint32 agentId = intent.agentId;
        uint16 leafIndex = intent.leafIndex;
        AgentVault storage vault = vaults[agentId];
        uint64 leafBit = uint64(1) << leafIndex;
        if (vault.burnedLeaves & leafBit != 0) {
            if (spentIntent[agentId][leafIndex] == message) revert LeafAlreadyBurned(agentId, leafIndex);
            vault.frozen = true;
            emit CloneReplayDetected(agentId, leafIndex, message);
            return false;
        }

        if (intent.target != policy.allowedTarget) revert TargetNotAllowed(intent.target, policy.allowedTarget);
        if (intent.spendAmount > policy.maxSpendUsdc) revert SpendAboveLeafCap(intent.spendAmount, policy.maxSpendUsdc);
        uint256 deadline = intent.deadline < policy.expiry ? intent.deadline : policy.expiry;
        if (block.timestamp > deadline) revert IntentExpired(deadline, block.timestamp);
        uint256 balance = agentUsdcBalance[agentId];
        if (intent.spendAmount > balance) revert InsufficientAgentBalance(intent.spendAmount, balance);

        vault.burnedLeaves |= leafBit;
        spentIntent[agentId][leafIndex] = message;
        agentUsdcBalance[agentId] = balance - intent.spendAmount;

        uint256 before = usdc.balanceOf(address(this));
        usdc.forceApprove(intent.target, intent.spendAmount);
        IEntropyBackrun(intent.target).executeEntropyBackrun(agentId, intent.spendAmount, intent.data);
        usdc.forceApprove(intent.target, 0);
        uint256 returned = usdc.balanceOf(address(this)) + intent.spendAmount - before;
        uint256 required = intent.spendAmount + intent.minProfit;
        if (returned < required) revert InsufficientReturn(returned, required);

        agentUsdcBalance[agentId] += returned;
        emit WotsExecuted(agentId, leafIndex, message, intent.target, intent.spendAmount, returned);
        return true;
    }

    /// @dev The vault must exist and be live, and `signature` must sign this intent under its leaf and policy.
    function _authorize(
        ExecutionIntent calldata intent,
        WotsVerifier.LeafPolicy calldata policy,
        bytes calldata signature,
        bytes32[] calldata proof
    ) private view returns (bytes32 message) {
        AgentVault storage vault = vaults[intent.agentId];
        if (vault.root == bytes32(0)) revert UnknownVault(intent.agentId);
        if (vault.frozen) revert VaultFrozen(intent.agentId);
        message = intentHash(intent);
        if (!WotsVerifier.verify(vault.root, intent.agentId, intent.leafIndex, policy, message, signature, proof)) {
            revert InvalidWotsSignature(intent.agentId, intent.leafIndex);
        }
    }

    /// @notice Fires an agent: burns every remaining leaf, freezes the vault and sweeps its USDC to the CEO.
    function guillotine(uint32 agentId) external onlyOwner nonReentrant {
        AgentVault storage vault = vaults[agentId];
        if (vault.root == bytes32(0)) revert UnknownVault(agentId);
        vault.burnedLeaves = type(uint64).max;
        vault.frozen = true;
        uint256 swept = agentUsdcBalance[agentId];
        agentUsdcBalance[agentId] = 0;
        usdc.safeTransfer(owner(), swept);
        emit Guillotined(agentId, swept);
    }
}

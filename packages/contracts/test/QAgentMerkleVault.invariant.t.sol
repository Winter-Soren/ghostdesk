// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {ERC20Mock} from "@openzeppelin/contracts/mocks/token/ERC20Mock.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {QAgentMerkleVault} from "../src/QAgentMerkleVault.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {IEntropyBackrun} from "../src/interfaces/IEntropyBackrun.sol";
import {WotsTestSigner} from "./utils/WotsTestSigner.sol";

/// Returns the stake plus whatever profit the handler pre-funded it with.
contract PayingTarget is IEntropyBackrun {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdc;
    uint256 public profit;

    constructor(IERC20 usdc_) {
        usdc = usdc_;
    }

    function setProfit(uint256 profit_) external {
        profit = profit_;
    }

    function executeEntropyBackrun(uint32, uint256 spendAmountUsdc, bytes calldata) external {
        usdc.safeTransferFrom(msg.sender, address(this), spendAmountUsdc);
        usdc.safeTransfer(msg.sender, spendAmountUsdc + profit);
    }
}

/// Drives the vault through every external entry point with valid WOTS+ signatures, tracking ghosts.
contract VaultHandler is Test {
    QAgentMerkleVault public immutable vault;
    ERC20Mock public immutable usdc;
    PayingTarget public immutable target;
    address public immutable ceo;
    bytes32 public immutable masterSeed;
    WotsVerifier.LeafPolicy internal policy;
    uint32[2] public agents;
    mapping(uint32 agentId => bytes32[]) internal leafSets;

    uint256 public ghostDeposited;
    uint256 public ghostProfitPaid;
    uint256 public ghostSwept;
    bool public burnRegressed;
    bool public unfrozen;
    uint256 public executions;
    uint256 public clones;
    uint256 internal nonce;
    mapping(uint32 agentId => uint64) internal lastBurned;
    mapping(uint32 agentId => bool) internal lastFrozen;

    constructor(
        QAgentMerkleVault vault_,
        ERC20Mock usdc_,
        PayingTarget target_,
        address ceo_,
        bytes32 masterSeed_,
        WotsVerifier.LeafPolicy memory policy_,
        uint32[2] memory agents_,
        bytes32[][2] memory leafSets_
    ) {
        vault = vault_;
        usdc = usdc_;
        target = target_;
        ceo = ceo_;
        masterSeed = masterSeed_;
        policy = policy_;
        agents = agents_;
        leafSets[agents_[0]] = leafSets_[0];
        leafSets[agents_[1]] = leafSets_[1];
    }

    function deposit(uint256 agentSeed, uint256 amount) external {
        uint32 agentId = agents[agentSeed % 2];
        amount = bound(amount, 0, 1e12);
        usdc.mint(address(this), amount);
        usdc.approve(address(vault), amount);
        vault.deposit(agentId, amount);
        ghostDeposited += amount;
        _record(agentId);
    }

    function execute(uint256 agentSeed, uint256 leafSeed, uint256 spend, uint256 profit) external {
        uint32 agentId = agents[agentSeed % 2];
        uint16 leafIndex = uint16(bound(leafSeed, 0, WotsVerifier.LEAVES - 1));
        (, uint64 burned, bool frozen) = vault.vaults(agentId);
        if (frozen || burned & (uint64(1) << leafIndex) != 0) return;
        uint256 balance = vault.agentUsdcBalance(agentId);
        spend = bound(spend, 0, balance < policy.maxSpendUsdc ? balance : policy.maxSpendUsdc);
        profit = bound(profit, 0, 1e9);
        target.setProfit(profit);
        usdc.mint(address(target), profit);

        assertTrue(_execute(agentId, leafIndex, spend));
        ghostProfitPaid += profit;
        ++executions;
        _record(agentId);
    }

    /// A clone signs something new with a leaf the real agent already burned.
    function cloneReplay(uint256 agentSeed, uint256 leafSeed) external {
        // Rare, like guillotine: both end a vault's life, and the interesting states come before that.
        if (agentSeed % 16 > 1) return;
        uint32 agentId = agents[agentSeed % 2];
        (, uint64 burned, bool frozen) = vault.vaults(agentId);
        if (frozen || burned == 0) return;
        uint16 leafIndex = uint16(bound(leafSeed, 0, WotsVerifier.LEAVES - 1));
        while (burned & (uint64(1) << leafIndex) == 0) {
            leafIndex = uint16((leafIndex + 1) % WotsVerifier.LEAVES);
        }
        assertFalse(_execute(agentId, leafIndex, 0));
        ++clones;
        _record(agentId);
    }

    function guillotine(uint256 agentSeed) external {
        if (agentSeed % 32 > 1) return;
        uint32 agentId = agents[agentSeed % 2];
        ghostSwept += vault.agentUsdcBalance(agentId);
        vm.prank(ceo);
        vault.guillotine(agentId);
        _record(agentId);
    }

    function _execute(uint32 agentId, uint16 leafIndex, uint256 spend) internal returns (bool) {
        QAgentMerkleVault.ExecutionIntent memory intent = QAgentMerkleVault.ExecutionIntent({
            agentId: agentId,
            leafIndex: leafIndex,
            target: address(target),
            spendAmount: spend,
            minProfit: 0,
            deadline: uint64(block.timestamp + 60),
            data: abi.encode(nonce++) // every intent is new, so a burned leaf reads as a clone
        });
        bytes memory sig = WotsTestSigner.sign(masterSeed, agentId, leafIndex, vault.intentHash(intent));
        return vault.executeWithWots(intent, policy, sig, WotsTestSigner.proof(leafSets[agentId], leafIndex));
    }

    function _record(uint32 agentId) internal {
        (, uint64 burned, bool frozen) = vault.vaults(agentId);
        if (lastBurned[agentId] & ~burned != 0) burnRegressed = true;
        if (lastFrozen[agentId] && !frozen) unfrozen = true;
        lastBurned[agentId] = burned;
        lastFrozen[agentId] = frozen;
    }
}

/// forge-config: default.invariant.runs = 64
/// forge-config: default.invariant.depth = 48
contract QAgentMerkleVaultInvariantTest is Test {
    QAgentMerkleVault internal vault;
    ERC20Mock internal usdc;
    VaultHandler internal handler;
    address internal ceo = makeAddr("ceo");
    uint32[2] internal agents = [uint32(7), 8];

    function setUp() public {
        usdc = new ERC20Mock();
        vault = new QAgentMerkleVault(usdc, ceo);
        PayingTarget target = new PayingTarget(usdc);
        bytes32 masterSeed = keccak256("ghostdesk:invariant-test-seed");
        WotsVerifier.LeafPolicy memory policy =
            WotsVerifier.LeafPolicy({maxSpendUsdc: 5e6, allowedTarget: address(target), expiry: type(uint64).max});
        bytes32[][2] memory leafSets;
        for (uint256 i; i < 2; ++i) {
            leafSets[i] = WotsTestSigner.leaves(masterSeed, agents[i], policy);
            bytes32[] memory scratch = new bytes32[](leafSets[i].length);
            for (uint256 j; j < scratch.length; ++j) {
                scratch[j] = leafSets[i][j];
            }
            vm.prank(ceo);
            vault.createVault(agents[i], WotsTestSigner.root(scratch));
        }
        handler = new VaultHandler(vault, usdc, target, ceo, masterSeed, policy, agents, leafSets);
        targetContract(address(handler));
    }

    /// Every token the vault holds is owed to exactly one agent.
    function invariant_AgentBalancesSumToVaultUsdc() public view {
        assertEq(vault.agentUsdcBalance(agents[0]) + vault.agentUsdcBalance(agents[1]), usdc.balanceOf(address(vault)));
    }

    /// USDC only enters by deposit or backrun profit, and only leaves to the CEO by guillotine.
    function invariant_UsdcIsConserved() public view {
        assertEq(
            usdc.balanceOf(address(vault)) + usdc.balanceOf(ceo), handler.ghostDeposited() + handler.ghostProfitPaid()
        );
        assertEq(usdc.balanceOf(ceo), handler.ghostSwept());
    }

    /// A burned leaf never comes back, and a frozen vault never thaws.
    function invariant_LeafBurnsAndFreezesAreFinal() public view {
        assertFalse(handler.burnRegressed());
        assertFalse(handler.unfrozen());
    }

    /// Outside a guillotine, every burned leaf records the one intent it signed.
    function invariant_BurnedLeavesRecordTheirIntent() public view {
        for (uint256 i; i < 2; ++i) {
            (, uint64 burned,) = vault.vaults(agents[i]);
            if (burned == type(uint64).max) continue;
            for (uint16 leaf; leaf < 64; ++leaf) {
                bool isBurned = burned & (uint64(1) << leaf) != 0;
                assertEq(isBurned, vault.spentIntent(agents[i], leaf) != bytes32(0));
            }
        }
    }
}

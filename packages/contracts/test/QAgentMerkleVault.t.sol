// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ERC20Mock} from "@openzeppelin/contracts/mocks/token/ERC20Mock.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {QAgentMerkleVault} from "../src/QAgentMerkleVault.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {IEntropyBackrun} from "../src/interfaces/IEntropyBackrun.sol";
import {WotsTestSigner} from "./utils/WotsTestSigner.sol";

/// Stands in for EntropyRebateHook at the vector's `allowedTarget`: pulls the stake, returns it plus `profit`.
contract MockBackrunTarget is IEntropyBackrun {
    using SafeERC20 for IERC20;

    IERC20 public usdc;
    uint256 public profit;

    function configure(IERC20 usdc_, uint256 profit_) external {
        usdc = usdc_;
        profit = profit_;
    }

    function executeEntropyBackrun(uint32, uint256 spendAmountUsdc, bytes calldata) external {
        usdc.safeTransferFrom(msg.sender, address(this), spendAmountUsdc);
        usdc.safeTransfer(msg.sender, spendAmountUsdc + profit);
    }
}

contract QAgentMerkleVaultTest is Test {
    struct Leaf {
        uint16 index;
        WotsVerifier.LeafPolicy policy;
        bytes32[] proof;
    }

    uint256 internal constant DEPOSIT = 10_000_000; // 10 USDC
    uint256 internal constant SPEND = 4_000_000;
    uint256 internal constant PROFIT = 200_000;

    QAgentMerkleVault internal vault;
    ERC20Mock internal usdc;
    MockBackrunTarget internal target;
    address internal ceo = makeAddr("ceo");
    string internal json;
    bytes32 internal masterSeed;
    uint32 internal agentId;
    Leaf internal leaf5;
    Leaf internal leaf1;

    function setUp() public {
        json = vm.readFile(string.concat(vm.projectRoot(), "/../shared/wots-test-vector.json"));
        masterSeed = vm.parseJsonBytes32(json, ".masterSeed");
        agentId = uint32(vm.parseJsonUint(json, ".agentId"));
        leaf5 = _leaf("");
        leaf1 = _leaf(".sigLeaf1");

        usdc = new ERC20Mock();
        vault = new QAgentMerkleVault(usdc, ceo);
        // Both vector leaves allow the same target; put the mock there.
        target = MockBackrunTarget(leaf5.policy.allowedTarget);
        vm.etch(address(target), address(new MockBackrunTarget()).code);
        target.configure(usdc, PROFIT);
        usdc.mint(address(target), 100 * PROFIT);

        vm.prank(ceo);
        vault.createVault(agentId, vm.parseJsonBytes32(json, ".root"));
        usdc.mint(address(this), DEPOSIT);
        usdc.approve(address(vault), DEPOSIT);
        vault.deposit(agentId, DEPOSIT);
        vm.warp(leaf1.policy.expiry - 1 hours);
    }

    function _leaf(string memory at) internal view returns (Leaf memory l) {
        l.index = uint16(vm.parseJsonUint(json, string.concat(at, ".leafIndex")));
        l.policy = WotsVerifier.LeafPolicy({
            maxSpendUsdc: uint128(vm.parseJsonUint(json, string.concat(at, ".policy.maxSpendUsdc"))),
            allowedTarget: vm.parseJsonAddress(json, string.concat(at, ".policy.allowedTarget")),
            expiry: uint64(vm.parseJsonUint(json, string.concat(at, ".policy.expiry")))
        });
        l.proof = vm.parseJsonBytes32Array(json, string.concat(at, ".proof"));
    }

    function _intent(Leaf memory l, uint256 spend, bytes memory data)
        internal
        view
        returns (QAgentMerkleVault.ExecutionIntent memory)
    {
        return QAgentMerkleVault.ExecutionIntent({
            agentId: agentId,
            leafIndex: l.index,
            target: l.policy.allowedTarget,
            spendAmount: spend,
            minProfit: PROFIT,
            deadline: uint64(block.timestamp + 60),
            data: data
        });
    }

    function _execute(Leaf memory l, QAgentMerkleVault.ExecutionIntent memory intent) internal returns (bool) {
        bytes memory sig = WotsTestSigner.sign(masterSeed, agentId, l.index, vault.intentHash(intent));
        return vault.executeWithWots(intent, l.policy, sig, l.proof);
    }

    /// Signs first: `vm.expectRevert` binds to the next external call, and `intentHash` is one.
    function _expectExecuteRevert(Leaf memory l, QAgentMerkleVault.ExecutionIntent memory intent, bytes memory err)
        internal
    {
        bytes memory sig = WotsTestSigner.sign(masterSeed, agentId, l.index, vault.intentHash(intent));
        vm.expectRevert(err);
        vault.executeWithWots(intent, l.policy, sig, l.proof);
    }

    function _burned(uint16 leafIndex) internal view returns (bool) {
        (, uint64 burnedLeaves,) = vault.vaults(agentId);
        return burnedLeaves & (uint64(1) << leafIndex) != 0;
    }

    function _frozen() internal view returns (bool frozen) {
        (,, frozen) = vault.vaults(agentId);
    }

    function test_TestSigner_ReproducesRustSignature() public view {
        bytes32 message = vm.parseJsonBytes32(json, ".message");
        assertEq(WotsTestSigner.sign(masterSeed, agentId, leaf5.index, message), vm.parseJsonBytes(json, ".signature"));
        assertEq(
            WotsTestSigner.sign(masterSeed, agentId, leaf1.index, message),
            vm.parseJsonBytes(json, ".sigLeaf1.signature")
        );
    }

    function test_TestTree_ReproducesRustRoot() public view {
        bytes32[] memory rustLeaves = vm.parseJsonBytes32Array(json, ".leaves");
        assertEq(WotsTestSigner.pkHash(masterSeed, agentId, leaf5.index), vm.parseJsonBytes32(json, ".wotsPkHash"));
        bytes32[] memory proof5 = WotsTestSigner.proof(rustLeaves, leaf5.index);
        for (uint256 h; h < proof5.length; ++h) {
            assertEq(proof5[h], leaf5.proof[h]);
        }
        // Leaf encoding: leaf 5 built under its own policy matches Rust's.
        assertEq(WotsTestSigner.leaves(masterSeed, agentId, leaf5.policy)[leaf5.index], rustLeaves[leaf5.index]);
        assertEq(WotsTestSigner.root(rustLeaves), vm.parseJsonBytes32(json, ".root"));
    }

    function test_ExecuteWithWots_BurnsLeafAndCreditsProfit() public {
        QAgentMerkleVault.ExecutionIntent memory intent = _intent(leaf5, SPEND, hex"beef");
        vm.expectEmit(address(vault));
        emit QAgentMerkleVault.WotsExecuted(
            agentId, leaf5.index, vault.intentHash(intent), intent.target, SPEND, SPEND + PROFIT
        );
        assertTrue(_execute(leaf5, intent));

        assertEq(vault.agentUsdcBalance(agentId), DEPOSIT + PROFIT);
        assertEq(usdc.balanceOf(address(vault)), DEPOSIT + PROFIT);
        assertEq(usdc.allowance(address(vault), intent.target), 0);
        assertTrue(_burned(leaf5.index));
        assertFalse(_burned(leaf1.index));
        assertEq(vault.spentIntent(agentId, leaf5.index), vault.intentHash(intent));
    }

    function test_CloneReplay_FreezesVault() public {
        QAgentMerkleVault.ExecutionIntent memory first = _intent(leaf1, SPEND, hex"01");
        assertTrue(_execute(leaf1, first));

        // The exact same intent again is a plain replay: rejected, nothing frozen.
        _expectExecuteRevert(
            leaf1, first, abi.encodeWithSelector(QAgentMerkleVault.LeafAlreadyBurned.selector, agentId, leaf1.index)
        );

        // A new intent signed on the burned leaf needs its secrets: a cloned container. The freeze persists.
        QAgentMerkleVault.ExecutionIntent memory cloned = _intent(leaf1, SPEND, hex"02");
        vm.expectEmit(address(vault));
        emit QAgentMerkleVault.CloneReplayDetected(agentId, leaf1.index, vault.intentHash(cloned));
        assertFalse(_execute(leaf1, cloned));
        assertTrue(_frozen());
        assertEq(vault.agentUsdcBalance(agentId), DEPOSIT + PROFIT);

        // Even a fresh, never-used leaf is refused while frozen.
        QAgentMerkleVault.ExecutionIntent memory next = _intent(leaf5, SPEND, hex"03");
        _expectExecuteRevert(leaf5, next, abi.encodeWithSelector(QAgentMerkleVault.VaultFrozen.selector, agentId));
    }

    function test_Guillotine_BurnsLeavesAndSweeps() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        vault.guillotine(agentId);

        vm.expectEmit(address(vault));
        emit QAgentMerkleVault.Guillotined(agentId, DEPOSIT);
        vm.prank(ceo);
        vault.guillotine(agentId);

        assertEq(usdc.balanceOf(ceo), DEPOSIT);
        assertEq(vault.agentUsdcBalance(agentId), 0);
        assertEq(usdc.balanceOf(address(vault)), 0);
        for (uint16 i; i < WotsVerifier.LEAVES; ++i) {
            assertTrue(_burned(i));
        }
        QAgentMerkleVault.ExecutionIntent memory intent = _intent(leaf5, SPEND, "");
        _expectExecuteRevert(leaf5, intent, abi.encodeWithSelector(QAgentMerkleVault.VaultFrozen.selector, agentId));
    }

    function test_ExecuteWithWots_RejectsPolicyAndBalanceViolations() public {
        QAgentMerkleVault.ExecutionIntent memory intent = _intent(leaf5, leaf5.policy.maxSpendUsdc + 1, "");
        _expectExecuteRevert(
            leaf5,
            intent,
            abi.encodeWithSelector(
                QAgentMerkleVault.SpendAboveLeafCap.selector, intent.spendAmount, leaf5.policy.maxSpendUsdc
            )
        );

        intent = _intent(leaf5, SPEND, "");
        intent.target = address(0xBEEF);
        _expectExecuteRevert(
            leaf5,
            intent,
            abi.encodeWithSelector(
                QAgentMerkleVault.TargetNotAllowed.selector, address(0xBEEF), leaf5.policy.allowedTarget
            )
        );

        intent = _intent(leaf5, SPEND, "");
        vm.warp(intent.deadline + 1);
        _expectExecuteRevert(
            leaf5,
            intent,
            abi.encodeWithSelector(QAgentMerkleVault.IntentExpired.selector, intent.deadline, intent.deadline + 1)
        );

        // Leaf 1's policy expires before leaf 5's: the earlier of policy and intent deadline wins.
        vm.warp(leaf1.policy.expiry);
        intent = _intent(leaf1, SPEND, "");
        vm.warp(leaf1.policy.expiry + 1);
        _expectExecuteRevert(
            leaf1,
            intent,
            abi.encodeWithSelector(QAgentMerkleVault.IntentExpired.selector, leaf1.policy.expiry, block.timestamp)
        );

        vm.warp(leaf1.policy.expiry - 1 hours);
        vm.prank(ceo);
        vault.createVault(agentId + 1, vm.parseJsonBytes32(json, ".root"));
        intent = _intent(leaf5, SPEND, "");
        intent.agentId = agentId + 1;
        // Same leaf secrets under another agentId do not verify: agentId is inside every chain hash.
        _expectExecuteRevert(
            leaf5,
            intent,
            abi.encodeWithSelector(QAgentMerkleVault.InvalidWotsSignature.selector, agentId + 1, leaf5.index)
        );

        assertFalse(_burned(leaf5.index));
        assertEq(vault.agentUsdcBalance(agentId), DEPOSIT);
    }

    function test_ExecuteWithWots_RejectsTamperedOrForeignIntent() public {
        QAgentMerkleVault.ExecutionIntent memory intent = _intent(leaf5, SPEND, "");
        bytes memory sig = WotsTestSigner.sign(masterSeed, agentId, leaf5.index, vault.intentHash(intent));
        intent.minProfit = 0; // relayer edits a signed field
        vm.expectRevert(abi.encodeWithSelector(QAgentMerkleVault.InvalidWotsSignature.selector, agentId, leaf5.index));
        vault.executeWithWots(intent, leaf5.policy, sig, leaf5.proof);

        intent.agentId = 99;
        vm.expectRevert(abi.encodeWithSelector(QAgentMerkleVault.UnknownVault.selector, 99));
        vault.executeWithWots(intent, leaf5.policy, sig, leaf5.proof);
    }

    function test_ExecuteWithWots_RevertsWhenTargetReturnsTooLittle() public {
        target.configure(usdc, PROFIT - 1);
        QAgentMerkleVault.ExecutionIntent memory intent = _intent(leaf5, SPEND, "");
        _expectExecuteRevert(
            leaf5,
            intent,
            abi.encodeWithSelector(QAgentMerkleVault.InsufficientReturn.selector, SPEND + PROFIT - 1, SPEND + PROFIT)
        );
        assertFalse(_burned(leaf5.index)); // reverted: the leaf is still usable
    }

    function test_CreateVaultAndDeposit_Guards() public {
        vm.expectRevert(abi.encodeWithSelector(QAgentMerkleVault.VaultExists.selector, agentId));
        vm.prank(ceo);
        vault.createVault(agentId, keccak256("other"));
        vm.expectRevert(QAgentMerkleVault.ZeroRoot.selector);
        vm.prank(ceo);
        vault.createVault(agentId + 1, bytes32(0));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        vault.createVault(agentId + 1, keccak256("root"));
        vm.expectRevert(abi.encodeWithSelector(QAgentMerkleVault.UnknownVault.selector, agentId + 1));
        vault.deposit(agentId + 1, 1);
    }

    function testFuzz_ExecuteWithWots_AnySpendWithinCapKeepsBooksBalanced(uint256 spend) public {
        spend = bound(spend, 0, leaf5.policy.maxSpendUsdc);
        assertTrue(_execute(leaf5, _intent(leaf5, spend, "")));
        assertEq(vault.agentUsdcBalance(agentId), DEPOSIT + PROFIT);
        assertEq(usdc.balanceOf(address(vault)), vault.agentUsdcBalance(agentId));
    }

    function test_ExecuteWithWots_RejectsSpendAboveBalance() public {
        // A second, under-funded vault for the same agent root (intent hashes bind the vault address).
        QAgentMerkleVault poor = new QAgentMerkleVault(usdc, ceo);
        vm.prank(ceo);
        poor.createVault(agentId, vm.parseJsonBytes32(json, ".root"));
        usdc.mint(address(this), SPEND - 1);
        usdc.approve(address(poor), SPEND - 1);
        poor.deposit(agentId, SPEND - 1);

        QAgentMerkleVault.ExecutionIntent memory intent = _intent(leaf5, SPEND, "");
        bytes memory sig = WotsTestSigner.sign(masterSeed, agentId, leaf5.index, poor.intentHash(intent));
        vm.expectRevert(abi.encodeWithSelector(QAgentMerkleVault.InsufficientAgentBalance.selector, SPEND, SPEND - 1));
        poor.executeWithWots(intent, leaf5.policy, sig, leaf5.proof);
    }
}

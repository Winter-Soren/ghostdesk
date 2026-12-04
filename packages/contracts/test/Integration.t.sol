// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {LPFeeLibrary} from "v4-core/libraries/LPFeeLibrary.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {ModifyLiquidityParams} from "v4-core/types/PoolOperation.sol";
import {ERC8004Registries} from "../src/ERC8004Registries.sol";
import {EntropyRebateHook} from "../src/EntropyRebateHook.sol";
import {QAgentMerkleVault} from "../src/QAgentMerkleVault.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {WotsTestSigner} from "./utils/WotsTestSigner.sol";

/// The four contracts together on a local v4 PoolManager: one worker's life from genesis to guillotine.
contract IntegrationTest is Test, Deployers {
    using StateLibrary for *;

    uint256 internal constant DEPOSIT = 1e17;
    uint256 internal constant SPEND = 1e16;

    ERC8004Registries internal registries;
    QAgentMerkleVault internal vault;
    EntropyRebateHook internal hook;
    PoolKey internal entryKey;
    PoolKey internal exitKey;

    address internal ceo = makeAddr("ceo");
    address internal relayer = makeAddr("gas relayer");
    uint256 internal qpuKey = uint256(keccak256("ghostdesk:integration-qpu"));
    bytes32 internal photonSeed = keccak256("ghostdesk:integration-photon-seed");
    uint32 internal agentId;
    WotsVerifier.LeafPolicy internal policy;
    bytes32[] internal leafSet;

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies(); // currency0 plays USDC
        vm.warp(1_900_000_000);

        registries = new ERC8004Registries();
        vault = new QAgentMerkleVault(IERC20(Currency.unwrap(currency0)), ceo);
        address hookAddress = address(uint160(Hooks.BEFORE_SWAP_FLAG) | (uint160(0x4444) << 144));
        deployCodeTo(
            "EntropyRebateHook.sol:EntropyRebateHook",
            abi.encode(manager, address(vault), currency0, vm.addr(qpuKey)),
            hookAddress
        );
        hook = EntropyRebateHook(hookAddress);

        (entryKey,) = initPool(currency0, currency1, hook, LPFeeLibrary.DYNAMIC_FEE_FLAG, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(entryKey, ModifyLiquidityParams(-6000, 6000, 1e18, 0), "");
        (exitKey,) = initPool(currency0, currency1, IHooks(address(0)), 500, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(exitKey, ModifyLiquidityParams(-6000, 6000, 100e18, 0), "");

        // Genesis: identity, then a vault whose 64 leaves may only spend through the hook.
        vm.startPrank(ceo);
        agentId = uint32(registries.register("ens://backrun-1.ghostdesk.eth"));
        policy = WotsVerifier.LeafPolicy({
            maxSpendUsdc: uint128(SPEND),
            allowedTarget: address(hook),
            expiry: uint64(block.timestamp + 1 days)
        });
        leafSet = WotsTestSigner.leaves(photonSeed, agentId, policy);
        bytes32[] memory scratch = new bytes32[](leafSet.length);
        for (uint256 i; i < scratch.length; ++i) {
            scratch[i] = leafSet[i];
        }
        vault.createVault(agentId, WotsTestSigner.root(scratch));
        vm.stopPrank();
        IERC20(Currency.unwrap(currency0)).approve(address(vault), DEPOSIT);
        vault.deposit(agentId, DEPOSIT);

        // A victim dumps token1 into the hooked pool: a backrun opportunity.
        swap(entryKey, false, -1e17, "");
    }

    function _attestation(uint256 entropyWad, uint256 timestamp) internal view returns (bytes memory) {
        EntropyRebateHook.EntropyAttestation memory a = EntropyRebateHook.EntropyAttestation({
            entropyWad: entropyWad,
            relativeEntWad: 0,
            toxicityScore: 80,
            mpsCommitmentHash: keccak256("mps-commitment"),
            timestamp: uint64(timestamp)
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(qpuKey, hook.attestationDigest(a));
        return abi.encode(EntropyRebateHook.BackrunRoute(entryKey, exitKey), a, abi.encodePacked(r, s, v));
    }

    function _intent(uint16 leafIndex, uint256 minProfit, bytes memory data)
        internal
        view
        returns (QAgentMerkleVault.ExecutionIntent memory)
    {
        return QAgentMerkleVault.ExecutionIntent({
            agentId: agentId,
            leafIndex: leafIndex,
            target: address(hook),
            spendAmount: SPEND,
            minProfit: minProfit,
            deadline: uint64(block.timestamp + 60),
            data: data
        });
    }

    /// Submitted by the relayer: it pays gas but authorizes nothing.
    function _submit(QAgentMerkleVault.ExecutionIntent memory intent) internal returns (bool) {
        bytes memory sig = WotsTestSigner.sign(photonSeed, agentId, intent.leafIndex, vault.intentHash(intent));
        vm.prank(relayer);
        return vault.executeWithWots(intent, policy, sig, WotsTestSigner.proof(leafSet, intent.leafIndex));
    }

    function _mevRebated(Vm.Log[] memory logs) internal pure returns (uint256 rebateBps, uint256 agentShare) {
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == EntropyRebateHook.MevRebated.selector) {
                (, rebateBps,, agentShare,) = abi.decode(logs[i].data, (uint256, uint256, uint256, uint256, uint256));
            }
        }
    }

    function test_Integration_GenesisBackrunCloneGuillotine() public {
        // The qpu's MPS pass is filed as an ERC-8004 validation and answered on-chain.
        bytes32 mps = keccak256("mps-commitment");
        vm.prank(ceo);
        registries.validationRequest(vm.addr(qpuKey), agentId, "ipfs://mps-pass", mps);
        vm.prank(vm.addr(qpuKey));
        registries.validationResponse(mps, 20, "", bytes32(0), "toxicity");

        // Herding market (S = 0): the backrun pays LPs 95%, the agent keeps the rest, all through the vault.
        (uint256 lpGrowthBefore,) = manager.getFeeGrowthGlobals(entryKey.toId());
        vm.recordLogs();
        assertTrue(_submit(_intent(0, 1, _attestation(0, block.timestamp))));
        (uint256 rebateBps, uint256 agentShare) = _mevRebated(vm.getRecordedLogs());
        assertEq(rebateBps, 9500);
        assertGt(agentShare, 0);
        assertEq(vault.agentUsdcBalance(agentId), DEPOSIT + agentShare);
        assertEq(currency0.balanceOf(address(vault)), DEPOSIT + agentShare);
        (uint256 lpGrowthAfter,) = manager.getFeeGrowthGlobals(entryKey.toId());
        assertGt(lpGrowthAfter, lpGrowthBefore); // the donation reached the hooked pool's LPs
        assertEq(currency0.balanceOf(address(hook)), 0);

        // A cloned container signs a new intent with the spent leaf: the vault freezes, nothing moves.
        assertFalse(_submit(_intent(0, 2, _attestation(0, block.timestamp)))); // differs from the spent intent
        (,, bool frozen) = vault.vaults(agentId);
        assertTrue(frozen);
        QAgentMerkleVault.ExecutionIntent memory next = _intent(1, 1, _attestation(0, block.timestamp));
        bytes memory sig = WotsTestSigner.sign(photonSeed, agentId, 1, vault.intentHash(next));
        bytes32[] memory proof1 = WotsTestSigner.proof(leafSet, 1);
        vm.expectRevert(abi.encodeWithSelector(QAgentMerkleVault.VaultFrozen.selector, agentId));
        vault.executeWithWots(next, policy, sig, proof1);

        // Guillotine: USDC back to the CEO, identity retired, the agent drops out of discovery.
        vm.startPrank(ceo);
        vault.guillotine(agentId);
        registries.retire(agentId);
        vm.stopPrank();
        assertEq(currency0.balanceOf(ceo), DEPOSIT + agentShare);
        assertEq(registries.getAllAgents().length, 0);
        (, uint8 response,,,) = _validation(mps);
        assertEq(response, 20); // the validation record outlives the agent
    }

    function _validation(bytes32 requestHash)
        internal
        view
        returns (uint256 agent, uint8 response, bytes32 responseHash, string memory tag, uint256 lastUpdate)
    {
        (, agent, response, responseHash, tag, lastUpdate) = registries.getValidationStatus(requestHash);
    }

    function test_Integration_StaleAttestationPaysBaseRebate() public {
        uint256 stale = block.timestamp - hook.ATTESTATION_MAX_AGE_SEC() - 1;
        vm.recordLogs();
        assertTrue(_submit(_intent(3, 1, _attestation(0, stale))));
        (uint256 rebateBps,) = _mevRebated(vm.getRecordedLogs());
        assertEq(rebateBps, 8000);
    }

    function test_Integration_UnmetMinProfitRevertsAndKeepsLeaf() public {
        // The agent demands more than the backrun can pay it: nothing executes, the leaf stays usable.
        QAgentMerkleVault.ExecutionIntent memory greedy = _intent(5, SPEND, _attestation(0, block.timestamp));
        bytes memory sig = WotsTestSigner.sign(photonSeed, agentId, 5, vault.intentHash(greedy));
        bytes32[] memory proof5 = WotsTestSigner.proof(leafSet, 5);
        vm.expectPartialRevert(QAgentMerkleVault.InsufficientReturn.selector);
        vault.executeWithWots(greedy, policy, sig, proof5);
        (, uint64 burned,) = vault.vaults(agentId);
        assertEq(burned, 0);
        assertEq(vault.agentUsdcBalance(agentId), DEPOSIT);
        assertTrue(_submit(_intent(5, 1, _attestation(0, block.timestamp))));
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {LPFeeLibrary} from "v4-core/libraries/LPFeeLibrary.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/types/PoolOperation.sol";
import {ERC8004Registries} from "../src/ERC8004Registries.sol";
import {EntropyRebateHook, HOOK_FLAGS} from "../src/EntropyRebateHook.sol";

contract EntropyRebateHookTest is Test, Deployers {
    using StateLibrary for *;

    struct Rebate {
        uint256 profit;
        uint256 rebateBps;
        uint256 lpRebate;
        uint256 agentShare;
        uint256 entropyWad;
    }

    uint32 internal constant AGENT = 7;
    uint256 internal constant SPEND = 1e16;
    uint256 internal constant ATTESTED_AT = 1_900_000_000;
    // beforeSwap returns the LP fee: the swap fee minus the IL reserve's 5% of the surge above 500 pips.
    uint24 internal constant CRASH_LP_FEE = 10_000 - 475;
    uint24 internal constant STALE_LP_FEE = 3000 - 125;
    uint24 internal constant PRIME_CRASH_LP_FEE = 5000 - 225;

    EntropyRebateHook internal hook;
    ERC8004Registries internal registries;
    PoolKey internal entryKey;
    PoolKey internal exitKey;
    uint256 internal qpuKey;
    string internal attestationJson;

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies();

        // The vector's public test key, derived exactly as Deploy.s.sol derives the real one from the CEO key.
        attestationJson =
            vm.readFile(string.concat(vm.projectRoot(), "/../quantum-core/qpu-attestation-test-vector.json"));
        bytes32 ceoKey = keccak256(bytes(vm.parseJsonString(attestationJson, ".testKeyPreimage")));
        qpuKey = uint256(keccak256(abi.encodePacked(ceoKey, "GHOSTDESK_QPU_SIGNER")));

        address hookAddress = address(HOOK_FLAGS | (uint160(0x4444) << 144));
        registries = new ERC8004Registries();
        // This test contract plays QAgentMerkleVault; currency0 plays USDC.
        deployCodeTo(
            "EntropyRebateHook.sol:EntropyRebateHook",
            abi.encode(manager, address(this), currency0, vm.addr(qpuKey), registries),
            hookAddress
        );
        hook = EntropyRebateHook(hookAddress);

        (entryKey,) = initPool(currency0, currency1, hook, LPFeeLibrary.DYNAMIC_FEE_FLAG, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(entryKey, ModifyLiquidityParams(-6000, 6000, 1e18, 0), "");
        (exitKey,) = initPool(currency0, currency1, IHooks(address(0)), 500, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(exitKey, ModifyLiquidityParams(-6000, 6000, 100e18, 0), "");

        // A victim dumps token1 into the hooked pool: token1 is now cheap there, fair in the exit pool.
        swap(entryKey, false, -1e17, "");
        IERC20(Currency.unwrap(currency0)).approve(address(hook), type(uint256).max);
        vm.warp(ATTESTED_AT);
    }

    function _attest(uint256 entropyWad, uint256 timestamp, uint256 key)
        internal
        view
        returns (EntropyRebateHook.EntropyAttestation memory a, bytes memory signature)
    {
        a = EntropyRebateHook.EntropyAttestation({
            entropyWad: entropyWad,
            relativeEntWad: 0,
            toxicityScore: 50,
            mpsCommitmentHash: keccak256("mps"),
            timestamp: uint64(timestamp)
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, hook.attestationDigest(a));
        signature = abi.encodePacked(r, s, v);
    }

    function _route() internal view returns (EntropyRebateHook.BackrunRoute memory) {
        return EntropyRebateHook.BackrunRoute(entryKey, exitKey);
    }

    /// Runs one backrun as the vault and returns its MevRebated payload, checking the books on the way.
    function _backrun(EntropyRebateHook.EntropyAttestation memory a, bytes memory signature)
        internal
        returns (Rebate memory r)
    {
        uint256 before = currency0.balanceOfSelf();
        vm.recordLogs();
        hook.executeEntropyBackrun(AGENT, SPEND, abi.encode(_route(), a, signature));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == EntropyRebateHook.MevRebated.selector) {
                assertEq(uint256(logs[i].topics[1]), AGENT);
                (r.profit, r.rebateBps, r.lpRebate, r.agentShare, r.entropyWad) =
                    abi.decode(logs[i].data, (uint256, uint256, uint256, uint256, uint256));
            }
        }
        assertGt(r.profit, 0);
        assertEq(r.lpRebate, r.profit * r.rebateBps / 10_000);
        assertEq(r.agentShare, r.profit - r.lpRebate);
        assertEq(currency0.balanceOfSelf(), before + r.agentShare); // stake back plus the agent's share
        assertEq(currency0.balanceOf(address(hook)), 0);
    }

    function test_HookFees_MatchRustVector() public view {
        string memory json = vm.readFile(string.concat(vm.projectRoot(), "/../shared/entropy-test-vector.json"));
        assertEq(hook.LN_4_WAD(), vm.parseJsonUint(json, ".constants.ln4Wad"));
        assertEq(hook.WAD(), vm.parseJsonUint(json, ".constants.wad"));
        assertEq(hook.BASE_REBATE_BPS(), vm.parseJsonUint(json, ".constants.baseRebateBps"));
        assertEq(hook.REBATE_SPAN_BPS(), vm.parseJsonUint(json, ".constants.rebateSpanBps"));
        assertEq(hook.BASE_FEE_PIPS(), vm.parseJsonUint(json, ".constants.baseFeePips"));
        assertEq(hook.FEE_SPAN_PIPS(), vm.parseJsonUint(json, ".constants.feeSpanPips"));
        assertEq(hook.PRIME_FEE_DIVISOR(), vm.parseJsonUint(json, ".constants.primeFeeDivisor"));
        assertEq(hook.REBALANCING_FEE_PIPS(), vm.parseJsonUint(json, ".constants.rebalancingFeePips"));
        assertEq(hook.STALE_FALLBACK_FEE_PIPS(), vm.parseJsonUint(json, ".constants.staleFallbackFeePips"));
        assertEq(hook.IL_RESERVE_BPS(), vm.parseJsonUint(json, ".constants.ilReserveBps"));
        assertEq(hook.BPS_DENOMINATOR(), vm.parseJsonUint(json, ".constants.bpsDenominator"));
        assertEq(hook.IL_TOPUP_BELOW_ENTROPY_WAD(), vm.parseJsonUint(json, ".constants.ilTopupBelowEntropyWad"));
        _checkRows(json, ".boundaries");
        _checkRows(json, ".regimes");
    }

    function test_SwapFee_MatchesRustVector() public view {
        string memory json = vm.readFile(string.concat(vm.projectRoot(), "/../shared/entropy-test-vector.json"));
        uint256 i;
        for (; vm.keyExistsJson(json, string.concat(".swapFees[", vm.toString(i), "]")); ++i) {
            string memory row = string.concat(".swapFees[", vm.toString(i), "]");
            // A stale row's attestedEntropyWad is JSON null, which forge parses to one empty word.
            bool fresh = vm.parseJson(json, string.concat(row, ".attestedEntropyWad")).length != 32;
            uint256 entropyWad = fresh ? vm.parseJsonUint(json, string.concat(row, ".attestedEntropyWad")) : 0;
            (uint256 fee, uint256 reserve) = hook.swapFeePips(
                fresh,
                entropyWad,
                vm.parseJsonBool(json, string.concat(row, ".rebalancing")),
                vm.parseJsonBool(json, string.concat(row, ".prime"))
            );
            assertEq(fee, vm.parseJsonUint(json, string.concat(row, ".feePips")), row);
            assertEq(reserve, vm.parseJsonUint(json, string.concat(row, ".ilReservePips")), row);
        }
        assertEq(i, 16); // 4 attestation states x 2 directions x prime or not
    }

    function _checkRows(string memory json, string memory at) internal view {
        uint256 i;
        for (; vm.keyExistsJson(json, string.concat(at, "[", vm.toString(i), "]")); ++i) {
            string memory row = string.concat(at, "[", vm.toString(i), "]");
            uint256 entropyWad = vm.parseJsonUint(json, string.concat(row, ".entropyWad"));
            assertEq(hook.collapseRatioWad(entropyWad), vm.parseJsonUint(json, string.concat(row, ".collapseRatioWad")));
            assertEq(hook.computeRebateBps(entropyWad), vm.parseJsonUint(json, string.concat(row, ".rebateBps")));
            assertEq(hook.dynamicFeePips(entropyWad), vm.parseJsonUint(json, string.concat(row, ".dynamicFeePips")));
            assertEq(hook.primeFeePips(entropyWad), vm.parseJsonUint(json, string.concat(row, ".primeFeePips")));
        }
        assertGt(i, 2); // the vector has 6 boundary rows and 3 regimes; an empty read must not pass
    }

    function testFuzz_HookFees_MonotoneAndBounded(uint256 lower, uint256 higher) public view {
        lower = bound(lower, 0, type(uint128).max);
        higher = bound(higher, lower, type(uint128).max);
        // Less entropy (more herding) never lowers the rebate or the fee; both stay inside their ranges.
        assertGe(hook.computeRebateBps(lower), hook.computeRebateBps(higher));
        assertGe(hook.dynamicFeePips(lower), hook.dynamicFeePips(higher));
        assertGe(hook.computeRebateBps(higher), 8000);
        assertLe(hook.computeRebateBps(lower), 9500);
        assertGe(hook.dynamicFeePips(higher), 500);
        assertLe(hook.dynamicFeePips(lower), 10_000);
    }

    function test_Attestation_MatchesQpuSignerVector() public {
        string memory j = attestationJson;
        assertEq(vm.addr(qpuKey), vm.parseJsonAddress(j, ".qpuSigner"));
        assertEq(hook.ATTESTATION_TYPEHASH(), vm.parseJsonBytes32(j, ".typeHash"));
        assertEq(hook.ATTESTATION_MAX_AGE_SEC(), vm.parseJsonUint(j, ".maxAgeSec")); // REBATE in constants.ts

        // Run the deployed hook's code at the vector's domain (chain + verifying contract).
        EntropyRebateHook atVector = EntropyRebateHook(vm.parseJsonAddress(j, ".domain.verifyingContract"));
        vm.etch(address(atVector), address(hook).code);
        vm.chainId(vm.parseJsonUint(j, ".domain.chainId"));
        EntropyRebateHook.EntropyAttestation memory a = EntropyRebateHook.EntropyAttestation({
            entropyWad: vm.parseJsonUint(j, ".message.entropyWad"),
            relativeEntWad: vm.parseJsonUint(j, ".message.relativeEntWad"),
            toxicityScore: uint8(vm.parseJsonUint(j, ".message.toxicityScore")),
            mpsCommitmentHash: vm.parseJsonBytes32(j, ".message.mpsCommitmentHash"),
            timestamp: uint64(vm.parseJsonUint(j, ".message.timestamp"))
        });
        assertEq(atVector.attestationDigest(a), vm.parseJsonBytes32(j, ".digest"));
        vm.warp(a.timestamp + hook.ATTESTATION_MAX_AGE_SEC());
        assertTrue(atVector.isFreshAttestation(a, vm.parseJsonBytes(j, ".signature")));
        // The same signature is worthless on any other hook deployment.
        assertFalse(hook.isFreshAttestation(a, vm.parseJsonBytes(j, ".signature")));
    }

    function test_RebateHook_ScalesFrom80To95Percent() public {
        uint256 ln4 = hook.LN_4_WAD();
        uint256[3] memory entropies = [ln4, ln4 / 2, 0];
        uint256[3] memory expectedBps = [uint256(8000), 8750, 9500];
        uint256 snapshot = vm.snapshotState();
        for (uint256 i; i < 3; ++i) {
            (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) =
                _attest(entropies[i], block.timestamp, qpuKey);
            Rebate memory r = _backrun(a, sig);
            assertEq(r.rebateBps, expectedBps[i]);
            assertEq(r.entropyWad, entropies[i]);
            // The hook's own legs paid the prime fee for this entropy (beforeSwap is skipped on self-swaps).
            (,,, uint24 lpFee) = manager.getSlot0(entryKey.toId());
            assertEq(lpFee, hook.primeFeePips(entropies[i]));
            vm.revertToState(snapshot);
        }
    }

    function test_Attestation_StaleForgedOrFutureGetsBaseRebate() public {
        uint256 snapshot = vm.snapshotState();
        uint256 maxAge = hook.ATTESTATION_MAX_AGE_SEC();
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) =
            _attest(0, block.timestamp - maxAge - 1, qpuKey);
        assertEq(_backrun(a, sig).rebateBps, 8000);
        vm.revertToState(snapshot);

        (a, sig) = _attest(0, block.timestamp, uint256(keccak256("not the qpu")));
        assertEq(_backrun(a, sig).rebateBps, 8000);
        vm.revertToState(snapshot);

        (a, sig) = _attest(0, block.timestamp + 1, qpuKey);
        assertEq(_backrun(a, sig).rebateBps, 8000);
        vm.revertToState(snapshot);

        // Exactly max age is still fresh.
        (a, sig) = _attest(0, block.timestamp - maxAge, qpuKey);
        assertEq(_backrun(a, sig).rebateBps, 9500);
    }

    function test_Backrun_CannotDodgeThePostedCrashRebate() public {
        (EntropyRebateHook.EntropyAttestation memory crash, bytes memory crashSig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(crash, crashSig);
        uint256 snapshot = vm.snapshotState();

        // A broken signature, a forged signer, or an older calm attestation the qpu really signed.
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        assertEq(_backrun(a, "").rebateBps, 9500);
        vm.revertToState(snapshot);
        (a, sig) = _attest(hook.LN_4_WAD(), block.timestamp, uint256(keccak256("not the qpu")));
        assertEq(_backrun(a, sig).rebateBps, 9500);
        vm.revertToState(snapshot);
        (a, sig) = _attest(hook.LN_4_WAD(), block.timestamp - 1, qpuKey);
        Rebate memory r = _backrun(a, sig);
        assertEq(r.rebateBps, 9500);
        assertEq(r.entropyWad, 0);
        vm.revertToState(snapshot);

        // A newer attestation in the backrun's data is posted and priced from.
        vm.warp(block.timestamp + 1);
        (a, sig) = _attest(hook.LN_4_WAD(), block.timestamp, qpuKey);
        assertEq(_backrun(a, sig).rebateBps, 8000);
        assertEq(hook.latestAttestedAt(), block.timestamp);
    }

    function test_BeforeSwap_PricesFromLatestFreshAttestation() public {
        // No attestation yet: setUp's victim swap pushed the price above its anchor, so buying more token0
        // (oneForZero) imbalances and pays the stale fallback.
        assertEq(_beforeSwapFee(false), STALE_LP_FEE | LPFeeLibrary.OVERRIDE_FEE_FLAG);

        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        vm.expectEmit(address(hook));
        emit EntropyRebateHook.EntropyAttested(0, a.mpsCommitmentHash, a.timestamp);
        hook.postAttestation(a, sig);
        assertEq(_beforeSwapFee(), CRASH_LP_FEE | LPFeeLibrary.OVERRIDE_FEE_FLAG);

        // Replays and older attestations cannot roll the price back.
        vm.expectRevert(EntropyRebateHook.InvalidAttestation.selector);
        hook.postAttestation(a, sig);
        (a, sig) = _attest(hook.LN_4_WAD(), block.timestamp - 1, qpuKey);
        vm.expectRevert(EntropyRebateHook.InvalidAttestation.selector);
        hook.postAttestation(a, sig);

        vm.warp(block.timestamp + hook.ATTESTATION_MAX_AGE_SEC());
        assertEq(_beforeSwapFee(), CRASH_LP_FEE | LPFeeLibrary.OVERRIDE_FEE_FLAG); // exactly max age is still fresh
        vm.warp(block.timestamp + 1);
        assertEq(_beforeSwapFee(), STALE_LP_FEE | LPFeeLibrary.OVERRIDE_FEE_FLAG);

        vm.expectRevert(EntropyRebateHook.NotPoolManager.selector);
        hook.beforeSwap(address(this), entryKey, SwapParams(true, -1, MIN_PRICE_LIMIT), "");
    }

    function _beforeSwapFee() internal returns (uint24) {
        return _beforeSwapFee(true);
    }

    function _beforeSwapFee(bool zeroForOne) internal returns (uint24 fee) {
        vm.prank(address(manager));
        (,, fee) = hook.beforeSwap(
            address(this), entryKey, SwapParams(zeroForOne, -1, zeroForOne ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT), ""
        );
    }

    function test_BeforeSwap_RebalancingSwapsPayTheFlatFee() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        uint24 flag = LPFeeLibrary.OVERRIDE_FEE_FLAG;
        // First swap after the attestation anchors the pool at its current price; at the anchor both ways imbalance.
        assertEq(_beforeSwapFee(true), CRASH_LP_FEE | flag);
        assertEq(_beforeSwapFee(false), CRASH_LP_FEE | flag);
        (uint160 anchorPrice, uint64 anchoredAt) = hook.anchors(entryKey.toId());
        (uint160 price,,,) = manager.getSlot0(entryKey.toId());
        assertEq(anchorPrice, price);
        assertEq(anchoredAt, a.timestamp);

        // A dump of token0 pushes the price below the anchor: more selling imbalances, buying back rebalances.
        swap(entryKey, true, -1e16, "");
        assertEq(_beforeSwapFee(true), CRASH_LP_FEE | flag);
        assertEq(_beforeSwapFee(false), 200 | flag);

        // Stale: rebalancing still pays 200, imbalancing the 3,000 fallback.
        vm.warp(block.timestamp + hook.ATTESTATION_MAX_AGE_SEC() + 1);
        assertEq(_beforeSwapFee(false), 200 | flag);
        assertEq(_beforeSwapFee(true), STALE_LP_FEE | flag);

        // A new attestation re-anchors at the next swap, at the current price.
        (a, sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        assertEq(_beforeSwapFee(false), CRASH_LP_FEE | flag);
    }

    function _feeWith(bytes memory hookData) internal returns (uint24 fee) {
        vm.prank(address(manager));
        (,, fee) = hook.beforeSwap(address(this), entryKey, SwapParams(true, -1, MIN_PRICE_LIMIT), hookData);
        fee &= ~LPFeeLibrary.OVERRIDE_FEE_FLAG;
    }

    /// Registers an agent (this contract owns it) and files `mps` for `validator`; answered if `answer`.
    function _validated(bytes32 mps, address validator, bool answer) internal returns (uint32 agentId) {
        agentId = uint32(registries.register("ens://prime.ghostdesk.eth"));
        registries.validationRequest(validator, agentId, "ipfs://mps", mps);
        if (answer) {
            vm.prank(validator);
            registries.validationResponse(mps, 20, "", bytes32(0), "toxicity");
        }
    }

    function test_HookData_ValidatedCommitmentPaysHalf() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        bytes32 mps = keccak256("mps-pass");
        uint32 agentId = _validated(mps, vm.addr(qpuKey), true);

        assertEq(_feeWith(""), CRASH_LP_FEE);
        assertEq(_feeWith(abi.encode(agentId, mps)), PRIME_CRASH_LP_FEE);
        assertTrue(hook.isPrimeHookData(abi.encode(agentId, mps)));

        // Once the qpu's answer is older than the max age, the discount is gone (here the attestation is stale too).
        vm.warp(block.timestamp + hook.ATTESTATION_MAX_AGE_SEC() + 1);
        assertEq(_feeWith(abi.encode(agentId, mps)), STALE_LP_FEE);
    }

    function test_HookData_ForgedOrMalformedPaysFullAndNeverReverts() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        bytes32 mps = keccak256("mps-pass");
        uint32 agentId = _validated(mps, vm.addr(qpuKey), true);
        bytes32 otherValidator = keccak256("self-validated");
        uint32 selfAgent = _validated(otherValidator, address(this), true);
        bytes32 unanswered = keccak256("unanswered");
        _validated(unanswered, vm.addr(qpuKey), false);

        bytes[7] memory forged = [
            abi.encode(agentId, keccak256("never filed")), // unknown hash: the registry reverts, we catch
            abi.encode(agentId + 1, mps), // someone else's commitment
            abi.encode(selfAgent, otherValidator), // answered, but not by the qpuSigner
            abi.encode(agentId + 2, unanswered), // filed but never answered
            abi.encode(uint256(type(uint32).max) + 1 + agentId, mps), // dirty high bits
            abi.encodePacked(agentId, mps), // packed: wrong length
            bytes.concat(abi.encode(agentId, mps), hex"00") // trailing byte
        ];
        for (uint256 i; i < forged.length; ++i) {
            assertFalse(hook.isPrimeHookData(forged[i]));
            assertEq(_feeWith(forged[i]), CRASH_LP_FEE);
        }
    }

    function test_BackrunPlan_MatchesRustVector() public view {
        string memory json = vm.readFile(string.concat(vm.projectRoot(), "/../shared/backrun-test-vector.json"));
        uint256 i;
        for (; vm.keyExistsJson(json, string.concat(".cases[", vm.toString(i), "]")); ++i) {
            _checkBackrunCase(json, string.concat(".cases[", vm.toString(i), "]"));
        }
        assertEq(i, 6);
    }

    function _checkBackrunCase(string memory json, string memory c) internal view {
        EntropyRebateHook.BackrunPlan memory p = hook.backrunPlan(
            _u(json, c, ".liquidity"),
            _u(json, c, ".sqrtPriceWad"),
            _u(json, c, ".sqrtPriceExtWad"),
            _u(json, c, ".gasCost"),
            _u(json, c, ".entropyWad")
        );
        assertEq(p.zeroForOne, vm.parseJsonBool(json, string.concat(c, ".zeroForOne")), c);
        assertEq(p.amount0, _u(json, c, ".amount0"), c);
        assertEq(p.amount1, _u(json, c, ".amount1"), c);
        assertEq(p.grossProfit, _u(json, c, ".grossProfit"), c);
        assertEq(p.netProfit, _u(json, c, ".netProfit"), c);
        assertEq(p.lpRebate, _u(json, c, ".lpRebate"), c);
        assertEq(p.agentProfit, _u(json, c, ".agentProfit"), c);
    }

    function _u(string memory json, string memory row, string memory key) internal pure returns (uint256) {
        return vm.parseJsonUint(json, string.concat(row, key));
    }

    function test_AfterSwap_SizesTheBackrunBackToTheAnchor() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        (uint160 anchor,,,) = manager.getSlot0(entryKey.toId());

        vm.recordLogs();
        swap(entryKey, true, -1e16, ""); // a dump of token0 pushes the price below the anchor
        (uint160 price,,,) = manager.getSlot0(entryKey.toId());
        EntropyRebateHook.BackrunPlan memory want = hook.backrunPlan(
            manager.getLiquidity(entryKey.toId()), uint256(price) * 1e18 >> 96, uint256(anchor) * 1e18 >> 96, 0, 0
        );
        assertFalse(want.zeroForOne); // buy token0 back
        assertGt(want.grossProfit, 0);
        assertEq(
            _backrunSized(vm.getRecordedLogs()),
            abi.encode(want.zeroForOne, want.amount0, want.amount1, want.grossProfit)
        );
    }

    /// The data of the one BackrunSized event for the entry pool in `logs`.
    function _backrunSized(Vm.Log[] memory logs) internal view returns (bytes memory data) {
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == EntropyRebateHook.BackrunSized.selector) {
                assertEq(logs[i].topics[1], PoolId.unwrap(entryKey.toId()));
                assertEq(data.length, 0);
                data = logs[i].data;
            }
        }
    }

    function _claims(Currency c) internal view returns (uint256) {
        return manager.balanceOf(address(hook), uint256(uint160(Currency.unwrap(c))));
    }

    /// Sums IlReserveChanged over `logs`: [accrued0, accrued1, paid0, paid1].
    function _reserveFlows(Vm.Log[] memory logs) internal pure returns (uint256[4] memory f) {
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] != EntropyRebateHook.IlReserveChanged.selector) continue;
            (uint256 a0, uint256 a1, uint256 p0, uint256 p1) =
                abi.decode(logs[i].data, (uint256, uint256, uint256, uint256));
            f[0] += a0;
            f[1] += a1;
            f[2] += p0;
            f[3] += p1;
        }
    }

    function test_IlReserve_AccruesSurgeAndTopsUpWithdrawingLps() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        // setUp's victim swap ran with no attestation, so the 3,000-pip fallback already put token0 in the reserve.
        uint256 start0 = hook.ilReserve(entryKey.toId())[0];
        assertGt(start0, 0);
        swap(entryKey, true, -1e15, ""); // imbalancing at S = 0: 475 pips of the token1 output
        uint256[2] memory r = hook.ilReserve(entryKey.toId());
        assertGt(r[1], 0);
        assertEq(r[0], start0);
        assertEq(_claims(currency1), r[1]);

        // A calm market pays no top-up: same removal, compared against the crash one.
        uint256 snapshot = vm.snapshotState();
        (a, sig) = _attest(hook.LN_4_WAD(), block.timestamp + 1, qpuKey);
        vm.warp(block.timestamp + 1);
        hook.postAttestation(a, sig);
        uint256 calmBefore = currency1.balanceOfSelf();
        modifyLiquidityRouter.modifyLiquidity(entryKey, ModifyLiquidityParams(-6000, 6000, -5e17, 0), "");
        uint256 calmOut = currency1.balanceOfSelf() - calmBefore;
        assertEq(hook.ilReserve(entryKey.toId())[1], r[1]);
        vm.revertToState(snapshot);

        // Crash: removing half the liquidity takes half the reserve (pro-rata over in-range + removed).
        uint256 crashBefore = currency1.balanceOfSelf();
        modifyLiquidityRouter.modifyLiquidity(entryKey, ModifyLiquidityParams(-6000, 6000, -5e17, 0), "");
        uint256 paid = r[1] * 5e17 / 1e18;
        assertEq(currency1.balanceOfSelf() - crashBefore, calmOut + paid);
        assertEq(hook.ilReserve(entryKey.toId())[1], r[1] - paid);
        assertEq(_claims(currency1), r[1] - paid);
    }

    function test_IlReserve_FlashLiquidityClaimsNothing() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        swap(entryKey, true, -1e15, "");
        uint256[2] memory r = hook.ilReserve(entryKey.toId());
        assertGt(r[0] + r[1], 0);

        // A new position added and removed in the crash epoch: 1000x the pool, and not one wei of the reserve.
        modifyLiquidityRouter.modifyLiquidity(
            entryKey, ModifyLiquidityParams(-6000, 6000, 1000e18, bytes32(uint256(1))), ""
        );
        modifyLiquidityRouter.modifyLiquidity(
            entryKey, ModifyLiquidityParams(-6000, 6000, -1000e18, bytes32(uint256(1))), ""
        );
        assertEq(abi.encode(hook.ilReserve(entryKey.toId())), abi.encode(r));

        // Topping up an old position in this epoch re-stamps it, so the old LP cannot flash-inflate its share either.
        modifyLiquidityRouter.modifyLiquidity(entryKey, ModifyLiquidityParams(-6000, 6000, 1000e18, 0), "");
        modifyLiquidityRouter.modifyLiquidity(entryKey, ModifyLiquidityParams(-6000, 6000, -1000e18, 0), "");
        assertEq(abi.encode(hook.ilReserve(entryKey.toId())), abi.encode(r));

        // Once the next attestation lands, that position has sat through an epoch and is paid again.
        vm.warp(block.timestamp + 1);
        (a, sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        modifyLiquidityRouter.modifyLiquidity(entryKey, ModifyLiquidityParams(-6000, 6000, -5e17, 0), "");
        assertLt(hook.ilReserve(entryKey.toId())[1], r[1]);
    }

    function test_IlReserve_NothingAccruesOnCalmOrRebalancingSwaps() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) =
            _attest(hook.LN_4_WAD(), block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        uint256[2] memory start = hook.ilReserve(entryKey.toId());
        swap(entryKey, true, -1e15, ""); // calm: 500 pips, no surge
        swap(entryKey, false, -1e14, ""); // rebalancing: 200 pips
        uint256[2] memory r = hook.ilReserve(entryKey.toId());
        assertEq(abi.encode(r), abi.encode(start));
    }

    function test_IlReserve_StaticFeePoolPaysNoReserve() public {
        (PoolKey memory staticKey,) = initPool(currency0, currency1, hook, 3000, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(staticKey, ModifyLiquidityParams(-6000, 6000, 1e18, 0), "");
        uint256 claims0 = _claims(currency0);
        uint256 claims1 = _claims(currency1);
        swap(staticKey, true, -1e15, ""); // stale and imbalancing: a dynamic pool would reserve 125 pips
        swap(staticKey, false, -1e15, "");
        assertEq(abi.encode(hook.ilReserve(staticKey.toId())), abi.encode([uint256(0), 0]));
        assertEq(_claims(currency0), claims0);
        assertEq(_claims(currency1), claims1);
    }

    /// Invariant: everything the reserve took equals what it paid out plus what it still holds, per currency.
    function testFuzz_IlReserve_InEqualsOutPlusBalance(uint256 seed, uint256 removeFraction) public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        hook.postAttestation(a, sig);
        uint256[2] memory start = hook.ilReserve(entryKey.toId()); // setUp's victim swap
        vm.recordLogs();
        for (uint256 i; i < 6; ++i) {
            uint256 size = bound(uint256(keccak256(abi.encode(seed, i))), 1e12, 1e16);
            swap(entryKey, (seed >> i) & 1 == 1, -int256(size), "");
        }
        int256 removed = int256(bound(removeFraction, 1, 9e17));
        modifyLiquidityRouter.modifyLiquidity(entryKey, ModifyLiquidityParams(-6000, 6000, -removed, 0), "");
        swap(entryKey, seed & 1 == 0, -1e14, "");

        uint256[4] memory f = _reserveFlows(vm.getRecordedLogs());
        uint256[2] memory r = hook.ilReserve(entryKey.toId());
        assertEq(start[0] + f[0], f[2] + r[0]);
        assertEq(start[1] + f[1], f[3] + r[1]);
        assertEq(_claims(currency0), r[0]);
        assertEq(_claims(currency1), r[1]);
    }

    function testFuzz_SwapFee_ReserveNeverExceedsTheSurge(uint256 entropyWad, bool fresh, bool rebalancing, bool prime)
        public
        view
    {
        (uint256 fee, uint256 reserve) = hook.swapFeePips(fresh, entropyWad, rebalancing, prime);
        assertLe(fee, 10_000);
        assertLe(reserve * 20, fee > 500 ? fee - 500 : 0); // 5% of the surge, truncated
        if (rebalancing) assertEq(fee, prime ? 100 : 200);
    }

    function test_BeforeSwap_OutsideSwapPaysTheAttestedFee() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);
        uint256 snapshot = vm.snapshotState();
        BalanceDelta calm = swap(entryKey, true, -1e15, "");
        vm.revertToState(snapshot);
        hook.postAttestation(a, sig);
        BalanceDelta herding = swap(entryKey, true, -1e15, "");
        // Same input, 1% LP fee instead of 0.05%: the swapper receives less.
        assertLt(herding.amount1(), calm.amount1());
    }

    function test_ExecuteEntropyBackrun_RejectsOutsidersBadRoutesAndLosses() public {
        (EntropyRebateHook.EntropyAttestation memory a, bytes memory sig) = _attest(0, block.timestamp, qpuKey);

        vm.prank(makeAddr("not the vault"));
        vm.expectRevert(EntropyRebateHook.NotVault.selector);
        hook.executeEntropyBackrun(AGENT, SPEND, abi.encode(_route(), a, sig));

        vm.expectRevert(EntropyRebateHook.InvalidRoute.selector);
        hook.executeEntropyBackrun(AGENT, SPEND, abi.encode(EntropyRebateHook.BackrunRoute(entryKey, entryKey), a, sig));

        // Backwards: buy token1 where it is fair, sell where it was dumped. Loses, so nothing executes.
        vm.expectPartialRevert(EntropyRebateHook.NoBackrunProfit.selector);
        hook.executeEntropyBackrun(AGENT, SPEND, abi.encode(EntropyRebateHook.BackrunRoute(exitKey, entryKey), a, sig));
        assertEq(currency0.balanceOf(address(hook)), 0);
    }

    function test_DisabledCallbacks_Revert() public {
        vm.expectRevert(EntropyRebateHook.NotPoolManager.selector);
        hook.afterSwap(address(this), entryKey, SwapParams(true, -1, MIN_PRICE_LIMIT), BalanceDelta.wrap(0), "");
        vm.expectRevert(EntropyRebateHook.HookNotImplemented.selector);
        hook.beforeInitialize(address(this), entryKey, SQRT_PRICE_1_1);
        Hooks.Permissions memory p = hook.getHookPermissions();
        assertTrue(p.beforeSwap && p.afterSwap && p.afterSwapReturnDelta);
        assertTrue(p.afterRemoveLiquidity && p.afterRemoveLiquidityReturnDelta);
        assertTrue(p.beforeAddLiquidity);
        assertFalse(p.beforeInitialize || p.afterAddLiquidity || p.beforeDonate);
    }
}

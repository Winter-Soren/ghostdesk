// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/interfaces/callback/IUnlockCallback.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {LPFeeLibrary} from "v4-core/libraries/LPFeeLibrary.sol";
import {Position} from "v4-core/libraries/Position.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {BalanceDelta, BalanceDeltaLibrary, toBalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "v4-core/types/BeforeSwapDelta.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {PoolId, PoolIdLibrary} from "v4-core/types/PoolId.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/types/PoolOperation.sol";
import {ERC8004Registries} from "./ERC8004Registries.sol";
import {IEntropyBackrun} from "./interfaces/IEntropyBackrun.sol";

/// @dev The hook address's low 14 bits must equal exactly these permission flags; tests and Deploy.s.sol mine to it.
uint160 constant HOOK_FLAGS = Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
    | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.AFTER_REMOVE_LIQUIDITY_FLAG | Hooks.AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA_FLAG;

/// @title EntropyRebateHook
/// @notice Uniswap v4 hook that prices swaps and splits backrun profit by market entropy S(ρ):
/// - `beforeSwap` (v2, decision 009) charges swaps that push the pool away from its epoch anchor 500 pips at
///   S = ln 4 up to 10,000 pips at S = 0 (3,000 when no attestation is fresh), and swaps back toward it 200 pips;
///   a swap whose `hookData` names an agent and an MPS commitment the qpuSigner validated recently pays half;
/// - `afterSwap` sizes the backrun that would bring the pool back to its anchor (closed form, `backrun.rs`) and
///   emits `BackrunSized`; agents execute it through the vault, never inside the swapper's transaction;
/// - the IL insurance reserve takes 5% of each surge fee as ERC-6909 claims in `afterSwap` and tops up LPs who
///   remove liquidity while S(ρ) < ½ ln 4 in `afterRemoveLiquidity` (decision 009 §4), if the position was last
///   added to before the current attestation, so flash liquidity cannot claim it (decision 011);
/// - `executeEntropyBackrun` (vault-only, so WOTS+-authorized agents only) runs a two-pool backrun and donates
///   80% → 95% of its profit to the entry pool's LPs as S falls, paying the rest back to the agent.
/// Entropy comes from qpuSigner's EIP-712 `EntropyAttestation`; a stale or invalid one means S = ln 4 (base fee and
/// base rebate). Fee math mirrors `crates/quantum-core` `hook_fees` and `swap_fee`, pinned by `entropy-test-vector.json`.
/// @dev Implements IHooks directly (decision 005): only the callbacks in `getHookPermissions` run; the rest revert.
contract EntropyRebateHook is IHooks, IUnlockCallback, IEntropyBackrun, EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    /// @notice What the qpuSigner signs: entropy and MPS risk of the current market, at `timestamp` (unix s).
    struct EntropyAttestation {
        uint256 entropyWad;
        uint256 relativeEntWad;
        uint8 toxicityScore;
        bytes32 mpsCommitmentHash;
        uint64 timestamp;
    }

    /// @notice The backrun that moves a pool's price to the external one (Rust `backrun_plan`).
    struct BackrunPlan {
        bool zeroForOne;
        uint256 amount0;
        uint256 amount1;
        uint256 grossProfit;
        uint256 netProfit;
        uint256 lpRebate;
        uint256 agentProfit;
    }

    /// @notice A two-pool backrun: buy the other token with USDC in `entryPool`, sell it back in `exitPool`.
    struct BackrunRoute {
        PoolKey entryPool;
        PoolKey exitPool;
    }

    uint256 public constant WAD = 1e18;
    /// @notice ⌊ln 4 · 1e18⌋: the entropy of a maximally mixed 4×4 ρ; entropyWad is clamped here.
    uint256 public constant LN_4_WAD = 1_386_294_361_119_890_618;
    uint256 public constant BASE_REBATE_BPS = 8000;
    uint256 public constant REBATE_SPAN_BPS = 1500;
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant BASE_FEE_PIPS = 500;
    uint256 public constant FEE_SPAN_PIPS = 9500;
    uint256 public constant PRIME_FEE_DIVISOR = 2;
    uint256 public constant REBALANCING_FEE_PIPS = 200;
    uint256 public constant STALE_FALLBACK_FEE_PIPS = 3000;
    /// @notice Share of the surge fee (above BASE_FEE_PIPS) that the IL insurance reserve takes.
    uint256 public constant IL_RESERVE_BPS = 500;
    uint256 public constant ATTESTATION_MAX_AGE_SEC = 300;
    /// @notice LPs who remove liquidity while the fresh entropy is below this get an IL reserve top-up (½ ln 4).
    uint256 public constant IL_TOPUP_BELOW_ENTROPY_WAD = LN_4_WAD / 2;
    /// @notice v4 fees are in pips: millionths of the amount.
    uint256 public constant PIPS_DENOMINATOR = 1e6;
    /// @dev Transient slot carrying this swap's IL reserve pips from beforeSwap to afterSwap.
    bytes32 private constant IL_RESERVE_PIPS_SLOT = keccak256("ghostdesk.EntropyRebateHook.ilReservePips");

    bytes32 public constant ATTESTATION_TYPEHASH = keccak256(
        "EntropyAttestation(uint256 entropyWad,uint256 relativeEntWad,uint8 toxicityScore,bytes32 mpsCommitmentHash,uint64 timestamp)"
    );

    IPoolManager public immutable poolManager;
    /// @notice QAgentMerkleVault: the only caller of `executeEntropyBackrun`.
    address public immutable vault;
    Currency public immutable usdc;
    /// @notice ERC-8004 registries: the validation registry holds the qpuSigner's answers to MPS commitments.
    ERC8004Registries public immutable registries;
    /// @notice keccak256(CEO_EVM_PRIVATE_KEY ‖ "GHOSTDESK_QPU_SIGNER")'s address, set by Deploy.s.sol.
    address public immutable qpuSigner;

    /// @notice Last fresh attestation posted; `beforeSwap` prices from it until it is ATTESTATION_MAX_AGE_SEC old.
    uint256 public latestEntropyWad;
    uint64 public latestAttestedAt;

    /// @notice A pool's √price at the first swap after `attestedAt`: swaps toward it rebalance the pool.
    struct Anchor {
        uint160 sqrtPriceX96;
        uint64 attestedAt;
    }

    mapping(PoolId => Anchor) public anchors;
    /// @notice IL reserve per pool, [currency0, currency1], held by this hook as PoolManager ERC-6909 claims.
    mapping(PoolId => uint256[2]) internal _ilReserve;
    /// @notice `latestAttestedAt` when a position (v4 position key) was last added to; only older ones get top-ups.
    mapping(PoolId => mapping(bytes32 positionKey => uint64 attestedAt)) public positionAddedAt;

    event EntropyAttested(uint256 entropyWad, bytes32 mpsCommitmentHash, uint64 timestamp);
    /// @notice The clearing desk pays the agent's Hedera performance payout from this (AGENTS.md §2.2).
    event MevRebated(
        uint32 indexed agentId,
        PoolId indexed entryPoolId,
        uint256 profitUsdc,
        uint256 rebateBps,
        uint256 lpRebateUsdc,
        uint256 agentShareUsdc,
        uint256 entropyWad
    );

    /// @notice The IL reserve changed: `accrued` came in from a swap's surge fee, `paid` went out to a withdrawing LP.
    event IlReserveChanged(PoolId indexed poolId, uint256 accrued0, uint256 accrued1, uint256 paid0, uint256 paid1);
    /// @notice An outside swap left the pool off its anchor; agents may backrun this much through the vault.
    event BackrunSized(PoolId indexed poolId, bool zeroForOne, uint256 amount0, uint256 amount1, uint256 grossProfit);

    error NotPoolManager();
    error NotVault();
    error HookNotImplemented();
    error InvalidAttestation();
    error InvalidRoute();
    error NoBackrunProfit(uint256 spendUsdc, uint256 usdcOut);

    constructor(
        IPoolManager poolManager_,
        address vault_,
        Currency usdc_,
        address qpuSigner_,
        ERC8004Registries registries_
    ) EIP712("GhostDesk EntropyRebateHook", "1") {
        poolManager = poolManager_;
        vault = vault_;
        registries = registries_;
        usdc = usdc_;
        qpuSigner = qpuSigner_;
        Hooks.validateHookPermissions(this, getHookPermissions());
    }

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    /// @notice The deployed address must carry exactly this flag (Deploy.s.sol mines it).
    function getHookPermissions() public pure returns (Hooks.Permissions memory p) {
        p.beforeSwap = true;
        p.afterSwap = true;
        p.afterSwapReturnDelta = true;
        p.beforeAddLiquidity = true;
        p.afterRemoveLiquidity = true;
        p.afterRemoveLiquidityReturnDelta = true;
    }

    /// @notice A pool's IL reserve, [currency0, currency1] base units.
    function ilReserve(PoolId id) external view returns (uint256[2] memory) {
        return _ilReserve[id];
    }

    // ── Fee math: integer, truncating, in Rust `hook_fees` order ──

    /// @notice 1e18 at S = 0 (full collapse) down to 0 at S ≥ ln 4.
    function collapseRatioWad(uint256 entropyWad) public pure returns (uint256) {
        uint256 s = entropyWad < LN_4_WAD ? entropyWad : LN_4_WAD;
        return WAD - s * WAD / LN_4_WAD;
    }

    /// @notice Share of backrun profit donated to LPs: 8000 bps at S = ln 4, 9500 bps at S = 0.
    function computeRebateBps(uint256 entropyWad) public pure returns (uint256) {
        return BASE_REBATE_BPS + REBATE_SPAN_BPS * collapseRatioWad(entropyWad) / WAD;
    }

    /// @notice LP fee for ordinary swaps, in pips: 500 at S = ln 4, 10,000 at S = 0.
    function dynamicFeePips(uint256 entropyWad) public pure returns (uint256) {
        return BASE_FEE_PIPS + FEE_SPAN_PIPS * collapseRatioWad(entropyWad) / WAD;
    }

    /// @notice LP fee for verified agents' backruns: half the dynamic fee.
    function primeFeePips(uint256 entropyWad) public pure returns (uint256) {
        return dynamicFeePips(entropyWad) / PRIME_FEE_DIVISOR;
    }

    /// @notice `beforeSwap` v2 fee and the IL reserve's part of it, in pips (Rust `swap_fee`).
    /// @param fresh false when no attestation is fresh; `entropyWad` is then ignored.
    function swapFeePips(bool fresh, uint256 entropyWad, bool rebalancing, bool prime)
        public
        pure
        returns (uint256 feePips, uint256 ilReservePips)
    {
        uint256 full = rebalancing ? REBALANCING_FEE_PIPS : fresh ? dynamicFeePips(entropyWad) : STALE_FALLBACK_FEE_PIPS;
        feePips = prime ? full / PRIME_FEE_DIVISOR : full;
        uint256 surge = feePips > BASE_FEE_PIPS ? feePips - BASE_FEE_PIPS : 0;
        ilReservePips = surge * IL_RESERVE_BPS / BPS_DENOMINATOR;
    }

    /// @notice Closed-form backrun from v4 liquidity and wad √-prices, in `backrun-test-vector.json` order:
    /// Δy = L·d, Δx = L·d / (√p·√P), Π = L·d² / √p with d = |√p − √P|, all floor(mulDiv).
    function backrunPlan(
        uint256 liquidity,
        uint256 sqrtPriceWad,
        uint256 sqrtPriceExtWad,
        uint256 gasCost,
        uint256 entropyWad
    ) public pure returns (BackrunPlan memory p) {
        p.zeroForOne = sqrtPriceWad > sqrtPriceExtWad;
        uint256 d = p.zeroForOne ? sqrtPriceWad - sqrtPriceExtWad : sqrtPriceExtWad - sqrtPriceWad;
        p.amount1 = Math.mulDiv(liquidity, d, WAD);
        p.amount0 = Math.mulDiv(Math.mulDiv(liquidity, d, sqrtPriceExtWad), WAD, sqrtPriceWad);
        p.grossProfit = Math.mulDiv(p.amount1, d, sqrtPriceWad);
        _splitProfit(p, gasCost, entropyWad);
    }

    /// @dev Π* = gross − gas (floored at 0), then α(S) of it to LPs and the rest to the agent.
    function _splitProfit(BackrunPlan memory p, uint256 gasCost, uint256 entropyWad) private pure {
        p.netProfit = p.grossProfit > gasCost ? p.grossProfit - gasCost : 0;
        p.lpRebate = Math.mulDiv(p.netProfit, computeRebateBps(entropyWad), BPS_DENOMINATOR);
        p.agentProfit = p.netProfit - p.lpRebate;
    }

    // ── Attestations ──

    /// @notice The EIP-712 digest the qpuSigner signs for `a` on this chain and hook.
    function attestationDigest(EntropyAttestation memory a) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    ATTESTATION_TYPEHASH,
                    a.entropyWad,
                    a.relativeEntWad,
                    a.toxicityScore,
                    a.mpsCommitmentHash,
                    a.timestamp
                )
            )
        );
    }

    /// @notice True iff the qpuSigner signed `a` and it is at most ATTESTATION_MAX_AGE_SEC old (and not future-dated).
    function isFreshAttestation(EntropyAttestation memory a, bytes memory signature) public view returns (bool) {
        if (a.timestamp > block.timestamp || block.timestamp - a.timestamp > ATTESTATION_MAX_AGE_SEC) return false;
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(attestationDigest(a), signature);
        return err == ECDSA.RecoverError.NoError && signer == qpuSigner;
    }

    /// @notice Publishes a fresh attestation for `beforeSwap` pricing. Anyone may relay it; older ones are refused.
    function postAttestation(EntropyAttestation calldata a, bytes calldata signature) external {
        if (!_postIfNewer(a, signature)) revert InvalidAttestation();
    }

    /// @dev Stores `a` if it is fresh, signed by the qpuSigner and newer than the latest; returns whether it did.
    function _postIfNewer(EntropyAttestation memory a, bytes memory signature) private returns (bool) {
        if (a.timestamp <= latestAttestedAt || !isFreshAttestation(a, signature)) return false;
        latestEntropyWad = a.entropyWad;
        latestAttestedAt = a.timestamp;
        emit EntropyAttested(a.entropyWad, a.mpsCommitmentHash, a.timestamp);
        return true;
    }

    /// @notice The entropy every fee and rebate prices from: the latest posted attestation while fresh, else ln 4.
    function currentEntropyWad() public view returns (uint256) {
        return hasFreshAttestation() ? latestEntropyWad : LN_4_WAD;
    }

    /// @notice True while the latest posted attestation is at most ATTESTATION_MAX_AGE_SEC old.
    function hasFreshAttestation() public view returns (bool) {
        return latestAttestedAt != 0 && block.timestamp - latestAttestedAt <= ATTESTATION_MAX_AGE_SEC;
    }

    // ── hookData reasoning check (decision 009 §2) ──

    /// @notice True iff `hookData` is `abi.encode(uint32 agentId, bytes32 requestHash)` and the validation registry
    /// holds that request for that agent, answered by the qpuSigner at most ATTESTATION_MAX_AGE_SEC ago. The daemon
    /// salts `requestHash` over the MPS commitment so it cannot be squatted (decision 011 §4).
    /// Anything else (empty, malformed, unknown, forged, stale) is false and never reverts the swap.
    function isPrimeHookData(bytes calldata hookData) public view returns (bool) {
        if (hookData.length != 64) return false;
        // uint256 first: abi.decode into uint32 would revert on dirty high bits instead of returning false.
        (uint256 agentId, bytes32 requestHash) = abi.decode(hookData, (uint256, bytes32));
        if (agentId > type(uint32).max) return false;
        try registries.getValidationStatus(requestHash) returns (
            address validator, uint256 validatedAgent, uint8, bytes32, string memory, uint256 lastUpdate
        ) {
            return validator == qpuSigner && validatedAgent == agentId && lastUpdate != 0
                && block.timestamp - lastUpdate <= ATTESTATION_MAX_AGE_SEC;
        } catch {
            return false;
        }
    }

    // ── Backrun ──

    /// @inheritdoc IEntropyBackrun
    /// @dev `data` = abi.encode(BackrunRoute, EntropyAttestation, bytes signature). The attestation is posted if it is
    /// newer, then the backrun prices from the hook's own `currentEntropyWad`: an agent cannot pick an old, calm or
    /// broken attestation to pay LPs less. The stake is pulled as collateral; flash accounting nets the two legs, so
    /// only the agent's share is taken out of the PoolManager.
    function executeEntropyBackrun(uint32 agentId, uint256 spendAmountUsdc, bytes calldata data)
        external
        nonReentrant
    {
        if (msg.sender != vault) revert NotVault();
        (BackrunRoute memory route, EntropyAttestation memory a, bytes memory signature) =
            abi.decode(data, (BackrunRoute, EntropyAttestation, bytes));
        _postIfNewer(a, signature);
        uint256 entropyWad = currentEntropyWad();
        uint256 rebateBps = computeRebateBps(entropyWad);

        IERC20(Currency.unwrap(usdc)).safeTransferFrom(vault, address(this), spendAmountUsdc);
        (uint256 profit, uint256 lpRebate) = abi.decode(
            poolManager.unlock(abi.encode(route, spendAmountUsdc, rebateBps, primeFeePips(entropyWad))),
            (uint256, uint256)
        );
        uint256 agentShare = profit - lpRebate;
        IERC20(Currency.unwrap(usdc)).safeTransfer(vault, spendAmountUsdc + agentShare);
        emit MevRebated(agentId, route.entryPool.toId(), profit, rebateBps, lpRebate, agentShare, entropyWad);
    }

    /// @notice PoolManager callback for `executeEntropyBackrun`: two exact-input swaps, LP donation, settle.
    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory) {
        (BackrunRoute memory route, uint256 spend, uint256 rebateBps, uint256 primeFee) =
            abi.decode(data, (BackrunRoute, uint256, uint256, uint256));
        (bool entryUsdcIs0, bool exitUsdcIs0) = _checkRoute(route);
        _setPrimeFee(route.entryPool, primeFee);
        _setPrimeFee(route.exitPool, primeFee);

        // Our own swaps skip beforeSwap (Hooks.noSelfCall), so they pay the stored prime fee set above.
        uint256 tokenOut = _swapExactIn(route.entryPool, entryUsdcIs0, spend);
        uint256 usdcOut = _swapExactIn(route.exitPool, !exitUsdcIs0, tokenOut);
        if (usdcOut <= spend) revert NoBackrunProfit(spend, usdcOut);

        uint256 profit = usdcOut - spend;
        uint256 lpRebate = profit * rebateBps / BPS_DENOMINATOR;
        if (lpRebate != 0) {
            poolManager.donate(route.entryPool, entryUsdcIs0 ? lpRebate : 0, entryUsdcIs0 ? 0 : lpRebate, "");
        }
        // Net USDC delta: −spend + usdcOut − lpRebate = profit − lpRebate > 0 (rebate < 100%).
        poolManager.take(usdc, address(this), profit - lpRebate);
        return abi.encode(profit, lpRebate);
    }

    /// @dev Both pools trade USDC against the same other token; returns where USDC sits in each.
    function _checkRoute(BackrunRoute memory route) private view returns (bool entryUsdcIs0, bool exitUsdcIs0) {
        PoolKey memory entry = route.entryPool;
        PoolKey memory exit = route.exitPool;
        entryUsdcIs0 = entry.currency0 == usdc;
        exitUsdcIs0 = exit.currency0 == usdc;
        Currency entryToken = entryUsdcIs0 ? entry.currency1 : entry.currency0;
        Currency exitToken = exitUsdcIs0 ? exit.currency1 : exit.currency0;
        bool entryHasUsdc = entryUsdcIs0 || entry.currency1 == usdc;
        bool exitHasUsdc = exitUsdcIs0 || exit.currency1 == usdc;
        bool samePool = PoolId.unwrap(entry.toId()) == PoolId.unwrap(exit.toId());
        if (!entryHasUsdc || !exitHasUsdc || !(entryToken == exitToken) || samePool) {
            revert InvalidRoute();
        }
    }

    function _setPrimeFee(PoolKey memory key, uint256 primeFee) private {
        if (address(key.hooks) == address(this) && LPFeeLibrary.isDynamicFee(key.fee)) {
            poolManager.updateDynamicLPFee(key, uint24(primeFee));
        }
    }

    /// @dev Exact-input swap of `amountIn`; returns the output amount owed to this hook.
    function _swapExactIn(PoolKey memory key, bool zeroForOne, uint256 amountIn) private returns (uint256) {
        BalanceDelta delta = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        return uint256(int256(zeroForOne ? delta.amount1() : delta.amount0()));
    }

    // ── IHooks ──

    /// @notice Prices every outside swap by direction and the latest attestation (dynamic-fee pools only).
    function beforeSwap(address, PoolKey calldata key, SwapParams calldata params, bytes calldata hookData)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        bool rebalancing = _isRebalancing(key.toId(), params.zeroForOne);
        (uint256 fee, uint256 reservePips) =
            swapFeePips(hasFreshAttestation(), latestEntropyWad, rebalancing, isPrimeHookData(hookData));
        // A static-fee pool ignores the override, so its LPs already keep the full fee: taking a reserve on top
        // would overcharge the swapper.
        if (!LPFeeLibrary.isDynamicFee(key.fee)) reservePips = 0;
        bytes32 slot = IL_RESERVE_PIPS_SLOT;
        assembly ("memory-safe") {
            tstore(slot, reservePips)
        }
        // LPs get the fee minus the reserve's share; afterSwap takes that share.
        return (
            IHooks.beforeSwap.selector,
            BeforeSwapDeltaLibrary.ZERO_DELTA,
            uint24(fee - reservePips) | LPFeeLibrary.OVERRIDE_FEE_FLAG
        );
    }

    /// @dev Re-anchors the pool at its current price on the first swap after a new attestation, then asks whether
    /// this swap moves the price back toward the anchor. zeroForOne lowers the price.
    function _isRebalancing(PoolId id, bool zeroForOne) private returns (bool) {
        (uint160 price,,,) = poolManager.getSlot0(id);
        Anchor storage anchor = anchors[id];
        if (anchor.sqrtPriceX96 == 0 || anchor.attestedAt != latestAttestedAt) {
            anchor.sqrtPriceX96 = price;
            anchor.attestedAt = latestAttestedAt;
        }
        return zeroForOne ? price > anchor.sqrtPriceX96 : price < anchor.sqrtPriceX96;
    }

    function beforeInitialize(address, PoolKey calldata, uint160) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    /// @notice Stamps the position with the current attestation epoch: liquidity added in an epoch earns no top-up
    /// in that epoch, so adding and removing in one transaction claims nothing.
    function beforeAddLiquidity(
        address sender,
        PoolKey calldata key,
        ModifyLiquidityParams calldata params,
        bytes calldata
    ) external onlyPoolManager returns (bytes4) {
        positionAddedAt[key.toId()][_positionKey(sender, params)] = latestAttestedAt;
        return IHooks.beforeAddLiquidity.selector;
    }

    function _positionKey(address owner, ModifyLiquidityParams calldata params) private pure returns (bytes32) {
        return Position.calculatePositionKey(owner, params.tickLower, params.tickUpper, params.salt);
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    /// @notice While the fresh entropy is below ½ ln 4, pays the withdrawing LP a pro-rata share of the IL reserve,
    /// if the position was last added to before the current attestation.
    function afterRemoveLiquidity(
        address sender,
        PoolKey calldata key,
        ModifyLiquidityParams calldata params,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external onlyPoolManager returns (bytes4, BalanceDelta) {
        PoolId id = key.toId();
        if (
            !hasFreshAttestation() || latestEntropyWad >= IL_TOPUP_BELOW_ENTROPY_WAD || params.liquidityDelta >= 0
                || positionAddedAt[id][_positionKey(sender, params)] >= latestAttestedAt
        ) {
            return (IHooks.afterRemoveLiquidity.selector, BalanceDeltaLibrary.ZERO_DELTA);
        }
        uint256 removed = uint256(-params.liquidityDelta);
        // shortcut: pro-rata over in-range liquidity (after removal) plus what was removed; an out-of-range position
        // is weighed against in-range liquidity too. Track per-position liquidity if LPs start gaming the range.
        uint256 pool = poolManager.getLiquidity(id) + removed;
        uint256[2] storage reserve = _ilReserve[id];
        uint256 paid0 = reserve[0] * removed / pool;
        uint256 paid1 = reserve[1] * removed / pool;
        if (paid0 != 0) _payFromReserve(reserve, 0, key.currency0, paid0);
        if (paid1 != 0) _payFromReserve(reserve, 1, key.currency1, paid1);
        if (paid0 != 0 || paid1 != 0) emit IlReserveChanged(id, 0, 0, paid0, paid1);
        // Negative: we give these amounts to the LP; burning our claims credits us the same.
        return (IHooks.afterRemoveLiquidity.selector, toBalanceDelta(-int128(int256(paid0)), -int128(int256(paid1))));
    }

    function _payFromReserve(uint256[2] storage reserve, uint256 i, Currency currency, uint256 amount) private {
        reserve[i] -= amount;
        poolManager.burn(address(this), currency.toId(), amount);
    }

    /// @notice Takes the IL reserve's share of the swap, then sizes the backrun back to the pool's anchor and emits
    /// it; gas is netted off-chain, so G = 0 here.
    function afterSwap(address, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, int128)
    {
        int128 reserveTaken = _accrueIlReserve(key, params, delta);
        _emitBackrunSize(key.toId());
        return (IHooks.afterSwap.selector, reserveTaken);
    }

    /// @dev shortcut: the reserve is taken in pips of the unspecified (here: output for exact-input) amount, which is
    /// the input's value at the pool price minus slippage; take it on the specified side with a beforeSwap delta if
    /// that gap ever matters.
    function _accrueIlReserve(PoolKey calldata key, SwapParams calldata params, BalanceDelta delta)
        private
        returns (int128)
    {
        uint256 reservePips;
        bytes32 slot = IL_RESERVE_PIPS_SLOT;
        assembly ("memory-safe") {
            reservePips := tload(slot)
            tstore(slot, 0)
        }
        if (reservePips == 0) return 0;
        bool unspecifiedIs1 = (params.amountSpecified < 0) == params.zeroForOne;
        int128 unspecified = unspecifiedIs1 ? delta.amount1() : delta.amount0();
        uint256 amount = (unspecified < 0 ? uint256(int256(-unspecified)) : uint256(int256(unspecified))) * reservePips
            / PIPS_DENOMINATOR;
        if (amount == 0) return 0;
        PoolId id = key.toId();
        Currency currency = unspecifiedIs1 ? key.currency1 : key.currency0;
        // Our positive return delta is owed to us; minting claims settles it inside the PoolManager.
        poolManager.mint(address(this), currency.toId(), amount);
        _ilReserve[id][unspecifiedIs1 ? 1 : 0] += amount;
        emit IlReserveChanged(id, unspecifiedIs1 ? 0 : amount, unspecifiedIs1 ? amount : 0, 0, 0);
        return int128(int256(amount));
    }

    function _emitBackrunSize(PoolId id) private {
        uint160 anchor = anchors[id].sqrtPriceX96; // beforeSwap of this same swap set it
        (uint160 price,,,) = poolManager.getSlot0(id);
        uint128 liquidity = poolManager.getLiquidity(id);
        if (price != anchor && liquidity != 0) {
            BackrunPlan memory p = backrunPlan(liquidity, _x96ToWad(price), _x96ToWad(anchor), 0, currentEntropyWad());
            if (p.grossProfit != 0) emit BackrunSized(id, p.zeroForOne, p.amount0, p.amount1, p.grossProfit);
        }
    }

    /// @dev Q64.96 √price → wad √price, truncating.
    function _x96ToWad(uint160 sqrtPriceX96) private pure returns (uint256) {
        return Math.mulDiv(sqrtPriceX96, WAD, 1 << 96);
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }
}

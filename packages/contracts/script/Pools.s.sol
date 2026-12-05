// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {LPFeeLibrary} from "v4-core/libraries/LPFeeLibrary.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {PoolModifyLiquidityTest} from "v4-core/test/PoolModifyLiquidityTest.sol";
import {PoolSwapTest} from "v4-core/test/PoolSwapTest.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/types/PoolOperation.sol";
import {LiquidityAmounts} from "v4-periphery/src/libraries/LiquidityAmounts.sol";

/// @notice Opens the testnet backrun route the daemon trades (`deployments.json` `evm.pools`): a shallow
/// dynamic-fee pool on our hook (entry) and a deep hookless pool (exit), both pairing USDC with a mock route token,
/// then dumps route tokens into the entry pool so the first backrun has a gap to close.
/// Usage: `forge script script/Pools.s.sol --rpc-url $EVM_RPC_URL --broadcast` with CEO_EVM_PRIVATE_KEY set. Once.
contract Pools is Script {
    struct Route {
        PoolKey entry;
        PoolKey exit;
        /// @dev The swap router the daemon's whale shock dumps through.
        address swapRouter;
    }

    string internal constant DEPLOYMENTS = "/../shared/deployments.json";
    /// @dev The route token has USDC's 6 decimals, so both pools open at a 1:1 price (tick 0).
    uint8 internal constant TOKEN_DECIMALS = 6;
    uint256 internal constant TOKEN_MINT = 1_000_000e6;
    /// @dev Spawns cap a leaf at 1 USDC; these depths keep a 1 USDC backrun profitable after the dump at the
    /// highest prime fee (0.5%, entropy 0), and leave the CEO the rest of a 20 USDC faucet drip for vault seeds.
    uint256 internal constant ENTRY_USDC6 = 4e6;
    uint256 internal constant EXIT_USDC6 = 6e6;
    /// @dev The same size as CHAOS.WHALE_DUMP_ROUTE_TOKEN6 in packages/shared: every whale shock reopens this gap.
    uint256 internal constant VICTIM_DUMP = 1_600_000;
    int24 internal constant ENTRY_TICK_SPACING = 60;
    uint24 internal constant EXIT_FEE_PIPS = 500;
    int24 internal constant EXIT_TICK_SPACING = 10;
    /// @dev ±6000 ticks is about ×0.55 to ×1.82 around 1:1; a multiple of both tick spacings.
    int24 internal constant TICK_RANGE = 6000;

    error WrongChain(uint256 rpcChainId, uint256 deploymentsChainId);
    error PoolsAlreadySet();

    function run() external returns (Route memory r) {
        uint256 ceoKey = vm.envUint("CEO_EVM_PRIVATE_KEY");
        string memory path = string.concat(vm.projectRoot(), DEPLOYMENTS);
        string memory json = vm.readFile(path);
        uint256 chainId = vm.parseJsonUint(json, ".evm.chainId");
        if (block.chainid != chainId) revert WrongChain(block.chainid, chainId);
        if (vm.keyExistsJson(json, ".evm.pools.entry")) revert PoolsAlreadySet();

        vm.startBroadcast(ceoKey);
        r = create(
            IPoolManager(vm.parseJsonAddress(json, ".evm.external.PoolManager")),
            vm.parseJsonAddress(json, ".evm.external.USDC"),
            IHooks(vm.parseJsonAddress(json, ".evm.contracts.EntropyRebateHook")),
            vm.addr(ceoKey)
        );
        vm.stopBroadcast();

        vm.writeJson(
            string.concat(
                '{"entry":',
                _json(r.entry),
                ',"exit":',
                _json(r.exit),
                ',"swapRouter":"',
                vm.toString(r.swapRouter),
                '"}'
            ),
            path,
            ".evm.pools"
        );
    }

    /// @notice Deploys the route token and routers, opens both pools with `holder`'s USDC, then dumps into entry.
    /// `holder` must be the caller: it receives the route tokens and approves the routers.
    function create(IPoolManager manager, address usdc, IHooks hook, address holder) public returns (Route memory r) {
        MockERC20 token = new MockERC20("ghost-desk route token", "GDRT", TOKEN_DECIMALS);
        token.mint(holder, TOKEN_MINT);
        PoolModifyLiquidityTest lp = new PoolModifyLiquidityTest(manager);
        PoolSwapTest swapper = new PoolSwapTest(manager);
        r.swapRouter = address(swapper);
        IERC20(usdc).approve(address(lp), ENTRY_USDC6 + EXIT_USDC6);
        token.approve(address(lp), TOKEN_MINT);
        token.approve(address(swapper), VICTIM_DUMP);

        r.entry = _key(usdc, address(token), LPFeeLibrary.DYNAMIC_FEE_FLAG, ENTRY_TICK_SPACING, hook);
        r.exit = _key(usdc, address(token), EXIT_FEE_PIPS, EXIT_TICK_SPACING, IHooks(address(0)));
        _open(manager, lp, r.entry, ENTRY_USDC6);
        _open(manager, lp, r.exit, EXIT_USDC6);

        bool tokenIs0 = Currency.unwrap(r.entry.currency0) == address(token);
        swapper.swap(
            r.entry,
            SwapParams({
                zeroForOne: tokenIs0,
                amountSpecified: -int256(VICTIM_DUMP),
                sqrtPriceLimitX96: tokenIs0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    /// @dev Opens at 1:1 with `usdc6` of USDC and as much route token over ±TICK_RANGE.
    function _open(IPoolManager manager, PoolModifyLiquidityTest lp, PoolKey memory key, uint256 usdc6) private {
        uint160 price = TickMath.getSqrtPriceAtTick(0);
        manager.initialize(key, price);
        uint128 liquidity = LiquidityAmounts.getLiquidityForAmounts(
            price, TickMath.getSqrtPriceAtTick(-TICK_RANGE), TickMath.getSqrtPriceAtTick(TICK_RANGE), usdc6, usdc6
        );
        lp.modifyLiquidity(key, ModifyLiquidityParams(-TICK_RANGE, TICK_RANGE, int256(uint256(liquidity)), 0), "");
    }

    function _key(address a, address b, uint24 fee, int24 tickSpacing, IHooks hooks)
        private
        pure
        returns (PoolKey memory)
    {
        (address c0, address c1) = a < b ? (a, b) : (b, a);
        return PoolKey(Currency.wrap(c0), Currency.wrap(c1), fee, tickSpacing, hooks);
    }

    /// @dev The shared `PoolKey` schema: addresses as strings, fee and tickSpacing as numbers.
    function _json(PoolKey memory k) private pure returns (string memory) {
        return string.concat(
            '{"currency0":"',
            vm.toString(Currency.unwrap(k.currency0)),
            '","currency1":"',
            vm.toString(Currency.unwrap(k.currency1)),
            '","fee":',
            vm.toString(uint256(k.fee)),
            ',"tickSpacing":',
            vm.toString(int256(k.tickSpacing)),
            ',"hooks":"',
            vm.toString(address(k.hooks)),
            '"}'
        );
    }
}

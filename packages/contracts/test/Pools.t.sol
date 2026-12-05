// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {Pools} from "../script/Pools.s.sol";
import {EntropyRebateHook} from "../src/EntropyRebateHook.sol";

contract PoolsTest is Test, Deployers {
    uint256 internal constant SPAWN_LEAF_CAP_USDC6 = 1e6;
    uint256 internal constant FAUCET_USDC6 = 20e6;

    MockERC20 internal usdc;
    Deploy.Deployed internal d;
    Pools internal script;
    uint256 internal qpuKey = uint256(keccak256("ghostdesk:pools-qpu"));

    function setUp() public {
        deployFreshManagerAndRouters();
        vm.warp(1_900_000_000);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        d = new Deploy().deploy(makeAddr("ceo"), vm.addr(qpuKey), manager, address(usdc));
        script = new Pools();
        usdc.mint(address(script), FAUCET_USDC6);
    }

    function _backrun(Pools.Route memory r, uint256 spend) internal {
        EntropyRebateHook.EntropyAttestation memory a = EntropyRebateHook.EntropyAttestation({
            entropyWad: 0, // herding: the highest prime fee the route must still beat
            relativeEntWad: 0,
            toxicityScore: 80,
            mpsCommitmentHash: keccak256("mps-commitment"),
            timestamp: uint64(block.timestamp)
        });
        (uint8 v, bytes32 rs, bytes32 s) = vm.sign(qpuKey, d.hook.attestationDigest(a));
        bytes memory data = abi.encode(EntropyRebateHook.BackrunRoute(r.entry, r.exit), a, abi.encodePacked(rs, s, v));
        usdc.mint(address(d.vault), spend);
        vm.startPrank(address(d.vault));
        usdc.approve(address(d.hook), spend);
        d.hook.executeEntropyBackrun(1, spend, data);
        vm.stopPrank();
    }

    function test_Create_OpensAProfitableBackrunAtTheSpawnLeafCap() public {
        Pools.Route memory r = script.create(manager, address(usdc), d.hook, address(script));
        assertEq(address(r.entry.hooks), address(d.hook));
        assertEq(address(r.exit.hooks), address(0));
        assertTrue(r.swapRouter.code.length > 0);
        assertTrue(
            Currency.unwrap(r.entry.currency0) == address(usdc) || Currency.unwrap(r.entry.currency1) == address(usdc)
        );

        _backrun(r, SPAWN_LEAF_CAP_USDC6);
        assertGt(usdc.balanceOf(address(d.vault)), SPAWN_LEAF_CAP_USDC6, "the agent's share comes back to the vault");
    }

    function test_Create_LeavesTheCeoUsdcForVaultSeeds() public {
        script.create(manager, address(usdc), d.hook, address(script));
        // 10 USDC go into the pools; the victim dump pays some of it back.
        assertGe(usdc.balanceOf(address(script)), FAUCET_USDC6 / 2);
    }
}

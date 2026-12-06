// EvmPort: ghost-desk's contracts on Base Sepolia, in domain terms. The CEO key sends every transaction (it owns the
// vault and every ERC-8004 identity and pays all gas). `createViemEvmPort` is the real adapter; tests use FakeEvm.
import { requireContract, deployments, type PoolKey, type WotsRelayRequest } from "@ghostdesk/shared";
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, http, parseAbi, parseEventLogs, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { liquidity, liquiditySlot, poolId, poolStateSlot, sqrtPriceX96, type RouteQuote } from "./gap";
import { parseRelayReceipt, relayAbi, type RelayOutcome } from "./relayer";
import { serialized } from "./serial";

export const EVM_TX_TIMEOUT_MS = 120_000;

export const registriesAbi = parseAbi([
  "function register(string agentURI) returns (uint256)",
  "function tokenURI(uint256 agentId) view returns (string)",
  "function retire(uint256 agentId)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);

export const vaultAbi = parseAbi([
  "function createVault(uint32 agentId, bytes32 root)",
  "function deposit(uint32 agentId, uint256 amountUsdc)",
  "function vaults(uint32 agentId) view returns (bytes32 root, uint64 burnedLeaves, bool frozen)",
  "function agentUsdcBalance(uint32 agentId) view returns (uint256)",
  "function guillotine(uint32 agentId)",
]);

/** v4-core's test swap router (PoolSwapTest), as deployed by Pools.s.sol. */
export const swapRouterAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }",
  "struct TestSettings { bool takeClaims; bool settleUsingBurn; }",
  "function swap(PoolKey key, SwapParams params, TestSettings testSettings, bytes hookData) payable returns (int256)",
]);
/** The free reads behind a backrun's gap check: PoolManager storage and the hook's prime fee curve. */
export const routeReadAbi = parseAbi([
  "function extsload(bytes32 slot) view returns (bytes32)",
  "function currentEntropyWad() view returns (uint256)",
  "function primeFeePips(uint256 entropyWad) view returns (uint256)",
]);
/** v4 TickMath's price bounds, one step inside, so a dump may run as far as the pool's liquidity allows. */
const MIN_SQRT_PRICE_LIMIT = 4_295_128_739n + 1n;
const MAX_SQRT_PRICE_LIMIT = 1_461_446_703_485_210_103_287_273_052_203_988_822_378_723_970_342n - 1n;

/** The backrun route: deployments.json `evm.pools`. */
export interface BackrunRoute {
  entry: PoolKey;
  exit: PoolKey;
  swapRouter: Address;
}

export interface EvmPort {
  /** Mints an ERC-8004 identity to the CEO; resolves with its agentId once mined. */
  registerIdentity(agentUri: string): Promise<{ agentId: number; tx: Hex }>;
  /** The identity's registration URI, or null once retired (burned). */
  agentUri(agentId: number): Promise<string | null>;
  /** The vault's WOTS+ root, or null when no vault exists. */
  vaultRoot(agentId: number): Promise<Hex | null>;
  createVault(agentId: number, root: Hex): Promise<Hex>;
  /** Moves `amountUsdc6` of the CEO's USDC into the agent's vault balance (approving first if needed). */
  deposit(agentId: number, amountUsdc6: bigint): Promise<Hex>;
  vaultBalanceUsdc6(agentId: number): Promise<bigint>;
  /** The CEO's own USDC on this chain, which funds every worker deposit. */
  ceoUsdc6(): Promise<bigint>;
  /** The vault's burn bitmap: bit i set means leaf i is spent on chain. */
  burnedLeaves(agentId: number): Promise<bigint>;
  /** Submits a worker's WOTS+-signed intent (the CEO pays gas) and reports what the receipt says happened. */
  executeWithWots(req: WotsRelayRequest): Promise<RelayOutcome>;
  /** Burns every leaf, freezes the vault and sweeps its USDC to the CEO. */
  guillotineVault(agentId: number): Promise<Hex>;
  /** Burns the ERC-8004 identity. */
  retire(agentId: number): Promise<Hex>;
  headBlock(): Promise<bigint>;
  /** A whale's exact-input dump of the CEO's route tokens into the entry pool: the token gets cheap there, so the
   * next backrun has a gap to close. */
  whaleDump(route: BackrunRoute, amountToken6: bigint): Promise<Hex>;
  /** Both route pools' prices and the hook's current prime fee, read for free (no transaction). */
  routeQuote(route: { entry: PoolKey; exit: PoolKey }): Promise<RouteQuote>;
  /** The hook's MevRebated events in [fromBlock, toBlock], in chain order. */
  mevRebates(fromBlock: bigint, toBlock: bigint): Promise<MevRebate[]>;
}

/** One EntropyRebateHook.MevRebated: what the clearing desk pays out on Hedera. */
export interface MevRebate {
  tx: Hex;
  logIndex: number;
  agentId: number;
  agentShareUsdc6: bigint;
  profitUsdc6: bigint;
}

const ZERO_ROOT: Hex = `0x${"0".repeat(64)}`;

export function createViemEvmPort(rpcUrl: string, ceo: PrivateKeyAccount) {
  const transport = http(rpcUrl, { timeout: EVM_TX_TIMEOUT_MS });
  const pub = createPublicClient({ chain: baseSepolia, transport });
  const wallet = createWalletClient({ account: ceo, chain: baseSepolia, transport });
  const registries = requireContract("ERC8004Registries");
  const vault = requireContract("QAgentMerkleVault");
  const usdc = deployments.evm.external.USDC;

  const send = serialized(async (to: Address, data: Hex, what: string) => {
    const hash = await wallet.sendTransaction({ to, data });
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: EVM_TX_TIMEOUT_MS });
    if (receipt.status !== "success") throw new Error(`evm: ${what} reverted (${hash})`);
    return receipt;
  });

  const port: EvmPort = {
    async registerIdentity(agentUri) {
      const r = await send(registries, encodeFunctionData({ abi: registriesAbi, functionName: "register", args: [agentUri] }), "register identity");
      const [event] = parseEventLogs({ abi: registriesAbi, eventName: "Registered", logs: r.logs });
      if (!event) throw new Error(`evm: no Registered event in ${r.transactionHash}`);
      return { agentId: Number(event.args.agentId), tx: r.transactionHash };
    },
    async agentUri(agentId) {
      try {
        return await pub.readContract({ address: registries, abi: registriesAbi, functionName: "tokenURI", args: [BigInt(agentId)] });
      } catch (error) {
        // ERC-721 reverts tokenURI for a burned (retired) or never-minted id.
        if ((error as { name?: string }).name === "ContractFunctionExecutionError") return null;
        throw error;
      }
    },
    async vaultRoot(agentId) {
      const [root] = await pub.readContract({ address: vault, abi: vaultAbi, functionName: "vaults", args: [agentId] });
      return root === ZERO_ROOT ? null : root;
    },
    async createVault(agentId, root) {
      return (await send(vault, encodeFunctionData({ abi: vaultAbi, functionName: "createVault", args: [agentId, root] }), "create vault")).transactionHash;
    },
    async deposit(agentId, amountUsdc6) {
      const allowance = await pub.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [ceo.address, vault] });
      if (allowance < amountUsdc6) await send(usdc, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [vault, amountUsdc6] }), "approve vault");
      return (await send(vault, encodeFunctionData({ abi: vaultAbi, functionName: "deposit", args: [agentId, amountUsdc6] }), "deposit")).transactionHash;
    },
    async ceoUsdc6() {
      return pub.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [ceo.address] });
    },
    async vaultBalanceUsdc6(agentId) {
      return pub.readContract({ address: vault, abi: vaultAbi, functionName: "agentUsdcBalance", args: [agentId] });
    },
    async burnedLeaves(agentId) {
      const [, burned] = await pub.readContract({ address: vault, abi: vaultAbi, functionName: "vaults", args: [agentId] });
      return burned;
    },
    async executeWithWots({ intent: i, policy, signature, proof }) {
      const args = [
        { agentId: i.agentId, leafIndex: i.leafIndex, target: i.target, spendAmount: BigInt(i.spendAmount), minProfit: BigInt(i.minProfit), deadline: BigInt(i.deadline), data: i.data },
        { maxSpendUsdc: BigInt(policy.maxSpendUsdc), allowedTarget: policy.allowedTarget, expiry: BigInt(policy.expiry) },
        signature,
        proof,
      ] as const;
      const r = await send(vault, encodeFunctionData({ abi: relayAbi, functionName: "executeWithWots", args }), `executeWithWots agent ${i.agentId} leaf ${i.leafIndex}`);
      return parseRelayReceipt(r.transactionHash, r.logs);
    },
    async guillotineVault(agentId) {
      return (await send(vault, encodeFunctionData({ abi: vaultAbi, functionName: "guillotine", args: [agentId] }), `guillotine vault ${agentId}`)).transactionHash;
    },
    async retire(agentId) {
      return (await send(registries, encodeFunctionData({ abi: registriesAbi, functionName: "retire", args: [BigInt(agentId)] }), `retire identity ${agentId}`)).transactionHash;
    },
    async whaleDump({ entry, swapRouter }, amountToken6) {
      const tokenIs0 = entry.currency0.toLowerCase() !== usdc.toLowerCase();
      const token = tokenIs0 ? entry.currency0 : entry.currency1;
      const allowance = await pub.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [ceo.address, swapRouter] });
      if (allowance < amountToken6) await send(token, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [swapRouter, amountToken6] }), "approve swap router");
      const params = { zeroForOne: tokenIs0, amountSpecified: -amountToken6, sqrtPriceLimitX96: tokenIs0 ? MIN_SQRT_PRICE_LIMIT : MAX_SQRT_PRICE_LIMIT };
      const data = encodeFunctionData({ abi: swapRouterAbi, functionName: "swap", args: [entry, params, { takeClaims: false, settleUsingBurn: false }, "0x"] });
      return (await send(swapRouter, data, "whale dump")).transactionHash;
    },
    async routeQuote({ entry, exit }) {
      const poolManager = deployments.evm.external.PoolManager;
      const hook = requireContract("EntropyRebateHook");
      const word = (slot: Hex) => pub.readContract({ address: poolManager, abi: routeReadAbi, functionName: "extsload", args: [slot] });
      const [entrySlot0, exitSlot0, entryL, exitL, entropyWad] = await Promise.all([
        word(poolStateSlot(poolId(entry))), word(poolStateSlot(poolId(exit))),
        word(liquiditySlot(poolId(entry))), word(liquiditySlot(poolId(exit))),
        pub.readContract({ address: hook, abi: routeReadAbi, functionName: "currentEntropyWad" }),
      ]);
      const primeFeePips = await pub.readContract({ address: hook, abi: routeReadAbi, functionName: "primeFeePips", args: [entropyWad] });
      return {
        entrySqrtPriceX96: sqrtPriceX96(entrySlot0), exitSqrtPriceX96: sqrtPriceX96(exitSlot0),
        entryLiquidity: liquidity(entryL), exitLiquidity: liquidity(exitL), primeFeePips: Number(primeFeePips),
      };
    },
    headBlock: () => pub.getBlockNumber(),
    async mevRebates(fromBlock, toBlock) {
      const logs = await pub.getContractEvents({ address: requireContract("EntropyRebateHook"), abi: relayAbi, eventName: "MevRebated", fromBlock, toBlock, strict: true });
      return logs.map((l) => ({ tx: l.transactionHash, logIndex: l.logIndex, agentId: l.args.agentId, agentShareUsdc6: l.args.agentShareUsdc, profitUsdc6: l.args.profitUsdc }));
    },
  };
  return { port, pub, wallet, send };
}

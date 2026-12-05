// EvmPort: ghost-desk's contracts on Base Sepolia, in domain terms. The CEO key sends every transaction (it owns the
// vault and every ERC-8004 identity and pays all gas). `createViemEvmPort` is the real adapter; tests use FakeEvm.
import { requireContract, deployments, type WotsRelayRequest } from "@ghostdesk/shared";
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, http, parseAbi, parseEventLogs, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { parseRelayReceipt, relayAbi, type RelayOutcome } from "./relayer";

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
  /** Submits a worker's WOTS+-signed intent (the CEO pays gas) and reports what the receipt says happened. */
  executeWithWots(req: WotsRelayRequest): Promise<RelayOutcome>;
  /** Burns every leaf, freezes the vault and sweeps its USDC to the CEO. */
  guillotineVault(agentId: number): Promise<Hex>;
  /** Burns the ERC-8004 identity. */
  retire(agentId: number): Promise<Hex>;
  headBlock(): Promise<bigint>;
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

  async function send(to: Address, data: Hex, what: string) {
    const hash = await wallet.sendTransaction({ to, data });
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: EVM_TX_TIMEOUT_MS });
    if (receipt.status !== "success") throw new Error(`evm: ${what} reverted (${hash})`);
    return receipt;
  }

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
    async vaultBalanceUsdc6(agentId) {
      return pub.readContract({ address: vault, abi: vaultAbi, functionName: "agentUsdcBalance", args: [agentId] });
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
    headBlock: () => pub.getBlockNumber(),
    async mevRebates(fromBlock, toBlock) {
      const logs = await pub.getContractEvents({ address: requireContract("EntropyRebateHook"), abi: relayAbi, eventName: "MevRebated", fromBlock, toBlock, strict: true });
      return logs.map((l) => ({ tx: l.transactionHash, logIndex: l.logIndex, agentId: l.args.agentId, agentShareUsdc6: l.args.agentShareUsdc, profitUsdc6: l.args.profitUsdc }));
    },
  };
  return { port, pub, wallet, send };
}

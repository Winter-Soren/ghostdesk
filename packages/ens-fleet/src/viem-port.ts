// EnsPort over ENSv2: subnames live in the CEO's UserRegistry under the parent, records in the CEO's PermissionedResolver.
import { decodeFunctionResult, encodeFunctionData, labelhash, namehash, toHex, zeroAddress, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { packetToBytes } from "viem/ens";
import { registryAbi, resolverAbi, SUBNAME_ROLES, textAbi } from "./abi";
import type { EnsPort } from "./port";

/** How long a write may wait to be mined before it throws. */
export const ENS_TX_TIMEOUT_MS = 120_000;
/** A read retried this many times (exponential backoff + jitter) before it throws, e.g. a node behind our last write. */
const READ_RETRIES = 4;
const READ_BACKOFF_MS = 500;

export const dnsEncode = (name: string): Hex => toHex(packetToBytes(name));

export interface ViemEnsPortDeps {
  publicClient: PublicClient;
  /** Must carry the CEO's local account: it signs every write, and owns every subname. */
  walletClient: WalletClient;
  /** The .eth registry, which holds the parent name's expiry. */
  ethRegistry: Address;
  parentLabel: string;
  userRegistry: Address;
  resolver: Address;
}

export function createViemEnsPort(d: ViemEnsPortDeps): EnsPort {
  const account = d.walletClient.account;
  if (account?.type !== "local") throw new Error("ens-fleet: the wallet client needs the CEO's local account (an RPC node must never sign)");
  // Public RPCs are load-balanced: a node a block behind our own write would report stale state and make a retry
  // repeat a finished step. Reads are pinned at or after the last block we wrote in; a node without it errors, and
  // the read is retried.
  let floorBlock = 0n;
  const send = async (to: Address, data: Hex): Promise<Hex> => {
    const hash = await d.walletClient.sendTransaction({ account, chain: d.walletClient.chain, to, data });
    const receipt = await d.publicClient.waitForTransactionReceipt({ hash, timeout: ENS_TX_TIMEOUT_MS });
    if (receipt.status !== "success") throw new Error(`ens-fleet: tx ${hash} reverted`);
    if (receipt.blockNumber > floorBlock) floorBlock = receipt.blockNumber;
    return hash;
  };
  const read = async <T>(call: (blockNumber: bigint) => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const head = await d.publicClient.getBlockNumber({ cacheTime: 0 });
        return await call(head > floorBlock ? head : floorBlock);
      } catch (error) {
        if (attempt >= READ_RETRIES) throw error;
        await new Promise((r) => setTimeout(r, READ_BACKOFF_MS * 2 ** attempt * (0.5 + Math.random())));
      }
    }
  };

  return {
    async subnameOwner(label) {
      const owner = await read((blockNumber) =>
        d.publicClient.readContract({ address: d.userRegistry, abi: registryAbi, functionName: "findOwner", args: [label], blockNumber }),
      );
      return owner === zeroAddress ? null : owner;
    },

    async registerSubname(label) {
      // A subname never outlives the parent name it hangs under.
      const expiry = await read((blockNumber) =>
        d.publicClient.readContract({ address: d.ethRegistry, abi: registryAbi, functionName: "findExpiry", args: [d.parentLabel], blockNumber }),
      );
      const data = encodeFunctionData({ abi: registryAbi, functionName: "register", args: [label, account.address, zeroAddress, d.resolver, SUBNAME_ROLES, expiry] });
      return send(d.userRegistry, data);
    },

    async readTexts(name, keys) {
      const node = namehash(name);
      const dns = dnsEncode(name);
      return read(async (blockNumber) => {
        const values = await Promise.all(
          keys.map(async (key) => {
            const inner = encodeFunctionData({ abi: textAbi, functionName: "text", args: [node, key] });
            const raw = await d.publicClient.readContract({ address: d.resolver, abi: resolverAbi, functionName: "resolve", args: [dns, inner], blockNumber });
            return [key, decodeFunctionResult({ abi: textAbi, functionName: "text", data: raw })] as const;
          }),
        );
        return Object.fromEntries(values);
      });
    },

    async writeTexts(name, entries) {
      const dns = dnsEncode(name);
      const calls = Object.entries(entries).map(([k, v]) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dns, k, v] }));
      return send(d.resolver, encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [calls] }));
    },

    async unregisterSubname(label) {
      return send(d.userRegistry, encodeFunctionData({ abi: registryAbi, functionName: "unregister", args: [BigInt(labelhash(label))] }));
    },
  };
}

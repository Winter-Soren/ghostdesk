// EnsPort over ENSv2: subnames live in the CEO's UserRegistry under the parent, records in the CEO's PermissionedResolver.
import { decodeFunctionResult, encodeFunctionData, namehash, toHex, zeroAddress, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { packetToBytes } from "viem/ens";
import { registryAbi, resolverAbi, SUBNAME_ROLES, textAbi } from "./abi";
import type { EnsPort } from "./port";

/** How long a write may wait to be mined before it throws. */
export const ENS_TX_TIMEOUT_MS = 120_000;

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
  const send = async (to: Address, data: Hex): Promise<Hex> => {
    const hash = await d.walletClient.sendTransaction({ account, chain: d.walletClient.chain, to, data });
    const receipt = await d.publicClient.waitForTransactionReceipt({ hash, timeout: ENS_TX_TIMEOUT_MS });
    if (receipt.status !== "success") throw new Error(`ens-fleet: tx ${hash} reverted`);
    return hash;
  };

  return {
    async subnameOwner(label) {
      const owner = await d.publicClient.readContract({ address: d.userRegistry, abi: registryAbi, functionName: "findOwner", args: [label] });
      return owner === zeroAddress ? null : owner;
    },

    async registerSubname(label) {
      // A subname never outlives the parent name it hangs under.
      const expiry = await d.publicClient.readContract({ address: d.ethRegistry, abi: registryAbi, functionName: "findExpiry", args: [d.parentLabel] });
      const data = encodeFunctionData({ abi: registryAbi, functionName: "register", args: [label, account.address, zeroAddress, d.resolver, SUBNAME_ROLES, expiry] });
      return send(d.userRegistry, data);
    },

    async readTexts(name, keys) {
      const node = namehash(name);
      const dns = dnsEncode(name);
      const values = await Promise.all(
        keys.map(async (key) => {
          const inner = encodeFunctionData({ abi: textAbi, functionName: "text", args: [node, key] });
          const raw = await d.publicClient.readContract({ address: d.resolver, abi: resolverAbi, functionName: "resolve", args: [dns, inner] });
          return [key, decodeFunctionResult({ abi: textAbi, functionName: "text", data: raw })] as const;
        }),
      );
      return Object.fromEntries(values);
    },

    async writeTexts(name, entries) {
      const dns = dnsEncode(name);
      const calls = Object.entries(entries).map(([k, v]) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dns, k, v] }));
      return send(d.resolver, encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [calls] }));
    },
  };
}

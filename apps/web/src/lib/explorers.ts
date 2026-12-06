// Explorer links for the chain in deployments.json and the Hedera network NEXT_PUBLIC_HEDERA_NETWORK names.
import { deployments, type TxRef } from "@ghostdesk/shared";
import { HEDERA_NETWORK } from "./env";

const EVM_EXPLORERS: Record<number, { name: string; url: string }> = {
  84532: { name: "BaseScan", url: "https://sepolia.basescan.org" },
  8453: { name: "BaseScan", url: "https://basescan.org" },
  11155111: { name: "Sepolia", url: "https://sepolia.etherscan.io" },
};

const evm = EVM_EXPLORERS[deployments.evm.chainId];
const hashscan = `https://hashscan.io/${HEDERA_NETWORK}`;

export const evmExplorerName = evm?.name ?? `chain ${deployments.evm.chainId}`;
export const evmAddressUrl = (address: string) => (evm ? `${evm.url}/address/${address}` : undefined);
export const evmTxUrl = (hash: string) => (evm ? `${evm.url}/tx/${hash}` : undefined);
export const hashscanAccountUrl = (id: string) => `${hashscan}/account/${id}`;
export const hashscanTopicUrl = (id: string) => `${hashscan}/topic/${id}`;
export const hashscanTxUrl = (txId: string) => `${hashscan}/transaction/${txId}`;

// ENS names and their records live on the Sepolia deployment, whichever chain the vaults run on.
// shortcut: Sepolia only; add the mainnet entry when deployments.ens.mainnet is filled.
const ensSepolia = deployments.ens.sepolia;
const ENS_APP_URL = "https://sepolia.app.ens.domains";
export const ensAppUrl = (name: string) => `${ENS_APP_URL}/${name}`;
export const ensAddressUrl = (address: string) => `${EVM_EXPLORERS[ensSepolia.chainId]?.url}/address/${address}`;
/** The PermissionedResolver holding every agent's text records (pq-wots-root, agent-registration, …). */
export const ensFleetResolverUrl = ensSepolia.fleet.Resolver ? ensAddressUrl(ensSepolia.fleet.Resolver) : undefined;

/** Where to inspect one step of a spawn: the explorer of the chain it ran on. */
export function txRefUrl({ chain, kind, ref }: TxRef): string | undefined {
  if (chain === "HEDERA") return kind === "account" ? hashscanAccountUrl(ref) : hashscanTxUrl(ref);
  return chain === "ENS" ? `${EVM_EXPLORERS[ensSepolia.chainId]?.url}/tx/${ref}` : evmTxUrl(ref);
}

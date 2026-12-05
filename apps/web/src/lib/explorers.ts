// Explorer links for the chain in deployments.json and the Hedera network NEXT_PUBLIC_HEDERA_NETWORK names.
import { deployments } from "@ghostdesk/shared";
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
export const hashscanTxUrl = (txId: string) => `${hashscan}/transaction/${txId}`;

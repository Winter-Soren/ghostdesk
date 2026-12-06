import { deployments, requireContract } from "@ghostdesk/shared";
import { createPublicClient, http, isAddressEqual, parseAbiItem, parseEventLogs, type Log, type TransactionReceipt } from "viem";
import { baseSepolia } from "viem/chains";
import { LIVE } from "./params";
import type { CloneIncident } from "./watch";

const cloneReplay = parseAbiItem("event CloneReplayDetected(uint32 indexed agentId, uint16 indexed leafIndex, bytes32 intentHash)");
type Freeze = Pick<CloneIncident, "agentId" | "leafIndex" | "freezeTx">;

export function receiptConfirmsClone(receipt: Pick<TransactionReceipt, "status" | "transactionHash"> & { logs: readonly Log[] }, freeze: Freeze): boolean {
  if (receipt.status !== "success" || receipt.transactionHash.toLowerCase() !== freeze.freezeTx.toLowerCase()) return false;
  const vault = requireContract("QAgentMerkleVault");
  const logs = receipt.logs.filter((log) => isAddressEqual(log.address, vault));
  return parseEventLogs({ abi: [cloneReplay], logs }).some((log) => log.args.agentId === freeze.agentId && log.args.leafIndex === freeze.leafIndex);
}

export async function verifyCloneReceipt(freeze: Freeze): Promise<boolean> {
  if (deployments.evm.chainId !== baseSepolia.id) return false;
  const client = createPublicClient({ chain: baseSepolia, transport: http(undefined, { timeout: LIVE.MIRROR_TIMEOUT_MS, retryCount: 0 }) });
  return receiptConfirmsClone(await client.getTransactionReceipt({ hash: freeze.freezeTx }), freeze);
}

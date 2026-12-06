import { requireContract } from "@ghostdesk/shared";
import { encodeAbiParameters, encodeEventTopics, parseAbiItem, type TransactionReceipt } from "viem";
import { expect, it } from "vitest";
import { receiptConfirmsClone } from "./cloneReceipt";

const event = parseAbiItem("event CloneReplayDetected(uint32 indexed agentId, uint16 indexed leafIndex, bytes32 intentHash)");
const tx = `0x${"ab".repeat(32)}` as const;
const freeze = { agentId: 7, leafIndex: 3, freezeTx: tx };
const log = {
  address: requireContract("QAgentMerkleVault"),
  topics: encodeEventTopics({ abi: [event], eventName: "CloneReplayDetected", args: { agentId: 7, leafIndex: 3 } }),
  data: encodeAbiParameters([{ type: "bytes32" }], [tx]),
} as TransactionReceipt["logs"][number];

it("confirms only a successful receipt from the deployed vault for the reported worker and leaf", () => {
  const receipt = { status: "success", transactionHash: tx, logs: [log] } as const;
  expect(receiptConfirmsClone(receipt, freeze)).toBe(true);
  expect(receiptConfirmsClone({ ...receipt, status: "reverted" }, freeze)).toBe(false);
  expect(receiptConfirmsClone({ ...receipt, logs: [{ ...log, address: `0x${"12".repeat(20)}` }] }, freeze)).toBe(false);
  expect(receiptConfirmsClone(receipt, { ...freeze, agentId: 8 })).toBe(false);
  expect(receiptConfirmsClone(receipt, { ...freeze, leafIndex: 4 })).toBe(false);
});

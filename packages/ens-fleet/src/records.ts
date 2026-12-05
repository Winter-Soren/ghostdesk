// The text records one agent publishes under <label>.ghostdesk.eth (decision 014 §3). Pure: values in, records out.
import { AgentStatus, ENS_RECORDS as K, HederaEntityId, StrategyRole, Bytes32, CREDIT } from "@ghostdesk/shared";
import type { Hex } from "viem";
import { z } from "zod";
import { evmInteropAddress } from "./erc7930";

const EvmContract = z.object({ chainId: z.number().int().positive(), address: z.string().regex(/^0x[0-9a-fA-F]{40}$/) });

export const AgentRecordInput = z.object({
  label: z.string().regex(/^[a-z0-9-]{1,32}$/),
  role: StrategyRole,
  agentId: z.number().int().nonnegative(),
  /** ERC8004Registries (identity) on the EVM chain the vault lives on. */
  identityRegistry: EvmContract,
  /** The token the agent is paid in on that chain (ENSIP-31). */
  paymentToken: EvmContract,
  hederaAccountId: HederaEntityId,
  wotsRoot: Bytes32,
  creditScore: z.number().int().min(CREDIT.MIN_SCORE).max(CREDIT.MAX_SCORE),
  status: AgentStatus,
  /** The daemon's public base URL; the A2A card is served under it. */
  publicUrl: z.url(),
  /** The CEO's HCS ledger topic, when one exists. */
  hcsTopicId: HederaEntityId.nullable(),
});
export type AgentRecordInput = z.input<typeof AgentRecordInput>;

/** ENSIP-25 key binding this name to `agentId` in `registry`. */
export function agentRegistrationKey(registry: { chainId: number; address: string }, agentId: number): string {
  return `${K.AGENT_REGISTRATION}[${evmInteropAddress(registry.chainId, registry.address as Hex)}][${agentId}]`;
}

/** Every record an agent's name carries, keyed by text-record key. Throws on input outside the schema. */
export function agentRecords(input: AgentRecordInput, parent: string): Record<string, string> {
  const a = AgentRecordInput.parse(input);
  const base = a.publicUrl.replace(/\/+$/, "");
  const context = { name: `${a.label}.${parent}`, role: a.role, agentId: a.agentId, ...(a.hcsTopicId && { hcsTopicId: a.hcsTopicId }) };
  return {
    [agentRegistrationKey(a.identityRegistry, a.agentId)]: K.AGENT_REGISTRATION_VALUE,
    [K.AGENT_CONTEXT]: JSON.stringify(context),
    [K.AGENT_ENDPOINT_A2A]: `${base}/.well-known/agent.json`,
    [K.PAYMENT_PREFERENCE]: evmInteropAddress(a.paymentToken.chainId, a.paymentToken.address as Hex),
    [K.HEDERA_ACCOUNT]: a.hederaAccountId,
    [K.PQ_WOTS_ROOT]: a.wotsRoot.toLowerCase(),
    [K.CREDIT_SCORE]: String(a.creditScore),
    [K.AGENT_STATUS]: a.status,
  };
}

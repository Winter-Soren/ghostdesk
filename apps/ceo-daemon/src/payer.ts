// x402 payers. A worker pays the CEO's gateway from its own Hedera account (self-funded heartbeat, System-2, signals);
// the CEO pays the upstream LLM from its EVM wallet (decision 012), so no LLM key exists.
import { parsePrivateKey, type WorkerAccount } from "@ghostdesk/hedera-economy";
import { x402Client } from "@x402/core/client";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import type { PrivateKeyAccount } from "viem/accounts";

/** How long one paid call may take, settlement included, before the worker gives up. */
export const PAID_CALL_TIMEOUT_MS = 30_000;

export class PaidCallError extends Error {
  readonly code = "PAID_CALL_FAILED";
}

export type PayGateway = (route: string, body: unknown) => Promise<{ status: number; json: unknown }>;

/** POSTs `body` to `gatewayUrl + route`, paying the 402 from `worker`'s Hedera account. */
export function workerPayer(gatewayUrl: string, network: "mainnet" | "testnet", worker: WorkerAccount): PayGateway {
  if (!worker.accountId) throw new PaidCallError(`payer: agent ${worker.agentId} has no Hedera account yet`);
  const signer = createClientHederaSigner(worker.accountId, parsePrivateKey(worker.privateKey));
  const paying = wrapFetchWithPayment(fetch, new x402Client().register(`hedera:${network}`, new ExactHederaScheme(signer)));
  return async (route, body) => {
    // No retry: each attempt may be a separate charge.
    const res = await paying(`${gatewayUrl}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PAID_CALL_TIMEOUT_MS),
    });
    return { status: res.status, json: await res.json() };
  };
}

/** A fetch that answers an upstream's 402 by paying from the CEO's EVM wallet (exact scheme, any eip155 chain). */
export function ceoEvmFetch(ceo: PrivateKeyAccount): typeof fetch {
  return wrapFetchWithPayment(fetch, registerExactEvmScheme(new x402Client(), { signer: ceo }));
}

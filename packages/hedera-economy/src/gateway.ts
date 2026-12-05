// x402 gateway (M3.15): every paid route settles with the facilitator before its handler runs, so a failed payment
// never buys work (AGENTS.md §3.8), and each settled payment is logged as X402_PAYMENT on the HCS ledger.
import { AgentId, Bytes32, WotsRelayRequest, X402_PRICE_USDC6, X402_ROUTES } from "@ghostdesk/shared";
import {
  x402HTTPResourceServer,
  x402ResourceServer,
  type FacilitatorClient,
  type HTTPResponseInstructions,
  type RoutesConfig,
} from "@x402/core/server";
import { ExpressAdapter } from "@x402/express";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import express, { Router, type Request, type Response } from "express";
import { z } from "zod";
import { publishLedgerMessage } from "./ledger";
import type { HederaPort } from "./port";

/** What a handler learns about the payment that bought its call. */
export interface PaidCall {
  /** The payer's Hedera account, as the facilitator reports it. */
  payer: string;
  /** The settled USDC transfer. */
  hederaTx: string;
}

export const HeartbeatRequest = z.object({ agentId: AgentId });
export type HeartbeatRequest = z.infer<typeof HeartbeatRequest>;
export const HeartbeatLease = z.object({ agentId: AgentId, leaseUntil: z.number().int().nonnegative() });
export type HeartbeatLease = z.infer<typeof HeartbeatLease>;
export const GasSponsorReceipt = z.object({ evmTx: Bytes32 });
export type GasSponsorReceipt = z.infer<typeof GasSponsorReceipt>;

export interface GatewayDeps {
  network: "mainnet" | "testnet";
  /** The CEO's Hedera account: every route is paid to it. */
  payTo: string;
  usdcTokenId: string;
  facilitator: FacilitatorClient;
  ledger: { port: HederaPort; topicId: string; clockSec: () => number };
  /** Extends the worker's compute lease. */
  heartbeat(req: HeartbeatRequest, paid: PaidCall): Promise<HeartbeatLease>;
  /** Relays the worker's `executeWithWots` with the CEO paying EVM gas. */
  sponsorGas(req: WotsRelayRequest, paid: PaidCall): Promise<GasSponsorReceipt>;
  /** Errors after the payer's money moved (a failed handler or ledger write): the daemon logs them. */
  reportError(error: Error): void;
}

interface PaidRoute<T> {
  path: string;
  priceUsdc6: bigint;
  body: z.ZodType<T>;
  agentId(req: T): number;
  handle(req: T, paid: PaidCall): Promise<unknown>;
}

const route = <T>(r: PaidRoute<T>) => r;

/** Builds the gateway; fetches the facilitator's supported kinds first, so a facilitator that is down fails boot. */
export async function createX402GatewayRouter(deps: GatewayDeps): Promise<Router> {
  const routes = [
    route({ path: X402_ROUTES.HEARTBEAT, priceUsdc6: X402_PRICE_USDC6.HEARTBEAT, body: HeartbeatRequest, agentId: (r) => r.agentId, handle: deps.heartbeat }),
    route({ path: X402_ROUTES.GAS_SPONSOR, priceUsdc6: X402_PRICE_USDC6.GAS_SPONSOR, body: WotsRelayRequest, agentId: (r) => r.intent.agentId, handle: deps.sponsorGas }),
  ];
  const network = `hedera:${deps.network}` as const;
  const config: RoutesConfig = Object.fromEntries(routes.map((r) => [`POST ${r.path}`, {
    accepts: {
      scheme: "exact",
      network,
      payTo: deps.payTo,
      price: { amount: r.priceUsdc6.toString(), asset: deps.usdcTokenId },
      // `upfront`: settle before the handler; the default `authorization` flow settles after it.
      extra: { paymentFlow: "upfront" },
    },
  }]));
  const http = new x402HTTPResourceServer(new x402ResourceServer(deps.facilitator).register(network, new ExactHederaScheme()), config);
  await http.initialize();

  const router = Router();
  router.use(express.json());
  for (const r of routes as PaidRoute<unknown>[]) {
    router.post(r.path, async (req, res) => {
      // Parse before charging: a malformed request is refused for free.
      const parsed = r.body.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid request body", issues: parsed.error.issues });
        return;
      }
      await serve(http, deps, r, parsed.data, req, res);
    });
  }
  return router;
}

async function serve<T>(http: x402HTTPResourceServer, deps: GatewayDeps, r: PaidRoute<T>, body: T, req: Request, res: Response) {
  const adapter = new ExpressAdapter(req);
  const paymentHeader = adapter.getHeader("payment-signature") ?? adapter.getHeader("x-payment");
  const result = await http.processHTTPRequest({
    adapter,
    path: req.baseUrl + req.path,
    method: req.method,
    ...(paymentHeader === undefined ? {} : { paymentHeader }),
  });
  if (result.type === "payment-error") return send(res, result.response);
  if (result.type !== "payment-verified" || !result.beforeHandlerSettlement) {
    // Fail closed: only an upfront-settled payment may run a handler.
    throw new Error(`x402 gateway: ${r.path} reached its handler without an upfront settlement (${result.type})`);
  }
  const settlement = result.beforeHandlerSettlement;
  const paid: PaidCall = { payer: settlement.result.payer ?? "", hederaTx: settlement.result.transaction };
  res.set(http.createCompletedSettlementHeaders(settlement));

  const { port, topicId, clockSec } = deps.ledger;
  const [work] = await Promise.allSettled([
    r.handle(body, paid),
    publishLedgerMessage(port, topicId, {
      v: 1, ts: clockSec(), agentId: r.agentId(body), type: "X402_PAYMENT",
      route: r.path, amountUsdc: r.priceUsdc6.toString(), payTo: deps.payTo, hederaTx: paid.hederaTx,
    }).catch((e: unknown) => deps.reportError(asError(e, `x402 gateway: ledger write for ${paid.hederaTx}`))),
  ]);
  if (work.status === "fulfilled") {
    res.json(work.value);
    return;
  }
  // shortcut: the payer is not refunded when a handler fails after settlement; add a CEO → payer transferOnce if it matters.
  deps.reportError(asError(work.reason, `x402 gateway: ${r.path} failed after settling ${paid.hederaTx}`));
  res.status(500).json({ error: "handler failed after payment settled", hederaTx: paid.hederaTx });
}

function send(res: Response, response: HTTPResponseInstructions) {
  res.status(response.status).set(response.headers).json(response.body ?? {});
}

function asError(e: unknown, context: string): Error {
  return new Error(`${context}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
}

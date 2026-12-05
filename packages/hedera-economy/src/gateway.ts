// x402 gateway (M3.15, M3.16): every paid route settles with the facilitator before its handler runs, so a failed
// payment never buys work (AGENTS.md §3.8). Each settled payment is logged as X402_PAYMENT on the HCS ledger, and a
// Lüders query that revealed nothing is refunded (decision 013).
import {
  AgentGenome,
  AgentId,
  Bytes32,
  EntropyAttestation,
  HederaEntityId,
  LudersReport,
  QUANTUM,
  WotsRelayRequest,
  X402_PRICE_USDC6,
  X402_ROUTES,
} from "@ghostdesk/shared";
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
import type { LedgerContext } from "./payouts";
import { transferOnce } from "./transfer-once";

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
/** A Lüders query: the buyer picks the computational-basis projector |k⟩⟨k| to measure with. */
export const LudersQuery = z.object({ basis: z.number().int().min(0).max(QUANTUM.DIM - 1) });
export type LudersQuery = z.infer<typeof LudersQuery>;
export const EntropyCollapseRequest = LudersQuery.extend({ agentId: AgentId });
export type EntropyCollapseRequest = z.infer<typeof EntropyCollapseRequest>;
export const EntropyCollapse = z.object({ report: LudersReport, attestation: EntropyAttestation });
export type EntropyCollapse = z.infer<typeof EntropyCollapse>;

/** A signal seller the ENS firewall reports ACTIVE, and its ask. */
export interface SignalSeller {
  agentId: number;
  priceUsdc6: bigint;
}

export interface GatewayDeps {
  network: "mainnet" | "testnet";
  usdcTokenId: string;
  facilitator: FacilitatorClient;
  /** Every route is paid to `ledger.port.ceoAccountId`, which also pays refunds (decision 013). */
  ledger: LedgerContext;
  /** The CEO's own agentId: the seller of `/entropy-collapse`. */
  ceoAgentId: number;
  /** Extends the worker's compute lease. */
  heartbeat(req: HeartbeatRequest, paid: PaidCall): Promise<HeartbeatLease>;
  /** Relays the worker's `executeWithWots` with the CEO paying EVM gas. */
  sponsorGas(req: WotsRelayRequest, paid: PaidCall): Promise<GasSponsorReceipt>;
  /** Lüders-collapses the CEO's market state and has the qpuSigner attest the result. */
  entropyCollapse(req: EntropyCollapseRequest, paid: PaidCall): Promise<EntropyCollapse>;
  /** The seller behind an ENS label, or null if unknown or not ACTIVE. */
  signalSeller(label: string): Promise<SignalSeller | null>;
  /** Lüders-collapses the seller's signal state. */
  querySignal(seller: SignalSeller, req: LudersQuery, paid: PaidCall): Promise<LudersReport>;
  /** Applies `applyStaleSignal` to a seller whose paid signal was refunded. */
  penalizeSeller(agentId: number): Promise<void>;
  /** Errors after the payer's money moved (a failed handler, refund or ledger write): the daemon logs them. */
  reportError(error: Error): void;
}

/** What a handler did: who the payment is logged under and, for a Lüders query, its report and seller. */
interface Served {
  agentId: number;
  response: Record<string, unknown>;
  luders?: { sellerAgentId: number; report: LudersReport; penalize: boolean };
}

interface PaidRoute<T> {
  path: string;
  body: z.ZodType<T>;
  /** The price for this request, or null when the route has nothing to sell (404, before any quote). */
  price(params: Record<string, string>): Promise<bigint | null>;
  handle(req: T, paid: PaidCall, params: Record<string, string>): Promise<Served>;
}

/** Carries the price resolved for one request into x402's quote. */
class PricedAdapter extends ExpressAdapter {
  constructor(req: Request, readonly priceUsdc6: bigint) {
    super(req);
  }
}

const route = <T>(r: PaidRoute<T>) => r as PaidRoute<unknown>;
const fixed = (priceUsdc6: bigint) => async () => priceUsdc6;

function signalRoute(deps: GatewayDeps) {
  const seller = async (label: string | undefined) => {
    if (!AgentGenome.shape.label.safeParse(label).success) return null;
    const s = await deps.signalSeller(label as string);
    if (s && (s.priceUsdc6 < X402_PRICE_USDC6.SIGNAL_MIN || s.priceUsdc6 > X402_PRICE_USDC6.SIGNAL_MAX)) {
      throw new Error(`x402 gateway: seller ${s.agentId} asks ${s.priceUsdc6} usdc6, outside the signal price band`);
    }
    return s;
  };
  return route({
    path: X402_ROUTES.SIGNAL,
    body: LudersQuery,
    price: async (params) => (await seller(params.label))?.priceUsdc6 ?? null,
    handle: async (req, paid, params) => {
      const s = await seller(params.label);
      if (!s) throw new Error(`x402 gateway: signal seller ${params.label} vanished after payment`);
      const report = LudersReport.parse(await deps.querySignal(s, req, paid));
      return { agentId: s.agentId, response: { report }, luders: { sellerAgentId: s.agentId, report, penalize: true } };
    },
  });
}

/** Builds the gateway; fetches the facilitator's supported kinds first, so a facilitator that is down fails boot. */
export async function createX402GatewayRouter(deps: GatewayDeps): Promise<Router> {
  const routes = [
    route({
      path: X402_ROUTES.HEARTBEAT,
      body: HeartbeatRequest,
      price: fixed(X402_PRICE_USDC6.HEARTBEAT),
      handle: async (req, paid) => ({ agentId: req.agentId, response: HeartbeatLease.parse(await deps.heartbeat(req, paid)) }),
    }),
    route({
      path: X402_ROUTES.GAS_SPONSOR,
      body: WotsRelayRequest,
      price: fixed(X402_PRICE_USDC6.GAS_SPONSOR),
      handle: async (req, paid) => ({ agentId: req.intent.agentId, response: GasSponsorReceipt.parse(await deps.sponsorGas(req, paid)) }),
    }),
    route({
      path: X402_ROUTES.ENTROPY_COLLAPSE,
      body: EntropyCollapseRequest,
      price: fixed(X402_PRICE_USDC6.ENTROPY_COLLAPSE),
      handle: async (req, paid) => {
        const out = EntropyCollapse.parse(await deps.entropyCollapse(req, paid));
        return { agentId: req.agentId, response: out, luders: { sellerAgentId: deps.ceoAgentId, report: out.report, penalize: false } };
      },
    }),
    signalRoute(deps),
  ];
  const network = `hedera:${deps.network}` as const;
  const config: RoutesConfig = Object.fromEntries(routes.map((r) => [`POST ${r.path}`, {
    accepts: {
      scheme: "exact",
      network,
      payTo: deps.ledger.port.ceoAccountId,
      price: (ctx) => ({ amount: (ctx.adapter as PricedAdapter).priceUsdc6.toString(), asset: deps.usdcTokenId }),
      // `upfront`: settle before the handler; the default `authorization` flow settles after it.
      extra: { paymentFlow: "upfront" },
    },
  }]));
  const http = new x402HTTPResourceServer(new x402ResourceServer(deps.facilitator).register(network, new ExactHederaScheme()), config);
  await http.initialize();

  const router = Router();
  router.use(express.json());
  for (const r of routes) {
    router.post(r.path, async (req, res) => {
      // Parse and price before charging: a malformed request or an unknown seller is refused for free.
      const parsed = r.body.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid request body", issues: parsed.error.issues });
        return;
      }
      const priceUsdc6 = await r.price(req.params as Record<string, string>);
      if (priceUsdc6 === null) {
        res.status(404).json({ error: "nothing for sale at this route" });
        return;
      }
      await serve(http, deps, r, parsed.data, priceUsdc6, req, res);
    });
  }
  return router;
}

async function serve<T>(http: x402HTTPResourceServer, deps: GatewayDeps, r: PaidRoute<T>, body: T, priceUsdc6: bigint, req: Request, res: Response) {
  const adapter = new PricedAdapter(req, priceUsdc6);
  const paymentHeader = adapter.getHeader("payment-signature") ?? adapter.getHeader("x-payment");
  const path = req.baseUrl + req.path;
  const result = await http.processHTTPRequest({ adapter, path, method: req.method, ...(paymentHeader === undefined ? {} : { paymentHeader }) });
  if (result.type === "payment-error") return send(res, result.response);
  if (result.type !== "payment-verified" || !result.beforeHandlerSettlement) {
    // Fail closed: only an upfront-settled payment may run a handler.
    throw new Error(`x402 gateway: ${path} reached its handler without an upfront settlement (${result.type})`);
  }
  const settlement = result.beforeHandlerSettlement;
  const paid: PaidCall = { payer: settlement.result.payer ?? "", hederaTx: settlement.result.transaction };
  res.set(http.createCompletedSettlementHeaders(settlement));

  let served: Served;
  try {
    served = await r.handle(body, paid, req.params as Record<string, string>);
  } catch (e) {
    // shortcut: the payer is not refunded when a handler fails after settlement; add a CEO → payer transferOnce if it matters.
    deps.reportError(asError(e, `x402 gateway: ${path} failed after settling ${paid.hederaTx}`));
    res.status(500).json({ error: "handler failed after payment settled", hederaTx: paid.hederaTx });
    return;
  }
  const { port, topicId, clockSec } = deps.ledger;
  await publishLedgerMessage(port, topicId, {
    v: 1, ts: clockSec(), agentId: served.agentId, type: "X402_PAYMENT",
    route: path, amountUsdc: priceUsdc6.toString(), payTo: port.ceoAccountId, hederaTx: paid.hederaTx,
  }).catch((e: unknown) => deps.reportError(asError(e, `x402 gateway: ledger write for ${paid.hederaTx}`)));
  const refund = served.luders?.report.isStaleSlaViolation ? await refundStale(deps, path, paid, priceUsdc6, served.luders) : undefined;
  res.json(refund === undefined ? served.response : { ...served.response, refund });
}

/** Decision 013: a Lüders query that revealed nothing is refunded in full, once, and its seller may be penalized. */
async function refundStale(deps: GatewayDeps, route: string, paid: PaidCall, priceUsdc6: bigint, luders: NonNullable<Served["luders"]>) {
  const { port, journal, topicId, clockSec, options } = deps.ledger;
  if (luders.penalize) {
    await deps.penalizeSeller(luders.sellerAgentId).catch((e: unknown) => deps.reportError(asError(e, `x402 gateway: penalty for seller ${luders.sellerAgentId}`)));
  }
  let refund: { hederaTx: string; amountUsdc6: string; payer: string };
  try {
    const payer = HederaEntityId.parse(paid.payer);
    const hederaTx = await transferOnce(port, journal, `refund:${paid.hederaTx}`, {
      from: port.ceoAccountId, to: payer, amountUsdc6: priceUsdc6, signers: [], memo: "ghostdesk luders refund",
    }, options);
    refund = { hederaTx, amountUsdc6: priceUsdc6.toString(), payer };
  } catch (e) {
    deps.reportError(asError(e, `x402 gateway: refund of ${paid.hederaTx}`));
    return null;
  }
  await publishLedgerMessage(port, topicId, {
    v: 1, ts: clockSec(), agentId: luders.sellerAgentId, type: "LUDERS_REFUND",
    route, payer: refund.payer, refundedUsdc: refund.amountUsdc6, deltaS: luders.report.deltaS, hederaTx: refund.hederaTx,
  }).catch((e: unknown) => deps.reportError(asError(e, `x402 gateway: ledger write for refund ${refund.hederaTx}`)));
  return { hederaTx: refund.hederaTx, amountUsdc6: refund.amountUsdc6 };
}

function send(res: Response, response: HTTPResponseInstructions) {
  res.status(response.status).set(response.headers).json(response.body ?? {});
}

function asError(e: unknown, context: string): Error {
  return new Error(`${context}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
}

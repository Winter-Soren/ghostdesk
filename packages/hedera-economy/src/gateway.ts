// x402 gateway (M3.15–M3.17): every paid route settles with the facilitator before its handler runs, so a failed
// payment never buys work (AGENTS.md §3.8). Each settled payment is logged as X402_PAYMENT on the HCS ledger. A paid
// call that delivered nothing (a failed handler, or a Lüders query that revealed nothing) is refunded (decision 013).
import { randomUUID } from "node:crypto";
import {
  AgentGenome,
  AgentId,
  Bytes32,
  CEO,
  CREDIT,
  EntropyAttestation,
  HederaEntityId,
  LudersReport,
  MpsAction,
  POCP,
  QUANTUM,
  SystemOneDecision,
  WotsRelayRequest,
  X402_PRICE_USDC6,
  X402_ROUTES,
  type MarketState,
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
import { LlmTier, SystemTwoInput, type SystemTwo } from "./llm";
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
export const LlmRequest = z.object({ agentId: AgentId, tier: LlmTier, input: SystemTwoInput });
export type LlmRequest = z.infer<typeof LlmRequest>;
export const PocpRequest = z.object({ agentId: AgentId, targetTier: z.enum(CREDIT.PRIME_TIERS) });
export type PocpRequest = z.infer<typeof PocpRequest>;
export const PocpAnswer = z.object({ recommendedAction: MpsAction, mpsCommitmentHash: Bytes32 });
export type PocpAnswer = z.infer<typeof PocpAnswer>;

/** A signal seller the ENS firewall reports ACTIVE, and its ask. */
export interface SignalSeller {
  agentId: number;
  priceUsdc6: bigint;
}

/** metabolic-core's proof-of-competence, bound to the daemon's rng, clock and quantum core. */
export interface PocpPorts {
  /** `pocpChallenge(rng, nowMs())`. */
  challenge(): { issuedAtMs: number; market: MarketState; swapSizeNorm: number };
  /** `gradePocp(challenge, answer, receivedAtMs, quantum)`. */
  grade(challenge: ReturnType<PocpPorts["challenge"]>, answer: PocpAnswer, receivedAtMs: number): Promise<{ passed: boolean; latencyMs: number }>;
  nowMs(): number;
  /** Feeds `gateUpgrade`: the agent may now be scored into `targetTier`, or not. */
  recordResult(agentId: number, targetTier: PocpRequest["targetTier"], passed: boolean): Promise<void>;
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
  /** The x402 upstream (decision 012), or null when none is configured. */
  systemTwo: SystemTwo | null;
  /** True while the budget breaker holds Eco/Demo mode: no LLM spend. */
  ecoMode(): boolean;
  pocp: PocpPorts;
  /** Errors after the payer's money moved (a failed handler, refund or ledger write): the daemon logs them. */
  reportError(error: Error): void;
}

/** What a handler did: who the payment is logged under and, for a Lüders query, its report and seller. */
interface Served {
  agentId: number;
  response: Record<string, unknown>;
  luders?: { sellerAgentId: number; report: LudersReport; penalize: boolean };
}

type Params = Record<string, string>;

interface PaidRoute<T> {
  path: string;
  body: z.ZodType<T>;
  /** The price for this request, or null when the route has nothing to sell (404, before any quote). */
  price(req: T, params: Params): Promise<bigint | null>;
  handle(req: T, paid: PaidCall, params: Params): Promise<Served>;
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
    price: async (_req, params) => (await seller(params.label))?.priceUsdc6 ?? null,
    handle: async (req, paid, params) => {
      const s = await seller(params.label);
      if (!s) throw new Error(`x402 gateway: signal seller ${params.label} vanished after payment`);
      const report = LudersReport.parse(await deps.querySignal(s, req, paid));
      return { agentId: s.agentId, response: { report }, luders: { sellerAgentId: s.agentId, report, penalize: true } };
    },
  });
}

function llmRoute(deps: GatewayDeps) {
  const prices = { FAST: X402_PRICE_USDC6.LLM_FAST, FRONTIER: X402_PRICE_USDC6.LLM_FRONTIER } as const;
  return route({
    path: X402_ROUTES.LLM,
    body: LlmRequest,
    // No upstream, or Eco/Demo: nothing to sell. The worker falls back to its own $0 System-1 instead of paying for it.
    price: async (req) => (deps.systemTwo && !deps.ecoMode() ? prices[req.tier] : null),
    handle: async (req) => {
      if (!deps.systemTwo) throw new Error("x402 gateway: System-2 was unconfigured after payment");
      const decision = SystemOneDecision.parse(await deps.systemTwo(req.tier, req.input));
      return { agentId: req.agentId, response: { brain: "SYSTEM_TWO", decision } };
    },
  });
}

/** One paid challenge per call; its answer arrives on a free route and is graded once. */
class PocpDesk {
  readonly #open = new Map<string, { req: PocpRequest; challenge: ReturnType<PocpPorts["challenge"]> }>();
  constructor(private readonly ports: PocpPorts) {}

  issue(req: PocpRequest) {
    const now = this.ports.nowMs();
    // Abandoned challenges would pile up: drop any a full epoch old (long past the 500 ms deadline).
    for (const [id, c] of this.#open) if (now - c.challenge.issuedAtMs > CEO.EPOCH_MS) this.#open.delete(id);
    const challengeId = randomUUID();
    const challenge = this.ports.challenge();
    this.#open.set(challengeId, { req, challenge });
    return { challengeId, ...challenge };
  }

  /** Grades and forgets the challenge, so a replayed answer finds nothing; null when unknown. */
  async answer(challengeId: string, answer: PocpAnswer, receivedAtMs: number) {
    const open = this.#open.get(challengeId);
    if (!open) return null;
    this.#open.delete(challengeId);
    return { req: open.req, ...(await this.ports.grade(open.challenge, answer, receivedAtMs)) };
  }
}

/** Builds the gateway; fetches the facilitator's supported kinds first, so a facilitator that is down fails boot. */
export async function createX402GatewayRouter(deps: GatewayDeps): Promise<Router> {
  const desk = new PocpDesk(deps.pocp);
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
    llmRoute(deps),
    route({
      path: X402_ROUTES.POCP_CHALLENGE,
      body: PocpRequest,
      price: fixed(X402_PRICE_USDC6.POCP_CHALLENGE),
      handle: async (req) => ({ agentId: req.agentId, response: { ...desk.issue(req), deadlineMs: POCP.DEADLINE_MS } }),
    }),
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
  router.post(X402_ROUTES.POCP_ANSWER, async (req, res) => {
    const receivedAtMs = deps.pocp.nowMs();
    const answer = PocpAnswer.safeParse(req.body);
    if (!answer.success) {
      res.status(400).json({ error: "invalid answer", issues: answer.error.issues });
      return;
    }
    const graded = await desk.answer(req.params.challengeId, answer.data, receivedAtMs);
    if (!graded) {
      res.status(404).json({ error: "no open challenge with this id" });
      return;
    }
    const { req: { agentId, targetTier }, passed, latencyMs } = graded;
    await deps.pocp.recordResult(agentId, targetTier, passed);
    const { port, topicId, clockSec } = deps.ledger;
    await publishLedgerMessage(port, topicId, { v: 1, ts: clockSec(), agentId, type: "POCP_RESULT", targetTier, passed, latencyMs })
      .catch((e: unknown) => deps.reportError(asError(e, `x402 gateway: ledger write for PoCP of agent ${agentId}`)));
    res.json({ passed, latencyMs });
  });
  for (const r of routes) {
    router.post(r.path, async (req, res) => {
      // Parse and price before charging: a malformed request or an unknown seller is refused for free.
      const parsed = r.body.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid request body", issues: parsed.error.issues });
        return;
      }
      const priceUsdc6 = await r.price(parsed.data, req.params as Params);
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
    served = await r.handle(body, paid, req.params as Params);
  } catch (e) {
    deps.reportError(asError(e, `x402 gateway: ${path} failed after settling ${paid.hederaTx}`));
    const refund = await refundPayer(deps, paid, priceUsdc6);
    res.status(500).json({ error: "handler failed after payment settled", hederaTx: paid.hederaTx, refund: refund && publicRefund(refund) });
    return;
  }
  const { port, topicId, clockSec } = deps.ledger;
  // The payment is settled; its HCS receipt (1–2 s on testnet) is our audit trail, not the buyer's wait. A PoCP
  // challenge's 500 ms deadline starts in the handler, so answering after this write failed every live PoCP.
  const logged = publishLedgerMessage(port, topicId, {
    v: 1, ts: clockSec(), agentId: served.agentId, type: "X402_PAYMENT",
    route: path, amountUsdc: priceUsdc6.toString(), payTo: port.ceoAccountId, hederaTx: paid.hederaTx,
  }).catch((e: unknown) => deps.reportError(asError(e, `x402 gateway: ledger write for ${paid.hederaTx}`)));
  const refund = served.luders?.report.isStaleSlaViolation ? await refundStale(deps, path, paid, priceUsdc6, served.luders) : undefined;
  res.json(refund === undefined ? served.response : { ...served.response, refund });
  await logged;
}

interface Refund {
  hederaTx: string;
  amountUsdc6: bigint;
  payer: string;
}
const publicRefund = (r: Refund) => ({ hederaTx: r.hederaTx, amountUsdc6: r.amountUsdc6.toString() });

/** Returns the full price from the CEO to the payer, once per payment; null (reported) if it cannot. */
async function refundPayer(deps: GatewayDeps, paid: PaidCall, amountUsdc6: bigint): Promise<Refund | null> {
  const { port, journal, options } = deps.ledger;
  try {
    const payer = HederaEntityId.parse(paid.payer);
    const hederaTx = await transferOnce(port, journal, `refund:${paid.hederaTx}`, {
      from: port.ceoAccountId, to: payer, amountUsdc6, signers: [], memo: "ghostdesk x402 refund",
    }, options);
    return { hederaTx, amountUsdc6, payer };
  } catch (e) {
    deps.reportError(asError(e, `x402 gateway: refund of ${paid.hederaTx}`));
    return null;
  }
}

/** Decision 013: a Lüders query that revealed nothing is refunded and logged; a stale signal's seller is penalized. */
async function refundStale(deps: GatewayDeps, route: string, paid: PaidCall, priceUsdc6: bigint, luders: NonNullable<Served["luders"]>) {
  if (luders.penalize) {
    await deps.penalizeSeller(luders.sellerAgentId).catch((e: unknown) => deps.reportError(asError(e, `x402 gateway: penalty for seller ${luders.sellerAgentId}`)));
  }
  const refund = await refundPayer(deps, paid, priceUsdc6);
  if (!refund) return null;
  const { port, topicId, clockSec } = deps.ledger;
  await publishLedgerMessage(port, topicId, {
    v: 1, ts: clockSec(), agentId: luders.sellerAgentId, type: "LUDERS_REFUND",
    route, payer: refund.payer, refundedUsdc: refund.amountUsdc6.toString(), deltaS: luders.report.deltaS, hederaTx: refund.hederaTx,
  }).catch((e: unknown) => deps.reportError(asError(e, `x402 gateway: ledger write for refund ${refund.hederaTx}`)));
  return publicRefund(refund);
}

function send(res: Response, response: HTTPResponseInstructions) {
  res.status(response.status).set(response.headers).json(response.body ?? {});
}

function asError(e: unknown, context: string): Error {
  return new Error(`${context}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
}

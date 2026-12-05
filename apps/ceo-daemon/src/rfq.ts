// The A-AMM RFQ bus (M4.10): when a backrun opens, only Prime (AAA/AA) workers may quote, and only before the
// deadline. The best edge wins the right to execute; no quote in time means the plain v4 path. Every auction goes
// out on the WsEvent stream.
import { isPrime } from "@ghostdesk/metabolic-core";
import { REBATE, RFQ } from "@ghostdesk/shared";
import type { WsBus } from "./bus";

export interface RfqOpportunity {
  rfqId: string;
  sizeUsdc6: bigint;
  toxicityScore: number;
}

export interface RfqBidder {
  agentId: number;
  creditScore: number;
  /** The edge (bps) the worker commits to, or null to pass. */
  quote(o: RfqOpportunity): Promise<number | null>;
}

export interface RfqAward {
  agentId: number;
  edgeBps: number;
}

const late = Symbol("late");

/** Runs one auction; null means nobody Prime quoted in time and the caller takes the plain v4 path. */
export async function runRfq(bus: WsBus, o: RfqOpportunity, bidders: readonly RfqBidder[], windowMs: number = RFQ.WINDOW_MS): Promise<RfqAward | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<typeof late>((resolve) => (timer = setTimeout(() => resolve(late), windowMs)));
  // A bidder that throws simply did not quote; one bad worker must not cancel the auction.
  const answers = await Promise.all(
    bidders.filter((b) => isPrime(b.creditScore)).map(async (b) => {
      const edge = await Promise.race([b.quote(o).catch(() => null), deadline]);
      return edge === late || edge === null || !(edge > 0 && edge <= REBATE.BPS_DENOMINATOR) ? null : { agentId: b.agentId, edgeBps: Math.floor(edge) };
    }),
  );
  clearTimeout(timer);
  const quotes = answers.filter((q): q is RfqAward => q !== null);
  const best = quotes.reduce<RfqAward | null>((w, q) => (!w || q.edgeBps > w.edgeBps || (q.edgeBps === w.edgeBps && q.agentId < w.agentId) ? q : w), null);
  bus.publish({ type: "RFQ", rfqId: o.rfqId, outcome: best ? "AWARDED" : "FALLBACK", quotes: quotes.length, agentId: best?.agentId ?? null, edgeBps: best?.edgeBps ?? null });
  return best;
}

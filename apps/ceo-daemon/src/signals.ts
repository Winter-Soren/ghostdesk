// The x402 signal route (`/api/x402/:label/signal`): which spawned worker sells under a label, and at what ask.
import type { SignalSeller } from "@ghostdesk/hedera-economy";
import type { SurvivalMode } from "@ghostdesk/metabolic-core";
import { X402_PRICE_USDC6 } from "@ghostdesk/shared";
import type { Store } from "./store";

/** A SIGNAL_SELLER the ENS firewall admits; a seller in AUSTERITY raises its ask. Anyone else: null (404, no quote). */
export async function signalSeller(
  store: Store,
  admits: (label: string) => Promise<boolean>,
  mode: (agentId: number) => Promise<SurvivalMode>,
  label: string,
): Promise<SignalSeller | null> {
  const a = store.agentByLabel(label);
  if (!a || a.genome.role !== "SIGNAL_SELLER" || !(await admits(label))) return null;
  const priceUsdc6 = (await mode(a.agentId)) === "AUSTERITY" ? X402_PRICE_USDC6.SIGNAL_AUSTERITY : X402_PRICE_USDC6.SIGNAL_MIN;
  return { agentId: a.agentId, priceUsdc6 };
}

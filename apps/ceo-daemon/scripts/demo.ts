// M5.1 one-command demo: runs the firm's story against a running ceo-daemon and exits non-zero on the first step
// whose evidence does not show up. Needs no secret: it calls the daemon's control API, reads the HCS topic from the
// public mirror node, and the backrun receipt from the public EVM RPC.
// Run from the repo root with the daemon up: pnpm --filter @ghostdesk/ceo-daemon demo
import { createMirrorClient, readLedger, type LedgerEntry } from "@ghostdesk/hedera-economy";
import { loadQuantumCore } from "@ghostdesk/quantum-core";
import { deployments, WsEvent } from "@ghostdesk/shared";
import { createPublicClient, http, type Hex } from "viem";
import WebSocket from "ws";
import { z } from "zod";
import { DemoStepError, runDemo, type StepResult } from "../src/demo";
import { EVM_TX_TIMEOUT_MS } from "../src/evm";
import { WS_PATH } from "../src/server";
import { parseRelayReceipt } from "../src/relayer";

/** A spawn waits on several chain transactions (the terminal allows the same). */
const CONTROL_TIMEOUT_MS = 300_000;
const HEALTH_TIMEOUT_MS = 10_000;
const EVM_EXPLORERS: Record<number, string> = { 84532: "https://sepolia.basescan.org", 8453: "https://basescan.org" };

const env = z.object({ NEXT_PUBLIC_CEO_API_URL: z.url(), EVM_RPC_URL: z.url() }).safeParse(process.env);
if (!env.success) throw new Error(`demo: missing or malformed ${[...new Set(env.error.issues.map((i) => String(i.path[0])))].join(", ")} (see .env.example)`);
const api = env.data.NEXT_PUBLIC_CEO_API_URL.replace(/\/+$/, "");

const healthRes = await fetch(`${api}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) }).catch((e: Error) => {
  throw new Error(`demo: ceo-daemon is not answering at ${api} (${e.message}); start it first: pnpm --filter @ghostdesk/ceo-daemon start`);
});
const health = z.object({ topicId: z.string().min(1), network: z.enum(["mainnet", "testnet"]) }).parse(await healthRes.json());
const mirror = createMirrorClient(`https://${health.network}.mirrornode.hedera.com`);
const evm = createPublicClient({ transport: http(env.data.EVM_RPC_URL, { timeout: EVM_TX_TIMEOUT_MS }) });
const core = await loadQuantumCore();

// One ENTROPY_TICK per finished epoch: the demo's waits count these, not nominal epochs. The replay's old ticks only
// raise the starting count. A dropped socket stops the count, and the waits' wall-clock cap then fails the step.
let epochs = 0;
let finished = false;
const socket = new WebSocket(`${api.replace(/^http/, "ws")}${WS_PATH}`);
socket.on("message", (frame) => {
  const event = WsEvent.safeParse(JSON.parse(String(frame)));
  if (event.success && event.data.type === "ENTROPY_TICK") epochs++;
});
socket.on("close", () => finished || console.log("  /ws closed: epochs are no longer counted"));
await new Promise<void>((ok, fail) => (socket.once("open", ok), socket.once("error", fail)));

const entries: LedgerEntry[] = [];
let lastSequence = 0;
async function ledger(): Promise<readonly LedgerEntry[]> {
  for (;;) {
    const page = await readLedger(mirror, health.topicId, lastSequence);
    if (page.lastSequence === lastSequence) return entries;
    entries.push(...page.entries);
    lastSequence = page.lastSequence;
  }
}

const hashscan = (txId: string) => `https://hashscan.io/${health.network}/transaction/${txId}`;
const evmTxUrl = (tx: string) => `${EVM_EXPLORERS[deployments.evm.chainId] ?? `chain ${deployments.evm.chainId}`}/tx/${tx}`;
const print = (r: StepResult) => {
  console.log(`✓ ${r.step.padEnd(20)} ${r.detail}`);
  if (r.evmTx) console.log(`  ${"".padEnd(20)} ${evmTxUrl(r.evmTx)}`);
  if (r.hederaTx) console.log(`  ${"".padEnd(20)} ${hashscan(r.hederaTx)}`);
};

console.log(`ghost-desk demo against ${api}, ledger topic ${health.topicId} (https://hashscan.io/${health.network}/topic/${health.topicId})`);
try {
  await runDemo({
    async control(path, body) {
      const res = await fetch(`${api}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(CONTROL_TIMEOUT_MS) });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    ledger,
    labFrames: () => core.labCmosFrames(),
    async relayReceipt(evmTx: Hex) {
      return parseRelayReceipt(evmTx, (await evm.getTransactionReceipt({ hash: evmTx })).logs);
    },
    epochsSeen: () => epochs,
    sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    nowMs: Date.now,
    log: (line) => console.log(`  ${line}`),
  }, print);
  console.log("demo complete: every step is on the ledger");
} catch (e) {
  console.error(e instanceof DemoStepError ? `✗ ${e.message}` : `✗ demo aborted: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  finished = true;
  socket.close();
}

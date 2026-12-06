// In-memory EvmPort and a full daemon rig over the library fakes (FakeHedera, FakeEns, MockQuantumCore).
import { FakeEns } from "@ghostdesk/ens-fleet";
import { FakeHedera, MemoryJournal, type LedgerContext } from "@ghostdesk/hedera-economy";
import { HcsLedgerMessage, MockQuantumCore, type WotsRelayRequest, type WsEvent } from "@ghostdesk/shared";
import type { Hex } from "viem";
import { WsBus } from "../src/bus";
import type { EvmPort, MevRebate } from "../src/evm";
import type { RouteQuote } from "../src/gap";
import type { RelayOutcome } from "../src/relayer";
import { stateDbKey } from "../src/sealed";
import type { SpawnDeps } from "../src/spawn";
import { Store } from "../src/store";
import { TEST_EVM_KEY } from "./fixtures";

export const CEO = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

export class FakeEvm implements EvmPort {
  identities = new Map<number, string | null>();
  roots = new Map<number, Hex>();
  balances = new Map<number, bigint>();
  /** Plenty by default; a test lowers it to run the CEO dry. */
  ceoUsdc = 10n ** 12n;
  calls: string[] = [];
  /** Base Sepolia's route prices right after a whale dump, over its pools' liquidity (read 2026-12-06): an open gap. */
  quote: RouteQuote = {
    entrySqrtPriceX96: 97_714_337_776_704_302_148_772_271_184n, exitSqrtPriceX96: 88_702_438_266_751_378_874_568_520_685n,
    entryLiquidity: 15_433_845n, exitLiquidity: 23_150_767n, primeFeePips: 250,
  };
  private tx = 0;

  next(what: string): Hex {
    this.calls.push(what);
    return `0x${(++this.tx).toString(16).padStart(64, "0")}`;
  }
  async registerIdentity(agentUri: string) {
    const agentId = this.identities.size + 1;
    this.identities.set(agentId, agentUri);
    return { agentId, tx: this.next("register") };
  }
  async agentUri(agentId: number) {
    return this.identities.get(agentId) ?? null;
  }
  async vaultRoot(agentId: number) {
    return this.roots.get(agentId) ?? null;
  }
  async createVault(agentId: number, root: Hex) {
    if (this.roots.has(agentId)) throw new Error("VaultExists");
    this.roots.set(agentId, root);
    return this.next("createVault");
  }
  async deposit(agentId: number, amount: bigint) {
    this.balances.set(agentId, (this.balances.get(agentId) ?? 0n) + amount);
    return this.next("deposit");
  }
  async ceoUsdc6() {
    return this.ceoUsdc;
  }
  async vaultBalanceUsdc6(agentId: number) {
    return this.balances.get(agentId) ?? 0n;
  }
  async burnedLeaves(agentId: number) {
    let bits = 0n;
    for (const key of this.burned.keys()) {
      const [agent, leaf] = key.split("/").map(Number);
      if (agent === agentId && leaf !== undefined) bits |= 1n << BigInt(leaf);
    }
    return bits;
  }
  async guillotineVault(agentId: number) {
    this.frozen.add(agentId);
    this.balances.set(agentId, 0n);
    return this.next("guillotine");
  }
  async retire(agentId: number) {
    if (!this.identities.get(agentId)) throw new Error(`ERC721NonexistentToken(${agentId})`);
    this.identities.set(agentId, null);
    return this.next("retire");
  }
  dumps: bigint[] = [];
  async whaleDump(_route: unknown, amountToken6: bigint) {
    this.dumps.push(amountToken6);
    return this.next("whale-dump");
  }
  head = 0n;
  /** MevRebated logs by block. */
  logs: { block: bigint; rebate: MevRebate }[] = [];
  ranges: [bigint, bigint][] = [];
  async headBlock() {
    return this.head;
  }
  async routeQuote() {
    return this.quote;
  }
  async mevRebates(from: bigint, to: bigint) {
    this.ranges.push([from, to]);
    return this.logs.filter((l) => l.block >= from && l.block <= to).map((l) => l.rebate);
  }
  /** Mirrors QAgentMerkleVault: a burned leaf replayed with the same intent reverts; with a new one, it freezes. */
  burned = new Map<string, Hex>();
  frozen = new Set<number>();
  async executeWithWots({ intent }: WotsRelayRequest): Promise<RelayOutcome> {
    if (this.frozen.has(intent.agentId)) throw new Error(`VaultFrozen(${intent.agentId})`);
    const leaf = `${intent.agentId}/${intent.leafIndex}`;
    const spent = this.burned.get(leaf);
    if (spent === intent.intentHash) throw new Error(`LeafAlreadyBurned(${leaf})`);
    const tx = this.next("executeWithWots");
    if (spent) {
      this.frozen.add(intent.agentId);
      return { kind: "CLONE_FROZEN", tx, agentId: intent.agentId, leafIndex: intent.leafIndex };
    }
    this.burned.set(leaf, intent.intentHash);
    return { kind: "EXECUTED", tx, returnedUsdc6: BigInt(intent.spendAmount), rebate: null };
  }
}

export function rig() {
  const hedera = new FakeHedera(10_000_000n);
  const store = new Store(":memory:", stateDbKey(TEST_EVM_KEY));
  const ledger: LedgerContext = { port: hedera, journal: store, topicId: "0.0.500", clockSec: () => 1_000 };
  hedera.topics.set("0.0.500", []);
  const bus = new WsBus();
  const events: WsEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const evm = new FakeEvm();
  const ens = new FakeEns(CEO);
  let room = true;
  const deps: SpawnDeps = {
    quantum: new MockQuantumCore(), evm, ens, ledger, store, bus, ceo: CEO, parent: "ghostdesk.eth",
    publicUrl: "https://desk.example", nowSec: () => 1_000, hasRoom: () => room,
  };
  const hcs = () => (hedera.topics.get("0.0.500") ?? []).map((m) => HcsLedgerMessage.parse(JSON.parse(new TextDecoder().decode(m))));
  return { deps, hedera, store, evm, ens, events, hcs, fill: () => (room = false), journal: new MemoryJournal() };
}

// In-memory EnsPort: same contract as the ENSv2 adapter, counts transactions so tests can prove idempotency.
import type { Address, Hex } from "viem";
import type { EnsPort } from "./port";

export class FakeEns implements EnsPort {
  readonly owners = new Map<string, Address>();
  readonly texts = new Map<string, Map<string, string>>();
  txCount = 0;

  constructor(private readonly ceo: Address) {}

  async subnameOwner(label: string): Promise<Address | null> {
    return this.owners.get(label) ?? null;
  }

  async registerSubname(label: string): Promise<Hex> {
    if (this.owners.has(label)) throw new Error(`fake ens: ${label} is already registered`);
    this.owners.set(label, this.ceo);
    return this.tx();
  }

  async readTexts(name: string, keys: readonly string[]): Promise<Record<string, string>> {
    const set = this.texts.get(name);
    return Object.fromEntries(keys.map((k) => [k, set?.get(k) ?? ""]));
  }

  async writeTexts(name: string, entries: Readonly<Record<string, string>>): Promise<Hex> {
    const set = this.texts.get(name) ?? new Map<string, string>();
    for (const [k, v] of Object.entries(entries)) set.set(k, v);
    this.texts.set(name, set);
    return this.tx();
  }

  async unregisterSubname(label: string): Promise<Hex> {
    if (!this.owners.delete(label)) throw new Error(`fake ens: ${label} is not registered`);
    return this.tx();
  }

  private tx(): Hex {
    this.txCount += 1;
    return `0x${this.txCount.toString(16).padStart(64, "0")}`;
  }
}

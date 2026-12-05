// EnsPort: what ens-fleet does on ENS, in domain terms. `createViemEnsPort` is the real adapter (ENSv2 UserRegistry +
// PermissionedResolver), `FakeEns` the in-memory one tests use (ENGINEERING.md §3, ports and adapters).
import type { Address, Hex } from "viem";

export interface EnsPort {
  /** Owner of `<label>` in the fleet's subregistry, or null when it is not registered (or expired). */
  subnameOwner(label: string): Promise<Address | null>;
  /** Registers `<label>` to the CEO with the fleet resolver; resolves once mined. */
  registerSubname(label: string): Promise<Hex>;
  /** Current values of `keys` on `name` (the full name); an unset key reads as "". */
  readTexts(name: string, keys: readonly string[]): Promise<Record<string, string>>;
  /** Sets every entry on `name` in one transaction; resolves once mined. */
  writeTexts(name: string, entries: Readonly<Record<string, string>>): Promise<Hex>;
  /** Burns `<label>` from the fleet's subregistry; resolves once mined. */
  unregisterSubname(label: string): Promise<Hex>;
}

// Provision one agent's name: register it if missing, then write only the records that differ. Safe to re-run.
import type { Address, Hex } from "viem";
import type { EnsPort } from "./port";

export interface Provisioned {
  name: string;
  registered: boolean;
  /** Keys this call wrote; empty when the name already matched. */
  written: string[];
  txHashes: Hex[];
}

export async function provisionSubname(
  port: EnsPort,
  ceo: Address,
  label: string,
  parent: string,
  records: Readonly<Record<string, string>>,
): Promise<Provisioned> {
  const name = `${label}.${parent}`;
  const txHashes: Hex[] = [];
  const owner = await port.subnameOwner(label);
  if (owner && owner.toLowerCase() !== ceo.toLowerCase()) throw new Error(`ens-fleet: ${name} is held by ${owner}, not the CEO`);
  if (!owner) txHashes.push(await port.registerSubname(label));

  // shortcut: a load-balanced RPC lagging a block behind our last write can rewrite unchanged keys (same values, one
  // extra tx); pin reads to the write's block if gas ever matters.
  const current = await port.readTexts(name, Object.keys(records));
  const changed = Object.fromEntries(Object.entries(records).filter(([k, v]) => current[k] !== v));
  const written = Object.keys(changed);
  if (written.length > 0) txHashes.push(await port.writeTexts(name, changed));
  return { name, registered: !owner, written, txHashes };
}

// The ENS half of the guillotine (decision 014 §6): stamp TERMINATED and drop the endpoint, then burn the name.
// Each step checks state first, so a retry after a crash finishes the job without repeating a done step.
import { ENS_RECORDS as K } from "@ghostdesk/shared";
import type { Hex } from "viem";
import type { EnsPort } from "./port";

export async function revokeSubname(port: EnsPort, label: string, parent: string): Promise<Hex[]> {
  if (!(await port.subnameOwner(label))) return [];
  const name = `${label}.${parent}`;
  const txHashes: Hex[] = [];
  const current = await port.readTexts(name, [K.AGENT_STATUS, K.AGENT_ENDPOINT_A2A]);
  if (current[K.AGENT_STATUS] !== "TERMINATED" || current[K.AGENT_ENDPOINT_A2A] !== "") {
    txHashes.push(await port.writeTexts(name, { [K.AGENT_STATUS]: "TERMINATED", [K.AGENT_ENDPOINT_A2A]: "" }));
  }
  txHashes.push(await port.unregisterSubname(label));
  return txHashes;
}

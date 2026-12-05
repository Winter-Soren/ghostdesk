// ENSIP-25 ↔ ERC-8004, both ways: the name's agent-registration record names the agentId, and the agent's
// registration file (its ERC-8004 tokenURI) names the ENS name as a service.
import { ENS_RECORDS as K, ERC8004 } from "@ghostdesk/shared";
import { z } from "zod";
import type { EnsPort } from "./port";
import { agentRegistrationKey } from "./records";

const DATA_URI_PREFIX = "data:application/json;base64,";

const RegistrationFile = z.object({
  type: z.literal(ERC8004.REGISTRATION_TYPE),
  name: z.string(),
  services: z.array(z.object({ name: z.string(), endpoint: z.string() })),
});

/** The agent's ERC-8004 registration file as an on-chain data URI, listing its ENS name and A2A card. */
export function registrationUri(ensName: string, a2aUrl: string): string {
  const file = {
    type: ERC8004.REGISTRATION_TYPE,
    name: ensName,
    services: [
      { name: "ENS", endpoint: ensName, version: ERC8004.SERVICE_VERSION },
      { name: "A2A", endpoint: a2aUrl, version: ERC8004.SERVICE_VERSION },
    ],
  };
  return `${DATA_URI_PREFIX}${Buffer.from(JSON.stringify(file)).toString("base64")}`;
}

/** The ENS service named in a registration URI, or null if the URI is not one of ours or is malformed. */
export function ensNameInRegistration(uri: string): string | null {
  if (!uri.startsWith(DATA_URI_PREFIX)) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(uri.slice(DATA_URI_PREFIX.length), "base64").toString("utf8"));
  } catch {
    // A tokenURI anyone could have set: unparseable means unlinked, not an error.
    return null;
  }
  const file = RegistrationFile.safeParse(json);
  return file.success ? (file.data.services.find((s) => s.name === "ENS")?.endpoint ?? null) : null;
}

export interface LinkCheck {
  ensToRegistry: boolean;
  registryToEns: boolean;
}

/** Both directions of the link for `label` ↔ `agentId`; `agentUri` reads the identity's tokenURI (null if burned). */
export async function verifyAgentLink(
  port: EnsPort,
  parent: string,
  label: string,
  agentId: number,
  registry: { chainId: number; address: string },
  agentUri: (agentId: number) => Promise<string | null>,
): Promise<LinkCheck> {
  const name = `${label}.${parent}`;
  const key = agentRegistrationKey(registry, agentId);
  const [texts, uri] = await Promise.all([port.readTexts(name, [key]), agentUri(agentId)]);
  return { ensToRegistry: texts[key] === K.AGENT_REGISTRATION_VALUE, registryToEns: uri !== null && ensNameInRegistration(uri) === name };
}

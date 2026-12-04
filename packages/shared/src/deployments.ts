// Placeholder until dev2's Deploy.s.sol writes real values (M2.6). Validated at import: fail loud.
import raw from "../deployments.json";
import { DeploymentsConfig } from "./schemas";

export const deployments: DeploymentsConfig = DeploymentsConfig.parse(raw);

/** Throws with the contract name when it is not deployed yet. */
export function requireContract(name: keyof DeploymentsConfig["evm"]["contracts"]): `0x${string}` {
  const addr = deployments.evm.contracts[name];
  if (!addr) throw new Error(`deployments.json: ${name} is not deployed on chain ${deployments.evm.chainId}`);
  return addr;
}

// qpuSigner (M1.6): signs EntropyAttestations that EntropyRebateHook (M2.5) checks with EIP-712.
// Server-only: holds a key, so it is a separate entry point and never part of the browser bundle.
import {
  Address,
  Bytes32,
  EntropyAttestation,
  PROJECT,
  UnixSeconds,
  type EntropyReport,
  type IQuantumCore,
} from "@ghostdesk/shared";
import { concat, keccak256, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

/** EIP-712 domain name and version. EntropyRebateHook must use the same; chainId and verifyingContract come from deployments.json. */
export const ATTESTATION_DOMAIN = { name: "GhostDesk EntropyRebateHook", version: "1" } as const;

/** `EntropyAttestation(uint256 entropyWad,uint256 relativeEntWad,uint8 toxicityScore,bytes32 mpsCommitmentHash,uint64 timestamp)` */
export const ATTESTATION_TYPES = {
  EntropyAttestation: [
    { name: "entropyWad", type: "uint256" },
    { name: "relativeEntWad", type: "uint256" },
    { name: "toxicityScore", type: "uint8" },
    { name: "mpsCommitmentHash", type: "bytes32" },
    { name: "timestamp", type: "uint64" },
  ],
} as const;

/** `keccak256(abi.encodePacked(uint256 ceoKey, string QPU_SIGNER_TAG))`, the same derivation as Deploy.s.sol. */
export function deriveQpuSignerKey(ceoPrivateKey: Hex): Hex {
  return keccak256(concat([Bytes32.parse(ceoPrivateKey), toHex(PROJECT.QPU_SIGNER_TAG)]));
}

export interface QpuSignerConfig {
  /** CEO_EVM_PRIVATE_KEY. Used once to derive the signer key, never stored or logged. */
  ceoPrivateKey: Hex;
  chainId: number;
  /** EntropyRebateHook address from deployments.json. */
  verifyingContract: Hex;
}

/** Market inputs besides the density-matrix report; both in 0..1. */
export interface MarketSignal {
  swapSizeNorm: number;
  poolImbalance: number;
}

export interface QpuSigner {
  address: Hex;
  /** Scores the report through the MPS and signs the result. `timestamp` is injected (unix seconds). */
  attest(report: EntropyReport, market: MarketSignal, timestamp: number): Promise<EntropyAttestation>;
}

export function createQpuSigner(core: IQuantumCore, config: QpuSignerConfig): QpuSigner {
  const account = privateKeyToAccount(deriveQpuSignerKey(config.ceoPrivateKey));
  const domain = {
    ...ATTESTATION_DOMAIN,
    chainId: config.chainId,
    verifyingContract: Address.parse(config.verifyingContract),
  };

  return {
    address: account.address,
    async attest(report, market, timestamp) {
      // The MPS sees the same entropy and gap that get signed, so the commitment binds them.
      const risk = await core.mpsRisk({ ...market, entropy: report.entropy, coherenceGap: report.coherenceGap });
      const message = {
        entropyWad: BigInt(report.entropyWad),
        relativeEntWad: BigInt(report.relativeEntWad),
        toxicityScore: risk.toxicityScore,
        mpsCommitmentHash: risk.mpsCommitmentHash,
        timestamp: BigInt(UnixSeconds.parse(timestamp)),
      };
      const signature = await account.signTypedData({
        domain,
        types: ATTESTATION_TYPES,
        primaryType: "EntropyAttestation",
        message,
      });
      return EntropyAttestation.parse({
        entropyWad: report.entropyWad,
        relativeEntWad: report.relativeEntWad,
        toxicityScore: risk.toxicityScore,
        mpsCommitmentHash: risk.mpsCommitmentHash,
        timestamp,
        signer: account.address,
        signature,
      });
    },
  };
}

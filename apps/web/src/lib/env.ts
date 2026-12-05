// Public browser config, read once here (Next inlines NEXT_PUBLIC_* at build time).
// The URLs default to a local ceo-daemon on CEO.DAEMON_PORT, the Hedera network to mainnet; none is a secret.
import { CEO, deployments, HederaNetwork } from "@ghostdesk/shared";

export const CEO_API_URL = process.env.NEXT_PUBLIC_CEO_API_URL ?? `http://localhost:${CEO.DAEMON_PORT}`;
export const CEO_WS_URL = process.env.NEXT_PUBLIC_CEO_WS_URL ?? `ws://localhost:${CEO.DAEMON_PORT}/ws`;
export const HEDERA_NETWORK = HederaNetwork.parse(process.env.NEXT_PUBLIC_HEDERA_NETWORK ?? "mainnet");
export const hederaDeployment = deployments.hedera[HEDERA_NETWORK];

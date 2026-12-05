// One-time CEO account setup on the network HEDERA_NETWORK names: associate that network's Circle USDC (so a faucet
// or exchange can credit it), then print the CEO's HBAR and USDC balances. Safe to re-run.
// Run from the repo root: pnpm --filter @ghostdesk/hedera-economy hedera:setup (needs .env, see README).
import { HEDERA } from "@ghostdesk/shared";
import { associateCeoWithUsdc, createMirrorClient, loadHederaConfig } from "../src/index";

const TINYBAR_PER_HBAR = 1e8;

const config = loadHederaConfig(process.env);
const mirror = createMirrorClient(config.mirrorNodeUrl);
const outcome = await associateCeoWithUsdc(config);
console.log(`${config.network}: CEO ${config.ceoAccountId} ${outcome === "ASSOCIATED" ? "is now associated with" : "already holds"} USDC ${config.usdcTokenId}`);

const account = (await mirror.getJson(`/api/v1/accounts/${config.ceoAccountId}`)) as { balance?: { balance: number } } | null;
const tokens = (await mirror.getJson(`/api/v1/accounts/${config.ceoAccountId}/tokens?token.id=${config.usdcTokenId}`)) as {
  tokens?: { balance: number }[];
} | null;
const hbar = (account?.balance?.balance ?? 0) / TINYBAR_PER_HBAR;
const usdc = (tokens?.tokens?.[0]?.balance ?? 0) / 10 ** HEDERA.USDC_DECIMALS;
console.log(`balances: ${hbar} HBAR, ${usdc} USDC  https://hashscan.io/${config.network}/account/${config.ceoAccountId}`);
if (hbar === 0 || usdc === 0) console.log("fund the empty one before smoke:hedera (README, Quickstart)");

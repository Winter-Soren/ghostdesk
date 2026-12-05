// Fixed public test values, never real keys: Foundry/Anvil account 0 for EVM, a placeholder Hedera key string.
export const TEST_EVM_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
export const TEST_ENV: Record<string, string> = {
  CEO_EVM_PRIVATE_KEY: TEST_EVM_KEY,
  CEO_HEDERA_ACCOUNT_ID: "0.0.1001",
  CEO_HEDERA_PRIVATE_KEY: "test-hedera-key",
  HEDERA_NETWORK: "testnet",
  HEDERA_MIRROR_NODE_URL: "https://testnet.mirrornode.hedera.com",
  X402_FACILITATOR_URL: "https://api.testnet.blocky402.com",
  ENS_RPC_URL: "https://ens.example",
  ENS_CHAIN_ID: "11155111",
  ENS_PARENT_DOMAIN: "ghostdesk.eth",
  EVM_RPC_URL: "https://evm.example",
  EVM_CHAIN_ID: "84532",
  CEO_DAEMON_PORT: "4000",
  GHOSTDESK_DB_PATH: ":memory:",
  NEXT_PUBLIC_CEO_API_URL: "https://desk.example/",
};

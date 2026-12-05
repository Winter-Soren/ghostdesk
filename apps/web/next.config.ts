import type { NextConfig } from "next";

const config: NextConfig = {
  // Workspace packages ship TypeScript source; @ghostdesk/quantum-core's wasm glue loads
  // quantum_core_bg.wasm via `new URL(..., import.meta.url)`, which webpack emits as an asset.
  transpilePackages: ["@ghostdesk/shared", "@ghostdesk/quantum-core"],
  reactStrictMode: true,
  poweredByHeader: false,
  // ENSIP-26 discovery lives at the well-known path; the handler sits under /api.
  rewrites: async () => [{ source: "/.well-known/agent.json", destination: "/api/.well-known/agent.json" }],
};

export default config;

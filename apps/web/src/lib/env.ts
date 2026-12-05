// Public browser config, read once here (Next inlines NEXT_PUBLIC_* at build time).
// Both default to a local ceo-daemon on CEO.DAEMON_PORT; neither is a secret.
import { CEO } from "@ghostdesk/shared";

export const CEO_API_URL = process.env.NEXT_PUBLIC_CEO_API_URL ?? `http://localhost:${CEO.DAEMON_PORT}`;
export const CEO_WS_URL = process.env.NEXT_PUBLIC_CEO_WS_URL ?? `ws://localhost:${CEO.DAEMON_PORT}/ws`;

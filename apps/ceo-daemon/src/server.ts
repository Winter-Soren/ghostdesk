// HTTP + WS on one port: the mounted x402 gateway, the control API, /health, and the WsEvent stream on /ws.
import { createServer } from "node:http";
import express, { type Router } from "express";
import { WebSocketServer } from "ws";
import type { WsBus } from "./bus";

export const WS_PATH = "/ws";
const SERVICE_RESTART = 1012;

export interface ServerDeps {
  bus: WsBus;
  /** Routers mounted at the root, in order: the x402 gateway, the control API. */
  routers: Router[];
  health(): Record<string, unknown>;
  /** Origins allowed to call the control API from a browser (the terminal). */
  corsOrigin: string;
}

export function createDaemonServer(d: ServerDeps) {
  const app = express();
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", d.corsOrigin);
    res.setHeader("Access-Control-Allow-Headers", "content-type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") res.sendStatus(204);
    else next();
  });
  app.get("/health", (_req, res) => {
    res.json({ ok: true, ...d.health() });
  });
  for (const router of d.routers) app.use(router);

  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: WS_PATH });
  wss.on("connection", (socket) => {
    const unsubscribe = d.bus.subscribe((event) => socket.send(JSON.stringify(event)));
    socket.on("close", unsubscribe);
  });
  let closing = false;
  const closeEventStream = () => {
    if (closing) return;
    closing = true;
    for (const socket of wss.clients) socket.close(SERVICE_RESTART, "Firm restarting");
    wss.close();
  };
  server.on("close", closeEventStream);
  return Object.assign(server, { closeEventStream });
}

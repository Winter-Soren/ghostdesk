// Dual-mode transport: stream WsEvents from ceo-daemon when it answers, otherwise run the
// firm in the browser on the real wasm core. Either way the store sees the same events.
import { WsEvent } from "@ghostdesk/shared";
import { useGhostDeskStore, type Commands } from "@/store/useGhostDeskStore";
import { daemonCommands } from "./daemonCommands";
import { CEO_API_URL, CEO_WS_URL } from "./env";
import { decodeMirrorPage, mirrorMessagesUrl } from "./mirrorTape";
import { LIVE, SANDBOX } from "./params";
import { WasmSandboxEngine } from "./sandbox/engine";
import { loadCore } from "./wasmBridge";

const store = () => useGhostDeskStore.getState();
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Resolves an open socket, or undefined if the daemon does not answer within `timeoutMs`. */
function probeDaemon(url: string, timeoutMs: number): Promise<WebSocket | undefined> {
  return new Promise((resolve) => {
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      resolve(undefined); // malformed URL: same as an offline daemon
      return;
    }
    const timer = setTimeout(() => {
      socket.close();
      resolve(undefined);
    }, timeoutMs);
    socket.onopen = () => {
      clearTimeout(timer);
      resolve(socket);
    };
    socket.onerror = () => {
      clearTimeout(timer);
      resolve(undefined);
    };
  });
}

/** Replays the daemon's HCS topic from the Mirror Node onto the tape, then follows it. Returns a stop function. */
function followMirror(): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  void (async () => {
    const health = (await (await fetch(`${CEO_API_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(LIVE.MIRROR_TIMEOUT_MS) })).json()) as { topicId?: string; network?: string; canReinitialize?: boolean };
    if (stopped) return;
    if (!health.topicId || !health.network) throw new Error("ceo-daemon /health names no HCS topic");
    store().setLedgerTopic(health.topicId, health.canReinitialize === true);
    const mirror = `https://${health.network}.mirrornode.hedera.com`;
    let last = 0;
    const poll = async () => {
      if (stopped) return;
      try {
        const res = await fetch(mirrorMessagesUrl(mirror, health.topicId as string, last, LIVE.MIRROR_PAGE), { signal: AbortSignal.timeout(LIVE.MIRROR_TIMEOUT_MS) });
        if (!res.ok) throw new Error(`mirror node answered ${res.status}`);
        const page = decodeMirrorPage(await res.json(), last);
        if (stopped) return;
        last = page.last;
        page.events.forEach((e) => store().dispatch(e));
        for (let i = 0; i < page.rejected; i++) store().rejectEvent();
      } catch (error) {
        console.error({ at: "ghostDeskClient", code: "MIRROR_POLL_FAILED", error: message(error) });
      }
      if (!stopped) timer = setTimeout(poll, LIVE.MIRROR_POLL_MS);
    };
    await poll();
  })().catch((error: unknown) => { if (!stopped) store().fail(`HCS tape unavailable: ${message(error)}`); });
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

function attachDaemon(socket: WebSocket, reconnect: () => void): () => void {
  store().connected("DAEMON", daemonCommands);
  socket.onmessage = (frame) => {
    let parsed: ReturnType<typeof WsEvent.safeParse>;
    try {
      parsed = WsEvent.safeParse(JSON.parse(String(frame.data)));
    } catch (error) {
      console.error({ at: "ghostDeskClient", code: "WS_FRAME_NOT_JSON", error: message(error) });
      store().rejectEvent();
      return;
    }
    if (parsed.success) store().dispatch(parsed.data);
    else {
      console.error({ at: "ghostDeskClient", code: "WS_EVENT_INVALID", issues: parsed.error.issues.slice(0, 3) });
      store().rejectEvent();
    }
  };
  const stopMirror = followMirror();
  socket.onclose = () => {
    stopMirror();
    reconnect();
  };
  return () => {
    stopMirror();
    socket.onclose = null;
    socket.close();
  };
}

/** Starts the sandbox engine on a fixed tick; engine calls run one at a time. */
async function startSandbox(isStopped: () => boolean): Promise<() => void> {
  const engine = new WasmSandboxEngine({
    core: await loadCore(),
    emit: (e) => store().dispatch(e),
    publishEnsRecords: (id, records) => store().setEnsRecords(id, records),
    random: Math.random,
    now: Date.now,
  });
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => T | Promise<T>): Promise<T> => {
    const run = queue.then(task);
    queue = run.catch(() => undefined);
    return run;
  };
  const commands: Commands = {
    genesis: (_frames, seed, leafExpiry) => serial(async () => (await engine.genesis(seed, leafExpiry), [])),
    spawn: (spec) => serial(async () => ({ label: spec.label, agentId: await engine.spawn(spec), txs: [] })),
    injectWhale: () => serial(() => engine.injectWhale()),
    cloneAttack: () => serial(() => engine.cloneAttack()),
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    if (isStopped()) return;
    await serial(() => engine.step()).catch((error: unknown) => store().fail(`sandbox tick failed: ${message(error)}`));
    timer = setTimeout(tick, SANDBOX.TICK_MS);
  };
  store().connected("SANDBOX", commands);
  void tick();
  return () => clearTimeout(timer);
}

/** Connects the terminal to its event source. Returns a stop function (safe under React StrictMode). */
export function startGhostDesk(): () => void {
  let stopped = false;
  let cleanup: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const connect = async (deadline?: number) => {
    const socket = await probeDaemon(CEO_WS_URL, SANDBOX.DAEMON_PROBE_MS);
    if (stopped) return socket?.close();
    if (socket) {
      cleanup = attachDaemon(socket, () => {
        store().reset();
        void connect(Date.now() + LIVE.CONTROL_TIMEOUT_MS);
      });
      return;
    }
    if (deadline !== undefined) {
      if (Date.now() < deadline) retry = setTimeout(() => void connect(deadline), SANDBOX.DAEMON_PROBE_MS);
      else store().fail("Could not reconnect to the live daemon. Reload the console to try again.");
      return;
    }
    cleanup = await startSandbox(() => stopped);
    if (stopped) cleanup();
  };
  store().reset();
  void connect().catch((error: unknown) => { if (!stopped) store().fail(`could not start the quantum core: ${message(error)}`); });
  return () => {
    stopped = true;
    clearTimeout(retry);
    cleanup?.();
  };
}

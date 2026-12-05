// Dual-mode transport: stream WsEvents from ceo-daemon when it answers, otherwise run the
// firm in the browser on the real wasm core. Either way the store sees the same events.
import { WsEvent } from "@ghostdesk/shared";
import { useGhostDeskStore, type Commands } from "@/store/useGhostDeskStore";
import { CEO_WS_URL } from "./env";
import { SANDBOX } from "./params";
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

function attachDaemon(socket: WebSocket) {
  store().connected("DAEMON");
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
  socket.onclose = () => store().fail("ceo-daemon closed the event stream; reload to reconnect or fall back to the sandbox");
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
    genesis: (seed, leafExpiry) => serial(() => engine.genesis(seed, leafExpiry)),
    spawn: (spec) => serial(() => engine.spawn(spec)),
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
  store().reset();
  void probeDaemon(CEO_WS_URL, SANDBOX.DAEMON_PROBE_MS)
    .then(async (socket) => {
      if (stopped) return socket?.close();
      if (socket) {
        attachDaemon(socket);
        cleanup = () => socket.close();
      } else cleanup = await startSandbox(() => stopped);
      if (stopped) cleanup();
    })
    .catch((error: unknown) => store().fail(`could not start the quantum core: ${message(error)}`));
  return () => {
    stopped = true;
    cleanup?.();
  };
}

// The ceo-daemon → apps/web event bus. Every event is WsEvent-validated before it leaves, and the last BUS_REPLAY
// events are replayed to a browser that connects late, so the terminal can rebuild the firm's state.
import { WsEvent } from "@ghostdesk/shared";

export const BUS_REPLAY = 1_000;

export class WsBus {
  private readonly replay: WsEvent[] = [];
  private readonly listeners = new Set<(e: WsEvent) => void>();

  /** Throws on an event outside the schema: a daemon bug, never sent. */
  publish(event: WsEvent): void {
    const valid = WsEvent.parse(event);
    this.replay.push(valid);
    if (this.replay.length > BUS_REPLAY) this.replay.shift();
    for (const listener of this.listeners) listener(valid);
  }

  /** Calls `listener` with the replay, then every new event; returns the unsubscribe. */
  subscribe(listener: (e: WsEvent) => void): () => void {
    for (const e of this.replay) listener(e);
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

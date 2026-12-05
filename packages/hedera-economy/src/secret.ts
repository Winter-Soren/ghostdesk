// Key material that must never reach a log, an HCS message, a JSON body or an error (AGENTS.md §3.3).
import { inspect } from "node:util";

const REDACTED = "[redacted]";

/** Holds a private key string; it prints as [redacted] everywhere and is read only with `reveal()`. */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    if (value.length === 0) throw new Error("secret: empty value");
    this.#value = value;
  }

  /** The raw value, for the one call that signs with it. */
  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }

  [inspect.custom](): string {
    return `Secret(${REDACTED})`;
  }
}

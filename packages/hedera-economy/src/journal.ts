// Durable key → value journal for side effects that must happen once. ceo-daemon backs it with SQLite (M4).
export interface Journal {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

/** In-memory journal for tests and the sandbox. */
export class MemoryJournal implements Journal {
  readonly entries = new Map<string, string>();
  async get(key: string) {
    return this.entries.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.entries.set(key, value);
  }
}

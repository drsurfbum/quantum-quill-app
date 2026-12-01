import { randomUUID } from "node:crypto";
import type { PersonalConnection } from "@shared/assistant-connection";
import type { AssistantRuntime } from "./provider";
import { reject } from "./source";
import type { AssistantUsage } from "./usage";

type Stream = AssistantRuntime["stream"];
type Slot = {
  account: number;
  version: string;
  key?: Buffer;
  testing: boolean;
  stop: AbortController;
  expires: NodeJS.Timeout;
  expiresAt: number;
};
const lifetime = 8 * 60 * 60 * 1000;

/** A single-instance, volatile vault. Session identifiers and keys never enter the usage ledger. */
export class PersonalKeys {
  private readonly sessions = new Map<string, Slot>();
  constructor(
    private makeStream: (key: string, testing: boolean) => Stream,
    private ttl = lifetime,
  ) {}

  endSession(session: string) {
    const slot = this.sessions.get(session);
    if (!slot) return;
    this.sessions.delete(session);
    slot.stop.abort();
    clearTimeout(slot.expires);
    slot.key?.fill(0);
    slot.key = undefined;
  }
  private create(session: string, account: number, key?: string): Slot {
    this.endSession(session);
    const slot = {
      account,
      version: randomUUID(),
      key: key ? Buffer.from(key) : undefined,
      testing: false,
      stop: new AbortController(),
      expiresAt: Date.now() + this.ttl,
      expires: setTimeout(() => this.endSession(session), this.ttl).unref(),
    };
    this.sessions.set(session, slot);
    return slot;
  }
  private live(session: string) {
    const slot = this.sessions.get(session);
    if (slot && Date.now() >= slot.expiresAt) {
      this.endSession(session);
      return;
    }
    return slot;
  }
  status(session: string, account: number): PersonalConnection {
    let slot = this.live(session);
    if (!slot || slot.account !== account) slot = this.create(session, account);
    return {
      version: slot.version,
      ...(slot.key ? { expiresInMs: Math.max(0, slot.expiresAt - Date.now()) } : {}),
      state: slot.testing ? "testing" : slot.key ? "connected" : "disconnected",
    };
  }
  private current(session: string, account: number, version: string | undefined) {
    const slot = this.live(session);
    if (!slot || slot.account !== account || slot.version !== version)
      reject(409, "The assistant connection changed. Reopen Setup to refresh it.");
    return slot;
  }
  disconnect(session: string, account: number, version: string) {
    this.current(session, account, version);
    this.create(session, account);
    return this.status(session, account);
  }
  async connect(
    session: string,
    account: number,
    version: string,
    key: string,
    signal: AbortSignal,
    usage: AssistantUsage,
  ) {
    const slot = this.current(session, account, version);
    if (slot.testing || slot.key)
      reject(409, "Disconnect the current connection before testing another key.");
    const attempt = usage.begin(account);
    slot.testing = true;
    const testSignal = AbortSignal.any([signal, slot.stop.signal, AbortSignal.timeout(20000)]);
    try {
      let received = false;
      testSignal.throwIfAborted();
      const stream = this.makeStream(key, true);
      for await (const text of stream(
        { workspace: "Overview", question: "Reply with OK.", sources: [] },
        testSignal,
        attempt.report,
      )) {
        testSignal.throwIfAborted();
        if (text.trim()) received = true;
      }
      if (!received) throw new Error();
      testSignal.throwIfAborted();
      this.current(session, account, version);
      this.create(session, account, key);
      return this.status(session, account);
    } catch {
      reject(
        422,
        "Connection test did not finish. Check the key, Responses permission, model access and API billing, then try again.",
      );
    } finally {
      slot.testing = false;
      attempt.finish();
    }
  }
  forQuestion(session: string, account: number, version: string | undefined, signal: AbortSignal) {
    const slot = this.current(session, account, version);
    if (!slot.key || slot.testing) reject(409, "Connect your personal OpenAI key in Setup first.");
    return {
      stream: this.makeStream(slot.key.toString(), false),
      signal: AbortSignal.any([signal, slot.stop.signal]),
    };
  }
}

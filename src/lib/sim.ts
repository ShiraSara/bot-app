import { Router } from "@/engine/router";
import { MemoryStore } from "@/engine/store";
import type { Bot } from "@/engine/schema";

/**
 * Simulator runtime. Runs entirely in the browser: the engine is pure, so it
 * can run published bots or an unsaved draft without touching WhatsApp.
 */
export type SimAction =
  | { action: "text"; text: string }
  | { action: "reply"; payload: string; title?: string }
  | { action: "image"; url: string }
  | { action: "tick"; advanceMinutes?: number }
  | { action: "release" }
  | { action: "reset" }
  | { action: "state" };

export class Simulator {
  store = new MemoryStore();
  router: Router;
  offsetMs = 0;

  constructor(
    bots: Bot[],
    readonly contactId = "sim-user",
  ) {
    this.router = new Router(
      { bots, defaultReply: "הי! 👋 לא הצלחנו לזהות מאיזה קמפיין הגעת. אפשר לשלוח שוב את ההודעה מהקישור שקיבלת?" },
      this.store,
    );
  }

  now() {
    return Date.now() + this.offsetMs;
  }

  async run(a: SimAction) {
    const id = this.contactId;
    let error: string | undefined;
    try {
      switch (a.action) {
        case "text":
          await this.router.handleIncoming(id, { kind: "text", text: a.text }, this.now());
          break;
        case "reply":
          await this.router.handleIncoming(id, { kind: "reply", payload: a.payload, title: a.title }, this.now());
          break;
        case "image":
          await this.router.handleIncoming(id, { kind: "image", url: a.url }, this.now());
          break;
        case "tick":
          if (a.advanceMinutes) this.offsetMs += a.advanceMinutes * 60_000;
          await this.router.tick(this.now());
          break;
        case "release":
          await this.router.releaseHandoff(id, this.now());
          break;
        case "reset":
          await this.store.deleteSession(id);
          await this.store.clearTranscript(id);
          break;
      }
    } catch (e) {
      error = (e as Error).message;
    }
    return {
      now: this.now(),
      session: await this.store.getSession(id),
      transcript: await this.store.getTranscript(id),
      error,
    };
  }
}

export type SimSnapshot = Awaited<ReturnType<Simulator["run"]>>;

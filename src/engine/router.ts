import type { Bot } from "./schema";
import type { Incoming, Outgoing, Session, StepResult } from "./types";
import type { Store, TranscriptEntry } from "./store";
import { handleMessage, newSession, runDueFollowUps, start } from "./engine";

/**
 * Routing for a single shared WhatsApp number that serves many bots.
 *
 * - A message containing a bot's entry code (wa.me/...?text=ZOMEE) starts that bot,
 *   even if the user is in the middle of another one.
 * - Otherwise the message continues the user's current bot.
 * - A user with no session gets the main bot (if one is set), otherwise the default reply.
 * - An expired session without a code restarts the main bot, or the user's last bot if there is no main bot.
 */
export type PlatformConfig = {
  bots: Bot[];
  /** Sent to someone who writes without a code and isn't in any bot (when there is no main bot). */
  defaultReply: string;
  /** The main bot: answers anyone who writes without an entry code. */
  defaultBotId?: string | null;
};

export function findBotByCode(bots: Bot[], text: string): { bot: Bot; code: string } | null {
  const upper = text.toUpperCase();
  let best: { bot: Bot; code: string } | null = null;
  for (const bot of bots) {
    for (const code of bot.entryCodes) {
      const c = code.toUpperCase();
      // Match the code as a whole token, so "ZOMEE" doesn't fire inside "ZOMEEX".
      const re = new RegExp(`(^|[^\\p{L}\\p{N}-])${escapeRegex(c)}($|[^\\p{L}\\p{N}-])`, "u");
      if (re.test(upper) && (!best || c.length > best.code.length)) best = { bot, code };
    }
  }
  return best;
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type RouteResult = {
  botId: string | null;
  outgoing: Outgoing[];
  /** True when the message was left for a human agent (session in handoff). */
  forHuman: boolean;
};

export class Router {
  constructor(
    private config: PlatformConfig,
    private store: Store,
  ) {}

  get bots(): Bot[] {
    return this.config.bots;
  }

  bot(id: string): Bot | undefined {
    return this.config.bots.find((b) => b.id === id);
  }

  get defaultBot(): Bot | undefined {
    return this.config.defaultBotId ? this.bot(this.config.defaultBotId) : undefined;
  }

  async handleIncoming(contactId: string, msg: Incoming, now = Date.now()): Promise<RouteResult> {
    await this.store.appendTranscript(contactId, [{ at: now, from: "user", message: msg }]);

    const text = msg.kind === "text" ? msg.text : msg.kind === "image" ? (msg.caption ?? "") : "";
    const byCode = text ? findBotByCode(this.config.bots, text) : null;
    const session = await this.store.getSession(contactId);

    if (byCode) {
      const fresh = newSession(byCode.bot, contactId, byCode.code, now);
      return this.commit(byCode.bot, start(byCode.bot, fresh, now), now);
    }

    const bot = session ? this.bot(session.botId) : undefined;
    if (!session || !bot) {
      const main = this.defaultBot;
      if (main) return this.commit(main, start(main, newSession(main, contactId, null, now), now), now);
      return this.reply(contactId, null, [{ kind: "text", text: this.config.defaultReply }], now);
    }

    if (session.status === "handoff") {
      const touched = { ...session, lastActivityAt: now };
      await this.store.saveSession(touched);
      return { botId: bot.id, outgoing: [], forHuman: true };
    }

    const expired = now - session.lastActivityAt > bot.sessionTimeoutHours * 3_600_000;
    if (expired || session.status === "ended") {
      const main = this.defaultBot;
      if (expired && main && main.id !== bot.id) return this.commit(main, start(main, newSession(main, contactId, null, now), now), now);
      const fresh = newSession(bot, contactId, session.source, now);
      return this.commit(bot, start(bot, fresh, now), now);
    }

    return this.commit(bot, handleMessage(bot, session, msg, now), now);
  }

  /** Called by a scheduler (cron / queue worker) to send due follow-ups. */
  async tick(now = Date.now()): Promise<{ contactId: string; outgoing: Outgoing[] }[]> {
    const sent: { contactId: string; outgoing: Outgoing[] }[] = [];
    for (const session of await this.store.sessionsWithDueFollowUps(now)) {
      const bot = this.bot(session.botId);
      if (!bot) continue;
      const r = await this.commit(bot, runDueFollowUps(bot, session, now), now);
      if (r.outgoing.length) sent.push({ contactId: session.contactId, outgoing: r.outgoing });
    }
    return sent;
  }

  /** A human agent finished: hand the conversation back to the bot. */
  async releaseHandoff(contactId: string, now = Date.now()): Promise<Session | null> {
    const session = await this.store.getSession(contactId);
    if (!session || session.status !== "handoff") return session;
    const next: Session = { ...session, status: "active", waitingFor: null, fallbackCount: 0, lastActivityAt: now };
    await this.store.saveSession(next);
    await this.store.appendTranscript(contactId, [{ at: now, from: "system", text: "השיחה הוחזרה לבוט" }]);
    return next;
  }

  /** A human agent takes over a conversation the bot is still handling. */
  async takeOver(contactId: string, now = Date.now()): Promise<Session | null> {
    const session = await this.store.getSession(contactId);
    if (!session || session.status === "handoff") return session;
    const next: Session = { ...session, status: "handoff", followUps: [], lastActivityAt: now };
    await this.store.saveSession(next);
    await this.store.appendTranscript(contactId, [{ at: now, from: "system", text: "נציגה לקחה את השיחה" }]);
    return next;
  }

  private async commit(bot: Bot, r: StepResult, now: number): Promise<RouteResult> {
    await this.store.saveSession(r.session);
    await this.store.recordEvents(r.session, now, r.events);
    const system: TranscriptEntry[] = r.events
      .filter((e) => e.type === "handoff")
      .map((e) => ({ at: now, from: "system" as const, text: `הועבר לנציגה${e.type === "handoff" && e.summary ? `: ${e.summary}` : ""}` }));
    const res = await this.reply(r.session.contactId, bot.id, r.outgoing, now);
    if (system.length) await this.store.appendTranscript(r.session.contactId, system);
    return res;
  }

  private async reply(contactId: string, botId: string | null, outgoing: Outgoing[], now: number): Promise<RouteResult> {
    await this.store.appendTranscript(
      contactId,
      outgoing.map((m) => ({ at: now, from: "bot" as const, message: m })),
    );
    return { botId, outgoing, forHuman: false };
  }
}

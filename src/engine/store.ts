import type { BotEvent, Incoming, Outgoing, Session } from "./types";

export type TranscriptEntry =
  | { at: number; from: "user"; message: Incoming }
  | { at: number; from: "bot"; message: Outgoing }
  | { at: number; from: "system"; text: string }
  /** A human agent's reply from the inbox. */
  | { at: number; from: "agent"; text: string };

/**
 * Persistence boundary. The in-memory version below powers the simulator;
 * the D1 implementation (src/worker/d1-store.ts) runs in production.
 */
export interface Store {
  getSession(contactId: string): Promise<Session | null>;
  saveSession(session: Session): Promise<void>;
  deleteSession(contactId: string): Promise<void>;
  /** Sessions with at least one follow-up due at or before `now`. */
  sessionsWithDueFollowUps(now: number): Promise<Session[]>;
  appendTranscript(contactId: string, entries: TranscriptEntry[]): Promise<void>;
  getTranscript(contactId: string): Promise<TranscriptEntry[]>;
  clearTranscript(contactId: string): Promise<void>;
  /** Events are tagged with the session's bot and source for analytics. */
  recordEvents(session: Session, at: number, events: BotEvent[]): Promise<void>;
}

export class MemoryStore implements Store {
  sessions = new Map<string, Session>();
  transcripts = new Map<string, TranscriptEntry[]>();
  events: { contactId: string; source: string | null; at: number; event: BotEvent }[] = [];

  async getSession(id: string) {
    const s = this.sessions.get(id);
    return s ? structuredClone(s) : null;
  }
  async saveSession(s: Session) {
    this.sessions.set(s.contactId, structuredClone(s));
  }
  async deleteSession(id: string) {
    this.sessions.delete(id);
  }
  async sessionsWithDueFollowUps(now: number) {
    return [...this.sessions.values()].filter((s) => s.followUps.some((f) => f.dueAt <= now)).map((s) => structuredClone(s));
  }
  async appendTranscript(id: string, entries: TranscriptEntry[]) {
    const list = this.transcripts.get(id) ?? [];
    list.push(...entries);
    this.transcripts.set(id, list);
  }
  async getTranscript(id: string) {
    return [...(this.transcripts.get(id) ?? [])];
  }
  async clearTranscript(id: string) {
    this.transcripts.delete(id);
  }
  async recordEvents(session: Session, at: number, events: BotEvent[]) {
    for (const event of events) this.events.push({ contactId: session.contactId, source: session.source, at, event });
  }
}

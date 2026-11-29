import type { BotEvent, Incoming, Outgoing, Session } from "./types";

export type TranscriptEntry =
  | { at: number; from: "user"; message: Incoming }
  | { at: number; from: "bot"; message: Outgoing }
  | { at: number; from: "system"; text: string };

/**
 * Persistence boundary. The in-memory version below powers the simulator;
 * a Postgres implementation plugs in here when we connect WhatsApp.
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
  recordEvents(contactId: string, at: number, events: BotEvent[]): Promise<void>;
}

export class MemoryStore implements Store {
  sessions = new Map<string, Session>();
  transcripts = new Map<string, TranscriptEntry[]>();
  events: { contactId: string; at: number; event: BotEvent }[] = [];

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
  async recordEvents(contactId: string, at: number, events: BotEvent[]) {
    for (const event of events) this.events.push({ contactId, at, event });
  }
}

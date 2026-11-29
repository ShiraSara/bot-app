import type { Store, TranscriptEntry } from "../engine/store";
import type { BotEvent, Session } from "../engine/types";

/** D1 implementation of the engine's Store. */
export class D1Store implements Store {
  constructor(private db: D1Database) {}

  async getSession(contactId: string): Promise<Session | null> {
    const row = await this.db.prepare(`SELECT data FROM sessions WHERE contact_id = ?`).bind(contactId).first<{ data: string }>();
    return row ? (JSON.parse(row.data) as Session) : null;
  }

  async saveSession(s: Session): Promise<void> {
    const next = s.followUps.length ? Math.min(...s.followUps.map((f) => f.dueAt)) : null;
    await this.db
      .prepare(
        `INSERT INTO sessions (contact_id, bot_id, status, source, data, next_followup_at, last_activity_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(contact_id) DO UPDATE SET bot_id = ?2, status = ?3, source = ?4, data = ?5, next_followup_at = ?6, last_activity_at = ?7`,
      )
      .bind(s.contactId, s.botId, s.status, s.source, JSON.stringify(s), next, s.lastActivityAt)
      .run();
  }

  async deleteSession(contactId: string): Promise<void> {
    await this.db.prepare(`DELETE FROM sessions WHERE contact_id = ?`).bind(contactId).run();
  }

  async sessionsWithDueFollowUps(now: number): Promise<Session[]> {
    const { results } = await this.db
      .prepare(`SELECT data FROM sessions WHERE next_followup_at IS NOT NULL AND next_followup_at <= ? LIMIT 200`)
      .bind(now)
      .all<{ data: string }>();
    return results.map((r) => JSON.parse(r.data) as Session);
  }

  async appendTranscript(contactId: string, entries: TranscriptEntry[]): Promise<void> {
    if (!entries.length) return;
    await this.db.batch(
      entries.map((e) =>
        this.db
          .prepare(`INSERT INTO transcript (contact_id, at, sender, data) VALUES (?, ?, ?, ?)`)
          .bind(contactId, e.at, e.from, JSON.stringify(e)),
      ),
    );
  }

  async getTranscript(contactId: string, limit = 500): Promise<TranscriptEntry[]> {
    const { results } = await this.db
      .prepare(`SELECT data FROM (SELECT id, data FROM transcript WHERE contact_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id`)
      .bind(contactId, limit)
      .all<{ data: string }>();
    return results.map((r) => JSON.parse(r.data) as TranscriptEntry);
  }

  async clearTranscript(contactId: string): Promise<void> {
    await this.db.prepare(`DELETE FROM transcript WHERE contact_id = ?`).bind(contactId).run();
  }

  async recordEvents(session: Session, at: number, events: BotEvent[]): Promise<void> {
    if (!events.length) return;
    await this.db.batch(
      events.map((e) =>
        this.db
          .prepare(`INSERT INTO events (contact_id, bot_id, source, type, node_id, data, at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .bind(session.contactId, e.botId, session.source, e.type, "nodeId" in e ? e.nodeId : null, JSON.stringify(e), at),
      ),
    );
  }
}

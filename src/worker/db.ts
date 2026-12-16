import { quietZomee } from "../bots/patches";
import type { BotInput } from "../engine/schema";
import { rawBots } from "../bots/index";

/**
 * The schema is created by the Worker itself on first use, so a fresh D1
 * database needs no manual migration step. Bump SCHEMA_VERSION and append to
 * MIGRATIONS to change it later.
 */
const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      draft TEXT NOT NULL,
      published TEXT,
      published_at INTEGER,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      name TEXT,
      last_inbound_at INTEGER,
      last_message_at INTEGER
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      contact_id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      status TEXT NOT NULL,
      source TEXT,
      data TEXT NOT NULL,
      next_followup_at INTEGER,
      last_activity_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS sessions_followup ON sessions(next_followup_at)`,
    `CREATE TABLE IF NOT EXISTS transcript (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contact_id TEXT NOT NULL,
      at INTEGER NOT NULL,
      sender TEXT NOT NULL,
      data TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS transcript_contact ON transcript(contact_id, id)`,
    `CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contact_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      source TEXT,
      type TEXT NOT NULL,
      node_id TEXT,
      data TEXT NOT NULL,
      at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS events_bot ON events(bot_id, type, at)`,
    `CREATE TABLE IF NOT EXISTS processed_messages (id TEXT PRIMARY KEY, at INTEGER NOT NULL)`,
  ],
];

let ready: Promise<void> | null = null;

export function ensureSchema(db: D1Database): Promise<void> {
  ready ??= migrate(db).catch((e) => {
    ready = null; // retry on the next request
    throw e;
  });
  return ready;
}

async function migrate(db: D1Database) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`).run();
  const row = await db.prepare(`SELECT value FROM meta WHERE key = 'schema_version'`).first<{ value: string }>();
  const current = row ? Number(row.value) : 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    await db.batch([
      ...MIGRATIONS[v].map((sql) => db.prepare(sql)),
      db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)`).bind(String(v + 1)),
    ]);
  }
  await seedBots(db);
  await runDataPatches(db);
}

/** One-time fixes to bots that already live in the database (each runs once, keyed in meta). */
const DATA_PATCHES: { key: string; botId: string; patch: (def: unknown) => unknown }[] = [
  { key: "patch_zomee_quiet_v1", botId: "zomee", patch: quietZomee },
];

async function runDataPatches(db: D1Database) {
  for (const p of DATA_PATCHES) {
    if (await db.prepare(`SELECT value FROM meta WHERE key = ?`).bind(p.key).first()) continue;
    const row = await db.prepare(`SELECT draft, published FROM bots WHERE id = ?`).bind(p.botId).first<{ draft: string; published: string | null }>();
    const stmts = [db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)`).bind(p.key, String(Date.now()))];
    if (row) {
      const draft = JSON.stringify(p.patch(JSON.parse(row.draft)));
      const published = row.published === null ? null : JSON.stringify(p.patch(JSON.parse(row.published)));
      stmts.unshift(db.prepare(`UPDATE bots SET draft = ?, published = ?, updated_at = ? WHERE id = ?`).bind(draft, published, Date.now(), p.botId));
    }
    await db.batch(stmts);
  }
}

/** First run: load the bots that ship with the code (zomee, giveaway demo), published. */
async function seedBots(db: D1Database) {
  const seeded = await db.prepare(`SELECT value FROM meta WHERE key = 'seeded'`).first();
  if (seeded) return;
  const now = Date.now();
  await db.batch([
    ...(rawBots as BotInput[]).map((b) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO bots (id, name, draft, published, published_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(b.id, b.name, JSON.stringify(b), JSON.stringify(b), now, now),
    ),
    db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', '1')`),
  ]);
}

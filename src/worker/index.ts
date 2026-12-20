import { toVCard } from "../lib/vcard";
import { Hono } from "hono";
import type { Context, Next } from "hono";
import { Router } from "../engine/router";
import { loadBot, validatePlatform } from "../engine/validate";
import type { Outgoing } from "../engine/types";
import { templates } from "../bots/templates";
import { ensureSchema } from "./db";
import { generateBot } from "./ai";
import { D1Store } from "./d1-store";
import { getBotRow, loadPublishedBots, type BotRow } from "./bots-repo";
import type { Env } from "./env";
import {
  fetchMedia,
  isWhatsAppConfigured,
  parseWebhook,
  subscribeApp,
  whatsappStatus,
  sendMessages,
  timingSafeEqual,
  verifySignature,
  type ParsedMessage,
} from "./whatsapp";

const DEFAULT_REPLY = "הי! 👋 לא הצלחנו לזהות מאיזה קמפיין הגעת. אפשר לשלוח שוב את ההודעה מהקישור שקיבלת?";
const WINDOW_MS = 24 * 3_600_000;

type App = { Bindings: Env };
const app = new Hono<App>();

async function makeRouter(env: Env) {
  await ensureSchema(env.DB);
  const store = new D1Store(env.DB);
  const bots = await loadPublishedBots(env.DB);
  const defaultBotId = await getDefaultBotId(env.DB);
  return { store, router: new Router({ bots, defaultReply: env.DEFAULT_REPLY ?? DEFAULT_REPLY, defaultBotId }, store) };
}

async function getDefaultBotId(db: D1Database): Promise<string | null> {
  const row = await db.prepare(`SELECT value FROM meta WHERE key = 'default_bot_id'`).first<{ value: string }>();
  return row?.value || null;
}

/** Send and record the result in the transcript if it failed. */
async function deliver(env: Env, store: D1Store, contactId: string, messages: Outgoing[]) {
  if (!messages.length) return;
  const r = await sendMessages(env, contactId, messages);
  const now = Date.now();
  if (!r.ok) {
    console.error("send failed", contactId, r.error);
    await store.appendTranscript(contactId, [{ at: now, from: "system", text: `שליחה נכשלה: ${r.error}` }]);
  }
  await env.DB.prepare(`UPDATE contacts SET last_message_at = ? WHERE id = ?`).bind(now, contactId).run();
}

// ---------------------------------------------------------------- webhook

app.get("/api/health", (c) => c.json({ ok: true }));

/** Meta calls this once when you save the webhook URL. */
app.get("/api/whatsapp/webhook", (c) => {
  const mode = c.req.query("hub.mode");
  const token = c.req.query("hub.verify_token") ?? "";
  const challenge = c.req.query("hub.challenge") ?? "";
  const expected = c.env.WHATSAPP_VERIFY_TOKEN;
  if (mode === "subscribe" && expected && timingSafeEqual(token, expected)) return c.text(challenge);
  return c.text("forbidden", 403);
});

app.post("/api/whatsapp/webhook", async (c) => {
  const raw = await c.req.text();
  const secret = c.env.WHATSAPP_APP_SECRET;
  // Remember every attempt and its outcome, so the status page can tell "never reached us" from "rejected".
  const noteAttempt = (result: string) =>
    c.executionCtx.waitUntil(
      ensureSchema(c.env.DB)
        .then(() =>
          c.env.DB.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('last_webhook_attempt', ?)`)
            .bind(JSON.stringify({ at: Date.now(), result }))
            .run(),
        )
        .catch(() => undefined),
    );
  if (secret) {
    if (!(await verifySignature(secret, raw, c.req.header("x-hub-signature-256") ?? null))) {
      noteAttempt("bad_signature");
      return c.text("bad signature", 401);
    }
  } else if (c.env.ALLOW_UNSIGNED_WEBHOOKS !== "true") {
    noteAttempt("no_secret");
    return c.text("WHATSAPP_APP_SECRET is not configured", 503);
  }
  noteAttempt("ok");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return c.text("bad json", 400);
  }
  // Remember when Meta last reached us (shown on the WhatsApp status page).
  c.executionCtx.waitUntil(
    ensureSchema(c.env.DB)
      .then(() => c.env.DB.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('last_webhook_at', ?)`).bind(String(Date.now())).run())
      .catch(() => {}),
  );
  // Answer Meta right away; the work continues in the background.
  c.executionCtx.waitUntil(handleWebhook(c.env, parseWebhook(body)).catch((e) => console.error("webhook failed", e)));
  return c.text("ok");
});

async function handleWebhook(env: Env, messages: ParsedMessage[]) {
  if (!messages.length) return;
  const { store, router } = await makeRouter(env);
  for (const m of messages) {
    // Meta retries deliveries; process each message id once.
    const fresh = await env.DB.prepare(`INSERT OR IGNORE INTO processed_messages (id, at) VALUES (?, ?)`).bind(m.id, Date.now()).run();
    if (!fresh.meta.changes) continue;
    await env.DB.prepare(
      `INSERT INTO contacts (id, name, last_inbound_at, last_message_at) VALUES (?1, ?2, ?3, ?3)
       ON CONFLICT(id) DO UPDATE SET name = COALESCE(?2, name), last_inbound_at = ?3, last_message_at = ?3`,
    )
      .bind(m.from, m.name, Date.now())
      .run();
    const r = await router.handleIncoming(m.from, m.message);
    await deliver(env, store, m.from, r.outgoing);
  }
}

async function runScheduled(env: Env) {
  const { store, router } = await makeRouter(env);
  for (const { contactId, outgoing } of await router.tick()) await deliver(env, store, contactId, outgoing);
  // Housekeeping: forget processed message ids after a week.
  await env.DB.prepare(`DELETE FROM processed_messages WHERE at < ?`).bind(Date.now() - 7 * 24 * 3_600_000).run();
}

// ---------------------------------------------------------------- admin API

async function requireAdmin(c: Context<App>, next: Next) {
  const pw = c.env.ADMIN_PASSWORD;
  if (!pw) return c.json({ error: "ADMIN_PASSWORD is not configured" }, 503);
  const auth = c.req.header("authorization") ?? "";
  if (!auth.startsWith("Bearer ") || !timingSafeEqual(auth.slice(7), pw)) return c.json({ error: "unauthorized" }, 401);
  await ensureSchema(c.env.DB);
  await next();
}

const admin = new Hono<App>();
admin.use("*", requireAdmin);

admin.get("/config", async (c) => {
  await ensureSchema(c.env.DB);
  return c.json({
    defaultBotId: await getDefaultBotId(c.env.DB),
    whatsappConnected: isWhatsAppConfigured(c.env),
    webhookSecured: Boolean(c.env.WHATSAPP_APP_SECRET),
    displayNumber: c.env.WHATSAPP_DISPLAY_NUMBER ?? null,
    aiEnabled: Boolean(c.env.GEMINI_API_KEY),
    templates: templates.map(({ id, name, description }) => ({ id, name, description })),
  });
});

/** Set (or clear, with botId null) the main bot that answers messages without an entry code. */
admin.post("/default-bot", async (c) => {
  const { botId } = await c.req.json<{ botId: string | null }>();
  if (!botId) {
    await c.env.DB.prepare(`DELETE FROM meta WHERE key = 'default_bot_id'`).run();
    return c.json({ ok: true, defaultBotId: null });
  }
  const row = await getBotRow(c.env.DB, botId);
  if (!row) return c.json({ error: "not found" }, 404);
  if (!row.published) return c.json({ error: "קודם צריך לפרסם את הבוט" }, 400);
  await c.env.DB.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('default_bot_id', ?)`).bind(botId).run();
  return c.json({ ok: true, defaultBotId: botId });
});

function summarize(r: BotRow) {
  const draft = JSON.parse(r.draft) as { entryCodes?: string[] };
  return {
    id: r.id,
    name: r.name,
    entryCodes: draft.entryCodes ?? [],
    published: r.published !== null,
    publishedAt: r.published_at,
    updatedAt: r.updated_at,
    hasUnpublishedChanges: r.published !== r.draft,
  };
}

admin.get("/bots", async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT * FROM bots ORDER BY updated_at DESC`).all<BotRow>();
  return c.json(results.map(summarize));
});

/** Published definitions, for the simulator page. */
admin.get("/bots/published", async (c) => c.json(await loadPublishedBots(c.env.DB)));

admin.post("/bots", async (c) => {
  const { id, name, template, entryCode } = await c.req.json<{ id: string; name: string; template: string; entryCode: string }>();
  if (!/^[a-z0-9-]{2,40}$/.test(id ?? "")) return c.json({ error: "מזהה: אותיות באנגלית קטנות, מספרים ומקפים בלבד" }, 400);
  if (!name?.trim() || !entryCode?.trim()) return c.json({ error: "חסר שם או קוד כניסה" }, 400);
  if (await getBotRow(c.env.DB, id)) return c.json({ error: "כבר קיים בוט עם המזהה הזה" }, 409);
  const t = templates.find((x) => x.id === template) ?? templates[0];
  const draft = t.build(id, name.trim(), entryCode.trim().toUpperCase());
  await c.env.DB.prepare(`INSERT INTO bots (id, name, draft, updated_at) VALUES (?, ?, ?, ?)`)
    .bind(id, name.trim(), JSON.stringify(draft), Date.now())
    .run();
  return c.json({ id });
});

const BOT_ID = /^[a-z0-9-]{2,40}$/;
const BAD_ID = "מזהה: אותיות באנגלית קטנות, מספרים ומקפים בלבד";

async function insertDraft(env: Env, id: string, name: string, draft: unknown) {
  await env.DB.prepare(`INSERT INTO bots (id, name, draft, updated_at) VALUES (?, ?, ?, ?)`)
    .bind(id, name, JSON.stringify(draft), Date.now())
    .run();
}

/** Copy a bot (its draft) under a new id, name and entry code. */
admin.post("/bots/:id/duplicate", async (c) => {
  const src = await getBotRow(c.env.DB, c.req.param("id"));
  if (!src) return c.json({ error: "not found" }, 404);
  const { id, name, entryCode } = await c.req.json<{ id: string; name: string; entryCode: string }>();
  if (!BOT_ID.test(id ?? "")) return c.json({ error: BAD_ID }, 400);
  if (!name?.trim() || !entryCode?.trim()) return c.json({ error: "חסר שם או קוד כניסה" }, 400);
  if (await getBotRow(c.env.DB, id)) return c.json({ error: "כבר קיים בוט עם המזהה הזה" }, 409);
  const draft = { ...JSON.parse(src.draft), id, name: name.trim(), entryCodes: [entryCode.trim().toUpperCase()] };
  await insertDraft(c.env, id, name.trim(), draft);
  return c.json({ id });
});

/** Everything needed to restore all bots: drafts and what is live. */
admin.get("/backup", async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT * FROM bots ORDER BY id`).all<BotRow>();
  return c.json({
    kind: "bot-studio-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    bots: results.map((r) => ({ id: r.id, name: r.name, draft: JSON.parse(r.draft), published: r.published ? JSON.parse(r.published) : null })),
  });
});

/**
 * Restore from a backup file, or import single bot JSONs.
 * Existing bots get the imported version as their draft (nothing goes live until published),
 * unless publish=true and the backup has a published version.
 */
admin.post("/import", async (c) => {
  const body = await c.req.json<{ data: unknown; publish?: boolean }>();
  const data = body.data as { kind?: string; bots?: { id: string; name: string; draft: unknown; published?: unknown }[] } & Record<string, unknown>;
  const items =
    data?.kind === "bot-studio-backup" && Array.isArray(data.bots)
      ? data.bots
      : Array.isArray(data)
        ? (data as { id: string; name: string }[]).map((d) => ({ id: d.id, name: d.name, draft: d, published: null }))
        : [{ id: String(data?.id ?? ""), name: String(data?.name ?? ""), draft: data, published: null }];
  const results: { id: string; status: "created" | "updated" | "error"; error?: string }[] = [];
  for (const it of items) {
    if (!BOT_ID.test(it.id ?? "")) {
      results.push({ id: String(it.id), status: "error", error: BAD_ID });
      continue;
    }
    const name = (it.name || it.id).trim();
    const exists = await getBotRow(c.env.DB, it.id);
    if (exists)
      await c.env.DB.prepare(`UPDATE bots SET draft = ?, name = ?, updated_at = ? WHERE id = ?`)
        .bind(JSON.stringify(it.draft), name, Date.now(), it.id)
        .run();
    else await insertDraft(c.env, it.id, name, it.draft);
    if (body.publish && it.published)
      await c.env.DB.prepare(`UPDATE bots SET published = ?, published_at = ? WHERE id = ?`)
        .bind(JSON.stringify(it.published), Date.now(), it.id)
        .run();
    results.push({ id: it.id, status: exists ? "updated" : "created" });
  }
  return c.json({ results });
});

/** Build a new bot draft from a free-text spec with Gemini. */
admin.post("/bots/generate", async (c) => {
  const { spec, id, name, entryCode } = await c.req.json<{ spec: string; id: string; name: string; entryCode: string }>();
  if (!BOT_ID.test(id ?? "")) return c.json({ error: BAD_ID }, 400);
  if (!name?.trim() || !entryCode?.trim() || !spec?.trim()) return c.json({ error: "חסר שם, קוד כניסה או אפיון" }, 400);
  if (await getBotRow(c.env.DB, id)) return c.json({ error: "כבר קיים בוט עם המזהה הזה" }, 409);
  try {
    const r = await generateBot(c.env, { spec: spec.slice(0, 40_000), id, name: name.trim(), entryCode: entryCode.trim().toUpperCase() });
    await insertDraft(c.env, id, name.trim(), r.draft);
    return c.json({ id, issues: r.issues });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
});

admin.get("/bots/:id", async (c) => {
  const row = await getBotRow(c.env.DB, c.req.param("id"));
  if (!row) return c.json({ error: "not found" }, 404);
  return c.json({
    ...summarize(row),
    draft: JSON.parse(row.draft),
    publishedDefinition: row.published ? JSON.parse(row.published) : null,
  });
});

admin.put("/bots/:id", async (c) => {
  const id = c.req.param("id");
  const row = await getBotRow(c.env.DB, id);
  if (!row) return c.json({ error: "not found" }, 404);
  const { draft } = await c.req.json<{ draft: Record<string, unknown> }>();
  if (!draft || typeof draft !== "object" || draft.id !== id) return c.json({ error: "draft.id must match the bot id" }, 400);
  const name = typeof draft.name === "string" && draft.name.trim() ? draft.name.trim() : row.name;
  await c.env.DB.prepare(`UPDATE bots SET draft = ?, name = ?, updated_at = ? WHERE id = ?`)
    .bind(JSON.stringify(draft), name, Date.now(), id)
    .run();
  return c.json({ ok: true });
});

admin.post("/bots/:id/publish", async (c) => {
  const id = c.req.param("id");
  const row = await getBotRow(c.env.DB, id);
  if (!row) return c.json({ error: "not found" }, 404);
  const { bot, issues } = loadBot(JSON.parse(row.draft));
  const others = (await loadPublishedBots(c.env.DB)).filter((b) => b.id !== id);
  const all = bot ? [...issues, ...validatePlatform([...others, bot])] : issues;
  const errors = all.filter((i) => i.level === "error");
  if (!bot || errors.length) return c.json({ error: "יש שגיאות שצריך לתקן לפני פרסום", issues: errors }, 400);
  await c.env.DB.prepare(`UPDATE bots SET published = draft, published_at = ? WHERE id = ?`).bind(Date.now(), id).run();
  return c.json({ ok: true });
});

admin.post("/bots/:id/unpublish", async (c) => {
  await c.env.DB.prepare(`UPDATE bots SET published = NULL, published_at = NULL WHERE id = ?`).bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

admin.delete("/bots/:id", async (c) => {
  await c.env.DB.prepare(`DELETE FROM bots WHERE id = ?`).bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// ---- WhatsApp status

admin.get("/whatsapp/status", async (c) => {
  const last = await c.env.DB.prepare(`SELECT value FROM meta WHERE key = 'last_webhook_at'`).first<{ value: string }>();
  const attempt = await c.env.DB.prepare(`SELECT value FROM meta WHERE key = 'last_webhook_attempt'`).first<{ value: string }>();
  return c.json({
    ...(await whatsappStatus(c.env, (c.req.query("waba") ?? "").split(",").filter(Boolean))),
    webhookSecured: Boolean(c.env.WHATSAPP_APP_SECRET),
    verifyTokenSet: Boolean(c.env.WHATSAPP_VERIFY_TOKEN),
    displayNumber: c.env.WHATSAPP_DISPLAY_NUMBER ?? null,
    lastWebhookAt: last ? Number(last.value) : null,
    lastAttempt: attempt ? (JSON.parse(attempt.value) as { at: number; result: string }) : null,
  });
});

admin.post("/whatsapp/subscribe", async (c) => {
  const { wabaId } = await c.req.json<{ wabaId: string }>();
  const r = await subscribeApp(c.env, String(wabaId ?? ""));
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, 502);
});

// ---- conversations (inbox)

admin.get("/conversations", async (c) => {
  const filter = c.req.query("filter") ?? "handoff";
  const where = filter === "handoff" ? `WHERE s.status = 'handoff'` : "";
  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.last_inbound_at AS lastInboundAt, c.last_message_at AS lastMessageAt,
            s.bot_id AS botId, s.status, s.source,
            (SELECT data FROM transcript t WHERE t.contact_id = c.id ORDER BY t.id DESC LIMIT 1) AS lastEntry
     FROM contacts c LEFT JOIN sessions s ON s.contact_id = c.id
     ${where}
     ORDER BY c.last_message_at DESC LIMIT 200`,
  ).all<Record<string, unknown> & { lastEntry: string | null }>();
  return c.json(results.map((r) => ({ ...r, lastEntry: r.lastEntry ? JSON.parse(r.lastEntry) : null })));
});

/**
 * Everyone who started a bot, as a contacts file to import into the phone that
 * posts WhatsApp statuses (statuses only show to people saved on both sides).
 */
admin.get("/contacts.vcf", async (c) => {
  const bot = c.req.query("bot") || null;
  const { results } = await c.env.DB.prepare(
    `SELECT e.contact_id AS id, c.name, e.bot_id AS botId, b.name AS botName, MIN(e.at) AS firstAt
     FROM events e
     LEFT JOIN contacts c ON c.id = e.contact_id
     LEFT JOIN bots b ON b.id = e.bot_id
     WHERE e.type = 'session_started' AND (?1 IS NULL OR e.bot_id = ?1)
     GROUP BY e.contact_id, e.bot_id
     ORDER BY firstAt`,
  )
    .bind(bot)
    .all<{ id: string; name: string | null; botId: string; botName: string | null; firstAt: number }>();
  // One card per person; the first bot they used names the label.
  const seen = new Set<string>();
  const people = results.filter((r) => /^\d{8,15}$/.test(r.id) && !seen.has(r.id) && seen.add(r.id));
  const vcf = toVCard(
    people.map((r) => ({
      phone: r.id,
      name: r.name,
      label: r.botName ?? r.botId,
      note: `הגיעה לבוט ${r.botName ?? r.botId} ב-${new Date(r.firstAt).toISOString().slice(0, 10)}`,
    })),
  );
  const file = `contacts-${bot ?? "all"}-${new Date().toISOString().slice(0, 10)}.vcf`;
  return c.body(vcf, 200, {
    "content-type": "text/vcard; charset=utf-8",
    "content-disposition": `attachment; filename="${file}"`,
    "x-contact-count": String(people.length),
  });
});

admin.get("/conversations/:cid", async (c) => {
  const cid = c.req.param("cid");
  const store = new D1Store(c.env.DB);
  const contact = await c.env.DB.prepare(`SELECT id, name, last_inbound_at AS lastInboundAt FROM contacts WHERE id = ?`)
    .bind(cid)
    .first<{ id: string; name: string | null; lastInboundAt: number | null }>();
  if (!contact) return c.json({ error: "not found" }, 404);
  const windowOpen = contact.lastInboundAt !== null && Date.now() - contact.lastInboundAt < WINDOW_MS;
  return c.json({
    contact,
    windowOpen,
    windowClosesAt: contact.lastInboundAt ? contact.lastInboundAt + WINDOW_MS : null,
    session: await store.getSession(cid),
    transcript: await store.getTranscript(cid),
  });
});

admin.post("/conversations/:cid/reply", async (c) => {
  const cid = c.req.param("cid");
  const { text } = await c.req.json<{ text: string }>();
  if (!text?.trim()) return c.json({ error: "empty" }, 400);
  const contact = await c.env.DB.prepare(`SELECT last_inbound_at FROM contacts WHERE id = ?`).bind(cid).first<{ last_inbound_at: number | null }>();
  if (!contact) return c.json({ error: "not found" }, 404);
  if (!contact.last_inbound_at || Date.now() - contact.last_inbound_at >= WINDOW_MS)
    return c.json({ error: "עברו 24 שעות מההודעה האחרונה של הלקוחה – וואטסאפ מאפשר לענות רק בתוך החלון הזה" }, 409);
  const r = await sendMessages(c.env, cid, [{ kind: "text", text: text.trim() }]);
  if (!r.ok) return c.json({ error: r.error }, 502);
  const store = new D1Store(c.env.DB);
  await store.appendTranscript(cid, [{ at: Date.now(), from: "agent", text: text.trim() }]);
  await c.env.DB.prepare(`UPDATE contacts SET last_message_at = ? WHERE id = ?`).bind(Date.now(), cid).run();
  return c.json({ ok: true, dryRun: "dryRun" in r && r.dryRun });
});

admin.post("/conversations/:cid/release", async (c) => {
  const { router } = await makeRouter(c.env);
  return c.json({ session: await router.releaseHandoff(c.req.param("cid")) });
});

admin.post("/conversations/:cid/takeover", async (c) => {
  const { router } = await makeRouter(c.env);
  return c.json({ session: await router.takeOver(c.req.param("cid")) });
});

admin.get("/media/:id", (c) => fetchMedia(c.env, c.req.param("id")));

// ---- analytics

admin.get("/analytics", async (c) => {
  const botId = c.req.query("botId") ?? "";
  const days = Math.min(365, Math.max(1, Number(c.req.query("days") ?? 30)));
  const since = Date.now() - days * 24 * 3_600_000;
  const db = c.env.DB;
  const q = (sql: string) => db.prepare(sql).bind(botId, since);
  const [bySource, outcomes, nodes, daily] = await db.batch([
    q(`SELECT COALESCE(source, '—') AS source,
              SUM(type = 'session_started') AS started,
              COUNT(DISTINCT CASE WHEN type = 'session_started' THEN contact_id END) AS contacts,
              SUM(type = 'score_result') AS results,
              SUM(type = 'handoff') AS handoffs,
              SUM(type = 'followup_fired') AS followups
       FROM events WHERE bot_id = ?1 AND at >= ?2 GROUP BY source ORDER BY started DESC`),
    q(`SELECT COALESCE(source, '—') AS source, json_extract(data, '$.outcome') AS outcome, COUNT(*) AS count
       FROM events WHERE bot_id = ?1 AND at >= ?2 AND type = 'score_result' GROUP BY source, outcome`),
    q(`SELECT node_id AS nodeId, COUNT(DISTINCT contact_id) AS contacts
       FROM events WHERE bot_id = ?1 AND at >= ?2 AND type = 'node_entered' GROUP BY node_id ORDER BY contacts DESC`),
    q(`SELECT date(at / 1000, 'unixepoch') AS day, COUNT(*) AS started
       FROM events WHERE bot_id = ?1 AND at >= ?2 AND type = 'session_started' GROUP BY day ORDER BY day`),
  ]);
  return c.json({
    days,
    bySource: bySource.results,
    outcomes: outcomes.results,
    nodes: nodes.results,
    daily: daily.results,
  });
});

app.route("/api/admin", admin);

app.notFound((c) => (c.req.path.startsWith("/api/") ? c.json({ error: "not found" }, 404) : c.env.ASSETS.fetch(c.req.raw)));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.message }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;

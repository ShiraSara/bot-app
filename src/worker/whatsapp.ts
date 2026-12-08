import type { Incoming, Outgoing } from "../engine/types";

/** The settings this module needs (a subset of the Worker Env). */
export type Env = {
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_API_BASE?: string;
  WHATSAPP_API_VERSION?: string;
};

/** WhatsApp Cloud API: parsing webhooks and sending messages. */

const apiBase = (env: Env) =>
  `${env.WHATSAPP_API_BASE ?? "https://graph.facebook.com"}/${env.WHATSAPP_API_VERSION ?? "v23.0"}`;

export const isWhatsAppConfigured = (env: Env) => Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

// ---------- incoming ----------

export type ParsedMessage = { id: string; from: string; name: string | null; at: number; message: Incoming };

type WaMessage = {
  id: string;
  from?: string;
  /** Business-scoped user id; Meta may send it instead of (or with) the phone number. */
  from_user_id?: string;
  timestamp?: string;
  type: string;
  text?: { body: string };
  interactive?: { type: string; button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
  button?: { payload?: string; text: string };
  image?: { id: string; caption?: string };
};

type WaValue = {
  contacts?: { wa_id?: string; user_id?: string; profile?: { name?: string } }[];
  messages?: WaMessage[];
};

type WaWebhook = {
  entry?: { changes?: { value?: WaValue }[] }[];
  /** The "Test" button in the Meta dashboard sends a single change without the entry wrapper. */
  field?: string;
  value?: WaValue;
};

export function parseWebhook(body: unknown): ParsedMessage[] {
  const b = body as WaWebhook;
  const values: WaValue[] = [];
  for (const entry of b.entry ?? []) for (const change of entry.changes ?? []) if (change.value) values.push(change.value);
  if (b.field === "messages" && b.value) values.push(b.value);

  const out: ParsedMessage[] = [];
  for (const v of values) {
    if (!v.messages) continue; // status updates (sent/delivered/read) – ignored for now
    const names = new Map<string, string | null>();
    for (const c of v.contacts ?? []) {
      const name = c.profile?.name ?? null;
      if (c.wa_id) names.set(c.wa_id, name);
      if (c.user_id) names.set(c.user_id, name);
    }
    for (const m of v.messages) {
      const from = m.from ?? m.from_user_id;
      if (!from || !m.id) continue;
      out.push({
        id: m.id,
        from,
        name: names.get(from) ?? null,
        at: m.timestamp ? Number(m.timestamp) * 1000 : Date.now(),
        message: toIncoming(m),
      });
    }
  }
  return out;
}

function toIncoming(m: WaMessage): Incoming {
  switch (m.type) {
    case "text":
      return { kind: "text", text: m.text?.body ?? "" };
    case "interactive": {
      const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
      return r ? { kind: "reply", payload: r.id, title: r.title } : { kind: "other", type: "interactive" };
    }
    case "button": // quick-reply button on a template message
      return { kind: "text", text: m.button?.text ?? m.button?.payload ?? "" };
    case "image":
      return { kind: "image", url: `wa-media:${m.image?.id}`, caption: m.image?.caption };
    default:
      return { kind: "other", type: m.type };
  }
}

/** Verify X-Hub-Signature-256 (HMAC-SHA256 of the raw body with the app secret). */
export async function verifySignature(secret: string, rawBody: string, header: string | null): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const expected = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqual(expected, header.slice(7));
}

export function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// ---------- outgoing ----------

export function toGraphPayload(to: string, o: Outgoing): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  switch (o.kind) {
    case "text":
      return { ...base, type: "text", text: { body: o.text, preview_url: /https?:\/\//.test(o.text) } };
    case "buttons":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: o.text },
          action: { buttons: o.buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })) },
        },
      };
    case "list":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: o.text },
          action: {
            button: o.button,
            sections: [{ rows: o.rows.map((r) => ({ id: r.id, title: r.title, ...(r.description ? { description: r.description } : {}) })) }],
          },
        },
      };
  }
}

export type SendResult = { ok: true; dryRun?: boolean } | { ok: false; error: string };

/** Send messages one by one, in order. Without credentials this is a dry run. */
export async function sendMessages(env: Env, to: string, messages: Outgoing[]): Promise<SendResult> {
  if (!messages.length) return { ok: true };
  if (!isWhatsAppConfigured(env)) return { ok: true, dryRun: true };
  for (const m of messages) {
    const res = await fetch(`${apiBase(env)}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(toGraphPayload(to, m)),
    });
    if (!res.ok) {
      const text = await res.text();
      return { ok: false, error: `WhatsApp API ${res.status}: ${text.slice(0, 500)}` };
    }
  }
  return { ok: true };
}

/** Download an image a user sent (media id -> bytes). */
export async function fetchMedia(env: Env, mediaId: string): Promise<Response> {
  if (!isWhatsAppConfigured(env)) return new Response("WhatsApp not configured", { status: 404 });
  const auth = { authorization: `Bearer ${env.WHATSAPP_TOKEN}` };
  const meta = await fetch(`${apiBase(env)}/${encodeURIComponent(mediaId)}`, { headers: auth });
  if (!meta.ok) return new Response("media not found", { status: 404 });
  const { url, mime_type } = (await meta.json()) as { url: string; mime_type?: string };
  const file = await fetch(url, { headers: auth });
  if (!file.ok) return new Response("media download failed", { status: 502 });
  return new Response(file.body, {
    headers: { "content-type": mime_type ?? "application/octet-stream", "cache-control": "private, max-age=3600" },
  });
}

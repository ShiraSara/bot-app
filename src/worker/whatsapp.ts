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
    case "contact": {
      const [first, ...rest] = o.name.trim().split(/\s+/);
      return {
        ...base,
        type: "contacts",
        contacts: [
          {
            name: { formatted_name: o.name, first_name: first || o.name, ...(rest.length ? { last_name: rest.join(" ") } : {}) },
            // wa_id adds the "Message" button and links the card to the WhatsApp account.
            phones: [{ phone: `+${o.phone}`, type: "CELL", wa_id: o.phone }],
            ...(o.org ? { org: { company: o.org } } : {}),
          },
        ],
      };
    }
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

// ---------- diagnostics ----------

type GraphResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function graph<T>(env: Env, path: string, init?: RequestInit): Promise<GraphResult<T>> {
  try {
    const res = await fetch(`${apiBase(env)}/${path}`, {
      ...init,
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, ...(init?.headers ?? {}) },
    });
    const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number } };
    if (!res.ok || body.error) return { ok: false, error: body.error?.message ? `${body.error.message} (${body.error.code ?? res.status})` : `HTTP ${res.status}` };
    return { ok: true, data: body };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export type WhatsAppStatus = {
  configured: { phoneNumberId: string | null; tokenSet: boolean };
  /** Direct lookup of the configured number: works even when account discovery does not. */
  phone?: { ok: boolean; display_phone_number?: string; verified_name?: string; status?: string; error?: string };
  discoveryError?: string;
  token: { valid: boolean; appId?: string; expiresAt?: number | null; scopes?: string[]; error?: string };
  accounts: {
    id: string;
    name?: string;
    error?: string;
    phoneNumbers: {
      id: string;
      display_phone_number?: string;
      verified_name?: string;
      status?: string;
      code_verification_status?: string;
      quality_rating?: string;
      platform_type?: string;
      isConfigured: boolean;
    }[];
    subscribedApps: { id?: string; name?: string }[];
    subscribedToThisApp: boolean;
  }[];
};

/** Ask Meta what the token can see: accounts, numbers, and webhook subscriptions. */
export async function whatsappStatus(env: Env, extraWabaIds: string[] = []): Promise<WhatsAppStatus> {
  const configured = { phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID ?? null, tokenSet: Boolean(env.WHATSAPP_TOKEN) };
  if (!env.WHATSAPP_TOKEN) return { configured, token: { valid: false, error: "WHATSAPP_TOKEN לא מוגדר" }, accounts: [] };

  const dbg = await graph<{
    data?: { is_valid?: boolean; app_id?: string; expires_at?: number; scopes?: string[]; granular_scopes?: { scope: string; target_ids?: string[] }[] };
  }>(env, `debug_token?input_token=${encodeURIComponent(env.WHATSAPP_TOKEN)}`);
  if (!dbg.ok) return { configured, token: { valid: false, error: dbg.error }, accounts: [] };
  const d = dbg.data.data ?? {};
  const token = { valid: Boolean(d.is_valid), appId: d.app_id, expiresAt: d.expires_at ? d.expires_at * 1000 : null, scopes: d.scopes };

  const wabaIds = new Set<string>();
  let discoveryError: string | undefined;
  for (const g of d.granular_scopes ?? [])
    if (g.scope.startsWith("whatsapp_business")) for (const id of g.target_ids ?? []) wabaIds.add(id);
  for (const id of extraWabaIds) if (/^\d+$/.test(id)) wabaIds.add(id);
  if (!wabaIds.size) {
    // Tokens that cover "all assets" have no target ids: look the accounts up through the business.
    const biz = await graph<{ data?: { id: string }[] }>(env, "me/businesses?fields=id");
    if (!biz.ok) discoveryError = biz.error;
    for (const b of biz.ok ? (biz.data.data ?? []) : []) {
      for (const edge of ["owned_whatsapp_business_accounts", "client_whatsapp_business_accounts"]) {
        const r = await graph<{ data?: { id: string }[] }>(env, `${b.id}/${edge}?fields=id`);
        for (const w of r.ok ? (r.data.data ?? []) : []) wabaIds.add(w.id);
      }
    }
  }

  let phone: WhatsAppStatus["phone"];
  if (env.WHATSAPP_PHONE_NUMBER_ID) {
    const r = await graph<{ display_phone_number?: string; verified_name?: string; status?: string }>(
      env,
      `${encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID)}?fields=display_phone_number,verified_name,status`,
    );
    phone = r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error };
  }

  const accounts: WhatsAppStatus["accounts"] = [];
  for (const id of wabaIds) {
    const [info, numbers, subs] = await Promise.all([
      graph<{ name?: string }>(env, `${id}?fields=name`),
      graph<{ data?: Omit<WhatsAppStatus["accounts"][number]["phoneNumbers"][number], "isConfigured">[] }>(
        env,
        `${id}/phone_numbers?fields=id,display_phone_number,verified_name,status,code_verification_status,quality_rating,platform_type`,
      ),
      graph<{ data?: { whatsapp_business_api_data?: { id?: string; name?: string } }[] }>(env, `${id}/subscribed_apps`),
    ]);
    const subscribedApps = subs.ok ? (subs.data.data ?? []).map((s) => s.whatsapp_business_api_data ?? {}) : [];
    accounts.push({
      id,
      name: info.ok ? info.data.name : undefined,
      error: [info, numbers, subs].filter((r) => !r.ok).map((r) => (r as { error: string }).error).join("; ") || undefined,
      phoneNumbers: numbers.ok ? (numbers.data.data ?? []).map((n) => ({ ...n, isConfigured: n.id === env.WHATSAPP_PHONE_NUMBER_ID })) : [],
      subscribedApps,
      subscribedToThisApp: subscribedApps.some((a) => a.id === token.appId),
    });
  }
  return { configured, phone, discoveryError, token, accounts };
}

/** Subscribe our app to a WhatsApp Business Account, so its messages reach the webhook. */
export async function subscribeApp(env: Env, wabaId: string): Promise<GraphResult<{ success?: boolean }>> {
  if (!/^\d+$/.test(wabaId)) return { ok: false, error: "bad account id" };
  return graph<{ success?: boolean }>(env, `${wabaId}/subscribed_apps`, { method: "POST" });
}

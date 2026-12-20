import { loadBot } from "../engine/validate";
import type { Bot } from "../engine/schema";
import zomee from "../bots/zomee.json";
import giveaway from "../bots/giveaway-demo.json";

/** Turn a free-text bot spec (usually Hebrew) into a bot definition, using Gemini. */

export type GeminiEnv = { GEMINI_API_KEY?: string; GEMINI_MODEL?: string; GEMINI_API_BASE?: string };

const GUIDE = `You build WhatsApp bots for a bot platform. Output ONE JSON object: the bot definition. No prose, no markdown.

Format (TypeScript-like):
{
  id: string            // given to you, keep it
  name: string          // given to you, keep it
  entryCodes: string[]  // given to you, keep them
  startNode: string     // id of the first node
  nodes: { [nodeId: string]: Node }   // node ids: short snake_case English, e.g. "main_menu", "quiz_q1"
  keywords?: { [exactText: string]: nodeId }   // e.g. {"תפריט": "main_menu", "נציגה": "human"}
  fallbackText?: string   // sent when a reply matches no option
  maxFallbacks?: number   // default 2
  fallbackNode?: nodeId   // where to go after too many unmatched replies (e.g. an "anything else?" choice)
}
Node is one of:
- { type: "message", text, next?: nodeId, followUp?: FollowUp }       // sends text, then continues to next immediately
- { type: "choice", text, options: Option[], display?: "auto"|"buttons"|"list", listButton?: string, followUp? }   // waits for a pick
    Option = { id: snake_case, label, description?, next: nodeId, scores?: {outcome: number}, set?: {var: value} }
- { type: "input", text, variable, accept?: "text"|"image", retryText?, next }   // waits for free text or a photo, saved in {{variable}}
- { type: "scoreResult", outcomes: {outcome: nodeId}, tieBreaker: outcome }      // picks the outcome with the most points from option.scores
- { type: "handoff", text, summary? }   // hands the chat to a human; summary may use {{variables}}
- { type: "contact", text?, name, phone, org?, next?: nodeId }   // sends text (optional) then a contact card to save; phone in international digits e.g. "972501234567"; continues to next
- { type: "end", text? }
FollowUp = { afterMinutes: number, goto: nodeId, cancelOnUserMessage?: true }   // e.g. ask "did you buy?" 10 minutes later

WhatsApp limits (must respect):
- buttons: at most 3 options, each label <= 20 characters
- lists: at most 10 options, each label <= 24 characters, description <= 72
- message text <= 1024 characters in choice nodes, <= 4096 in message nodes
- listButton <= 20 characters
Rules:
- Every "next", "goto", outcome target, keyword target, startNode and fallbackNode must be an existing node id.
- Every node must be reachable from startNode (or from a keyword / fallbackNode / followUp).
- Write texts in the same language and tone as the spec, keep the spec's wording where given, emojis welcome.
- If the spec mentions a link that is missing, write the text with a placeholder like [קישור] and add a "note" field on that node.
- Use a choice node after an answer so the user can go back to the menu or talk to a human.
- Give option ids that are stable and meaningful.
- If the spec asks users to save a number / follow the WhatsApp status, use a "contact" node with that phone (if no phone is given, use "972500000000" and add a "note" asking to fill it in).

Here are two complete example bots in this format:
EXAMPLE 1:
${JSON.stringify(zomee)}
EXAMPLE 2:
${JSON.stringify(giveaway)}`;

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  error?: { message?: string };
};

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/** "... no longer available ... use models/gemini-x for ..." -> "gemini-x" */
export function suggestedModel(message: string): string | null {
  if (!/no longer available|not found|deprecated|not supported/i.test(message)) return null;
  return message.match(/use\s+models\/([a-z0-9.\-]+)/i)?.[1] ?? null;
}

async function callGemini(env: GeminiEnv, contents: { role: "user" | "model"; parts: { text: string }[] }[]): Promise<string> {
  try {
    return await callGeminiModel(env, env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL, contents);
  } catch (e) {
    // Google retires models from time to time and names the replacement in the error: follow it once.
    const next = suggestedModel((e as Error).message);
    if (!next) throw e;
    return callGeminiModel(env, next, contents);
  }
}

async function callGeminiModel(env: GeminiEnv, model: string, contents: { role: "user" | "model"; parts: { text: string }[] }[]): Promise<string> {
  const base = env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com";
  const res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY ?? "" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: GUIDE }] },
      contents,
      generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
    }),
  });
  const body = (await res.json().catch(() => ({}))) as GeminiResponse;
  if (!res.ok || body.error) throw new Error(`Gemini: ${body.error?.message ?? `HTTP ${res.status}`}`);
  const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  if (!text) throw new Error(`Gemini returned no content (${body.candidates?.[0]?.finishReason ?? "unknown"})`);
  return text;
}

function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  return JSON.parse(t);
}

export type GenerateResult = { draft: unknown; bot: Bot | null; issues: { level: string; message: string; node?: string }[] };

export async function generateBot(
  env: GeminiEnv,
  args: { spec: string; id: string; name: string; entryCode: string },
): Promise<GenerateResult> {
  if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY לא מוגדר ב-Cloudflare");
  const ask = `Build the bot.\nid: ${args.id}\nname: ${args.name}\nentryCodes: ["${args.entryCode}"]\n\nSPEC:\n${args.spec}`;
  const contents: { role: "user" | "model"; parts: { text: string }[] }[] = [{ role: "user", parts: [{ text: ask }] }];

  let last: GenerateResult | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callGemini(env, contents);
    let draft: unknown;
    try {
      draft = parseJson(text);
    } catch {
      contents.push({ role: "model", parts: [{ text }] }, { role: "user", parts: [{ text: "That was not valid JSON. Output only the JSON object." }] });
      continue;
    }
    // Keep identity fields as given, whatever the model wrote.
    if (draft && typeof draft === "object") Object.assign(draft, { id: args.id, name: args.name, entryCodes: [args.entryCode] });
    const { bot, issues } = loadBot(draft);
    last = { draft, bot, issues };
    const errors = issues.filter((i) => i.level === "error");
    if (bot && !errors.length) return last;
    contents.push(
      { role: "model", parts: [{ text }] },
      {
        role: "user",
        parts: [{ text: `Fix these problems and output the full corrected JSON:\n${errors.map((e) => `- ${e.node ? `[${e.node}] ` : ""}${e.message}`).join("\n")}` }],
      },
    );
  }
  if (last) return last;
  throw new Error("Gemini did not return a valid bot");
}

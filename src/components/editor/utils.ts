import type { BotInput } from "@/engine/schema";

export type Draft = BotInput;
export type DraftNode = Draft["nodes"][string];
export type NodeType = DraftNode["type"];

export const NODE_TYPES: { type: NodeType; label: string; icon: string; help: string }[] = [
  { type: "message", label: "הודעה", icon: "💬", help: "הבוט שולח הודעה וממשיך לשלב הבא" },
  { type: "choice", label: "שאלה עם כפתורים", icon: "🔘", help: "הלקוחה בוחרת תשובה מכפתורים או מרשימה – כל תשובה מובילה לשלב אחר" },
  { type: "input", label: "בקשת פרטים", icon: "✍️", help: "הבוט מבקש משהו (שם, מספר הזמנה, תמונה) ושומר את מה שנשלח" },
  { type: "scoreResult", label: "תוצאת שאלון", icon: "🏆", help: "בוחר את המוצר שקיבל הכי הרבה נקודות בתשובות" },
  { type: "handoff", label: "העברה לנציגה", icon: "🙋‍♀️", help: "הבוט נעצר והשיחה עוברת לתיבת \"שיחות\"" },
  { type: "contact", label: "כרטיס איש קשר", icon: "📇", help: "שולח כרטיס איש קשר שאפשר לשמור בלחיצה (למשל כדי לראות את הסטטוסים שלך), ואפשר לחכות שתאשר ששמרה לפני שממשיכים" },
  { type: "end", label: "סיום שיחה", icon: "🏁", help: "מסיים את השיחה (אפשר עם הודעה אחרונה)" },
];

export const typeInfo = (t: NodeType) => NODE_TYPES.find((n) => n.type === t)!;

export function newNode(type: NodeType): DraftNode {
  switch (type) {
    case "message":
      return { type, text: "טקסט ההודעה" };
    case "choice":
      return { type, text: "השאלה?", options: [{ id: "opt1", label: "אפשרות 1", next: "" }] };
    case "input":
      return { type, text: "מה ...?", variable: "answer", next: "" };
    case "scoreResult":
      return { type, outcomes: {}, tieBreaker: "" };
    case "handoff":
      return { type, text: "נציגה תחזור אלייך כאן בהקדם 💜" };
    case "contact":
      return {
        type,
        text: "לפני שנתחיל – שמרי אותנו באנשי הקשר 💜 ככה תראי את כל המבצעים וההגרלות בסטטוס",
        name: "",
        phone: "",
        askSaved: { afterSeconds: 60, text: "שמרת? 😊 ברגע שתאשרי נמשיך", button: "שמרתי ✅" },
      };
    case "end":
      return { type, text: "תודה! 💜" };
  }
}

export function uniqueId(draft: Draft, base: string) {
  let i = 1;
  while (`${base}_${i}` in draft.nodes) i++;
  return `${base}_${i}`;
}

/** Every node id this node points to. */
export function targets(node: DraftNode): string[] {
  const out: string[] = [];
  if (node.followUp?.goto) out.push(node.followUp.goto);
  if ((node.type === "message" || node.type === "contact") && node.next) out.push(node.next);
  if (node.type === "choice") out.push(...node.options.map((o) => o.next).filter(Boolean));
  if (node.type === "input" && node.next) out.push(node.next);
  if (node.type === "scoreResult") out.push(...Object.values(node.outcomes));
  return out;
}

export function referencesTo(draft: Draft, id: string): string[] {
  const where: string[] = [];
  if (draft.startNode === id) where.push("שלב הפתיחה");
  if (draft.fallbackNode === id) where.push("השלב למקרה שלא הבינו");
  for (const [k, v] of Object.entries(draft.keywords ?? {})) if (v === id) where.push(`מילת מפתח "${k}"`);
  for (const [nid, n] of Object.entries(draft.nodes)) if (nid !== id && targets(n).includes(id)) where.push(nid);
  return where;
}

/** Rename a node and update every reference to it. */
export function renameNode(draft: Draft, from: string, to: string): Draft {
  const r = (x: string | undefined) => (x === from ? to : x);
  const nodes: Draft["nodes"] = {};
  for (const [id, n] of Object.entries(draft.nodes)) {
    const c = structuredClone(n);
    if (c.followUp) c.followUp.goto = r(c.followUp.goto)!;
    if (c.type === "message" || c.type === "contact") c.next = r(c.next);
    if (c.type === "input") c.next = r(c.next)!;
    if (c.type === "choice") c.options = c.options.map((o) => ({ ...o, next: r(o.next)! }));
    if (c.type === "scoreResult") c.outcomes = Object.fromEntries(Object.entries(c.outcomes).map(([k, v]) => [k, r(v)!]));
    nodes[id === from ? to : id] = c;
  }
  return {
    ...draft,
    nodes,
    startNode: r(draft.startNode)!,
    fallbackNode: r(draft.fallbackNode),
    keywords: Object.fromEntries(Object.entries(draft.keywords ?? {}).map(([k, v]) => [k, r(v)!])),
  };
}

export function nodeSummary(n: DraftNode): string {
  if (n.type === "scoreResult") return Object.keys(n.outcomes).join(" / ") || "—";
  if (n.type === "contact") return `📇 ${n.name || "איש קשר"}`;
  const t = ("text" in n ? n.text : "") ?? "";
  return t.split("\n").find((l) => l.trim()) ?? "";
}

export function scoresToText(s?: Record<string, number>) {
  return Object.entries(s ?? {})
    .map(([k, v]) => `${k}:${v}`)
    .join(", ");
}

export function textToScores(t: string): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  for (const part of t.split(",")) {
    const [k, v] = part.split(":").map((x) => x.trim());
    if (k) out[k] = Number(v ?? 1) || 0;
  }
  return Object.keys(out).length ? out : undefined;
}

export function varsToText(s?: Record<string, string>) {
  return Object.entries(s ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join(", ");
}

export function textToVars(t: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const part of t.split(",")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return Object.keys(out).length ? out : undefined;
}

/** Layered layout for the map: BFS depth from the start node. */
export function layout(draft: Draft) {
  const depth = new Map<string, number>();
  const queue: string[] = [];
  const push = (id: string, d: number) => {
    if (!(id in draft.nodes) || depth.has(id)) return;
    depth.set(id, d);
    queue.push(id);
  };
  push(draft.startNode, 0);
  for (const v of Object.values(draft.keywords ?? {})) push(v, 1);
  while (queue.length) {
    const id = queue.shift()!;
    for (const t of targets(draft.nodes[id])) push(t, depth.get(id)! + 1);
  }
  const maxDepth = Math.max(0, ...depth.values());
  for (const id of Object.keys(draft.nodes)) if (!depth.has(id)) depth.set(id, maxDepth + 1);
  const layers: string[][] = [];
  for (const [id, d] of depth) (layers[d] ??= []).push(id);
  return { layers: layers.filter(Boolean), depth };
}

/** Short human title for a step: its first line of text, or its id. */
export function nodeTitle(id: string, n: DraftNode | undefined, max = 42): string {
  const t = n ? nodeSummary(n).replace(/\{\{\s*([\w.-]+)\s*\}\}/g, "…") : "";
  if (!t || t === "—") return id;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

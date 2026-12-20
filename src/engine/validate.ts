import { BotSchema, type Bot, type BotNode } from "./schema";
import { choiceMode, LIMITS } from "./render";

export type Issue = { level: "error" | "warning"; bot: string; node?: string; message: string };

/** Parse a raw bot definition and check it against the engine's and WhatsApp's rules. */
export function loadBot(raw: unknown): { bot: Bot | null; issues: Issue[] } {
  const parsed = BotSchema.safeParse(raw);
  if (!parsed.success) {
    const id = (raw as { id?: string })?.id ?? "?";
    return {
      bot: null,
      issues: parsed.error.issues.map((i) => ({
        level: "error" as const,
        bot: id,
        node: i.path[0] === "nodes" && typeof i.path[1] === "string" ? i.path[1] : undefined,
        message: `${i.path.join(".")}: ${i.message}`,
      })),
    };
  }
  return { bot: parsed.data, issues: validateBot(parsed.data) };
}

function refs(node: BotNode): string[] {
  const out: string[] = [];
  if (node.followUp) out.push(node.followUp.goto);
  switch (node.type) {
    case "message":
    case "contact":
      if (node.next) out.push(node.next);
      break;
    case "choice":
      out.push(...node.options.map((o) => o.next));
      break;
    case "input":
      out.push(node.next);
      break;
    case "scoreResult":
      out.push(...Object.values(node.outcomes));
      break;
  }
  return out;
}

export function validateBot(bot: Bot): Issue[] {
  const issues: Issue[] = [];
  const err = (message: string, node?: string) => issues.push({ level: "error", bot: bot.id, node, message });
  const warn = (message: string, node?: string) => issues.push({ level: "warning", bot: bot.id, node, message });
  const exists = (id: string) => id in bot.nodes;

  if (!exists(bot.startNode)) err(`startNode "${bot.startNode}" does not exist`);
  if (bot.fallbackNode && !exists(bot.fallbackNode)) err(`fallbackNode "${bot.fallbackNode}" does not exist`);
  for (const [k, target] of Object.entries(bot.keywords)) {
    if (!exists(target)) err(`keyword "${k}" points to missing node "${target}"`);
  }

  const scoredOutcomes = new Set<string>();
  for (const node of Object.values(bot.nodes)) {
    if (node.type === "choice") node.options.forEach((o) => Object.keys(o.scores ?? {}).forEach((k) => scoredOutcomes.add(k)));
  }

  for (const [id, node] of Object.entries(bot.nodes)) {
    for (const r of refs(node)) if (!exists(r)) err(`points to missing node "${r}"`, id);

    if (node.type === "message" && node.text.length > LIMITS.textBody)
      err(`text is ${node.text.length} chars (WhatsApp max ${LIMITS.textBody})`, id);

    if (node.type === "choice") {
      if (node.text.length > LIMITS.interactiveBody)
        err(`question text is ${node.text.length} chars (max ${LIMITS.interactiveBody} for buttons/lists)`, id);
      const ids = node.options.map((o) => o.id);
      if (new Set(ids).size !== ids.length) err("option ids must be unique", id);
      const mode = choiceMode(node);
      if (mode === "buttons") {
        if (node.options.length > LIMITS.maxButtons) err(`${node.options.length} buttons (max ${LIMITS.maxButtons})`, id);
        for (const o of node.options) {
          if (o.label.length > LIMITS.buttonTitle)
            err(`button "${o.label}" is ${o.label.length} chars (max ${LIMITS.buttonTitle})`, id);
          if (o.description) warn(`option "${o.id}" has a description, but buttons don't show descriptions`, id);
        }
      } else {
        if (node.options.length > LIMITS.maxListRows) err(`${node.options.length} list rows (max ${LIMITS.maxListRows})`, id);
        if (node.listButton.length > LIMITS.listButton) err(`listButton is longer than ${LIMITS.listButton} chars`, id);
        for (const o of node.options) {
          if (o.label.length > LIMITS.listRowTitle)
            err(`row "${o.label}" is ${o.label.length} chars (max ${LIMITS.listRowTitle})`, id);
          if (o.description && o.description.length > LIMITS.listRowDescription)
            err(`description of "${o.id}" is ${o.description.length} chars (max ${LIMITS.listRowDescription})`, id);
        }
      }
    }

    if (node.type === "contact") {
      if (node.text && node.text.length > LIMITS.textBody) err("text too long", id);
      const digits = node.phone.replace(/\D/g, "");
      if (digits.startsWith("0")) err(`phone "${node.phone}" must start with the country code (972...), not 0`, id);
      if (node.askSaved) {
        if (node.askSaved.button.length > LIMITS.buttonTitle)
          err(`button "${node.askSaved.button}" is ${node.askSaved.button.length} chars (max ${LIMITS.buttonTitle})`, id);
        if (node.askSaved.text.length > LIMITS.interactiveBody) err("question text too long", id);
      }
    }

    if (node.type === "input" && node.text.length > LIMITS.textBody) err("text too long", id);

    if (node.type === "scoreResult") {
      if (!(node.tieBreaker in node.outcomes)) err(`tieBreaker "${node.tieBreaker}" is not one of the outcomes`, id);
      for (const o of Object.keys(node.outcomes))
        if (!scoredOutcomes.has(o)) warn(`outcome "${o}" is never scored by any option`, id);
    }
  }

  // Unreachable nodes are usually a typo in a "next".
  const seen = new Set<string>();
  const queue = [bot.startNode, ...Object.values(bot.keywords), ...(bot.fallbackNode ? [bot.fallbackNode] : [])];
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id) || !exists(id)) continue;
    seen.add(id);
    queue.push(...refs(bot.nodes[id]));
  }
  for (const id of Object.keys(bot.nodes)) if (!seen.has(id)) warn("node is unreachable", id);

  return issues;
}

/** Checks across all bots that share a number: entry codes must not clash. */
export function validatePlatform(bots: Bot[]): Issue[] {
  const issues: Issue[] = [];
  const owner = new Map<string, string>();
  for (const b of bots) {
    if (owner.has(b.id)) issues.push({ level: "error", bot: b.id, message: "duplicate bot id" });
    for (const c of b.entryCodes) {
      const key = c.toUpperCase();
      const prev = owner.get(`code:${key}`);
      if (prev) issues.push({ level: "error", bot: b.id, message: `entry code "${c}" is already used by bot "${prev}"` });
      owner.set(`code:${key}`, b.id);
    }
    owner.set(b.id, b.id);
  }
  return issues;
}

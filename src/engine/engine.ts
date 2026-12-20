import type { Bot, BotNode } from "./schema";
import type { BotEvent, Incoming, Outgoing, Session, StepResult } from "./types";
import { interpolate, parsePayload, renderAskSaved, renderChoice, SAVED_OPTION } from "./render";

/**
 * The conversation engine. Pure functions: given a bot, a session and an
 * input, return the new session plus the messages to send. No I/O here, so the
 * same engine drives the simulator, WhatsApp, and tests.
 */

const MAX_STEPS = 50;

export function normalize(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export function newSession(bot: Bot, contactId: string, source: string | null, now: number): Session {
  return {
    contactId,
    botId: bot.id,
    source,
    status: "active",
    waitingFor: null,
    vars: {},
    scores: {},
    fallbackCount: 0,
    followUps: [],
    startedAt: now,
    lastActivityAt: now,
  };
}

class Run {
  outgoing: Outgoing[] = [];
  events: BotEvent[] = [];
  session: Session;

  constructor(
    readonly bot: Bot,
    session: Session,
    readonly now: number,
  ) {
    // Work on a copy so callers keep their original on failure.
    this.session = structuredClone(session);
  }

  result(): StepResult {
    return { session: this.session, outgoing: this.outgoing, events: this.events };
  }

  node(id: string): BotNode {
    const n = this.bot.nodes[id];
    if (!n) throw new Error(`Bot "${this.bot.id}": node "${id}" does not exist`);
    return n;
  }

  text(t: string) {
    this.outgoing.push({ kind: "text", text: interpolate(t, this.session.vars) });
  }

  /** Walk the graph from `startId` until a node waits for the user or the bot stops. */
  enter(startId: string) {
    let id: string | undefined = startId;
    const s = this.session;
    for (let steps = 0; id; steps++) {
      if (steps >= MAX_STEPS) throw new Error(`Bot "${this.bot.id}": loop detected at node "${id}"`);
      const node = this.node(id);
      this.events.push({ type: "node_entered", botId: this.bot.id, nodeId: id });
      s.waitingFor = null;

      if (node.followUp) {
        s.followUps.push({
          id: `${id}@${this.now}`,
          dueAt: this.now + node.followUp.afterMinutes * 60_000,
          goto: node.followUp.goto,
          cancelOnUserMessage: node.followUp.cancelOnUserMessage,
        });
      }

      switch (node.type) {
        case "message":
          this.text(node.text);
          id = node.next;
          break;
        case "choice":
          this.outgoing.push(renderChoice(id, node, s.vars));
          s.waitingFor = id;
          return;
        case "input":
          this.text(node.text);
          s.waitingFor = id;
          return;
        case "scoreResult": {
          const outcome = pickOutcome(s.scores, Object.keys(node.outcomes), node.tieBreaker);
          this.events.push({
            type: "score_result",
            botId: this.bot.id,
            nodeId: id,
            outcome,
            scores: { ...s.scores },
          });
          s.vars.result = outcome;
          if (node.resetScores) s.scores = {};
          id = node.outcomes[outcome];
          break;
        }
        case "handoff": {
          this.text(node.text);
          s.status = "handoff";
          s.followUps = [];
          this.events.push({
            type: "handoff",
            botId: this.bot.id,
            nodeId: id,
            summary: interpolate(node.summary ?? "", s.vars),
          });
          return;
        }
        case "contact":
          if (node.text) this.text(node.text);
          this.outgoing.push({
            kind: "contact",
            name: interpolate(node.name, s.vars),
            phone: node.phone.replace(/\D/g, ""),
            ...(node.org ? { org: node.org } : {}),
          });
          if (node.askSaved) {
            s.waitingFor = id;
            if (node.askSaved.afterSeconds <= 0) this.outgoing.push(renderAskSaved(id, node, s.vars));
            else
              s.followUps.push({
                id: `${id}@saved@${this.now}`,
                dueAt: this.now + node.askSaved.afterSeconds * 1000,
                goto: id,
                cancelOnUserMessage: true,
                askSaved: true,
              });
            return;
          }
          id = node.next;
          break;
        case "end":
          if (node.text) this.text(node.text);
          s.status = "ended";
          return;
      }
    }
  }

  fallback(nodeId: string | null) {
    const s = this.session;
    s.fallbackCount++;
    this.events.push({ type: "fallback", botId: this.bot.id, nodeId });
    if (s.fallbackCount >= this.bot.maxFallbacks && this.bot.fallbackNode) {
      s.fallbackCount = 0;
      this.enter(this.bot.fallbackNode);
      return;
    }
    const node = nodeId ? this.node(nodeId) : null;
    if (node?.type === "input") {
      this.text(node.retryText ?? node.text);
      return;
    }
    this.text(this.bot.fallbackText);
    if (nodeId && node?.type === "choice") this.outgoing.push(renderChoice(nodeId, node, s.vars));
  }
}

export function pickOutcome(scores: Record<string, number>, outcomes: string[], tieBreaker: string): string {
  let best = tieBreaker;
  let bestScore = scores[tieBreaker] ?? 0;
  for (const o of outcomes) {
    const v = scores[o] ?? 0;
    if (v > bestScore) {
      best = o;
      bestScore = v;
    }
  }
  return best;
}

/** Start (or restart) the bot from its first node. */
export function start(bot: Bot, session: Session, now: number): StepResult {
  const run = new Run(bot, session, now);
  run.events.push({ type: "session_started", botId: bot.id, source: session.source });
  run.enter(bot.startNode);
  return run.result();
}

/** Handle one message from the user. */
export function handleMessage(bot: Bot, session: Session, msg: Incoming, now: number): StepResult {
  const run = new Run(bot, session, now);
  const s = run.session;
  s.lastActivityAt = now;
  s.followUps = s.followUps.filter((f) => !f.cancelOnUserMessage);

  if (s.status !== "active") return run.result(); // handoff/ended: the router decides

  // 1. Global keywords ("תפריט", "נציגה") work from anywhere.
  if (msg.kind === "text") {
    const target = Object.entries(bot.keywords).find(([k]) => normalize(k) === normalize(msg.text));
    if (target) {
      s.fallbackCount = 0;
      run.enter(target[1]);
      return run.result();
    }
  }

  // 2. A tap on a button — even an older one from earlier in the chat.
  if (msg.kind === "reply") {
    const p = parsePayload(msg.payload);
    const node = p ? bot.nodes[p.nodeId] : undefined;
    const option = node?.type === "choice" ? node.options.find((o) => o.id === p!.optionId) : undefined;
    if (p && option) {
      choose(run, p.nodeId, option);
      return run.result();
    }
    if (p && node?.type === "contact" && p.optionId === SAVED_OPTION) {
      confirmSaved(run, p.nodeId, node.next);
      return run.result();
    }
  }

  // 3. Nothing pending (or the node was removed in a newer version): start again.
  if (!s.waitingFor || !bot.nodes[s.waitingFor]) {
    run.enter(bot.startNode);
    return run.result();
  }

  const nodeId = s.waitingFor;
  const node = run.node(nodeId);

  if (node.type === "choice") {
    const typed = msg.kind === "text" ? normalize(msg.text) : msg.kind === "reply" ? normalize(msg.title ?? "") : "";
    const byNumber = /^\d+$/.test(typed) ? node.options[Number(typed) - 1] : undefined;
    const option = byNumber ?? node.options.find((o) => normalize(o.label) === typed);
    if (option) choose(run, nodeId, option);
    else run.fallback(nodeId);
    return run.result();
  }

  // Waiting for "I saved the contact": any message counts.
  if (node.type === "contact") {
    confirmSaved(run, nodeId, node.next);
    return run.result();
  }

  if (node.type === "input") {
    const value =
      node.accept === "text"
        ? msg.kind === "text" && msg.text.trim()
          ? msg.text.trim()
          : null
        : msg.kind === "image"
          ? msg.url
          : null;
    if (value === null) {
      run.fallback(nodeId);
      return run.result();
    }
    s.vars[node.variable] = value;
    s.fallbackCount = 0;
    run.events.push({ type: "input_saved", botId: bot.id, nodeId, variable: node.variable });
    run.enter(node.next);
    return run.result();
  }

  run.fallback(nodeId);
  return run.result();
}

function choose(run: Run, nodeId: string, option: { id: string; next: string; scores?: Record<string, number>; set?: Record<string, string> }) {
  const s = run.session;
  s.fallbackCount = 0;
  for (const [k, v] of Object.entries(option.scores ?? {})) s.scores[k] = (s.scores[k] ?? 0) + v;
  Object.assign(s.vars, option.set ?? {});
  run.events.push({ type: "option_chosen", botId: run.bot.id, nodeId, optionId: option.id });
  run.enter(option.next);
}

function confirmSaved(run: Run, nodeId: string, next: string | undefined) {
  const s = run.session;
  s.fallbackCount = 0;
  s.waitingFor = null;
  run.events.push({ type: "option_chosen", botId: run.bot.id, nodeId, optionId: SAVED_OPTION });
  if (next) run.enter(next);
}

/** Fire follow-ups whose time has come. */
export function runDueFollowUps(bot: Bot, session: Session, now: number): StepResult {
  const run = new Run(bot, session, now);
  const s = run.session;
  const due = s.followUps.filter((f) => f.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
  if (!due.length) return run.result();
  s.followUps = s.followUps.filter((f) => f.dueAt > now);
  if (s.status !== "active") return run.result();
  for (const f of due) {
    if (!bot.nodes[f.goto]) continue; // node removed since the follow-up was scheduled
    if (f.askSaved) {
      const n = bot.nodes[f.goto];
      // Only if she is still at that card (didn't write or move on meanwhile).
      if (n.type === "contact" && n.askSaved && run.session.waitingFor === f.goto)
        run.outgoing.push(renderAskSaved(f.goto, n, run.session.vars));
      continue;
    }
    run.events.push({ type: "followup_fired", botId: bot.id, nodeId: f.goto });
    run.enter(f.goto);
    if (run.session.status !== "active") break;
  }
  return run.result();
}

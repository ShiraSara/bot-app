import type { BotNode, ChoiceNode } from "./schema";
import type { Outgoing } from "./types";

/** WhatsApp Cloud API limits for interactive messages. */
export const LIMITS = {
  textBody: 4096,
  interactiveBody: 1024,
  maxButtons: 3,
  buttonTitle: 20,
  maxListRows: 10,
  listRowTitle: 24,
  listRowDescription: 72,
  listButton: 20,
} as const;

export function interpolate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key: string) => vars[key] ?? "");
}

/** Payload attached to each button/row so a tap can be traced back to its node. */
export function optionPayload(nodeId: string, optionId: string): string {
  return `${nodeId}::${optionId}`;
}

export function parsePayload(payload: string): { nodeId: string; optionId: string } | null {
  const i = payload.lastIndexOf("::");
  if (i <= 0) return null;
  return { nodeId: payload.slice(0, i), optionId: payload.slice(i + 2) };
}

export function choiceMode(node: ChoiceNode): "buttons" | "list" {
  if (node.display !== "auto") return node.display;
  const fitsButtons =
    node.options.length <= LIMITS.maxButtons &&
    node.options.every((o) => o.label.length <= LIMITS.buttonTitle);
  return fitsButtons ? "buttons" : "list";
}

export function renderChoice(nodeId: string, node: ChoiceNode, vars: Record<string, string>): Outgoing {
  const text = interpolate(node.text, vars);
  if (choiceMode(node) === "buttons") {
    return {
      kind: "buttons",
      text,
      buttons: node.options.map((o) => ({ id: optionPayload(nodeId, o.id), title: o.label })),
    };
  }
  return {
    kind: "list",
    text,
    button: node.listButton,
    rows: node.options.map((o) => ({
      id: optionPayload(nodeId, o.id),
      title: o.label,
      description: o.description,
    })),
  };
}

/** Plain-text version of an outgoing message (logs, previews, tests). */
export function outgoingText(o: Outgoing): string {
  return o.kind === "contact" ? `📇 ${o.name} +${o.phone}` : o.text;
}

export const SAVED_OPTION = "saved";

/** The "did you save us?" question of a contact step. */
export function renderAskSaved(nodeId: string, node: Extract<BotNode, { type: "contact" }>, vars: Record<string, string>): Outgoing {
  const ask = node.askSaved!;
  return { kind: "buttons", text: interpolate(ask.text, vars), buttons: [{ id: optionPayload(nodeId, SAVED_OPTION), title: ask.button }] };
}

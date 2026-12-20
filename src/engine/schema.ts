import { z } from "zod";

/**
 * Bot definition schema.
 * A bot is a graph of nodes. Each node either sends something and moves on
 * (message, scoreResult) or waits for the user (choice, input), or stops the
 * bot (handoff, end).
 */

const nodeId = z.string().min(1);

/** Schedule a node to run later (e.g. "did you buy?" after 10 minutes). */
export const FollowUpSchema = z.object({
  afterMinutes: z.number().positive(),
  goto: nodeId,
  /** If the user sends anything before the follow-up fires, cancel it. */
  cancelOnUserMessage: z.boolean().default(true),
});

const baseNode = {
  /** Optional free-form note for the bot author; never sent. */
  note: z.string().optional(),
  followUp: FollowUpSchema.optional(),
};

export const MessageNodeSchema = z.object({
  type: z.literal("message"),
  text: z.string().min(1),
  next: nodeId.optional(),
  ...baseNode,
});

export const ChoiceOptionSchema = z.object({
  id: z.string().min(1),
  /** Button text (<=20 chars) or list row title (<=24 chars). */
  label: z.string().min(1),
  /** Only shown in list mode (<=72 chars). */
  description: z.string().optional(),
  next: nodeId,
  /** Points added to products/outcomes, used by a scoreResult node. */
  scores: z.record(z.string(), z.number()).optional(),
  /** Variables stored on the session when this option is picked. */
  set: z.record(z.string(), z.string()).optional(),
});

export const ChoiceNodeSchema = z.object({
  type: z.literal("choice"),
  text: z.string().min(1),
  options: z.array(ChoiceOptionSchema).min(1),
  /** auto = buttons when possible (<=3 short options), otherwise a list. */
  display: z.enum(["auto", "buttons", "list"]).default("auto"),
  /** Text on the button that opens a list (<=20 chars). */
  listButton: z.string().default("בחירה"),
  ...baseNode,
});

export const InputNodeSchema = z.object({
  type: z.literal("input"),
  text: z.string().min(1),
  /** Session variable the answer is saved into. */
  variable: z.string().min(1),
  accept: z.enum(["text", "image"]).default("text"),
  /** Sent when the user sends the wrong kind of input. */
  retryText: z.string().optional(),
  next: nodeId,
  ...baseNode,
});

export const ScoreResultNodeSchema = z.object({
  type: z.literal("scoreResult"),
  /** outcome key (as used in option.scores) -> node to go to */
  outcomes: z.record(z.string(), nodeId),
  /** Outcome that wins a tie, or when nothing was scored. */
  tieBreaker: z.string(),
  /** Reset the scores after computing the result. */
  resetScores: z.boolean().default(true),
  ...baseNode,
});

export const HandoffNodeSchema = z.object({
  type: z.literal("handoff"),
  text: z.string().min(1),
  /** Internal summary for the human agent; supports {{variables}}. */
  summary: z.string().optional(),
  ...baseNode,
});

/**
 * Sends a contact card (vCard) the user can save with one tap. Typical use:
 * "save our number so you see our WhatsApp status". Continues like a message.
 */
export const ContactNodeSchema = z.object({
  type: z.literal("contact"),
  /** Optional message sent right before the card. */
  text: z.string().optional(),
  /** Name shown on the card and saved in the user's phone. */
  name: z.string().min(1),
  /** International format, digits only is fine: 972501234567. */
  phone: z.string().regex(/^\+?[\d\s-]{8,20}$/, "phone must be an international number, e.g. 972501234567"),
  /** Company / business name on the card. */
  org: z.string().optional(),
  /**
   * Wait until the user confirms she saved the contact before moving on.
   * The question with a single button is sent `afterSeconds` after the card
   * (0 = right away). Any message from the user also counts as "saved".
   */
  askSaved: z
    .object({
      afterSeconds: z.number().min(0).default(60),
      text: z.string().min(1).default("שמרת? 😊"),
      button: z.string().min(1).default("שמרתי ✅"),
    })
    .optional(),
  next: nodeId.optional(),
  ...baseNode,
});

export const EndNodeSchema = z.object({
  type: z.literal("end"),
  text: z.string().optional(),
  ...baseNode,
});

export const NodeSchema = z.discriminatedUnion("type", [
  MessageNodeSchema,
  ChoiceNodeSchema,
  InputNodeSchema,
  ScoreResultNodeSchema,
  HandoffNodeSchema,
  ContactNodeSchema,
  EndNodeSchema,
]);

export const BotSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  /** Codes in the first message that route a user to this bot (wa.me/...?text=CODE). */
  entryCodes: z.array(z.string().min(2)).min(1),
  startNode: nodeId,
  nodes: z.record(nodeId, NodeSchema),
  /** Exact-match keywords that jump to a node from anywhere, e.g. "תפריט". */
  keywords: z.record(z.string(), nodeId).default({}),
  /** Sent when the user's reply doesn't match any option. */
  fallbackText: z.string().default("לא הבנתי 🙈 אפשר לבחור באחת מהאפשרויות:"),
  /** After this many unmatched replies in a row, go to fallbackNode. */
  maxFallbacks: z.number().int().positive().default(2),
  fallbackNode: nodeId.optional(),
  /** Hours of inactivity after which a message without a code restarts the bot. */
  sessionTimeoutHours: z.number().positive().default(24),
});

export type FollowUp = z.infer<typeof FollowUpSchema>;
export type ChoiceOption = z.infer<typeof ChoiceOptionSchema>;
export type BotNode = z.infer<typeof NodeSchema>;
export type ChoiceNode = z.infer<typeof ChoiceNodeSchema>;
export type Bot = z.infer<typeof BotSchema>;
export type BotInput = z.input<typeof BotSchema>;

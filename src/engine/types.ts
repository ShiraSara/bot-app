/** What the user sent us (already normalized from WhatsApp / the simulator). */
export type Incoming =
  | { kind: "text"; text: string }
  /** Tap on a button or list row. `payload` is the id we attached when sending. */
  | { kind: "reply"; payload: string; title?: string }
  | { kind: "image"; url: string; caption?: string }
  /** Anything the engine doesn't understand (voice note, sticker, location...). */
  | { kind: "other"; type: string };

/** What we send back. Mirrors what WhatsApp can display. */
export type Outgoing =
  | { kind: "text"; text: string }
  | { kind: "buttons"; text: string; buttons: { id: string; title: string }[] }
  | {
      kind: "list";
      text: string;
      button: string;
      rows: { id: string; title: string; description?: string }[];
    }
  /** A contact card the user can save. `phone` is digits only, with country code. */
  | { kind: "contact"; name: string; phone: string; org?: string };

export type PendingFollowUp = {
  id: string;
  dueAt: number;
  goto: string;
  cancelOnUserMessage: boolean;
  /** Re-send the "did you save the contact?" question of contact step `goto`, instead of entering it. */
  askSaved?: boolean;
};

export type SessionStatus = "active" | "handoff" | "ended";

export type Session = {
  contactId: string;
  botId: string;
  /** Entry code the user came in with (which campaign / influencer). */
  source: string | null;
  status: SessionStatus;
  /** Node waiting for the user's answer, or null when the last path finished. */
  waitingFor: string | null;
  vars: Record<string, string>;
  scores: Record<string, number>;
  fallbackCount: number;
  followUps: PendingFollowUp[];
  startedAt: number;
  lastActivityAt: number;
};

/** Analytics / audit events produced by the engine. */
export type BotEvent =
  | { type: "session_started"; botId: string; source: string | null }
  | { type: "node_entered"; botId: string; nodeId: string }
  | { type: "option_chosen"; botId: string; nodeId: string; optionId: string }
  | { type: "score_result"; botId: string; nodeId: string; outcome: string; scores: Record<string, number> }
  | { type: "input_saved"; botId: string; nodeId: string; variable: string }
  | { type: "fallback"; botId: string; nodeId: string | null }
  | { type: "followup_fired"; botId: string; nodeId: string }
  | { type: "handoff"; botId: string; nodeId: string; summary: string };

export type StepResult = {
  session: Session;
  outgoing: Outgoing[];
  events: BotEvent[];
};

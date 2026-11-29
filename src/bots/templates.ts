import type { BotInput } from "../engine/schema";
import giveawayDemo from "./giveaway-demo.json";

/** Starting points for a new bot in the builder. */
export const templates: { id: string; name: string; description: string; build: (id: string, name: string, code: string) => BotInput }[] = [
  {
    id: "menu",
    name: "תפריט שאלות נפוצות",
    description: "הודעת פתיחה, תפריט נושאים ותשובות, עם העברה לנציגה",
    build: (id, name, code) => ({
      id,
      name,
      entryCodes: [code],
      startNode: "welcome",
      keywords: { "תפריט": "main_menu", "נציגה": "human" },
      fallbackNode: "anything_else",
      nodes: {
        welcome: { type: "message", text: `הי! ברוכה הבאה ל-${name} 👋`, next: "main_menu" },
        main_menu: {
          type: "choice",
          text: "איך אפשר לעזור?",
          options: [
            { id: "q1", label: "שאלה ראשונה", next: "a1" },
            { id: "q2", label: "שאלה שנייה", next: "a2" },
            { id: "human", label: "נציגה אנושית", next: "human" },
          ],
        },
        a1: { type: "message", text: "התשובה לשאלה הראשונה.", next: "anything_else" },
        a2: { type: "message", text: "התשובה לשאלה השנייה.", next: "anything_else" },
        anything_else: {
          type: "choice",
          text: "אפשר לעזור במשהו נוסף?",
          options: [
            { id: "menu", label: "חזרה לתפריט", next: "main_menu" },
            { id: "human", label: "נציגה אנושית", next: "human" },
          ],
        },
        human: { type: "handoff", text: "בשמחה! נציגה תחזור אלייך כאן בהקדם 💜", summary: "ביקשה נציגה" },
      },
    }),
  },
  {
    id: "quiz",
    name: "שאלון התאמת מוצר",
    description: "שאלות עם ניקוד, ובסוף המלצה על המוצר המתאים ותזכורת אחרי 10 דקות",
    build: (id, name, code) => ({
      id,
      name,
      entryCodes: [code],
      startNode: "welcome",
      keywords: { "תפריט": "welcome" },
      nodes: {
        welcome: { type: "message", text: "הי! נמצא יחד את המוצר שהכי מתאים לך ✨", next: "q1" },
        q1: {
          type: "choice",
          text: "שאלה ראשונה?",
          options: [
            { id: "a", label: "תשובה א׳", scores: { productA: 1 }, next: "q2" },
            { id: "b", label: "תשובה ב׳", scores: { productB: 1 }, next: "q2" },
          ],
        },
        q2: {
          type: "choice",
          text: "שאלה שנייה?",
          options: [
            { id: "a", label: "תשובה א׳", scores: { productA: 1 }, next: "result" },
            { id: "b", label: "תשובה ב׳", scores: { productB: 1 }, next: "result" },
          ],
        },
        result: { type: "scoreResult", outcomes: { productA: "result_a", productB: "result_b" }, tieBreaker: "productA" },
        result_a: {
          type: "message",
          text: "מוצר א׳ מתאים לך! לרכישה: https://example.com/a",
          followUp: { afterMinutes: 10, goto: "followup" },
        },
        result_b: {
          type: "message",
          text: "מוצר ב׳ מתאים לך! לרכישה: https://example.com/b",
          followUp: { afterMinutes: 10, goto: "followup" },
        },
        followup: {
          type: "choice",
          text: "הי, הסתדרת? אפשר לעזור במשהו?",
          options: [
            { id: "done", label: "הכל טוב, תודה!", next: "bye" },
            { id: "human", label: "לדבר עם נציגה", next: "human" },
          ],
        },
        bye: { type: "end", text: "תתחדשי! 💜" },
        human: { type: "handoff", text: "בשמחה! נציגה תחזור אלייך כאן בהקדם 💜", summary: "שאלון – המלצה: {{result}}" },
      },
    }),
  },
  {
    id: "giveaway",
    name: "הגרלה",
    description: "איסוף שם ואישור תקנון",
    build: (id, name, code) => ({ ...(giveawayDemo as BotInput), id, name, entryCodes: [code] }),
  },
  {
    id: "empty",
    name: "ריק",
    description: "הודעה אחת, ומשם בונים",
    build: (id, name, code) => ({
      id,
      name,
      entryCodes: [code],
      startNode: "welcome",
      nodes: { welcome: { type: "message", text: "הי! 👋" } },
    }),
  },
];

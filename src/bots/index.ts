import type { Bot } from "../engine/schema";
import type { PlatformConfig } from "../engine/router";
import { loadBot, validatePlatform, type Issue } from "../engine/validate";
import zomee from "./zomee.json";
import giveawayDemo from "./giveaway-demo.json";

/** All bot definitions served from the shared number. Add new bots here. */
export const rawBots: unknown[] = [zomee, giveawayDemo];

export function loadAllBots(): { bots: Bot[]; issues: Issue[] } {
  const bots: Bot[] = [];
  const issues: Issue[] = [];
  for (const raw of rawBots) {
    const r = loadBot(raw);
    issues.push(...r.issues);
    if (r.bot) bots.push(r.bot);
  }
  issues.push(...validatePlatform(bots));
  return { bots, issues };
}

export function platformConfig(): PlatformConfig {
  const { bots, issues } = loadAllBots();
  const errors = issues.filter((i) => i.level === "error");
  if (errors.length) {
    throw new Error("Invalid bot definitions:\n" + errors.map((e) => `[${e.bot}${e.node ? `/${e.node}` : ""}] ${e.message}`).join("\n"));
  }
  return {
    bots,
    defaultReply: "הי! 👋 לא הצלחנו לזהות מאיזה קמפיין הגעת. אפשר לשלוח שוב את ההודעה מהקישור שקיבלת?",
  };
}

import type { Bot } from "../engine/schema";
import { loadBot } from "../engine/validate";

export type BotRow = {
  id: string;
  name: string;
  draft: string;
  published: string | null;
  published_at: number | null;
  updated_at: number;
};

/** Published bot definitions, parsed. Invalid ones are skipped (publishing validates). */
export async function loadPublishedBots(db: D1Database): Promise<Bot[]> {
  const { results } = await db.prepare(`SELECT published FROM bots WHERE published IS NOT NULL`).all<{ published: string }>();
  const bots: Bot[] = [];
  for (const r of results) {
    const { bot } = loadBot(JSON.parse(r.published));
    if (bot) bots.push(bot);
  }
  return bots;
}

export async function getBotRow(db: D1Database, id: string) {
  return db.prepare(`SELECT * FROM bots WHERE id = ?`).bind(id).first<BotRow>();
}

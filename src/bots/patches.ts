/** Make Zomee quieter: no "anything else?" after every answer, no 10-minute "did you buy?" message. */
export function quietZomee(def: unknown): unknown {
  const bot = def as { nodes?: Record<string, { next?: string; followUp?: { goto?: string } }> };
  if (!bot?.nodes) return def;
  const nodes: typeof bot.nodes = {};
  for (const [id, node] of Object.entries(bot.nodes)) {
    const n = { ...node };
    if (n.next === "anything_else") delete n.next;
    if (n.followUp?.goto === "followup_purchase") delete n.followUp;
    nodes[id] = n;
  }
  return { ...bot, nodes };
}

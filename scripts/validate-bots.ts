import { loadAllBots } from "../src/bots/index";

const { bots, issues } = loadAllBots();
for (const i of issues) {
  const where = i.node ? `${i.bot}/${i.node}` : i.bot;
  console.log(`${i.level === "error" ? "✖ error  " : "⚠ warning"} [${where}] ${i.message}`);
}
const errors = issues.filter((i) => i.level === "error").length;
console.log(`\n${bots.length} bots checked, ${errors} errors, ${issues.length - errors} warnings`);
process.exit(errors ? 1 : 0);

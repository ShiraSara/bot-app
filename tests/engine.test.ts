import { describe, expect, it } from "vitest";
import { Router } from "@/engine/router";
import { MemoryStore } from "@/engine/store";
import { loadBot } from "@/engine/validate";
import { platformConfig } from "@/bots";
import { templates } from "@/bots/templates";
import { quietZomee } from "@/bots/patches";
import type { Outgoing } from "@/engine/types";
import { outgoingText as tx } from "@/engine/render";

const T0 = Date.UTC(2026, 10, 29, 10, 0);
const MIN = 60_000;

function setup() {
  const store = new MemoryStore();
  const router = new Router(platformConfig(), store);
  let now = T0;
  const send = (text: string) => router.handleIncoming("u1", { kind: "text", text }, (now += 1000));
  const tap = (payload: string) => router.handleIncoming("u1", { kind: "reply", payload }, (now += 1000));
  const advance = (ms: number) => router.tick((now += ms));
  return { store, router, send, tap, advance, session: () => store.getSession("u1") };
}

const last = (out: Outgoing[]) => out[out.length - 1];
const allText = (out: Outgoing[]) => out.map(tx).join("\n");

describe("routing on a shared number", () => {
  it("unknown sender without a code gets the default reply", async () => {
    const { send } = setup();
    const r = await send("שלום");
    expect(r.botId).toBeNull();
    expect(allText(r.outgoing)).toContain("לא הצלחנו לזהות");
  });

  it("entry code starts the right bot and records the source", async () => {
    const { send, session } = setup();
    const r = await send("הי, הגעתי מהסטורי ZOMEE");
    expect(r.botId).toBe("zomee");
    expect(tx(r.outgoing[0])).toContain("חלבית");
    expect(last(r.outgoing).kind).toBe("list");
    expect((await session())?.source).toBe("ZOMEE");
  });

  it("longest code wins and a new code switches bots mid-conversation", async () => {
    const { send, session } = setup();
    await send("ZOMEE");
    const r = await send("GIVEAWAY-NOA");
    expect(r.botId).toBe("giveaway-demo");
    expect((await session())?.source).toBe("GIVEAWAY-NOA");
  });

  it("does not match a code inside another word", async () => {
    const { send } = setup();
    expect((await send("ZOMEEX")).botId).toBeNull();
  });
});

describe("zomee pump quiz", () => {
  it("W1 path by tapping buttons, then stays quiet", async () => {
    const { send, tap, advance, session } = setup();
    await send("ZOMEE");
    await tap("main_menu::pumps");
    await tap("quiz_q1::wearable");
    await tap("quiz_q2::heating");
    await tap("quiz_q3::small");
    const r = await tap("quiz_q4::less");
    expect(allText(r.outgoing)).toContain("W1");
    expect(allText(r.outgoing)).not.toContain("משהו נוסף");
    expect((await session())?.vars.result).toBe("w1");
    expect(await advance(30 * MIN)).toEqual([]); // no "did you buy?" nudge
  });

  it("writing again after an answer starts over", async () => {
    const { send, tap } = setup();
    await send("ZOMEE");
    await tap("main_menu::coupon");
    const r = await send("תודה");
    expect(last(r.outgoing).kind).toBe("list");
  });

  it("Fit wins with 3 points; typing numbers and labels also works", async () => {
    const { send } = setup();
    await send("ZOMEE");
    await send("1"); // first row of the main menu
    await send("משאבה לבישה");
    await send("2"); // separate container -> fit
    await send("גדולה"); // fit
    const r = await send("פחות חשוב לי"); // fit
    expect(allText(r.outgoing)).toContain("Fit");
  });

  it("cones go straight to Z2", async () => {
    const { send, tap } = setup();
    await send("ZOMEE");
    await tap("main_menu::pumps");
    const r = await tap("quiz_q1::cones");
    expect(allText(r.outgoing)).toContain("Z2");
  });

  it("follow-up is cancelled if she keeps chatting", async () => {
    const { send, tap, advance } = setup();
    await send("ZOMEE");
    await tap("main_menu::pumps");
    await tap("quiz_q1::cones");
    await send("תפריט");
    expect(await advance(15 * MIN)).toEqual([]);
  });

  it("buttons sent for a 2-option question, list for the main menu", async () => {
    const { send, tap } = setup();
    const r1 = await send("ZOMEE");
    expect(last(r1.outgoing).kind).toBe("list");
    const r2 = await tap("main_menu::pumps");
    expect(last(r2.outgoing).kind).toBe("buttons");
  });
});

describe("returns flow, handoff and fallbacks", () => {
  it("collects order number and photo, then hands off and stays silent", async () => {
    const { send, tap, router, session } = setup();
    await send("ZOMEE");
    await tap("main_menu::returns");
    await tap("returns::start_return");
    await send("12345");
    const noPhoto = await send("הנה");
    expect(tx(noPhoto.outgoing[0])).toContain("תמונה");
    const r = await router.handleIncoming("u1", { kind: "image", url: "https://img/1.jpg" }, T0 + 60 * MIN);
    expect(tx(r.outgoing[0])).toContain("נציגה");
    const s = await session();
    expect(s?.status).toBe("handoff");
    expect(s?.vars.orderNumber).toBe("12345");

    const silent = await send("יש עדכון?");
    expect(silent.outgoing).toEqual([]);
    expect(silent.forHuman).toBe(true);

    await router.releaseHandoff("u1");
    const back = await send("היי");
    expect(last(back.outgoing).kind).toBe("list"); // main menu again
  });

  it("two unmatched replies lead to the 'anything else' node", async () => {
    const { send } = setup();
    await send("ZOMEE");
    const r1 = await send("בלה בלה");
    expect(tx(r1.outgoing[0])).toContain("לא הבנתי");
    const r2 = await send("עוד שטויות");
    expect(tx(r2.outgoing[0])).toContain("משהו נוסף");
  });

  it("an old button from earlier in the chat still works", async () => {
    const { send, tap } = setup();
    await send("ZOMEE");
    await tap("main_menu::coupon");
    const r = await tap("main_menu::shipping");
    expect(last(r.outgoing).kind).toBe("buttons");
    expect(tx(last(r.outgoing))).toContain("המשלוח");
  });

  it("session expires after 24h and restarts without a code", async () => {
    const { send, router } = setup();
    await send("ZOMEE");
    const r = await router.handleIncoming("u1", { kind: "text", text: "הי" }, T0 + 25 * 60 * MIN);
    expect(tx(r.outgoing[0])).toContain("חלבית");
  });
});

describe("giveaway demo", () => {
  it("stores the name and interpolates it", async () => {
    const { send, tap } = setup();
    await send("GIVEAWAY");
    const r = await send("נועה");
    expect(tx(r.outgoing[0])).toContain("נועה, כדי להשתתף");
    const done = await tap("consent::yes");
    expect(tx(done.outgoing[0])).toContain("נועה, נרשמת");
  });
});

describe("validator", () => {
  it("catches WhatsApp limits and broken links", () => {
    const { issues } = loadBot({
      id: "bad",
      name: "bad",
      entryCodes: ["BAD"],
      startNode: "q",
      nodes: {
        q: {
          type: "choice",
          text: "?",
          display: "buttons",
          options: [
            { id: "a", label: "טקסט ארוך מדי בשביל כפתור בוואטסאפ", next: "nowhere" },
            { id: "b", label: "ב", next: "q" },
            { id: "c", label: "ג", next: "q" },
            { id: "d", label: "ד", next: "q" },
          ],
        },
        orphan: { type: "message", text: "x" },
      },
    });
    const msgs = issues.map((i) => i.message).join("\n");
    expect(msgs).toContain("4 buttons");
    expect(msgs).toContain("max 20");
    expect(msgs).toContain('missing node "nowhere"');
    expect(msgs).toContain("unreachable");
  });
});

describe("robustness after a bot is edited", () => {
  it("restarts when the node she was waiting on was removed", async () => {
    const { send, store } = setup();
    await send("ZOMEE");
    const s = (await store.getSession("u1"))!;
    await store.saveSession({ ...s, waitingFor: "deleted_node" });
    const r = await new Router(platformConfig(), store).handleIncoming("u1", { kind: "text", text: "היי" }, T0 + 5 * MIN);
    expect(last(r.outgoing).kind).toBe("list");
  });

  it("Z2 path is counted as a quiz result", async () => {
    const { send, tap, session } = setup();
    await send("ZOMEE");
    await tap("main_menu::pumps");
    await tap("quiz_q1::cones");
    expect((await session())?.vars.result).toBe("z2");
  });
});

describe("main bot", () => {
  function withMain() {
    const store = new MemoryStore();
    const router = new Router({ ...platformConfig(), defaultBotId: "zomee" }, store);
    return { store, router };
  }

  it("answers someone who writes without a code", async () => {
    const { router } = withMain();
    const r = await router.handleIncoming("u9", { kind: "text", text: "היי" }, T0);
    expect(r.botId).toBe("zomee");
    expect(tx(r.outgoing[0])).toContain("חלבית");
  });

  it("entry codes of other bots still win", async () => {
    const { router } = withMain();
    const r = await router.handleIncoming("u9", { kind: "text", text: "GIVEAWAY" }, T0);
    expect(r.botId).toBe("giveaway-demo");
  });

  it("an expired session without a code goes back to the main bot", async () => {
    const { router } = withMain();
    await router.handleIncoming("u9", { kind: "text", text: "GIVEAWAY" }, T0);
    const r = await router.handleIncoming("u9", { kind: "text", text: "הי" }, T0 + 25 * 60 * MIN);
    expect(r.botId).toBe("zomee");
  });

  it("a main bot that is not published is ignored", async () => {
    const store = new MemoryStore();
    const router = new Router({ ...platformConfig(), defaultBotId: "nope" }, store);
    const r = await router.handleIncoming("u9", { kind: "text", text: "היי" }, T0);
    expect(r.botId).toBeNull();
  });
});

describe("follow-ups (quiz template)", () => {
  function quizSetup() {
    const tpl = templates.find((t) => t.id === "quiz")!;
    const { bot } = loadBot(tpl.build("q", "Quiz", "QUIZ"));
    const store = new MemoryStore();
    const router = new Router({ bots: [bot!], defaultReply: "?" }, store);
    return { router, store };
  }

  it("fires once after the delay, and is cancelled if she keeps chatting", async () => {
    const { router, store } = quizSetup();
    const bot = router.bots[0];
    // Walk to the first node that schedules a follow-up.
    const withFollowUp = Object.entries(bot.nodes).find(([, n]) => n.followUp)!;
    let now = T0;
    await router.handleIncoming("a", { kind: "text", text: "QUIZ" }, now);
    const s = (await store.getSession("a"))!;
    await store.saveSession({ ...s, followUps: [{ id: "f1", dueAt: now + 10 * MIN, goto: withFollowUp[1].followUp!.goto, cancelOnUserMessage: true }] });
    expect(await router.tick((now += 9 * MIN))).toEqual([]);
    expect(await router.tick((now += 2 * MIN))).toHaveLength(1);
    expect(await router.tick((now += 20 * MIN))).toEqual([]);

    await store.saveSession({ ...(await store.getSession("a"))!, followUps: [{ id: "f1", dueAt: now + 10 * MIN, goto: withFollowUp[1].followUp!.goto, cancelOnUserMessage: true }] });
    await router.handleIncoming("a", { kind: "text", text: "היי" }, (now += MIN));
    expect(await router.tick((now += 15 * MIN))).toEqual([]);
  });
});

describe("zomee quiet patch", () => {
  it("removes the nudges from an older definition and keeps everything else", () => {
    const old = {
      id: "zomee",
      nodes: {
        coupon: { type: "message", text: "קוד", next: "anything_else" },
        result_w1: { type: "message", text: "W1", next: "anything_else", followUp: { afterMinutes: 10, goto: "followup_purchase" } },
        other: { type: "message", text: "x", next: "main_menu" },
      },
    };
    const out = quietZomee(old) as typeof old;
    expect(out.nodes.coupon).toEqual({ type: "message", text: "קוד" });
    expect(out.nodes.result_w1).toEqual({ type: "message", text: "W1" });
    expect(out.nodes.other.next).toBe("main_menu");
  });
});

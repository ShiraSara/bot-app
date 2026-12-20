import { describe, expect, it } from "vitest";
import { loadBot } from "@/engine/validate";
import { newSession, start, handleMessage, runDueFollowUps } from "@/engine/engine";
import { toGraphPayload } from "../src/worker/whatsapp";
import { toVCard } from "@/lib/vcard";

const raw = {
  id: "c",
  name: "C",
  entryCodes: ["CC"],
  startNode: "save",
  nodes: {
    save: { type: "contact", text: "שמרי אותנו {{x}}", name: "Zomee ישראל", phone: "+972 50-123-4567", org: "Zomee", next: "menu" },
    menu: { type: "choice", text: "שמרת?", options: [{ id: "yes", label: "שמרתי ✅", next: "bye" }] },
    bye: { type: "end", text: "יופי" },
  },
};

describe("contact card step", () => {
  it("sends the text, then the card, then continues", () => {
    const { bot, issues } = loadBot(raw);
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
    const r = start(bot!, newSession(bot!, "u", null, 0), 0);
    expect(r.outgoing.map((o) => o.kind)).toEqual(["text", "contact", "buttons"]);
    expect(r.outgoing[1]).toEqual({ kind: "contact", name: "Zomee ישראל", phone: "972501234567", org: "Zomee" });
    const r2 = handleMessage(bot!, r.session, { kind: "text", text: "1" }, 1);
    expect(r2.session.status).toBe("ended");
  });

  it("rejects a local 05x number and a missing phone", () => {
    const local = loadBot({ ...raw, nodes: { ...raw.nodes, save: { ...raw.nodes.save, phone: "0501234567" } } });
    expect(local.issues.some((i) => i.level === "error" && i.node === "save")).toBe(true);
    const empty = loadBot({ ...raw, nodes: { ...raw.nodes, save: { ...raw.nodes.save, phone: "" } } });
    expect(empty.bot).toBeNull();
  });

  it("builds the WhatsApp contacts payload", () => {
    const p = toGraphPayload("9725", { kind: "contact", name: "Zomee ישראל", phone: "972501234567", org: "Zomee" }) as {
      type: string;
      contacts: { name: { formatted_name: string; first_name: string; last_name?: string }; phones: { phone: string; wa_id: string }[]; org?: { company: string } }[];
    };
    expect(p.type).toBe("contacts");
    expect(p.contacts[0].name).toEqual({ formatted_name: "Zomee ישראל", first_name: "Zomee", last_name: "ישראל" });
    expect(p.contacts[0].phones[0]).toMatchObject({ phone: "+972501234567", wa_id: "972501234567" });
    expect(p.contacts[0].org).toEqual({ company: "Zomee" });
  });
});

describe("waiting until she saved the contact", () => {
  const withAsk = (afterSeconds: number) =>
    loadBot({
      ...raw,
      nodes: { ...raw.nodes, save: { ...raw.nodes.save, askSaved: { afterSeconds } } },
    }).bot!;

  it("asks after the delay and continues only on the button", () => {
    const bot = withAsk(60);
    const r = start(bot, newSession(bot, "u", null, 0), 0);
    expect(r.outgoing.map((o) => o.kind)).toEqual(["text", "contact"]);
    expect(r.session.waitingFor).toBe("save");
    expect(runDueFollowUps(bot, r.session, 30_000).outgoing).toEqual([]);
    const due = runDueFollowUps(bot, r.session, 61_000);
    expect(due.outgoing).toEqual([{ kind: "buttons", text: "שמרת? 😊", buttons: [{ id: "save::saved", title: "שמרתי ✅" }] }]);
    const tap = handleMessage(bot, due.session, { kind: "reply", payload: "save::saved" }, 62_000);
    expect(tap.outgoing[0]).toMatchObject({ kind: "buttons", text: "שמרת?" }); // the menu
    expect(tap.session.waitingFor).toBe("menu");
  });

  it("asks right away when the delay is 0", () => {
    const bot = withAsk(0);
    const r = start(bot, newSession(bot, "u", null, 0), 0);
    expect(r.outgoing.map((o) => o.kind)).toEqual(["text", "contact", "buttons"]);
    expect(r.session.followUps).toEqual([]);
  });

  it("a message before the question counts as saved and cancels it", () => {
    const bot = withAsk(120);
    const r = start(bot, newSession(bot, "u", null, 0), 0);
    const typed = handleMessage(bot, r.session, { kind: "text", text: "שמרתי" }, 10_000);
    expect(typed.session.waitingFor).toBe("menu");
    expect(typed.session.followUps).toEqual([]);
    expect(runDueFollowUps(bot, typed.session, 200_000).outgoing).toEqual([]);
  });
});

describe("vCard export", () => {
  it("writes one card per contact, escaping special characters", () => {
    const v = toVCard([
      { phone: "972501234567", name: "נועה; כהן", label: "Zomee", note: "a,b" },
      { phone: "972509999999", name: null },
    ]);
    expect(v.match(/BEGIN:VCARD/g)).toHaveLength(2);
    expect(v).toContain("FN:נועה\\; כהן (Zomee)");
    expect(v).toContain("TEL;TYPE=CELL:+972501234567");
    expect(v).toContain("NOTE:a\\,b");
    expect(v).toContain("FN:+972509999999");
    expect(v.endsWith("\r\n")).toBe(true);
  });
});

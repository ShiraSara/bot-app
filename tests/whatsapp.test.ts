import { describe, expect, it } from "vitest";
import { parseWebhook, toGraphPayload, verifySignature, timingSafeEqual } from "../src/worker/whatsapp";
import { createHmac } from "node:crypto";

describe("WhatsApp webhook parsing", () => {
  const wrap = (m: object) => ({
    entry: [{ changes: [{ value: { contacts: [{ wa_id: "9725", profile: { name: "דנה" } }], messages: [m] } }] }],
  });

  it("parses text, button and list replies, images and unknown types", () => {
    expect(parseWebhook(wrap({ id: "1", from: "9725", type: "text", text: { body: "ZOMEE" } }))[0]).toMatchObject({
      from: "9725",
      name: "דנה",
      message: { kind: "text", text: "ZOMEE" },
    });
    expect(
      parseWebhook(wrap({ id: "2", from: "9725", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "n::o", title: "T" } } }))[0].message,
    ).toEqual({ kind: "reply", payload: "n::o", title: "T" });
    expect(
      parseWebhook(wrap({ id: "3", from: "9725", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "a::b", title: "L" } } }))[0].message,
    ).toEqual({ kind: "reply", payload: "a::b", title: "L" });
    expect(parseWebhook(wrap({ id: "4", from: "9725", type: "image", image: { id: "M1", caption: "c" } }))[0].message).toEqual({
      kind: "image",
      url: "wa-media:M1",
      caption: "c",
    });
    expect(parseWebhook(wrap({ id: "5", from: "9725", type: "audio" }))[0].message).toEqual({ kind: "other", type: "audio" });
  });

  it("accepts the dashboard Test payload (no entry wrapper)", () => {
    const test = {
      field: "messages",
      value: {
        messaging_product: "whatsapp",
        contacts: [{ profile: { name: "test user name" }, wa_id: "16315551181", user_id: "US.1" }],
        messages: [{ id: "ABGGFlA5Fpa", timestamp: "1504902988", from: "16315551181", from_user_id: "US.1", type: "text", text: { body: "hi" } }],
      },
    };
    expect(parseWebhook(test)).toEqual([
      { id: "ABGGFlA5Fpa", from: "16315551181", name: "test user name", at: 1504902988000, message: { kind: "text", text: "hi" } },
    ]);
  });

  it("falls back to the user id when there is no phone number", () => {
    const body = { entry: [{ changes: [{ value: { contacts: [{ user_id: "IL.9", profile: { name: "נ" } }], messages: [{ id: "x", from_user_id: "IL.9", type: "text", text: { body: "a" } }] } }] }] };
    expect(parseWebhook(body)[0]).toMatchObject({ from: "IL.9", name: "נ" });
  });

  it("ignores status-only webhooks", () => {
    expect(parseWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: "x" }] } }] }] })).toEqual([]);
  });
});

describe("Graph payloads", () => {
  it("builds button and list messages", () => {
    const b = toGraphPayload("9725", { kind: "buttons", text: "?", buttons: [{ id: "q::a", title: "A" }] });
    expect(b).toMatchObject({ type: "interactive", interactive: { type: "button", action: { buttons: [{ type: "reply", reply: { id: "q::a", title: "A" } }] } } });
    const l = toGraphPayload("9725", { kind: "list", text: "?", button: "בחירה", rows: [{ id: "m::x", title: "X" }] });
    expect(l).toMatchObject({ interactive: { type: "list", action: { button: "בחירה", sections: [{ rows: [{ id: "m::x", title: "X" }] }] } } });
  });
});

describe("signature", () => {
  it("accepts a valid HMAC and rejects a wrong one", async () => {
    const body = '{"a":1}';
    const sig = createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(await verifySignature("s3cret", body, `sha256=${sig}`)).toBe(true);
    expect(await verifySignature("other", body, `sha256=${sig}`)).toBe(false);
    expect(await verifySignature("s3cret", body, null)).toBe(false);
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
  });
});

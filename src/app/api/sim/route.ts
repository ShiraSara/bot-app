import { NextResponse } from "next/server";
import { sim, simNow } from "@/lib/sim";

export const dynamic = "force-dynamic";

type Body =
  | { action: "text"; contactId: string; text: string }
  | { action: "reply"; contactId: string; payload: string; title?: string }
  | { action: "image"; contactId: string; url: string }
  | { action: "tick"; contactId: string; advanceMinutes?: number }
  | { action: "release"; contactId: string }
  | { action: "reset"; contactId: string }
  | { action: "state"; contactId: string };

async function snapshot(contactId: string) {
  const { store, router } = sim();
  const session = await store.getSession(contactId);
  return {
    now: simNow(),
    session,
    transcript: await store.getTranscript(contactId),
    bots: router.bots.map((b) => ({ id: b.id, name: b.name, entryCodes: b.entryCodes })),
  };
}

export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  const s = sim();
  const id = body.contactId || "sim-user";
  try {
    switch (body.action) {
      case "text":
        await s.router.handleIncoming(id, { kind: "text", text: body.text }, simNow());
        break;
      case "reply":
        await s.router.handleIncoming(id, { kind: "reply", payload: body.payload, title: body.title }, simNow());
        break;
      case "image":
        await s.router.handleIncoming(id, { kind: "image", url: body.url }, simNow());
        break;
      case "tick":
        if (body.advanceMinutes) s.offsetMs += body.advanceMinutes * 60_000;
        await s.router.tick(simNow());
        break;
      case "release":
        await s.router.releaseHandoff(id, simNow());
        break;
      case "reset":
        await s.store.deleteSession(id);
        await s.store.clearTranscript(id);
        break;
    }
    return NextResponse.json(await snapshot(id));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, ...(await snapshot(id)) }, { status: 500 });
  }
}

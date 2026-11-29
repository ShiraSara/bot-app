"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Outgoing, Session } from "@/engine/types";
import type { TranscriptEntry } from "@/engine/store";

type Snapshot = {
  now: number;
  session: Session | null;
  transcript: TranscriptEntry[];
  bots: { id: string; name: string; entryCodes: string[] }[];
  error?: string;
};

const CONTACT = "sim-user";

function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function BotMessage({ m, onTap, open }: { m: Outgoing; onTap: (id: string, title: string) => void; open: boolean }) {
  const [expanded, setExpanded] = useState(open);
  useEffect(() => setExpanded(open), [open]);
  return (
    <div className="msg bot">
      <Linkified text={m.text} />
      {m.kind === "buttons" && (
        <div className="opts">
          {m.buttons.map((b) => (
            <button key={b.id} onClick={() => onTap(b.id, b.title)}>
              {b.title}
            </button>
          ))}
        </div>
      )}
      {m.kind === "list" && (
        <div className="opts">
          <button onClick={() => setExpanded((x) => !x)}>☰ {m.button}</button>
          {expanded && (
            <div className="list-rows">
              {m.rows.map((r) => (
                <button key={r.id} onClick={() => onTap(r.id, r.title)}>
                  {r.title}
                  {r.description && <small>{r.description}</small>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Simulator() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [text, setText] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);

  const call = useCallback(async (body: Record<string, unknown>) => {
    const res = await fetch("/api/sim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contactId: CONTACT, ...body }),
    });
    setSnap(await res.json());
  }, []);

  useEffect(() => {
    call({ action: "state" });
    // Real-time follow-ups: poll the scheduler every few seconds.
    const t = setInterval(() => call({ action: "tick" }), 5000);
    return () => clearInterval(t);
  }, [call]);

  const count = snap?.transcript.length ?? 0;
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: "smooth" });
  }, [count]);

  const send = (t: string) => {
    if (!t.trim()) return;
    setText("");
    call({ action: "text", text: t });
  };

  const s = snap?.session;
  const bot = snap?.bots.find((b) => b.id === s?.botId);
  const lastBotIndex = snap ? snap.transcript.map((e) => e.from).lastIndexOf("bot") : -1;

  return (
    <div className="layout">
      <aside className="panel">
        <h1>סימולטור בוטים</h1>
        <p className="muted">בדיקת בוטים בלי וואטסאפ. כל הבוטים יושבים על אותו מספר – הקוד בהודעה הראשונה קובע לאיזה בוט נכנסים.</p>

        <h2>קודי כניסה</h2>
        {snap?.bots.map((b) => (
          <div key={b.id} style={{ marginBottom: 8 }}>
            <div>{b.name}</div>
            {b.entryCodes.map((c) => (
              <button key={c} className="chip" onClick={() => send(c)}>
                {c}
              </button>
            ))}
          </div>
        ))}

        <h2>פעולות</h2>
        <button className="btn" onClick={() => call({ action: "tick", advanceMinutes: 10 })}>
          ⏩ קפיצה של 10 דק׳
        </button>
        <button className="btn" onClick={() => call({ action: "image", url: "https://example.com/photo.jpg" })}>
          📷 שליחת תמונה
        </button>
        <button className="btn" onClick={() => call({ action: "reset" })}>
          ↺ איפוס שיחה
        </button>
        {s?.status === "handoff" && (
          <button className="btn primary" onClick={() => call({ action: "release" })}>
            החזרה לבוט
          </button>
        )}

        <h2>מצב השיחה</h2>
        {s ? (
          <dl className="kv">
            <dt>בוט</dt>
            <dd>{bot?.name ?? s.botId}</dd>
            <dt>מקור</dt>
            <dd>{s.source ?? "—"}</dd>
            <dt>סטטוס</dt>
            <dd>
              <span className="badge">{s.status}</span>
            </dd>
            <dt>ממתין ב-</dt>
            <dd>{s.waitingFor ?? "—"}</dd>
            <dt>ניקוד</dt>
            <dd>{Object.keys(s.scores).length ? JSON.stringify(s.scores) : "—"}</dd>
            <dt>משתנים</dt>
            <dd>{Object.keys(s.vars).length ? JSON.stringify(s.vars) : "—"}</dd>
            <dt>תזכורות</dt>
            <dd>
              {s.followUps.length
                ? s.followUps.map((f) => `${f.goto} בעוד ${Math.max(0, Math.round((f.dueAt - snap!.now) / 60000))} דק׳`).join(", ")
                : "—"}
            </dd>
          </dl>
        ) : (
          <p className="muted">אין שיחה פעילה. לחצי על קוד כניסה כדי להתחיל.</p>
        )}
        {snap?.error && <p className="error">{snap.error}</p>}
      </aside>

      <section className="chat">
        <div className="chat-head">{bot?.name ?? "מספר כללי"}</div>
        <div className="chat-body" ref={bodyRef}>
          {snap?.transcript.map((e, i) => {
            if (e.from === "system") return <div key={i} className="msg system">{e.text}</div>;
            if (e.from === "bot")
              return (
                <BotMessage
                  key={i}
                  m={e.message}
                  open={i === lastBotIndex}
                  onTap={(payload, title) => call({ action: "reply", payload, title })}
                />
              );
            const m = e.message;
            const label = m.kind === "text" ? m.text : m.kind === "reply" ? (m.title ?? m.payload) : "📷 תמונה";
            return <div key={i} className="msg user">{label}</div>;
          })}
        </div>
        <form
          className="chat-input"
          onSubmit={(ev) => {
            ev.preventDefault();
            send(text);
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="כתבי הודעה…" />
          <button className="btn primary" type="submit">
            שליחה
          </button>
        </form>
      </section>
    </div>
  );
}

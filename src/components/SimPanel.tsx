"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Bot } from "@/engine/schema";
import { Simulator, type SimAction, type SimSnapshot } from "@/lib/sim";
import { Chat } from "./Chat";

/**
 * Chat simulator for any set of bots. `autoStartCode` sends that entry code
 * on mount/reset (used by the editor to preview a draft).
 */
export function SimPanel({ bots, autoStartCode, compact = false }: { bots: Bot[]; autoStartCode?: string; compact?: boolean }) {
  const sim = useMemo(() => new Simulator(bots), [bots]);
  const [snap, setSnap] = useState<SimSnapshot | null>(null);
  const [text, setText] = useState("");

  const call = useCallback(async (a: SimAction) => setSnap(await sim.run(a)), [sim]);

  useEffect(() => {
    if (autoStartCode) call({ action: "text", text: autoStartCode });
    else call({ action: "state" });
    const t = setInterval(() => call({ action: "tick" }), 5000);
    return () => clearInterval(t);
  }, [sim, autoStartCode, call]);

  const s = snap?.session;
  const bot = bots.find((b) => b.id === s?.botId);

  const send = (t: string) => {
    if (!t.trim()) return;
    setText("");
    call({ action: "text", text: t });
  };

  const reset = async () => {
    await call({ action: "reset" });
    if (autoStartCode) await call({ action: "text", text: autoStartCode });
  };

  return (
    <div className={compact ? "sim compact" : "sim"}>
      <section className="chat">
        <div className="chat-head">
          <span>{bot?.name ?? "מספר כללי"}</span>
          {s && <span className="badge">{s.status === "handoff" ? "אצל נציגה" : s.status === "ended" ? "הסתיים" : "פעיל"}</span>}
        </div>
        <Chat entries={snap?.transcript ?? []} onTap={(payload, title) => call({ action: "reply", payload, title })} />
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

      <div className="sim-tools">
        <div className="row wrap">
          <button className="btn" onClick={() => call({ action: "tick", advanceMinutes: 10 })}>
            ⏩ 10 דק׳
          </button>
          <button className="btn" onClick={() => call({ action: "image", url: "https://example.com/photo.jpg" })}>
            📷 תמונה
          </button>
          <button className="btn" onClick={reset}>
            ↺ איפוס
          </button>
          {s?.status === "handoff" && (
            <button className="btn primary" onClick={() => call({ action: "release" })}>
              החזרה לבוט
            </button>
          )}
        </div>
        {!autoStartCode && (
          <div className="row wrap">
            {bots.flatMap((b) =>
              b.entryCodes.map((c) => (
                <button key={b.id + c} className="chip" title={b.name} onClick={() => send(c)}>
                  {c}
                </button>
              )),
            )}
          </div>
        )}
        {s && (
          <dl className="kv">
            <dt>ממתין ב-</dt>
            <dd>{s.waitingFor ?? "—"}</dd>
            <dt>מקור</dt>
            <dd>{s.source ?? "—"}</dd>
            <dt>ניקוד</dt>
            <dd>{Object.keys(s.scores).length ? JSON.stringify(s.scores) : "—"}</dd>
            <dt>משתנים</dt>
            <dd>{Object.keys(s.vars).length ? JSON.stringify(s.vars) : "—"}</dd>
            <dt>תזכורות</dt>
            <dd>
              {s.followUps.length
                ? s.followUps.map((f) => {
                    const sec = Math.max(0, Math.round((f.dueAt - snap!.now) / 1000));
                    return `${f.askSaved ? `"שמרת?" (${f.goto})` : f.goto} בעוד ${sec < 60 ? `${sec} שנ׳` : `${Math.round(sec / 60)} דק׳`}`;
                  }).join(", ")
                : "—"}
            </dd>
          </dl>
        )}
        {snap?.error && <p className="error">{snap.error}</p>}
      </div>
    </div>
  );
}

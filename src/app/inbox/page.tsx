"use client";

import { useCallback, useEffect, useState } from "react";
import type { Session } from "@/engine/types";
import type { TranscriptEntry } from "@/engine/store";
import { api } from "@/lib/api";
import { Chat } from "@/components/Chat";

type Row = {
  id: string;
  name: string | null;
  lastInboundAt: number | null;
  lastMessageAt: number | null;
  botId: string | null;
  status: string | null;
  source: string | null;
  lastEntry: TranscriptEntry | null;
};

type Detail = {
  contact: { id: string; name: string | null };
  windowOpen: boolean;
  windowClosesAt: number | null;
  session: Session | null;
  transcript: TranscriptEntry[];
};

function preview(e: TranscriptEntry | null): string {
  if (!e) return "";
  if (e.from === "system" || e.from === "agent") return e.text;
  if (e.from === "bot") return `🤖 ${e.message.text}`;
  const m = e.message;
  if (m.kind === "text") return m.text;
  if (m.kind === "reply") return m.title ?? "";
  if (m.kind === "image") return "📷 תמונה";
  return `[${m.type}]`;
}

const phone = (id: string) => (id.startsWith("972") ? `0${id.slice(3)}` : `+${id}`);
const ago = (t: number | null) => {
  if (!t) return "";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "עכשיו";
  if (m < 60) return `לפני ${m} דק׳`;
  if (m < 1440) return `לפני ${Math.round(m / 60)} ש׳`;
  return new Date(t).toLocaleDateString("he-IL");
};

export default function InboxPage() {
  const [filter, setFilter] = useState<"handoff" | "all">("handoff");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const loadList = useCallback(() => api<Row[]>(`/conversations?filter=${filter}`).then(setRows).catch((e) => setError(e.message)), [filter]);
  const loadDetail = useCallback(() => {
    if (current) api<Detail>(`/conversations/${encodeURIComponent(current)}`).then(setDetail).catch((e) => setError(e.message));
  }, [current]);

  useEffect(() => {
    loadList();
    const t = setInterval(loadList, 5000);
    return () => clearInterval(t);
  }, [loadList]);

  useEffect(() => {
    setDetail(null);
    loadDetail();
    const t = setInterval(loadDetail, 5000);
    return () => clearInterval(t);
  }, [loadDetail]);

  const act = async (path: string) => {
    if (!current) return;
    try {
      await api(`/conversations/${encodeURIComponent(current)}/${path}`, { method: "POST" });
      loadDetail();
      loadList();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || !text.trim()) return;
    setSending(true);
    setError("");
    try {
      await api(`/conversations/${encodeURIComponent(current)}/reply`, { method: "POST", json: { text } });
      setText("");
      loadDetail();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const s = detail?.session;

  return (
    <div className="inbox">
      <aside className="inbox-list">
        <div className="tabs">
          <button className={filter === "handoff" ? "active" : ""} onClick={() => setFilter("handoff")}>
            ממתינות לנציגה
          </button>
          <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>
            כל השיחות
          </button>
        </div>
        {rows?.length === 0 && <p className="muted">{filter === "handoff" ? "אין שיחות שממתינות לנציגה 🎉" : "אין שיחות עדיין"}</p>}
        <ul>
          {rows?.map((r) => (
            <li key={r.id}>
              <button className={current === r.id ? "active" : ""} onClick={() => setCurrent(r.id)}>
                <div className="row between">
                  <strong>{r.name ?? phone(r.id)}</strong>
                  <span className="muted small">{ago(r.lastMessageAt)}</span>
                </div>
                <div className="row small">
                  {r.status === "handoff" && <span className="badge warn">נציגה</span>}
                  {r.botId && <span className="muted ltr">{r.botId}</span>}
                  {r.source && <span className="chip tiny">{r.source}</span>}
                </div>
                <small className="muted ellipsis">{preview(r.lastEntry)}</small>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="inbox-chat">
        {!current && <p className="muted center">בחרי שיחה מהרשימה</p>}
        {current && detail && (
          <section className="chat">
            <div className="chat-head">
              <span>
                {detail.contact.name ?? ""} <span className="ltr">{phone(detail.contact.id)}</span>
              </span>
              <span className="row">
                {s?.status === "handoff" ? (
                  <button className="btn light" onClick={() => act("release")}>
                    ↩ החזרה לבוט
                  </button>
                ) : (
                  <button className="btn light" onClick={() => act("takeover")}>
                    🙋‍♀️ לקחת את השיחה
                  </button>
                )}
              </span>
            </div>
            <Chat entries={detail.transcript} showTimes />
            {error && <p className="error pad">{error}</p>}
            {detail.windowOpen ? (
              <form className="chat-input" onSubmit={send}>
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder={s?.status === "handoff" ? "תשובה ללקוחה…" : "הבוט פעיל – כדאי ללחוץ 'לקחת את השיחה' לפני שעונים"} />
                <button className="btn primary" type="submit" disabled={sending}>
                  שליחה
                </button>
              </form>
            ) : (
              <div className="chat-input muted small">עברו 24 שעות מההודעה האחרונה של הלקוחה. וואטסאפ מאפשר לענות רק אחרי שהיא כותבת שוב.</div>
            )}
          </section>
        )}
      </section>
    </div>
  );
}

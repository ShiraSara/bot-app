"use client";

import { useEffect, useRef, useState } from "react";
import type { Outgoing } from "@/engine/types";
import type { TranscriptEntry } from "@/engine/store";
import { apiBlobUrl } from "@/lib/api";

export function Linkified({ text }: { text: string }) {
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

export function formatPhone(digits: string): string {
  const d = digits.replace(/\D/g, "");
  if (d.startsWith("972") && d.length === 12) return `+972 ${d.slice(3, 5)}-${d.slice(5, 8)}-${d.slice(8)}`;
  return d ? `+${d}` : "";
}

/** How a contact card looks in WhatsApp. */
export function ContactCard({ name, phone, org }: { name: string; phone: string; org?: string }) {
  return (
    <div className="msg bot contact-card">
      <div className="contact-card-top">
        <span className="contact-avatar">👤</span>
        <div>
          <b>{name || "…"}</b>
          {org && <div className="muted small">{org}</div>}
          <div className="muted small" dir="ltr">
            {formatPhone(phone) || "מספר טלפון"}
          </div>
        </div>
      </div>
      <div className="contact-card-actions">
        <span>הודעה</span>
        <span>שמירת איש קשר</span>
      </div>
    </div>
  );
}

function BotMessage({ m, onTap, open }: { m: Outgoing; onTap?: (id: string, title: string) => void; open: boolean }) {
  const [expanded, setExpanded] = useState(open);
  useEffect(() => setExpanded(open), [open]);
  if (m.kind === "contact") return <ContactCard name={m.name} phone={m.phone} org={m.org} />;
  return (
    <div className="msg bot">
      <Linkified text={m.text} />
      {m.kind === "buttons" && (
        <div className="opts">
          {m.buttons.map((b) => (
            <button key={b.id} disabled={!onTap} onClick={() => onTap?.(b.id, b.title)}>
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
                <button key={r.id} disabled={!onTap} onClick={() => onTap?.(r.id, r.title)}>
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

/** Image sent by a WhatsApp user: loaded through the authenticated media proxy. */
function WaImage({ url }: { url: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url.startsWith("wa-media:")) return;
    let revoke: string | null = null;
    apiBlobUrl(`/media/${encodeURIComponent(url.slice(9))}`)
      .then((u) => {
        revoke = u;
        setSrc(u);
      })
      .catch(() => setFailed(true));
    return () => {
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [url]);
  if (!url.startsWith("wa-media:")) return <span>📷 תמונה</span>;
  if (failed) return <span>📷 תמונה (לא נטענה)</span>;
  return src ? <img src={src} alt="תמונה מהלקוחה" className="chat-img" /> : <span>📷 טוען…</span>;
}

const time = (at: number) => new Date(at).toLocaleString("he-IL", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

export function Chat({
  entries,
  onTap,
  showTimes = false,
}: {
  entries: TranscriptEntry[];
  onTap?: (payload: string, title: string) => void;
  showTimes?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [entries.length]);
  const lastBot = entries.map((e) => e.from).lastIndexOf("bot");
  return (
    <div className="chat-body" ref={ref}>
      {entries.length === 0 && <div className="msg system">אין הודעות עדיין</div>}
      {entries.map((e, i) => {
        const t = showTimes ? <div className="msg-time">{time(e.at)}</div> : null;
        if (e.from === "system")
          return (
            <div key={i} className="msg system">
              {e.text.replace(/wa-media:\S+/g, "📷 (מצורפת בשיחה)")}
            </div>
          );
        if (e.from === "agent")
          return (
            <div key={i} className="msg agent">
              <div className="msg-who">נציגה</div>
              <Linkified text={e.text} />
              {t}
            </div>
          );
        if (e.from === "bot") return <BotMessage key={i} m={e.message} open={i === lastBot && !!onTap} onTap={onTap} />;
        const m = e.message;
        return (
          <div key={i} className="msg user">
            {m.kind === "text" && m.text}
            {m.kind === "reply" && (m.title ?? m.payload)}
            {m.kind === "image" && (
              <>
                <WaImage url={m.url} />
                {m.caption && <div>{m.caption}</div>}
              </>
            )}
            {m.kind === "other" && <span className="muted">[{m.type}]</span>}
            {t}
          </div>
        );
      })}
    </div>
  );
}

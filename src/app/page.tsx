"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useConfig } from "@/components/Shell";

type BotSummary = {
  id: string;
  name: string;
  entryCodes: string[];
  published: boolean;
  publishedAt: number | null;
  updatedAt: number;
  hasUnpublishedChanges: boolean;
};

type Identity = { name: string; id: string; entryCode: string };

/** "סטודיו נועה" -> "" (no latin), "Noa Studio" -> "noa-studio" */
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

function IdentityFields({ value, onChange }: { value: Identity; onChange: (v: Identity) => void }) {
  return (
    <div className="grid2">
      <label className="field">
        <span>שם</span>
        <input
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value, id: value.id || slug(e.target.value) })}
          placeholder="למשל: סטודיו נועה – הגרלת חנוכה"
          required
        />
      </label>
      <label className="field">
        <span>מזהה (באנגלית)</span>
        <input
          value={value.id}
          onChange={(e) => onChange({ ...value, id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })}
          placeholder="noa-hanukkah"
          dir="ltr"
          required
        />
      </label>
      <label className="field">
        <span>קוד כניסה ראשון</span>
        <input
          value={value.entryCode}
          onChange={(e) => onChange({ ...value, entryCode: e.target.value.toUpperCase().replace(/\s/g, "") })}
          placeholder="NOA"
          dir="ltr"
          required
        />
      </label>
    </div>
  );
}

const empty: Identity = { name: "", id: "", entryCode: "" };
const AVATAR_COLORS = ["#0e8f7e", "#7c3aed", "#db2777", "#ea580c", "#2563eb", "#16a34a", "#ca8a04"];
const avatarColor = (id: string) => AVATAR_COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];

const goEdit = (id: string) => (window.location.href = `/bots/edit?id=${encodeURIComponent(id)}`);

export default function BotsPage() {
  const config = useConfig();
  const [bots, setBots] = useState<BotSummary[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState<null | "template" | "ai">(null);
  const [ident, setIdent] = useState<Identity>(empty);
  const [template, setTemplate] = useState("menu");
  const [spec, setSpec] = useState("");
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState<{ from: BotSummary; ident: Identity } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [mainId, setMainId] = useState<string | null>(null);
  useEffect(() => setMainId(config?.defaultBotId ?? null), [config?.defaultBotId]);

  const setMain = (botId: string | null) =>
    run(async () => {
      const r = await api<{ defaultBotId: string | null }>("/default-bot", { method: "POST", json: { botId } });
      setMainId(r.defaultBotId);
    });

  const load = () => api<BotSummary[]>("/bots").then(setBots).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === "ai") {
        const r = await api<{ id: string; issues: { level: string }[] }>("/bots/generate", { method: "POST", json: { ...ident, spec } });
        goEdit(r.id);
      } else {
        const { id } = await api<{ id: string }>("/bots", { method: "POST", json: { ...ident, template } });
        goEdit(id);
      }
    });
  };

  const duplicate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dup) return;
    run(async () => {
      const { id } = await api<{ id: string }>(`/bots/${encodeURIComponent(dup.from.id)}/duplicate`, { method: "POST", json: dup.ident });
      goEdit(id);
    });
  };

  const backup = () =>
    run(async () => {
      const data = await api<unknown>("/backup");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `bots-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

  const importFile = (file: File) =>
    run(async () => {
      const data = JSON.parse(await file.text());
      const { results } = await api<{ results: { id: string; status: string; error?: string }[] }>("/import", {
        method: "POST",
        json: { data },
      });
      const ok = results.filter((r) => r.status !== "error");
      const bad = results.filter((r) => r.status === "error");
      setNotice(
        `יובאו ${ok.length} בוטים כטיוטה (${ok.map((r) => r.id).join(", ")}). כדי שיעלו לאוויר – פותחים כל בוט ולוחצים "פרסום".` +
          (bad.length ? ` נכשלו: ${bad.map((r) => `${r.id} (${r.error})`).join(", ")}` : ""),
      );
      load();
    });

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>הבוטים שלי</h1>
          <p className="muted">כל הבוטים רצים על אותו מספר וואטסאפ. קוד הכניסה בהודעה הראשונה קובע לאיזה בוט נכנסים.</p>
        </div>
        <div className="row wrap">
          <button className="btn" onClick={backup} disabled={busy} title="הורדת קובץ עם כל הבוטים">
            ⬇ גיבוי
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy} title="ייבוא מקובץ גיבוי או JSON של בוט">
            ⬆ ייבוא
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importFile(f);
              e.target.value = "";
            }}
          />
          <button className="btn" onClick={() => setMode(mode === "ai" ? null : "ai")}>
            ✨ בוט מאפיון
          </button>
          <button className="btn primary" onClick={() => setMode(mode === "template" ? null : "template")}>
            + בוט חדש
          </button>
        </div>
      </div>

      {mode && (
        <form className="card" onSubmit={create}>
          <h2>{mode === "ai" ? "✨ בוט חדש מאפיון" : "בוט חדש מתבנית"}</h2>
          <IdentityFields value={ident} onChange={setIdent} />
          {mode === "template" ? (
            <div className="templates">
              {config?.templates.map((t) => (
                <label key={t.id} className={`template ${template === t.id ? "selected" : ""}`}>
                  <input type="radio" name="template" value={t.id} checked={template === t.id} onChange={() => setTemplate(t.id)} />
                  <strong>{t.name}</strong>
                  <span className="muted">{t.description}</span>
                </label>
              ))}
            </div>
          ) : config?.aiEnabled ? (
            <label className="field">
              <span>האפיון – הדביקי את המסמך כמו שהוא: הודעת פתיחה, תפריט, תשובות, שאלון, קישורים</span>
              <textarea value={spec} onChange={(e) => setSpec(e.target.value)} rows={14} required placeholder="הודעת פתיחה: ...&#10;תפריט ראשי: 1. ... 2. ...&#10;..." />
            </label>
          ) : (
            <p className="error">
              כדי להשתמש בזה צריך להוסיף ב-Cloudflare משתנה מסוג Secret בשם GEMINI_API_KEY עם המפתח של ג&apos;מיני, ואז Deploy.
            </p>
          )}
          <div className="row">
            <button className="btn primary" type="submit" disabled={busy || (mode === "ai" && !config?.aiEnabled)}>
              {busy ? (mode === "ai" ? "בונה את הבוט… (עד דקה)" : "יוצר…") : mode === "ai" ? "✨ בנייה" : "יצירה"}
            </button>
            {mode === "ai" && <span className="muted small">הבוט נוצר כטיוטה – בודקים בסימולטור, מתקנים, ורק אז מפרסמים.</span>}
          </div>
        </form>
      )}

      {dup && (
        <form className="card" onSubmit={duplicate}>
          <h2>שכפול של &quot;{dup.from.name}&quot;</h2>
          <p className="muted">כל הצעדים והטקסטים מועתקים לבוט חדש (כטיוטה). אחר כך משנים מה שצריך ומפרסמים.</p>
          <IdentityFields value={dup.ident} onChange={(ident) => setDup({ ...dup, ident })} />
          <div className="row">
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? "משכפל…" : "שכפול"}
            </button>
            <button className="btn" type="button" onClick={() => setDup(null)}>
              ביטול
            </button>
          </div>
        </form>
      )}

      {bots && (
        <div className={`card main-bot ${mainId ? "" : "warn"}`}>
          {mainId && bots.some((b) => b.id === mainId && b.published) ? (
            <>
              <strong>★ בוט ראשי: {bots.find((b) => b.id === mainId)?.name}</strong>
              <span className="muted">
                {" "}
                – עונה לכל מי שכותבת למספר בלי קוד. קודי כניסה של בוטים אחרים עדיין מעבירים אליהם (למשל קמפיין של משפיענית).
              </span>
            </>
          ) : (
            <>
              <strong>אין בוט ראשי.</strong>
              <span className="muted">
                {" "}
                מי שכותבת בלי קוד מקבלת הודעה &quot;לא זיהינו מאיזה קמפיין הגעת&quot;. לוחצים &quot;★ להפוך לבוט ראשי&quot; על בוט שבאוויר.
              </span>
            </>
          )}
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice ok">{notice}</p>}
      {!bots && !error && <p className="muted">טוען…</p>}
      {bots && bots.length === 0 && <p className="muted">אין בוטים עדיין.</p>}

      <div className="bot-grid">
        {bots?.map((b) => (
          <div key={b.id} className="card bot-card">
            <Link href={`/bots/edit?id=${encodeURIComponent(b.id)}`} className="bot-card-link">
              <div className="row" style={{ alignItems: "flex-start" }}>
                <span className="bot-avatar" style={{ background: avatarColor(b.id) }}>
                  {b.name.trim().charAt(0).toUpperCase()}
                </span>
                <div className="grow">
                  <strong className="ellipsis">
                    {b.id === mainId && <span title="בוט ראשי">★ </span>}
                    {b.name}
                  </strong>
                  <div className="muted small ltr">{b.id}</div>
                </div>
                {b.published ? (
                  <span className="badge ok">{b.hasUnpublishedChanges ? "באוויר · יש שינויים" : "● באוויר"}</span>
                ) : (
                  <span className="badge">טיוטה</span>
                )}
              </div>
              <div>
                {b.entryCodes.map((c) => (
                  <span key={c} className="chip">
                    {c}
                  </span>
                ))}
              </div>
              <div className="muted small">עודכן {new Date(b.updatedAt).toLocaleString("he-IL")}</div>
            </Link>
            <div className="row bot-card-actions">
              <Link className="btn ghost small" href={`/bots/edit?id=${encodeURIComponent(b.id)}`}>
                ✏️ עריכה
              </Link>
              <button
                className="btn ghost small"
                onClick={() => {
                  setMode(null);
                  setDup({ from: b, ident: { name: `${b.name} (עותק)`, id: `${b.id}-copy`.slice(0, 40), entryCode: "" } });
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                ⧉ שכפול
              </button>
              {b.id === mainId ? (
                <button className="btn ghost small" onClick={() => setMain(null)} disabled={busy}>
                  ☆ להפסיק להיות ראשי
                </button>
              ) : (
                b.published && (
                  <button className="btn ghost small" onClick={() => setMain(b.id)} disabled={busy}>
                    ★ להפוך לבוט ראשי
                  </button>
                )
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

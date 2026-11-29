"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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

export default function BotsPage() {
  const config = useConfig();
  const [bots, setBots] = useState<BotSummary[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", id: "", entryCode: "", template: "menu" });

  const load = () => api<BotSummary[]>("/bots").then(setBots).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const { id } = await api<{ id: string }>("/bots", { method: "POST", json: form });
      window.location.href = `/bots/edit?id=${encodeURIComponent(id)}`;
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div>
      <div className="row between">
        <h1>בוטים</h1>
        <button className="btn primary" onClick={() => setCreating((x) => !x)}>
          + בוט חדש
        </button>
      </div>

      {creating && (
        <form className="card" onSubmit={create}>
          <h2>בוט חדש</h2>
          <div className="grid2">
            <label className="field">
              <span>שם</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="למשל: סטודיו נועה – הגרלת חנוכה" required />
            </label>
            <label className="field">
              <span>מזהה (באנגלית)</span>
              <input
                value={form.id}
                onChange={(e) => setForm({ ...form, id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })}
                placeholder="noa-hanukkah"
                dir="ltr"
                required
              />
            </label>
            <label className="field">
              <span>קוד כניסה ראשון</span>
              <input
                value={form.entryCode}
                onChange={(e) => setForm({ ...form, entryCode: e.target.value.toUpperCase() })}
                placeholder="NOA"
                dir="ltr"
                required
              />
            </label>
          </div>
          <div className="templates">
            {config?.templates.map((t) => (
              <label key={t.id} className={`template ${form.template === t.id ? "selected" : ""}`}>
                <input type="radio" name="template" value={t.id} checked={form.template === t.id} onChange={() => setForm({ ...form, template: t.id })} />
                <strong>{t.name}</strong>
                <span className="muted">{t.description}</span>
              </label>
            ))}
          </div>
          <button className="btn primary" type="submit">
            יצירה
          </button>
        </form>
      )}

      {error && <p className="error">{error}</p>}
      {!bots && !error && <p className="muted">טוען…</p>}
      {bots && bots.length === 0 && <p className="muted">אין בוטים עדיין.</p>}

      <div className="bot-grid">
        {bots?.map((b) => (
          <Link key={b.id} href={`/bots/edit?id=${encodeURIComponent(b.id)}`} className="card bot-card">
            <div className="row between">
              <strong>{b.name}</strong>
              {b.published ? (
                <span className="badge ok">{b.hasUnpublishedChanges ? "באוויר · יש שינויים" : "באוויר"}</span>
              ) : (
                <span className="badge">טיוטה</span>
              )}
            </div>
            <div className="muted ltr">{b.id}</div>
            <div>
              {b.entryCodes.map((c) => (
                <span key={c} className="chip">
                  {c}
                </span>
              ))}
            </div>
            <div className="muted small">עודכן {new Date(b.updatedAt).toLocaleString("he-IL")}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}

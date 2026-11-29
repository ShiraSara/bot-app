"use client";

import { NodeSelect, TextArea } from "./NodeForm";
import type { Draft } from "./utils";

export function SettingsForm({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const keywords = Object.entries(draft.keywords ?? {});
  const setKeywords = (e: [string, string][]) => onChange({ ...draft, keywords: Object.fromEntries(e) });
  return (
    <div className="settings">
      <label className="field">
        <span>שם הבוט</span>
        <input value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} />
      </label>
      <label className="field">
        <span>צומת התחלה</span>
        <NodeSelect draft={draft} value={draft.startNode} onChange={(v) => onChange({ ...draft, startNode: v ?? "" })} />
      </label>

      <h3>מילות מפתח</h3>
      <p className="muted small">אם הלקוחה כותבת בדיוק את המילה, מכל מקום בשיחה, היא עוברת לצומת.</p>
      {keywords.map(([k, v], i) => (
        <div key={i} className="row">
          <input value={k} onChange={(e) => setKeywords(keywords.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} placeholder="תפריט" />
          <span>←</span>
          <NodeSelect draft={draft} value={v || undefined} onChange={(nv) => setKeywords(keywords.map((x, j) => (j === i ? [x[0], nv ?? ""] : x)))} />
          <button className="btn ghost danger" onClick={() => setKeywords(keywords.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <button className="btn" onClick={() => setKeywords([...keywords, ["", ""]])}>
        + מילת מפתח
      </button>

      <h3>כשהבוט לא מבין</h3>
      <TextArea label="הודעה" value={draft.fallbackText ?? "לא הבנתי 🙈 אפשר לבחור באחת מהאפשרויות:"} rows={2} onChange={(v) => onChange({ ...draft, fallbackText: v })} />
      <div className="grid2">
        <label className="field">
          <span>אחרי כמה פעמים ברצף</span>
          <input type="number" min={1} value={draft.maxFallbacks ?? 2} onChange={(e) => onChange({ ...draft, maxFallbacks: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>לעבור ל-</span>
          <NodeSelect draft={draft} value={draft.fallbackNode} allowNone noneLabel="— להמשיך לשאול —" onChange={(v) => onChange({ ...draft, fallbackNode: v })} />
        </label>
      </div>

      <h3>תוקף שיחה</h3>
      <label className="field">
        <span>אחרי כמה שעות בלי פעילות מתחילים מחדש</span>
        <input type="number" min={1} value={draft.sessionTimeoutHours ?? 24} onChange={(e) => onChange({ ...draft, sessionTimeoutHours: Number(e.target.value) })} />
      </label>
    </div>
  );
}

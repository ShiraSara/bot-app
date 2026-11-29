"use client";

import { LIMITS } from "@/engine/render";
import type { Issue } from "@/engine/validate";
import {
  type Draft,
  type DraftNode,
  NODE_TYPES,
  scoresToText,
  textToScores,
  textToVars,
  typeInfo,
  varsToText,
} from "./utils";

type ChoiceDraft = Extract<DraftNode, { type: "choice" }>;
type ChoiceOptionDraft = ChoiceDraft["options"][number];

function Counter({ value, max }: { value: string; max: number }) {
  const over = value.length > max;
  return (
    <span className={`counter ${over ? "over" : ""}`}>
      {value.length}/{max}
    </span>
  );
}

export function TextArea({ label, value, onChange, max, rows = 4, hint }: { label: string; value: string; onChange: (v: string) => void; max?: number; rows?: number; hint?: string }) {
  return (
    <label className="field">
      <span>
        {label} {max && <Counter value={value} max={max} />}
      </span>
      <textarea value={value} rows={rows} onChange={(e) => onChange(e.target.value)} />
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

export function NodeSelect({ draft, value, onChange, allowNone, noneLabel = "— סוף המסלול —" }: { draft: Draft; value: string | undefined; onChange: (v: string | undefined) => void; allowNone?: boolean; noneLabel?: string }) {
  const ids = Object.keys(draft.nodes);
  const missing = value && !ids.includes(value);
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} className={missing || (!value && !allowNone) ? "invalid" : ""}>
      {(allowNone || !value) && <option value="">{allowNone ? noneLabel : "— בחרי צומת —"}</option>}
      {missing && <option value={value}>{value} (לא קיים)</option>}
      {ids.map((id) => (
        <option key={id} value={id}>
          {typeInfo(draft.nodes[id].type).icon} {id}
        </option>
      ))}
    </select>
  );
}

function choiceMode(n: ChoiceDraft): "buttons" | "list" {
  const d = n.display ?? "auto";
  if (d !== "auto") return d;
  return n.options.length <= LIMITS.maxButtons && n.options.every((o) => o.label.length <= LIMITS.buttonTitle) ? "buttons" : "list";
}

export function NodeForm({
  id,
  node,
  draft,
  issues,
  onChange,
  onRename,
  onDelete,
  onDuplicate,
}: {
  id: string;
  node: DraftNode;
  draft: Draft;
  issues: Issue[];
  onChange: (n: DraftNode) => void;
  onRename: (newId: string) => void;
  onDelete: () => void;
  onDuplicate: () => void;
}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const set = (patch: Record<string, any>) => onChange({ ...node, ...patch } as DraftNode);
  const info = typeInfo(node.type);

  return (
    <div className="node-form">
      <div className="row between">
        <h2>
          {info.icon} {info.label}
        </h2>
        <div className="row">
          <button className="btn" onClick={onDuplicate}>
            שכפול
          </button>
          <button className="btn danger" onClick={onDelete}>
            מחיקה
          </button>
        </div>
      </div>
      <p className="muted">{info.help}</p>

      {issues.length > 0 && (
        <ul className="issues">
          {issues.map((i, k) => (
            <li key={k} className={i.level}>
              {i.level === "error" ? "✖" : "⚠"} {i.message}
            </li>
          ))}
        </ul>
      )}

      <div className="grid2">
        <label className="field">
          <span>מזהה הצומת</span>
          <input
            key={id}
            defaultValue={id}
            dir="ltr"
            onBlur={(e) => {
              const v = e.target.value.trim().replace(/\s+/g, "_");
              if (v && v !== id) onRename(v);
              else e.target.value = id;
            }}
          />
          <small className="muted">שינוי מעדכן את כל ההפניות אליו</small>
        </label>
        <label className="field">
          <span>סוג</span>
          <select
            value={node.type}
            onChange={(e) => {
              const t = e.target.value as DraftNode["type"];
              if (t === node.type) return;
              const text = "text" in node ? node.text : undefined;
              const fresh = { ...newNodeOf(t), ...(text && t !== "scoreResult" ? { text } : {}) } as DraftNode;
              onChange(fresh);
            }}
          >
            {NODE_TYPES.map((t) => (
              <option key={t.type} value={t.type}>
                {t.icon} {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {node.type === "message" && (
        <>
          <TextArea label="טקסט" value={node.text} max={LIMITS.textBody} rows={7} onChange={(text) => set({ text })} hint="אפשר להשתמש במשתנים כמו {{name}}" />
          <label className="field">
            <span>ואחר כך</span>
            <NodeSelect draft={draft} value={node.next} allowNone onChange={(next) => set({ next })} />
          </label>
        </>
      )}

      {node.type === "choice" && <ChoiceFields node={node} draft={draft} onChange={onChange} />}

      {node.type === "input" && (
        <>
          <TextArea label="השאלה" value={node.text} max={LIMITS.textBody} onChange={(text) => set({ text })} />
          <div className="grid2">
            <label className="field">
              <span>שם המשתנה</span>
              <input value={node.variable} dir="ltr" onChange={(e) => set({ variable: e.target.value.replace(/[^\w.-]/g, "") })} />
              <small className="muted">ואז אפשר לכתוב {`{{${node.variable || "name"}}}`} בטקסטים</small>
            </label>
            <label className="field">
              <span>מה מקבלים</span>
              <select value={node.accept ?? "text"} onChange={(e) => set({ accept: e.target.value as "text" | "image" })}>
                <option value="text">טקסט</option>
                <option value="image">תמונה</option>
              </select>
            </label>
          </div>
          <TextArea label="הודעה אם שלחו משהו אחר (לא חובה)" value={node.retryText ?? ""} rows={2} onChange={(v) => set({ retryText: v || undefined })} />
          <label className="field">
            <span>ואחר כך</span>
            <NodeSelect draft={draft} value={node.next} onChange={(next) => set({ next: next ?? "" })} />
          </label>
        </>
      )}

      {node.type === "scoreResult" && <ScoreFields node={node} draft={draft} onChange={onChange} />}

      {node.type === "handoff" && (
        <>
          <TextArea label="הודעה ללקוחה" value={node.text} max={LIMITS.textBody} onChange={(text) => set({ text })} />
          <TextArea
            label="סיכום לנציגה (פנימי)"
            value={node.summary ?? ""}
            rows={2}
            onChange={(v) => set({ summary: v || undefined })}
            hint="מופיע בתיבת השיחות. אפשר משתנים: {{orderNumber}}, {{result}}"
          />
        </>
      )}

      {node.type === "end" && <TextArea label="הודעת סיום (לא חובה)" value={node.text ?? ""} onChange={(v) => set({ text: v || undefined })} />}

      <FollowUpFields node={node} draft={draft} onChange={onChange} />

      <TextArea label="הערה פנימית (לא נשלחת)" value={node.note ?? ""} rows={2} onChange={(v) => set({ note: v || undefined })} />
    </div>
  );
}

// Avoids a circular import with utils.newNode while keeping the type switch simple.
function newNodeOf(t: DraftNode["type"]): DraftNode {
  switch (t) {
    case "message":
      return { type: t, text: "" };
    case "choice":
      return { type: t, text: "", options: [{ id: "opt1", label: "אפשרות 1", next: "" }] };
    case "input":
      return { type: t, text: "", variable: "answer", next: "" };
    case "scoreResult":
      return { type: t, outcomes: {}, tieBreaker: "" };
    case "handoff":
      return { type: t, text: "" };
    case "end":
      return { type: t };
  }
}

function ChoiceFields({ node, draft, onChange }: { node: ChoiceDraft; draft: Draft; onChange: (n: DraftNode) => void }) {
  const mode = choiceMode(node);
  const labelMax = mode === "buttons" ? LIMITS.buttonTitle : LIMITS.listRowTitle;
  const setOpt = (i: number, patch: Partial<ChoiceOptionDraft>) =>
    onChange({ ...node, options: node.options.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
  const move = (i: number, d: number) => {
    const opts = [...node.options];
    const j = i + d;
    if (j < 0 || j >= opts.length) return;
    [opts[i], opts[j]] = [opts[j], opts[i]];
    onChange({ ...node, options: opts });
  };
  const addOption = () => {
    let n = node.options.length + 1;
    while (node.options.some((o) => o.id === `opt${n}`)) n++;
    onChange({ ...node, options: [...node.options, { id: `opt${n}`, label: `אפשרות ${n}`, next: "" }] });
  };

  return (
    <>
      <TextArea label="השאלה" value={node.text} max={LIMITS.interactiveBody} onChange={(text) => onChange({ ...node, text })} />
      <div className="grid2">
        <label className="field">
          <span>תצוגה</span>
          <select value={node.display ?? "auto"} onChange={(e) => onChange({ ...node, display: e.target.value as "auto" | "buttons" | "list" })}>
            <option value="auto">אוטומטי ({mode === "buttons" ? "כפתורים" : "רשימה"})</option>
            <option value="buttons">כפתורים (עד 3)</option>
            <option value="list">רשימה (עד 10)</option>
          </select>
        </label>
        {mode === "list" && (
          <label className="field">
            <span>
              טקסט הכפתור שפותח את הרשימה <Counter value={node.listButton ?? "בחירה"} max={LIMITS.listButton} />
            </span>
            <input value={node.listButton ?? "בחירה"} onChange={(e) => onChange({ ...node, listButton: e.target.value })} />
          </label>
        )}
      </div>

      <h3>
        אפשרויות <span className="muted small">({node.options.length}/{mode === "buttons" ? LIMITS.maxButtons : LIMITS.maxListRows})</span>
      </h3>
      <div className="options">
        {node.options.map((o, i) => (
          <div key={i} className="option">
            <div className="option-head">
              <span className="muted">{i + 1}</span>
              <input className="grow" value={o.label} onChange={(e) => setOpt(i, { label: e.target.value })} placeholder="טקסט הכפתור" />
              <Counter value={o.label} max={labelMax} />
              <button className="btn ghost" onClick={() => move(i, -1)} title="למעלה">
                ↑
              </button>
              <button className="btn ghost" onClick={() => move(i, 1)} title="למטה">
                ↓
              </button>
              <button className="btn ghost danger" onClick={() => onChange({ ...node, options: node.options.filter((_, k) => k !== i) })} title="מחיקה">
                ✕
              </button>
            </div>
            <div className="grid3">
              <label className="field">
                <span>מוביל ל-</span>
                <NodeSelect draft={draft} value={o.next || undefined} onChange={(next) => setOpt(i, { next: next ?? "" })} />
              </label>
              <label className="field">
                <span>ניקוד</span>
                <input
                  key={`s${i}${scoresToText(o.scores)}`}
                  defaultValue={scoresToText(o.scores)}
                  dir="ltr"
                  placeholder="w1:1, fit:1"
                  onBlur={(e) => setOpt(i, { scores: textToScores(e.target.value) })}
                />
              </label>
              <label className="field">
                <span>מזהה</span>
                <input value={o.id} dir="ltr" onChange={(e) => setOpt(i, { id: e.target.value.replace(/\s/g, "_") })} />
              </label>
            </div>
            {mode === "list" && (
              <label className="field">
                <span>
                  תיאור (לא חובה) <Counter value={o.description ?? ""} max={LIMITS.listRowDescription} />
                </span>
                <input value={o.description ?? ""} onChange={(e) => setOpt(i, { description: e.target.value || undefined })} />
              </label>
            )}
            <details>
              <summary className="muted small">שמירת משתנים</summary>
              <input
                key={`v${i}${varsToText(o.set)}`}
                defaultValue={varsToText(o.set)}
                dir="ltr"
                placeholder="consent=yes"
                onBlur={(e) => setOpt(i, { set: textToVars(e.target.value) })}
              />
            </details>
          </div>
        ))}
      </div>
      <button className="btn" onClick={addOption}>
        + אפשרות
      </button>
    </>
  );
}

function ScoreFields({ node, draft, onChange }: { node: Extract<DraftNode, { type: "scoreResult" }>; draft: Draft; onChange: (n: DraftNode) => void }) {
  const entries = Object.entries(node.outcomes);
  const scored = new Set<string>();
  for (const n of Object.values(draft.nodes)) if (n.type === "choice") n.options.forEach((o) => Object.keys(o.scores ?? {}).forEach((k) => scored.add(k)));
  const setEntries = (e: [string, string][]) => onChange({ ...node, outcomes: Object.fromEntries(e) });
  return (
    <>
      <p className="muted small">
        מוצרים שקיבלו ניקוד בשאלות: {scored.size ? [...scored].join(", ") : "אין עדיין – הוסיפי ניקוד לאפשרויות בשאלות"}
      </p>
      {entries.map(([k, v], i) => (
        <div key={i} className="grid2">
          <label className="field">
            <span>מוצר / תוצאה</span>
            <input value={k} dir="ltr" onChange={(e) => setEntries(entries.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} />
          </label>
          <label className="field">
            <span>אם זה הניצח, עוברים ל-</span>
            <div className="row">
              <NodeSelect draft={draft} value={v || undefined} onChange={(nv) => setEntries(entries.map((x, j) => (j === i ? [x[0], nv ?? ""] : x)))} />
              <button className="btn ghost danger" onClick={() => setEntries(entries.filter((_, j) => j !== i))}>
                ✕
              </button>
            </div>
          </label>
        </div>
      ))}
      <button className="btn" onClick={() => setEntries([...entries, [[...scored].find((s) => !(s in node.outcomes)) ?? `outcome${entries.length + 1}`, ""]])}>
        + תוצאה
      </button>
      <div className="grid2">
        <label className="field">
          <span>בתיקו מנצח</span>
          <select value={node.tieBreaker} onChange={(e) => onChange({ ...node, tieBreaker: e.target.value })}>
            <option value="">—</option>
            {entries.map(([k]) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label className="field checkbox">
          <input type="checkbox" checked={node.resetScores ?? true} onChange={(e) => onChange({ ...node, resetScores: e.target.checked })} />
          <span>לאפס את הניקוד אחרי החישוב</span>
        </label>
      </div>
    </>
  );
}

function FollowUpFields({ node, draft, onChange }: { node: DraftNode; draft: Draft; onChange: (n: DraftNode) => void }) {
  const f = node.followUp;
  return (
    <fieldset className="followup">
      <label className="field checkbox">
        <input
          type="checkbox"
          checked={!!f}
          onChange={(e) => onChange({ ...node, followUp: e.target.checked ? { afterMinutes: 10, goto: "", cancelOnUserMessage: true } : undefined } as DraftNode)}
        />
        <span>⏰ לשלוח הודעת המשך אחרי זמן מה</span>
      </label>
      {f && (
        <div className="grid3">
          <label className="field">
            <span>אחרי (דקות)</span>
            <input type="number" min={1} value={f.afterMinutes} onChange={(e) => onChange({ ...node, followUp: { ...f, afterMinutes: Number(e.target.value) } } as DraftNode)} />
          </label>
          <label className="field">
            <span>לעבור ל-</span>
            <NodeSelect draft={draft} value={f.goto || undefined} onChange={(goto) => onChange({ ...node, followUp: { ...f, goto: goto ?? "" } } as DraftNode)} />
          </label>
          <label className="field checkbox">
            <input
              type="checkbox"
              checked={f.cancelOnUserMessage ?? true}
              onChange={(e) => onChange({ ...node, followUp: { ...f, cancelOnUserMessage: e.target.checked } } as DraftNode)}
            />
            <span>לבטל אם היא כתבה בינתיים</span>
          </label>
        </div>
      )}
    </fieldset>
  );
}

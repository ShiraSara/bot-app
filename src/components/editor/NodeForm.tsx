"use client";

import { LIMITS } from "@/engine/render";
import type { Issue } from "@/engine/validate";
import { useEditor } from "./context";
import { ContactCard } from "@/components/Chat";
import {
  type Draft,
  type DraftNode,
  type NodeType,
  NODE_TYPES,
  nodeTitle,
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

export function TextArea({ label, value, onChange, max, rows = 4, hint, placeholder }: { label: string; value: string; onChange: (v: string) => void; max?: number; rows?: number; hint?: string; placeholder?: string }) {
  return (
    <label className="field">
      <span>
        {label} {max && <Counter value={value} max={max} />}
      </span>
      <textarea value={value} rows={rows} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

const NEW = "__new:";

/** Pick the step a button / message leads to – or create a new one right here. */
export function NodeSelect({
  draft,
  value,
  onChange,
  allowNone,
  noneLabel = "— סוף המסלול —",
}: {
  draft: Draft;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  const editor = useEditor();
  const ids = Object.keys(draft.nodes);
  const missing = value && !ids.includes(value);
  const exists = value && !missing;
  return (
    <div className="node-select">
      <select
        value={value ?? ""}
        onChange={(e) => {
          const v = e.target.value;
          if (v.startsWith(NEW) && editor) onChange(editor.createStep(v.slice(NEW.length) as NodeType));
          else onChange(v || undefined);
        }}
        className={missing || (!value && !allowNone) ? "invalid" : ""}
      >
        {(allowNone || !value) && <option value="">{allowNone ? noneLabel : "— לבחור שלב —"}</option>}
        {missing && <option value={value}>{value} (לא קיים)</option>}
        {editor && (
          <optgroup label="➕ שלב חדש">
            {NODE_TYPES.map((t) => (
              <option key={t.type} value={NEW + t.type}>
                ➕ חדש: {t.label}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="שלבים קיימים">
          {ids.map((id) => (
            <option key={id} value={id}>
              {typeInfo(draft.nodes[id].type).icon} {nodeTitle(id, draft.nodes[id], 36)}
            </option>
          ))}
        </optgroup>
      </select>
      {exists && editor && (
        <button type="button" className="btn ghost go" title="מעבר לשלב הזה" onClick={() => editor.goTo(value)}>
          ←
        </button>
      )}
    </div>
  );
}

function choiceMode(n: ChoiceDraft): "buttons" | "list" {
  const d = n.display ?? "auto";
  if (d !== "auto") return d;
  return n.options.length <= LIMITS.maxButtons && n.options.every((o) => o.label.length <= LIMITS.buttonTitle) ? "buttons" : "list";
}

/** How this step looks in WhatsApp. */
function StepPreview({ node }: { node: DraftNode }) {
  const text = "text" in node ? (node.text ?? "") : "";
  return (
    <div className="step-preview">
      <div className="step-preview-label">כך זה ייראה בוואטסאפ</div>
      {node.type === "scoreResult" ? (
        <div className="msg system">🏆 כאן הבוט בוחר תוצאה לפי הניקוד ועובר לשלב המתאים (לא נשלחת הודעה)</div>
      ) : (
        <>
          {text ? <div className="msg bot">{text}</div> : node.type === "end" || node.type === "contact" ? <div className="msg system">השיחה מסתיימת בלי הודעה</div> : <div className="msg bot muted">(טקסט ריק)</div>}
          {node.type === "choice" &&
            (choiceMode(node) === "buttons" ? (
              <div className="pv-buttons">
                {node.options.map((o, i) => (
                  <span key={i}>{o.label || "…"}</span>
                ))}
              </div>
            ) : (
              <div className="pv-buttons">
                <span>☰ {node.listButton || "בחירה"}</span>
              </div>
            ))}
          {node.type === "input" && <div className="msg system">⏳ מחכה ש{node.accept === "image" ? "תשלח תמונה" : "תכתוב תשובה"}</div>}
          {node.type === "contact" && <ContactCard name={node.name} phone={node.phone} org={node.org} />}
          {node.type === "contact" && node.askSaved && (
            <>
              <div className="msg system">⏳ {waitLabel(node.askSaved.afterSeconds ?? 60)}</div>
              <div className="msg bot">{node.askSaved.text ?? "שמרת? 😊"}</div>
              <div className="pv-buttons">
                <span>{node.askSaved.button || "שמרתי ✅"}</span>
              </div>
            </>
          )}
          {node.type === "handoff" && <div className="msg system">🙋‍♀️ השיחה עוברת לנציגה בתיבת &quot;שיחות&quot;</div>}
        </>
      )}
    </div>
  );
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
      <div className="node-form-head">
        <span className={`type-icon t-${node.type}`}>{info.icon}</span>
        <div className="grow">
          <div className="muted small">
            {info.label}
            {id === draft.startNode && <span className="badge ok tiny">שלב הפתיחה</span>}
          </div>
          <h2 className="ellipsis">{nodeTitle(id, node, 60)}</h2>
        </div>
        <button className="btn ghost" onClick={onDuplicate} title="שכפול השלב">
          ⧉ שכפול
        </button>
        <button className="btn ghost danger" onClick={onDelete} title="מחיקת השלב">
          🗑 מחיקה
        </button>
      </div>
      <p className="muted small help">{info.help}</p>

      {issues.length > 0 && (
        <ul className="issues">
          {issues.map((i, k) => (
            <li key={k} className={i.level}>
              {i.level === "error" ? "✖" : "⚠"} {i.message}
            </li>
          ))}
        </ul>
      )}

      <div className="node-form-body">
        <div className="node-fields">
          {node.type === "message" && (
            <>
              <TextArea label="ההודעה" value={node.text} max={LIMITS.textBody} rows={7} onChange={(text) => set({ text })} hint="אפשר להכניס פרטים שנאספו, למשל {{name}}" />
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
                  <span>מה מקבלים</span>
                  <select value={node.accept ?? "text"} onChange={(e) => set({ accept: e.target.value as "text" | "image" })}>
                    <option value="text">✍️ טקסט</option>
                    <option value="image">📷 תמונה</option>
                  </select>
                </label>
                <label className="field">
                  <span>לשמור בשם</span>
                  <input value={node.variable} dir="ltr" onChange={(e) => set({ variable: e.target.value.replace(/[^\w.-]/g, "") })} />
                  <small className="muted">ואז אפשר לכתוב {`{{${node.variable || "name"}}}`} בהודעות</small>
                </label>
              </div>
              <TextArea label="אם שלחה משהו אחר (לא חובה)" value={node.retryText ?? ""} rows={2} onChange={(v) => set({ retryText: v || undefined })} />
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
                hint="מופיע בתיבת השיחות. אפשר פרטים שנאספו: {{orderNumber}}, {{result}}"
              />
            </>
          )}

          {node.type === "contact" && (
            <>
              <TextArea
                label="הודעה לפני הכרטיס (לא חובה)"
                value={node.text ?? ""}
                max={LIMITS.textBody}
                rows={3}
                onChange={(v) => set({ text: v || undefined })}
              />
              <div className="grid2">
                <label className="field">
                  <span>השם שיישמר בטלפון</span>
                  <input value={node.name} placeholder="למשל: Zomee ישראל 💜" onChange={(e) => set({ name: e.target.value })} />
                </label>
                <label className="field">
                  <span>מספר טלפון</span>
                  <input
                    value={node.phone}
                    dir="ltr"
                    placeholder="972501234567"
                    onChange={(e) => {
                      const d = e.target.value.replace(/[^\d+]/g, "");
                      set({ phone: d.startsWith("05") ? `972${d.slice(1)}` : d });
                    }}
                  />
                  <small className="muted">המספר שממנו מעלים סטטוסים. אם תכתבי 05… זה יהפוך אוטומטית ל-972</small>
                </label>
              </div>
              <label className="field">
                <span>שם העסק בכרטיס (לא חובה)</span>
                <input value={node.org ?? ""} onChange={(e) => set({ org: e.target.value || undefined })} />
              </label>
              <AskSavedFields node={node} onChange={onChange} />
              <p className="muted small">
                💡 כדי שהלקוחה תראה את הסטטוסים, גם את צריכה לשמור אותה אצלך. בעמוד &quot;שיחות&quot; יש כפתור ייצוא של כל הלקוחות לקובץ אנשי קשר.
              </p>
              <label className="field">
                <span>{node.askSaved ? "אחרי שאישרה ששמרה" : "ואחר כך"}</span>
                <NodeSelect draft={draft} value={node.next} allowNone onChange={(next) => set({ next })} />
              </label>
            </>
          )}

          {node.type === "end" && <TextArea label="הודעת סיום (לא חובה)" value={node.text ?? ""} onChange={(v) => set({ text: v || undefined })} />}
        </div>
        <StepPreview node={node} />
      </div>

      <details className="advanced" open={!!node.followUp || undefined}>
        <summary>הגדרות מתקדמות</summary>
        <div className="grid2">
          <label className="field">
            <span>מזהה השלב</span>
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
            <small className="muted">שינוי מעדכן את כל הקישורים אליו</small>
          </label>
          <label className="field">
            <span>סוג השלב</span>
            <select
              value={node.type}
              onChange={(e) => {
                const t = e.target.value as DraftNode["type"];
                if (t === node.type) return;
                const text = "text" in node ? node.text : undefined;
                onChange({ ...newNodeOf(t), ...(text && t !== "scoreResult" ? { text } : {}) } as DraftNode);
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
        <FollowUpFields node={node} draft={draft} onChange={onChange} />
        <TextArea label="הערה לעצמי (לא נשלחת)" value={node.note ?? ""} rows={2} onChange={(v) => set({ note: v || undefined })} />
      </details>
    </div>
  );
}

const WAIT_OPTIONS = [0, 30, 60, 120, 300, 600];

function waitLabel(sec: number): string {
  if (sec <= 0) return "מיד אחרי הכרטיס";
  if (sec < 60) return `אחרי ${sec} שניות`;
  const m = Math.round(sec / 60);
  return m === 1 ? "אחרי דקה" : `אחרי ${m} דקות`;
}

type ContactDraft = Extract<DraftNode, { type: "contact" }>;

function AskSavedFields({ node, onChange }: { node: ContactDraft; onChange: (n: DraftNode) => void }) {
  const ask = node.askSaved;
  const setAsk = (patch: Partial<NonNullable<ContactDraft["askSaved"]>>) =>
    onChange({ ...node, askSaved: { afterSeconds: 60, text: "שמרת? 😊", button: "שמרתי ✅", ...ask, ...patch } });
  const secs = ask?.afterSeconds ?? 60;
  return (
    <div className="ask-saved">
      <label className="check">
        <input
          type="checkbox"
          checked={!!ask}
          onChange={(e) => (e.target.checked ? setAsk({}) : onChange({ ...node, askSaved: undefined }))}
        />
        <span>לחכות שתאשר ששמרה, ורק אז להמשיך</span>
      </label>
      {ask && (
        <>
          <div className="grid2">
            <label className="field">
              <span>מתי לשאול &quot;שמרת?&quot;</span>
              <select value={secs} onChange={(e) => setAsk({ afterSeconds: Number(e.target.value) })}>
                {[...new Set([...WAIT_OPTIONS, secs])]
                  .sort((a, b) => a - b)
                  .map((v) => (
                    <option key={v} value={v}>
                      {waitLabel(v)}
                    </option>
                  ))}
              </select>
              <small className="muted">{secs > 0 ? "בערך – הבוט בודק פעם בדקה" : "הכפתור מופיע מיד מתחת לכרטיס"}</small>
            </label>
            <label className="field">
              <span>טקסט הכפתור</span>
              <input value={ask.button ?? ""} maxLength={LIMITS.buttonTitle} onChange={(e) => setAsk({ button: e.target.value })} />
              <small className="muted">
                {(ask.button ?? "").length}/{LIMITS.buttonTitle}
              </small>
            </label>
          </div>
          <TextArea label="השאלה" value={ask.text ?? ""} rows={2} max={LIMITS.interactiveBody} onChange={(text) => setAsk({ text })} />
          <small className="muted">אם היא כותבת משהו לפני שנשאלה – זה נחשב כאישור והבוט ממשיך.</small>
        </>
      )}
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
    case "contact":
      return { type: t, name: "", phone: "" };
    case "end":
      return { type: t };
  }
}

function ChoiceFields({ node, draft, onChange }: { node: ChoiceDraft; draft: Draft; onChange: (n: DraftNode) => void }) {
  const mode = choiceMode(node);
  const labelMax = mode === "buttons" ? LIMITS.buttonTitle : LIMITS.listRowTitle;
  const usesScores = Object.values(draft.nodes).some((n) => n.type === "scoreResult");
  const setOpt = (i: number, patch: Partial<ChoiceOptionDraft>) => onChange({ ...node, options: node.options.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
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
    onChange({ ...node, options: [...node.options, { id: `opt${n}`, label: "", next: "" }] });
  };
  const max = mode === "buttons" ? LIMITS.maxButtons : LIMITS.maxListRows;

  return (
    <>
      <TextArea label="השאלה" value={node.text} max={LIMITS.interactiveBody} onChange={(text) => onChange({ ...node, text })} />

      <div className="row between">
        <h3>
          תשובות <span className="muted small">({node.options.length}/{max})</span>
        </h3>
        <div className="seg" role="group" aria-label="תצוגה">
          {(["auto", "buttons", "list"] as const).map((d) => (
            <button key={d} type="button" className={(node.display ?? "auto") === d ? "on" : ""} onClick={() => onChange({ ...node, display: d })}>
              {d === "auto" ? `אוטומטי (${mode === "buttons" ? "כפתורים" : "רשימה"})` : d === "buttons" ? "כפתורים" : "רשימה"}
            </button>
          ))}
        </div>
      </div>

      <div className="options">
        {node.options.map((o, i) => (
          <div key={i} className="option">
            <div className="option-row">
              <span className="option-num">{i + 1}</span>
              <div className="option-label">
                <input value={o.label} onChange={(e) => setOpt(i, { label: e.target.value })} placeholder="מה כתוב על הכפתור" />
                <Counter value={o.label} max={labelMax} />
              </div>
              <div className="option-tools">
                <button className="btn ghost" onClick={() => move(i, -1)} title="למעלה" disabled={i === 0}>
                  ↑
                </button>
                <button className="btn ghost" onClick={() => move(i, 1)} title="למטה" disabled={i === node.options.length - 1}>
                  ↓
                </button>
                <button className="btn ghost danger" onClick={() => onChange({ ...node, options: node.options.filter((_, k) => k !== i) })} title="מחיקה">
                  ✕
                </button>
              </div>
            </div>
            <div className="option-goes">
              <span className="muted small">↳ מוביל ל:</span>
              <NodeSelect draft={draft} value={o.next || undefined} onChange={(next) => setOpt(i, { next: next ?? "" })} />
            </div>
            {mode === "list" && (
              <div className="option-desc">
                <input value={o.description ?? ""} onChange={(e) => setOpt(i, { description: e.target.value || undefined })} placeholder="שורת הסבר מתחת (לא חובה)" />
                <Counter value={o.description ?? ""} max={LIMITS.listRowDescription} />
              </div>
            )}
            {usesScores && (
              <label className="field inline">
                <span>🏆 ניקוד</span>
                <input
                  key={`s${i}${scoresToText(o.scores)}`}
                  defaultValue={scoresToText(o.scores)}
                  dir="ltr"
                  placeholder="w1:1, fit:1"
                  onBlur={(e) => setOpt(i, { scores: textToScores(e.target.value) })}
                />
              </label>
            )}
            <details className="option-more">
              <summary>עוד</summary>
              <div className="grid2">
                <label className="field">
                  <span>מזהה התשובה</span>
                  <input value={o.id} dir="ltr" onChange={(e) => setOpt(i, { id: e.target.value.replace(/\s/g, "_") })} />
                </label>
                <label className="field">
                  <span>לשמור פרטים</span>
                  <input
                    key={`v${i}${varsToText(o.set)}`}
                    defaultValue={varsToText(o.set)}
                    dir="ltr"
                    placeholder="consent=yes"
                    onBlur={(e) => setOpt(i, { set: textToVars(e.target.value) })}
                  />
                </label>
                {!usesScores && (
                  <label className="field">
                    <span>ניקוד</span>
                    <input
                      key={`s${i}${scoresToText(o.scores)}`}
                      defaultValue={scoresToText(o.scores)}
                      dir="ltr"
                      placeholder="w1:1"
                      onBlur={(e) => setOpt(i, { scores: textToScores(e.target.value) })}
                    />
                  </label>
                )}
              </div>
            </details>
          </div>
        ))}
      </div>
      <button className="btn dashed" onClick={addOption} disabled={node.options.length >= LIMITS.maxListRows}>
        + תשובה
      </button>
      {mode === "list" && (
        <label className="field" style={{ marginTop: 12 }}>
          <span>
            הכפתור שפותח את הרשימה <Counter value={node.listButton ?? "בחירה"} max={LIMITS.listButton} />
          </span>
          <input value={node.listButton ?? "בחירה"} onChange={(e) => onChange({ ...node, listButton: e.target.value })} />
        </label>
      )}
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
      <p className="muted small">מוצרים שקיבלו ניקוד בשאלות: {scored.size ? [...scored].join(", ") : "אין עדיין – מוסיפים ניקוד לתשובות בשאלות"}</p>
      {entries.map(([k, v], i) => (
        <div key={i} className="option">
          <div className="option-row">
            <span className="option-num">🏆</span>
            <div className="option-label">
              <input value={k} dir="ltr" placeholder="w1" onChange={(e) => setEntries(entries.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} />
            </div>
            <div className="option-tools">
              <button className="btn ghost danger" onClick={() => setEntries(entries.filter((_, j) => j !== i))}>
                ✕
              </button>
            </div>
          </div>
          <div className="option-goes">
            <span className="muted small">↳ אם זה ניצח:</span>
            <NodeSelect draft={draft} value={v || undefined} onChange={(nv) => setEntries(entries.map((x, j) => (j === i ? [x[0], nv ?? ""] : x)))} />
          </div>
        </div>
      ))}
      <button className="btn dashed" onClick={() => setEntries([...entries, [[...scored].find((s) => !(s in node.outcomes)) ?? `outcome${entries.length + 1}`, ""]])}>
        + תוצאה
      </button>
      <div className="grid2" style={{ marginTop: 12 }}>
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
            <input type="checkbox" checked={f.cancelOnUserMessage ?? true} onChange={(e) => onChange({ ...node, followUp: { ...f, cancelOnUserMessage: e.target.checked } } as DraftNode)} />
            <span>לבטל אם היא כתבה בינתיים</span>
          </label>
        </div>
      )}
    </fieldset>
  );
}

"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import type { Bot } from "@/engine/schema";
import { loadBot, type Issue } from "@/engine/validate";
import { api, ApiError } from "@/lib/api";
import { useConfig } from "@/components/Shell";
import { SimPanel } from "@/components/SimPanel";
import { NodeForm } from "@/components/editor/NodeForm";
import { BotMap } from "@/components/editor/BotMap";
import { CampaignLinks } from "@/components/editor/CampaignLinks";
import { SettingsForm } from "@/components/editor/SettingsForm";
import { NODE_TYPES, newNode, nodeSummary, nodeTitle, referencesTo, renameNode, typeInfo, uniqueId, type Draft, type NodeType } from "@/components/editor/utils";
import { EditorContext, type EditorActions } from "@/components/editor/context";

type BotDetail = {
  id: string;
  name: string;
  published: boolean;
  publishedAt: number | null;
  hasUnpublishedChanges: boolean;
  draft: Draft;
};

type Tab = "nodes" | "map" | "settings" | "links" | "json";
const TABS: { id: Tab; label: string }[] = [
  { id: "nodes", label: "✏️ שלבי השיחה" },
  { id: "map", label: "🗺️ מפה" },
  { id: "settings", label: "⚙️ הגדרות" },
  { id: "links", label: "🔗 קישורים ו-QR" },
  { id: "json", label: "{ } קוד" },
];

export default function EditPage() {
  return (
    <Suspense fallback={<p className="muted">טוען…</p>}>
      <Editor />
    </Suspense>
  );
}

function Editor() {
  const id = useSearchParams().get("id") ?? "";
  const config = useConfig();
  const [meta, setMeta] = useState<Omit<BotDetail, "draft"> | null>(null);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string; issues?: Issue[] } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("nodes");
  const [simBots, setSimBots] = useState<Bot[] | null>(null);
  const [simStale, setSimStale] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState("");
  const [filter, setFilter] = useState("");
  const [picker, setPicker] = useState(false);
  const [showSim, setShowSim] = useState(() => typeof window === "undefined" || window.innerWidth >= 1600);

  /** Accepts a value or an updater, so several edits in one click (create step + link it) don't overwrite each other. */
  const setDraft = (d: Draft | ((prev: Draft) => Draft)) => {
    setDraftState((prev) => (typeof d === "function" ? (prev ? d(prev) : prev) : d));
    setDirty(true);
    setSimStale(true);
  };

  useEffect(() => {
    if (!id) return;
    api<BotDetail>(`/bots/${encodeURIComponent(id)}`)
      .then(({ draft, ...m }) => {
        setMeta(m);
        setDraftState(draft);
        setSelected(draft.startNode in draft.nodes ? draft.startNode : (Object.keys(draft.nodes)[0] ?? null));
        const { bot } = loadBot(draft);
        setSimBots(bot ? [bot] : null);
      })
      .catch((e) => setNotice({ kind: "error", text: e.message }));
  }, [id]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const { issues, bot } = useMemo(() => (draft ? loadBot(draft) : { issues: [] as Issue[], bot: null }), [draft]);
  const errors = issues.filter((i) => i.level === "error");
  const byNode = useMemo(() => {
    const m = new Map<string, Issue[]>();
    for (const i of issues) if (i.node) m.set(i.node, [...(m.get(i.node) ?? []), i]);
    return m;
  }, [issues]);
  const general = issues.filter((i) => !i.node);
  const errorNodes = useMemo(() => new Set(errors.filter((e) => e.node).map((e) => e.node!)), [errors]);

  const save = useCallback(async () => {
    if (!draft) return false;
    setBusy(true);
    try {
      await api(`/bots/${encodeURIComponent(id)}`, { method: "PUT", json: { draft } });
      setDirty(false);
      setMeta((m) => (m ? { ...m, name: draft.name, hasUnpublishedChanges: true } : m));
      setNotice({ kind: "ok", text: "נשמר כטיוטה" });
      return true;
    } catch (e) {
      setNotice({ kind: "error", text: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  }, [draft, id]);

  const publish = async () => {
    if (!(await save())) return;
    setBusy(true);
    try {
      await api(`/bots/${encodeURIComponent(id)}/publish`, { method: "POST" });
      setMeta((m) => (m ? { ...m, published: true, publishedAt: Date.now(), hasUnpublishedChanges: false } : m));
      setNotice({ kind: "ok", text: "🚀 פורסם! הבוט באוויר בוואטסאפ" });
    } catch (e) {
      const body = e instanceof ApiError ? (e.body as { issues?: Issue[] }) : undefined;
      setNotice({ kind: "error", text: (e as Error).message, issues: body?.issues });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  if (!id) return <p className="error">חסר מזהה בוט</p>;
  if (!draft || !meta) return notice ? <p className="error">{notice.text}</p> : <p className="muted">טוען…</p>;

  const addNode = (type: NodeType) => {
    const nid = uniqueId(draft, type);
    setDraft((d) => ({ ...d, nodes: { ...d.nodes, [nid]: newNode(type) } }));
    setSelected(nid);
    setTab("nodes");
    setPicker(false);
  };

  const actions: EditorActions = {
    createStep: (type) => {
      const nid = uniqueId(draft, type);
      setDraft((d) => ({ ...d, nodes: { ...d.nodes, [nid]: newNode(type) } }));
      return nid;
    },
    goTo: (nid) => {
      setSelected(nid);
      setTab("nodes");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  };

  const deleteNode = (nid: string) => {
    const refs = referencesTo(draft, nid);
    if (!confirm(refs.length ? `השלב "${nid}" מחובר מ: ${refs.join(", ")}.\nלמחוק בכל זאת? ההפניות אליו יסומנו כשגיאה.` : `למחוק את "${nid}"?`)) return;
    const nodes = { ...draft.nodes };
    delete nodes[nid];
    setDraft({ ...draft, nodes });
    setSelected(Object.keys(nodes)[0] ?? null);
  };

  const rename = (from: string, to: string) => {
    if (to in draft.nodes) {
      alert(`כבר יש שלב בשם "${to}"`);
      return;
    }
    setDraft(renameNode(draft, from, to));
    setSelected(to);
  };

  const nodeIds = Object.keys(draft.nodes).filter((n) => !filter || n.includes(filter) || nodeSummary(draft.nodes[n]).includes(filter));

  return (
    <EditorContext.Provider value={actions}>
    <div className="editor">
      <div className="editor-head">
        <div>
          <Link href="/" className="muted small">
            ← כל הבוטים
          </Link>
          <h1>{draft.name}</h1>
          <div className="row small">
            <span className="ltr muted">{id}</span>
            {meta.published ? <span className="badge ok">באוויר</span> : <span className="badge">טיוטה</span>}
            {dirty && <span className="badge warn">שינויים לא שמורים</span>}
            {!dirty && meta.published && meta.hasUnpublishedChanges && <span className="badge warn">יש שינויים שלא פורסמו</span>}
            {errors.length > 0 ? <span className="badge err">{errors.length} שגיאות</span> : <span className="badge ok">✓ תקין</span>}
          </div>
        </div>
        <div className="row">
          <button className="btn" onClick={save} disabled={busy || !dirty}>
            שמירה
          </button>
          <button className="btn primary" onClick={publish} disabled={busy || errors.length > 0} title={errors.length ? "צריך לתקן את השגיאות קודם" : ""}>
            פרסום
          </button>
        </div>
      </div>

      {notice && (
        <div className={`notice ${notice.kind}`} onClick={() => setNotice(null)}>
          {notice.text}
          {notice.issues && (
            <ul>
              {notice.issues.map((i, k) => (
                <li key={k}>
                  {i.node && <b className="ltr">{i.node}: </b>}
                  {i.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {general.length > 0 && (
        <ul className="issues">
          {general.map((i, k) => (
            <li key={k} className={i.level}>
              {i.level === "error" ? "✖" : "⚠"} {i.message}
            </li>
          ))}
        </ul>
      )}

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? "active" : ""}
            onClick={() => {
              if (t.id === "json") {
                setJsonText(JSON.stringify(draft, null, 2));
                setJsonError("");
              }
              setTab(t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <button className="btn primary sim-toggle" onClick={() => setShowSim((x) => !x)}>
        {showSim ? "✕ סגירת הבדיקה" : "▶ לבדוק את הבוט"}
      </button>
      <div className={`editor-body ${showSim ? "" : "no-sim"}`}>
        <div className="editor-main">
          {tab === "nodes" && (
            <div className="nodes-layout">
              <aside className="node-list">
                <button className="btn primary block-btn" onClick={() => setPicker((x) => !x)}>
                  + שלב חדש
                </button>
                {picker && (
                  <div className="type-picker">
                    {NODE_TYPES.map((t) => (
                      <button key={t.type} onClick={() => addNode(t.type)}>
                        <span className={`type-icon t-${t.type}`}>{t.icon}</span>
                        <span>
                          <strong>{t.label}</strong>
                          <small>{t.help}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="🔍 חיפוש שלב…" />
                <ul>
                  {nodeIds.map((n) => (
                    <li key={n}>
                      <button className={`${selected === n ? "active" : ""} ${errorNodes.has(n) ? "has-error" : ""}`} onClick={() => setSelected(n)}>
                        <span className={`type-icon small t-${draft.nodes[n].type}`}>{typeInfo(draft.nodes[n].type).icon}</span>
                        <span className="step-text">
                          <span className="step-title">{nodeTitle(n, draft.nodes[n], 60)}</span>
                          <small className="ltr">
                            {n}
                            {draft.nodes[n].followUp && " ⏰"}
                          </small>
                        </span>
                        {n === draft.startNode && <span className="badge ok tiny">פתיחה</span>}
                        {errorNodes.has(n) && <span className="badge err tiny">!</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </aside>
              <section className="node-panel">
                {selected && draft.nodes[selected] ? (
                  <NodeForm
                    key={selected}
                    id={selected}
                    node={draft.nodes[selected]}
                    draft={draft}
                    issues={byNode.get(selected) ?? []}
                    onChange={(n) => setDraft((d) => ({ ...d, nodes: { ...d.nodes, [selected]: n } }))}
                    onRename={(to) => rename(selected, to)}
                    onDelete={() => deleteNode(selected)}
                    onDuplicate={() => {
                      const nid = uniqueId(draft, selected);
                      setDraft({ ...draft, nodes: { ...draft.nodes, [nid]: structuredClone(draft.nodes[selected]) } });
                      setSelected(nid);
                    }}
                  />
                ) : (
                  <p className="muted">בוחרים שלב מהרשימה</p>
                )}
              </section>
            </div>
          )}

          {tab === "map" && (
            <BotMap
              draft={draft}
              selected={selected}
              errorNodes={errorNodes}
              onSelect={(n) => {
                setSelected(n);
                setTab("nodes");
              }}
            />
          )}

          {tab === "settings" && <SettingsForm draft={draft} onChange={setDraft} />}

          {tab === "links" && <CampaignLinks draft={draft} displayNumber={config?.displayNumber ?? null} onChange={(entryCodes) => setDraft({ ...draft, entryCodes })} />}

          {tab === "json" && (
            <div>
              <p className="muted small">עריכה ישירה של ההגדרה. לחצי "החלה" כדי לעדכן את העורך.</p>
              <textarea className="json" dir="ltr" value={jsonText} onChange={(e) => setJsonText(e.target.value)} spellCheck={false} />
              {jsonError && <p className="error">{jsonError}</p>}
              <button
                className="btn primary"
                onClick={() => {
                  try {
                    const parsed = JSON.parse(jsonText) as Draft;
                    if (parsed.id !== id) throw new Error(`id חייב להישאר "${id}"`);
                    if (!parsed.nodes || typeof parsed.nodes !== "object") throw new Error("חסר nodes");
                    setDraft(parsed);
                    setJsonError("");
                    setTab("nodes");
                  } catch (e) {
                    setJsonError((e as Error).message);
                  }
                }}
              >
                החלה
              </button>
            </div>
          )}
        </div>

        {showSim && (
        <aside className="editor-sim">
          <div className="row between">
            <h3>תצוגה מקדימה</h3>
            <button
              className={`btn ${simStale ? "primary" : ""}`}
              disabled={!bot}
              onClick={() => {
                if (bot) setSimBots([bot]);
                setSimStale(false);
              }}
            >
              ▶ הרצה{simStale ? " עם השינויים" : " מחדש"}
            </button>
          </div>
          {!bot && <p className="error small">יש שגיאות מבניות – תקני כדי להריץ.</p>}
          {simBots && <SimPanel key={simBots.map((b) => JSON.stringify(b)).join()} bots={simBots} autoStartCode={simBots[0].entryCodes[0]} compact />}
        </aside>
        )}
      </div>
    </div>
    </EditorContext.Provider>
  );
}

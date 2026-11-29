"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";

type BotSummary = { id: string; name: string; published: boolean };
type Stats = {
  days: number;
  bySource: { source: string; started: number; contacts: number; results: number; handoffs: number; followups: number }[];
  outcomes: { source: string; outcome: string; count: number }[];
  nodes: { nodeId: string; contacts: number }[];
  daily: { day: string; started: number }[];
};

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export default function AnalyticsPage() {
  const [bots, setBots] = useState<BotSummary[]>([]);
  const [botId, setBotId] = useState("");
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<BotSummary[]>("/bots")
      .then((b) => {
        setBots(b);
        const first = b.find((x) => x.published) ?? b[0];
        if (first) setBotId((x) => x || first.id);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!botId) return;
    setStats(null);
    api<Stats>(`/analytics?botId=${encodeURIComponent(botId)}&days=${days}`)
      .then(setStats)
      .catch((e) => setError(e.message));
  }, [botId, days]);

  const outcomeKeys = useMemo(() => [...new Set(stats?.outcomes.map((o) => o.outcome) ?? [])], [stats]);
  const totals = useMemo(() => {
    const t = { started: 0, contacts: 0, results: 0, handoffs: 0 };
    for (const r of stats?.bySource ?? []) {
      t.started += r.started;
      t.contacts += r.contacts;
      t.results += r.results;
      t.handoffs += r.handoffs;
    }
    return t;
  }, [stats]);

  return (
    <div>
      <div className="row between wrap">
        <h1>נתונים</h1>
        <div className="row">
          <select value={botId} onChange={(e) => setBotId(e.target.value)}>
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>היום</option>
            <option value={7}>7 ימים</option>
            <option value={30}>30 יום</option>
            <option value={90}>90 יום</option>
            <option value={365}>שנה</option>
          </select>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {!stats && !error && <p className="muted">טוען…</p>}

      {stats && (
        <>
          <div className="stat-row">
            <div className="card stat">
              <span className="muted">כניסות לבוט</span>
              <strong>{totals.started}</strong>
            </div>
            <div className="card stat">
              <span className="muted">אנשים שונים</span>
              <strong>{totals.contacts}</strong>
            </div>
            <div className="card stat">
              <span className="muted">סיימו שאלון</span>
              <strong>{totals.results}</strong>
            </div>
            <div className="card stat">
              <span className="muted">הועברו לנציגה</span>
              <strong>{totals.handoffs}</strong>
            </div>
          </div>

          <div className="card">
            <h2>לפי קוד כניסה (משפיענית)</h2>
            {stats.bySource.length === 0 ? (
              <p className="muted">אין עדיין נתונים בתקופה הזו.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>קוד</th>
                      <th>כניסות</th>
                      <th>אנשים</th>
                      <th>סיימו שאלון</th>
                      {outcomeKeys.map((k) => (
                        <th key={k} className="ltr">
                          {k}
                        </th>
                      ))}
                      <th>לנציגה</th>
                      <th>הודעות המשך</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.bySource.map((r) => (
                      <tr key={r.source}>
                        <td className="ltr">{r.source}</td>
                        <td>{r.started}</td>
                        <td>{r.contacts}</td>
                        <td>
                          {r.results} <span className="muted small">({pct(r.results, r.started)})</span>
                        </td>
                        {outcomeKeys.map((k) => (
                          <td key={k}>{stats.outcomes.find((o) => o.source === r.source && o.outcome === k)?.count ?? 0}</td>
                        ))}
                        <td>{r.handoffs}</td>
                        <td>{r.followups}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid2">
            <div className="card">
              <h2>לאן הגיעו בבוט</h2>
              <p className="muted small">כמה אנשים שונים הגיעו לכל צומת – עוזר לראות איפה נושרים.</p>
              <div className="table-wrap">
                <table>
                  <tbody>
                    {stats.nodes.map((n) => (
                      <tr key={n.nodeId}>
                        <td className="ltr">{n.nodeId}</td>
                        <td>{n.contacts}</td>
                        <td className="muted small">{pct(n.contacts, totals.contacts)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <h2>כניסות לפי יום</h2>
              <div className="table-wrap">
                <table>
                  <tbody>
                    {stats.daily.map((d) => (
                      <tr key={d.day}>
                        <td>{new Date(d.day).toLocaleDateString("he-IL")}</td>
                        <td>{d.started}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

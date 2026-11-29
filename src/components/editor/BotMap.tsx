"use client";

import { useMemo } from "react";
import { layout, nodeSummary, targets, typeInfo, type Draft } from "./utils";

const W = 190;
const H = 58;
const GX = 80;
const GY = 16;
const PAD = 30;

/** Read-only map of the bot: columns by distance from the start (right to left), click a box to edit it. */
export function BotMap({ draft, selected, errorNodes, onSelect }: { draft: Draft; selected: string | null; errorNodes: Set<string>; onSelect: (id: string) => void }) {
  const { pos, width, height, edges } = useMemo(() => {
    const { layers, depth } = layout(draft);
    const tallest = Math.max(1, ...layers.map((l) => l.length));
    const width = layers.length * (W + GX) - GX + PAD * 2;
    const height = tallest * (H + GY) - GY + PAD * 2;
    const pos = new Map<string, { x: number; y: number }>();
    layers.forEach((ids, col) => {
      const x = width - PAD - (col + 1) * W - col * GX;
      ids.forEach((id, i) => pos.set(id, { x, y: PAD + i * (H + GY) }));
    });
    const edges: { from: string; to: string; back: boolean; follow: boolean }[] = [];
    for (const [id, n] of Object.entries(draft.nodes)) {
      const follow = n.followUp?.goto;
      for (const t of new Set(targets(n))) {
        if (!pos.has(t)) continue;
        edges.push({ from: id, to: t, back: (depth.get(t) ?? 0) <= (depth.get(id) ?? 0), follow: t === follow });
      }
    }
    return { pos, width, height, edges };
  }, [draft]);

  const edgePath = (e: { from: string; to: string; back: boolean }, i: number) => {
    const a = pos.get(e.from)!;
    const b = pos.get(e.to)!;
    if (e.back) {
      // Going back (e.g. to the menu): leave from the top, arc above, enter from the top.
      const x1 = a.x + W / 2;
      const y1 = a.y;
      const x2 = b.x + W / 2;
      const y2 = b.y;
      const lift = 30 + (i % 4) * 8;
      return `M${x1},${y1} C${x1},${Math.min(y1, y2) - lift} ${x2},${Math.min(y1, y2) - lift} ${x2},${y2}`;
    }
    // Forward: from the left edge of the source to the right edge of the target (RTL flow).
    const x1 = a.x;
    const y1 = a.y + H / 2;
    const x2 = b.x + W;
    const y2 = b.y + H / 2;
    const mx = (x1 + x2) / 2;
    return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
  };

  return (
    <div className="map-wrap">
      <svg width={width} height={height} className="map" role="img" aria-label="מפת הבוט">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="map-arrow" />
          </marker>
        </defs>
        {edges.map((e, i) => (
          <path key={i} d={edgePath(e, i)} className={`map-edge ${e.back ? "back" : ""} ${e.follow ? "follow" : ""}`} markerEnd="url(#arrow)" />
        ))}
        {[...pos].map(([id, p]) => {
          const n = draft.nodes[id];
          const info = typeInfo(n.type);
          const cls = ["map-node", `t-${n.type}`, selected === id ? "selected" : "", errorNodes.has(id) ? "has-error" : "", id === draft.startNode ? "start" : ""].join(" ");
          return (
            <g key={id} transform={`translate(${p.x},${p.y})`} className={cls} onClick={() => onSelect(id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onSelect(id)}>
              <rect width={W} height={H} rx={10} />
              <text x={W - 10} y={22} textAnchor="start" direction="rtl" className="map-title">
                {info.icon} {id.length > 20 ? id.slice(0, 19) + "…" : id}
              </text>
              <text x={W - 10} y={42} textAnchor="start" direction="rtl" className="map-sub">
                {(() => {
                  const s = nodeSummary(n);
                  return s.length > 26 ? s.slice(0, 25) + "…" : s;
                })()}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="muted small">קו מקווקו = חזרה אחורה (למשל לתפריט). קו כתום = הודעת המשך מתוזמנת.</p>
    </div>
  );
}

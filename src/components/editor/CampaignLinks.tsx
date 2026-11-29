"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Draft } from "./utils";

function Qr({ text }: { text: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 240 }).then(setSrc).catch(() => setSrc(""));
  }, [text]);
  return src ? <img src={src} alt="QR" width={120} height={120} className="qr" /> : null;
}

export function CampaignLinks({ draft, displayNumber, onChange }: { draft: Draft; displayNumber: string | null; onChange: (codes: string[]) => void }) {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState("");
  const link = (c: string) => `https://wa.me/${displayNumber}?text=${encodeURIComponent(c)}`;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div>
      <p className="muted">
        לכל משפיענית קוד משלה. הקוד נכנס להודעה הראשונה דרך הקישור, ככה הבוט יודע לאיזה בוט להיכנס – ובנתונים רואים מאיפה הגיעו.
      </p>
      {!displayNumber && (
        <p className="badge warn">כדי ליצור קישורים צריך להגדיר את WHATSAPP_DISPLAY_NUMBER ב-Cloudflare (המספר בפורמט 972501234567).</p>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const c = code.trim().toUpperCase().replace(/\s+/g, "-");
          if (c.length >= 2 && !draft.entryCodes.includes(c)) onChange([...draft.entryCodes, c]);
          setCode("");
        }}
      >
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="קוד חדש, למשל ZOMEE-NOA" dir="ltr" />
        <button className="btn primary" type="submit">
          הוספה
        </button>
      </form>
      <div className="links">
        {draft.entryCodes.map((c) => (
          <div key={c} className="card link-card">
            <div className="row between">
              <strong className="ltr">{c}</strong>
              <button
                className="btn ghost danger"
                disabled={draft.entryCodes.length <= 1}
                title={draft.entryCodes.length <= 1 ? "צריך לפחות קוד אחד" : "מחיקה"}
                onClick={() => onChange(draft.entryCodes.filter((x) => x !== c))}
              >
                ✕
              </button>
            </div>
            {displayNumber && (
              <div className="row">
                <Qr text={link(c)} />
                <div className="grow">
                  <code className="ltr block">{link(c)}</code>
                  <button className="btn" onClick={() => copy(link(c))}>
                    {copied === link(c) ? "הועתק ✓" : "העתקת קישור"}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

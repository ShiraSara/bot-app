"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

type Status = {
  configured: { phoneNumberId: string | null; tokenSet: boolean };
  phone?: { ok: boolean; display_phone_number?: string; verified_name?: string; status?: string; error?: string };
  discoveryError?: string;
  token: { valid: boolean; appId?: string; expiresAt?: number | null; scopes?: string[]; error?: string };
  accounts: {
    id: string;
    name?: string;
    error?: string;
    phoneNumbers: {
      id: string;
      display_phone_number?: string;
      verified_name?: string;
      status?: string;
      code_verification_status?: string;
      quality_rating?: string;
      platform_type?: string;
      isConfigured: boolean;
    }[];
    subscribedApps: { id?: string; name?: string }[];
    subscribedToThisApp: boolean;
  }[];
  webhookSecured: boolean;
  verifyTokenSet: boolean;
  displayNumber: string | null;
  lastWebhookAt: number | null;
  lastAttempt: { at: number; result: string } | null;
};

const Check = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <li className={ok ? "check ok" : "check bad"}>
    <span>{ok ? "✓" : "✗"}</span> <span>{children}</span>
  </li>
);

export default function WhatsAppPage() {
  const [s, setS] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState("");
  const [waba, setWaba] = useState(() => {
    try {
      return localStorage.getItem("wabaId") ?? "";
    } catch {
      return "";
    }
  });

  const load = useCallback((raw: string) => {
    setError("");
    const id = raw.trim();
    try {
      localStorage.setItem("wabaId", id);
    } catch {
      /* storage blocked */
    }
    api<Status>(`/whatsapp/status${id ? `?waba=${encodeURIComponent(id)}` : ""}`)
      .then(setS)
      .catch((e) => setError(e.message));
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => load(waba), [load]);

  const subscribe = async (wabaId: string) => {
    setBusy(wabaId);
    try {
      await api("/whatsapp/subscribe", { method: "POST", json: { wabaId } });
      load(waba);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const copy = async (t: string) => {
    try {
      await navigator.clipboard.writeText(t);
      setCopied(t);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  const allNumbers = s?.accounts.flatMap((a) => a.phoneNumbers) ?? [];
  const configuredFound = allNumbers.some((n) => n.isConfigured) || Boolean(s?.phone?.ok);

  return (
    <div>
      <div className="row between">
        <h1>מצב וואטסאפ</h1>
        <button className="btn" onClick={() => load(waba)}>
          ↻ בדיקה מחדש
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {!s && !error && <p className="muted">בודק מול Meta…</p>}

      {s && (
        <>
          <div className="card">
            <h2>בדיקות</h2>
            <ul className="checks">
              <Check ok={s.configured.tokenSet && s.token.valid}>
                טוקן {s.token.valid ? "תקין" : `לא תקין${s.token.error ? `: ${s.token.error}` : ""}`}
                {s.token.valid && (
                  <span className="muted small">
                    {" "}
                    · {s.token.expiresAt ? `פג ב-${new Date(s.token.expiresAt).toLocaleDateString("he-IL")}` : "קבוע"}
                  </span>
                )}
              </Check>
              <Check ok={s.webhookSecured}>WHATSAPP_APP_SECRET מוגדר</Check>
              <Check ok={s.verifyTokenSet}>WHATSAPP_VERIFY_TOKEN מוגדר</Check>
              <Check ok={configuredFound}>
                WHATSAPP_PHONE_NUMBER_ID {s.configured.phoneNumberId ? <span className="ltr">({s.configured.phoneNumberId})</span> : "לא מוגדר"}
                {s.phone?.ok && (
                  <span>
                    {" "}
                    – <span className="ltr">{s.phone.display_phone_number}</span> · {s.phone.verified_name} · {s.phone.status}
                  </span>
                )}
                {s.phone && !s.phone.ok && <span className="error small"> – Meta: {s.phone.error}</span>}
              </Check>
              <Check ok={!!s.displayNumber}>WHATSAPP_DISPLAY_NUMBER {s.displayNumber && <span className="ltr">({s.displayNumber})</span>}</Check>
              <Check ok={!!s.lastWebhookAt}>
                הודעה אחרונה מ-Meta: {s.lastWebhookAt ? new Date(s.lastWebhookAt).toLocaleString("he-IL") : "עוד לא הגיעה"}
              </Check>
              {s.lastAttempt && s.lastAttempt.result !== "ok" && (
                <Check ok={false}>
                  ניסיון אחרון מ-Meta ({new Date(s.lastAttempt.at).toLocaleString("he-IL")}) נדחה:{" "}
                  {s.lastAttempt.result === "bad_signature"
                    ? "החתימה לא תואמת – ה-WHATSAPP_APP_SECRET ב-Cloudflare לא זהה ל-App secret של האפליקציה ב-Meta (App settings ← Basic)."
                    : "WHATSAPP_APP_SECRET לא מוגדר."}
                </Check>
              )}
            </ul>
          </div>

          {s.accounts.map((a) => (
            <div key={a.id} className="card">
              <div className="row between wrap">
                <h2>
                  {a.name ?? "חשבון וואטסאפ"} <span className="muted small ltr">{a.id}</span>
                </h2>
                {a.subscribedToThisApp ? (
                  <span className="badge ok">מחובר לקבלת הודעות</span>
                ) : (
                  <button className="btn primary" disabled={busy === a.id} onClick={() => subscribe(a.id)}>
                    {busy === a.id ? "מחבר…" : "חיבור לקבלת הודעות"}
                  </button>
                )}
              </div>
              {!a.subscribedToThisApp && (
                <p className="muted small">הודעות למספרים בחשבון הזה לא יגיעו לבוט עד שמחברים. (כפתור ה-Test של Meta עובד גם בלי זה.)</p>
              )}
              {a.error && <p className="error small">{a.error}</p>}
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>מספר</th>
                      <th>שם</th>
                      <th>Phone number ID</th>
                      <th>סטטוס</th>
                      <th>איכות</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {a.phoneNumbers.map((n) => (
                      <tr key={n.id}>
                        <td className="ltr">{n.display_phone_number}</td>
                        <td>{n.verified_name}</td>
                        <td className="ltr">
                          {n.id}{" "}
                          <button className="btn ghost" onClick={() => copy(n.id)}>
                            {copied === n.id ? "✓" : "העתקה"}
                          </button>
                        </td>
                        <td className="ltr small">
                          {[n.status, n.platform_type, n.code_verification_status].filter(Boolean).join(" · ")}
                        </td>
                        <td>{n.quality_rating}</td>
                        <td>{n.isConfigured ? <span className="badge ok">בשימוש</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {s.token.valid && (
            <div className="card">
              <h2>{s.accounts.length ? "חשבון וואטסאפ נוסף" : "לא נמצא חשבון וואטסאפ"}</h2>
              <p className="muted">
                מזינים את מזהה חשבון הוואטסאפ (WhatsApp Business Account ID) – ב-Business Settings ← חשבונות WhatsApp ← לוחצים על החשבון, המזהה
                מתחת לשם. אפשר כמה מזהים מופרדים בפסיק.
              </p>
              <div className="row wrap">
                <input className="ltr" placeholder="WhatsApp Business Account ID" value={waba} onChange={(e) => setWaba(e.target.value)} />
                <button className="btn primary" onClick={() => load(waba)}>
                  בדיקה
                </button>
              </div>
              {s.discoveryError && <p className="error small">Meta: {s.discoveryError}</p>}
              <p className="muted small">
                הרשאות בטוקן: <span className="ltr">{(s.token.scopes ?? []).join(", ") || "—"}</span>
              </p>
            </div>
          )}
          <p className="muted small">
            כדי להחליף את המספר הפעיל: מעתיקים את ה-Phone number ID ומעדכנים ב-Cloudflare את WHATSAPP_PHONE_NUMBER_ID (ואת WHATSAPP_DISPLAY_NUMBER), ואז Deploy.
          </p>
        </>
      )}
    </div>
  );
}

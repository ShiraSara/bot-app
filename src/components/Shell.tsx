"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { api, ApiError, getToken, setToken, type Config } from "@/lib/api";

const ConfigContext = createContext<Config | null>(null);
export const useConfig = () => useContext(ConfigContext);

const NAV = [
  { href: "/", label: "🤖 בוטים" },
  { href: "/inbox", label: "💬 שיחות" },
  { href: "/analytics", label: "📊 נתונים" },
  { href: "/simulator", label: "🧪 סימולטור" },
  { href: "/whatsapp", label: "📱 וואטסאפ" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [state, setState] = useState<"loading" | "login" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [pw, setPw] = useState("");
  const path = usePathname();

  const check = async () => {
    try {
      setConfig(await api<Config>("/config"));
      setState("ready");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setState("login");
      else {
        setError(e instanceof Error ? e.message : String(e));
        setState("error");
      }
    }
  };

  useEffect(() => {
    if (getToken()) check();
    else setState("login");
    const onLogout = () => setState("login");
    window.addEventListener("bot-studio-logout", onLogout);
    return () => window.removeEventListener("bot-studio-logout", onLogout);
  }, []);

  if (path?.startsWith("/privacy")) return <main className="page">{children}</main>; // public page

  if (state === "loading") return <div className="center muted">טוען…</div>;

  if (state === "error")
    return (
      <div className="center">
        <div className="card narrow">
          <h1>אי אפשר להתחבר לשרת</h1>
          <p className="error">{error}</p>
          <p className="muted">אם כתוב ADMIN_PASSWORD is not configured – צריך להגדיר סיסמה ב-Cloudflare (ראי README).</p>
          <button className="btn" onClick={check}>
            ניסיון נוסף
          </button>
        </div>
      </div>
    );

  if (state === "login")
    return (
      <div className="center">
        <form
          className="card narrow"
          onSubmit={async (e) => {
            e.preventDefault();
            setToken(pw);
            setError("");
            try {
              setConfig(await api<Config>("/config"));
              setState("ready");
            } catch (err) {
              setToken(null);
              setError(err instanceof ApiError && err.status === 401 ? "סיסמה שגויה" : String((err as Error).message));
            }
          }}
        >
          <h1>Bot Studio</h1>
          <label className="field">
            <span>סיסמה</span>
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn primary" type="submit">
            כניסה
          </button>
        </form>
      </div>
    );

  return (
    <ConfigContext.Provider value={config}>
      <header className="topbar">
        <Link href="/" className="brand">
          <span className="brand-mark">💬</span>
          Bot Studio
        </Link>
        <nav>
          {NAV.map((n) => {
            const active = n.href === "/" ? path === "/" || path.startsWith("/bots") : path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} className={active ? "active" : ""}>
                {n.label}
              </Link>
            );
          })}
        </nav>
        <span className="spacer" />
        {config && !config.whatsappConnected && <span className="badge warn">וואטסאפ לא מחובר – מצב בדיקה</span>}
        <button
          className="btn ghost"
          onClick={() => {
            setToken(null);
            setState("login");
          }}
        >
          יציאה
        </button>
      </header>
      <main className="page">{children}</main>
    </ConfigContext.Provider>
  );
}

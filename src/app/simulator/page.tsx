"use client";

import { useEffect, useState } from "react";
import type { Bot } from "@/engine/schema";
import { api } from "@/lib/api";
import { SimPanel } from "@/components/SimPanel";

export default function SimulatorPage() {
  const [bots, setBots] = useState<Bot[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Bot[]>("/bots/published").then(setBots).catch((e) => setError(e.message));
  }, []);
  return (
    <div>
      <h1>סימולטור</h1>
      <p className="muted">כל הבוטים שבאוויר, על המספר הכללי. לחצי על קוד כניסה כדי להתחיל. השיחה כאן לא נשלחת לוואטסאפ.</p>
      {error && <p className="error">{error}</p>}
      {bots && <SimPanel bots={bots} />}
    </div>
  );
}

"use client";

const KEY = "bot-studio-token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setToken(t: string | null) {
  try {
    if (t) localStorage.setItem(KEY, t);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable – token lives only for this page view */
  }
  memoryToken = t;
}

let memoryToken: string | null = null;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const token = memoryToken ?? getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`/api/admin${path}`, { ...init, headers, body });
  if (res.status === 401) window.dispatchEvent(new Event("bot-studio-logout"));
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("json") ? await res.json() : await res.text();
  if (!res.ok) {
    const msg = typeof data === "object" && data && "error" in data ? String((data as { error: string }).error) : `HTTP ${res.status}`;
    throw new ApiError(res.status, msg, data);
  }
  return data as T;
}

/** Load a protected image (Authorization header can't be sent from <img>). */
export async function apiBlobUrl(path: string): Promise<string> {
  const token = memoryToken ?? getToken();
  const res = await fetch(`/api/admin${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

export type Config = {
  whatsappConnected: boolean;
  webhookSecured: boolean;
  displayNumber: string | null;
  aiEnabled: boolean;
  defaultBotId: string | null;
  templates: { id: string; name: string; description: string }[];
};

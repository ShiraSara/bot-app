import { Router } from "@/engine/router";
import { MemoryStore } from "@/engine/store";
import { platformConfig } from "@/bots";

/**
 * Simulator runtime: one in-memory store and a virtual clock, kept on
 * globalThis so it survives Next.js hot reloads in dev.
 */
type SimState = { store: MemoryStore; router: Router; offsetMs: number };

const g = globalThis as unknown as { __sim?: SimState };

export function sim(): SimState {
  if (!g.__sim) {
    const store = new MemoryStore();
    g.__sim = { store, router: new Router(platformConfig(), store), offsetMs: 0 };
  }
  return g.__sim;
}

export const simNow = () => Date.now() + sim().offsetMs;

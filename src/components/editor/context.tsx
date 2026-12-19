"use client";

import { createContext, useContext } from "react";
import type { NodeType } from "./utils";

/** Editor actions available deep inside the step form. */
export type EditorActions = {
  /** Create a new step of this type and return its id. */
  createStep: (type: NodeType) => string;
  /** Open a step in the editor. */
  goTo: (id: string) => void;
};

export const EditorContext = createContext<EditorActions | null>(null);
export const useEditor = () => useContext(EditorContext);

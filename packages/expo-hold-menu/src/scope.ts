import { createContext, use } from "react";

/** Where a part sits, so a misplaced part fails loudly instead of rendering nothing. */
export type Scope = "content" | "reactions" | "actions" | "group" | "item";

export const ScopeContext = createContext<Scope | null>(null);

export function useScope(part: string, parent: string, ...allowed: Scope[]): void {
  const scope = use(ScopeContext);
  if (scope === null || !allowed.includes(scope)) {
    throw new Error(`[expo-hold-menu] <HoldMenu.${part}> must be inside <HoldMenu.${parent}>.`);
  }
}

export function requireRoot<T>(root: T | null, part: string, user = `<HoldMenu.${part}>`): T {
  if (root === null) {
    throw new Error(`[expo-hold-menu] ${user} must be inside <HoldMenu.Root>.`);
  }
  return root;
}

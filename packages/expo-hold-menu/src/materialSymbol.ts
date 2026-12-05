import { expoSymbolsLoader } from "./expoSymbols.js";
import type { SymbolLoader } from "./expoSymbols.js";

let loader: SymbolLoader | null | undefined;

function symbolLoader(): SymbolLoader | null {
  if (loader === undefined) loader = expoSymbolsLoader();
  return loader;
}

// Settled symbols (a file URI, or null when it can't be drawn) and symbols still being drawn.
const drawn = new Map<string, string | null>();
const drawing = new Set<string>();
const failed = new Set<string>();
const listeners = new Set<() => void>();
let warnedMissing = false;

function settle(name: string, uri: string | null): void {
  drawn.set(name, uri);
  drawing.delete(name);
  for (const listener of listeners) listener();
}

/** For `useSyncExternalStore`: calls back whenever a symbol finishes drawing. */
export function subscribeMaterialSymbols(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function draw(load: SymbolLoader, name: string): void {
  drawing.add(name);
  load(name, 24, "white").then(
    (image) => {
      settle(name, typeof image === "object" && image !== null ? image.uri : null);
    },
    (error: unknown) => {
      if (__DEV__) console.warn(`[expo-hold-menu] Couldn't draw Material Symbol "${name}":`, error);
      // This menu goes ahead without the icon; the next hold tries again.
      failed.add(name);
      settle(name, null);
    },
  );
}

/**
 * The Material Symbol drawn white at 24 dp (the menu tints it): its file URI, `null` if it can't be
 * drawn, or `undefined` while it's being drawn. Starts drawing it on first ask.
 */
export function materialSymbol(name: string): string | null | undefined {
  if (drawn.has(name)) return drawn.get(name);
  const load = symbolLoader();
  if (load === null) {
    if (__DEV__ && !warnedMissing) {
      warnedMissing = true;
      console.warn(
        "[expo-hold-menu] <HoldMenu.ItemIcon md> needs expo-symbols on Android: npx expo install expo-symbols",
      );
    }
    drawn.set(name, null);
    return null;
  }
  if (!drawing.has(name)) draw(load, name);
  return undefined;
}

/** Called as a hold starts, so a symbol that failed to draw gets another try. */
export function retryFailedSymbols(): void {
  for (const name of failed) drawn.delete(name);
  failed.clear();
}

let warmed = false;

/** Loads the symbol font ahead of the first hold, if the app has `expo-symbols`. */
export function warmMaterialSymbols(): void {
  if (warmed) return;
  warmed = true;
  const load = symbolLoader();
  if (load !== null && !drawn.has("more_horiz") && !drawing.has("more_horiz")) draw(load, "more_horiz");
}

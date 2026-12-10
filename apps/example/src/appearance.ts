import { useSyncExternalStore } from "react";
import { Appearance, Platform, useColorScheme } from "react-native";

export type SchemeChoice = "system" | "light" | "dark";

let choice: SchemeChoice = "system";
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getChoice = () => choice;

/**
 * Sets the app's light or dark the way any app does: `Appearance.setColorScheme` on iOS and Android,
 * the page's CSS `color-scheme` on the Web. The hold menu follows both with no prop.
 */
export function setScheme(next: SchemeChoice): void {
  choice = next;
  if (Platform.OS === "web") {
    document.documentElement.style.colorScheme = next === "system" ? "light dark" : next;
  } else {
    Appearance.setColorScheme(next === "system" ? "unspecified" : next);
  }
  for (const listener of listeners) listener();
}

export function useSchemeChoice(): SchemeChoice {
  return useSyncExternalStore(subscribe, getChoice, getChoice);
}

export function useDark(): boolean {
  const system = useColorScheme();
  const current = useSchemeChoice();
  return current === "system" ? system === "dark" : current === "dark";
}

// The page follows the OS until the app picks otherwise.
if (Platform.OS === "web" && typeof document !== "undefined") setScheme("system");

import { useSyncExternalStore } from "react";
import { Linking, Platform, Settings } from "react-native";
import type { SchemeChoice } from "./appearance";
import { setScheme } from "./appearance";

/**
 * Showcase mode, for README clips: the chat alone, without the harness tabs or status banner. A link
 * opens and steers it, so nothing on screen gives it away: `holdmenu://showcase?scheme=dark` on iOS
 * and Android (send another to switch light or dark mid-recording), `?showcase&scheme=dark` on the Web.
 * On iOS the first link can also come as a launch argument, `-link holdmenu://showcase?scheme=dark`, for
 * simulators that can't open links.
 */
export interface Launch {
  showcase: boolean;
}

// `null` until the launch link is known, so the harness never flashes before the showcase.
let launch: Launch | null = null;
const listeners = new Set<() => void>();

function follow(url: string | null): void {
  const showcase = url !== null && /^holdmenu:\/\/showcase|[?&]showcase(?:[=&]|$)/.test(url);
  const scheme = url?.match(/[?&]scheme=(system|light|dark)\b/)?.[1] as SchemeChoice | undefined;
  if (scheme !== undefined) setScheme(scheme);
  if (launch?.showcase !== showcase) {
    launch = { showcase };
    for (const listener of listeners) listener();
  }
}

if (Platform.OS === "web") {
  follow(typeof window === "undefined" ? null : window.location.href);
} else {
  const argument = Platform.OS === "ios" ? (Settings.get("link") as unknown) : undefined;
  const fallback = typeof argument === "string" ? argument : null;
  Linking.getInitialURL().then((url) => follow(url ?? fallback), () => follow(fallback));
  Linking.addEventListener("url", ({ url }) => follow(url));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getLaunch = () => launch;

export function useLaunch(): Launch | null {
  return useSyncExternalStore(subscribe, getLaunch, getLaunch);
}

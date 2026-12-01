import type { ReactNode } from "react";
import { useMemo, useRef } from "react";
import { Keyboard } from "react-native";
import {
  DEFAULT_LABELS,
  HoldMenuControllerContext,
  HoldMenuProviderContext,
} from "./context";
import type {
  HoldMenuController,
  HoldMenuControllerState,
  HoldMenuStage,
} from "./context";
import type {
  HoldMenuHandle,
  HoldMenuKeyboardAdapter,
  HoldMenuProviderProps,
} from "./types";

export const defaultKeyboardAdapter: HoldMenuKeyboardAdapter = {
  isVisible: () => {
    if (typeof Keyboard.isVisible === "function") return Keyboard.isVisible();
    return false;
  },
  dismiss: async () => {
    Keyboard.dismiss();
  },
};

/**
 * Uniformly optional provider supplying shared theme, Android icon font, localized labels,
 * and a pluggable keyboard adapter across all platforms.
 */
export function HoldMenuProvider({
  theme,
  keyboardAdapter = defaultKeyboardAdapter,
  androidIconFont,
  labels,
  children,
}: HoldMenuProviderProps): ReactNode {
  const value = useMemo(
    () => ({
      theme,
      keyboardAdapter,
      androidIconFont,
      labels: {
        closeMenu: labels?.closeMenu ?? DEFAULT_LABELS.closeMenu,
        moreEmoji: labels?.moreEmoji ?? DEFAULT_LABELS.moreEmoji,
        reactWith: labels?.reactWith ?? DEFAULT_LABELS.reactWith,
        moreAction: labels?.moreAction ?? DEFAULT_LABELS.moreAction,
      },
    }),
    [theme, keyboardAdapter, androidIconFont, labels],
  );

  return <HoldMenuProviderContext.Provider value={value}>{children}</HoldMenuProviderContext.Provider>;
}

/**
 * Creates a scoped controller for programmatic cross-row menu control (open by itemKey, close,
 * inspect active state). Wrap a list/screen in <HoldMenuControllerScope value={controller}>.
 */
export function createHoldMenuController(): HoldMenuController {
  const registry = new Map<string, Set<HoldMenuHandle>>();
  const listeners = new Set<(state: HoldMenuControllerState) => void>();
  let state: HoldMenuControllerState = { activeKey: null, stage: "resting" };

  const emit = () => {
    for (const listener of listeners) listener(state);
  };

  return {
    async open(itemKey: string): Promise<boolean> {
      const set = registry.get(itemKey);
      if (!set || set.size === 0) return false;
      // Last mounted handle wins if duplicates briefly coexist during list recycling.
      let target: HoldMenuHandle | undefined;
      for (const handle of set) target = handle;
      return target ? target.open() : false;
    },
    async close(): Promise<boolean> {
      if (state.activeKey === null) return false;
      const set = registry.get(state.activeKey);
      if (!set || set.size === 0) return false;
      let target: HoldMenuHandle | undefined;
      for (const handle of set) target = handle;
      return target ? target.close() : false;
    },
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    _register(itemKey: string, handle: HoldMenuHandle) {
      let set = registry.get(itemKey);
      if (!set) {
        set = new Set();
        registry.set(itemKey, set);
      } else if (__DEV__ && set.size > 0) {
        console.warn(
          `[expo-hold-menu] Duplicate itemKey "${itemKey}" mounted in the same <HoldMenuControllerScope>; ` +
            "the last mounted instance will handle controller.open().",
        );
      }
      set.add(handle);
      return () => {
        const current = registry.get(itemKey);
        if (!current) return;
        current.delete(handle);
        if (current.size === 0) registry.delete(itemKey);
      };
    },
    _setStage(itemKey: string, stage: HoldMenuStage) {
      const next: HoldMenuControllerState =
        stage === "resting"
          ? state.activeKey === itemKey
            ? { activeKey: null, stage: "resting" }
            : state
          : { activeKey: itemKey, stage };
      if (next.activeKey === state.activeKey && next.stage === state.stage) return;
      state = next;
      emit();
    },
  };
}

export function useHoldMenuController(): HoldMenuController {
  const ref = useRef<HoldMenuController | null>(null);
  if (ref.current === null) {
    ref.current = createHoldMenuController();
  }
  return ref.current;
}

export function HoldMenuControllerScope({
  value,
  children,
}: {
  value: HoldMenuController;
  children: ReactNode;
}): ReactNode {
  return (
    <HoldMenuControllerContext.Provider value={value}>
      {children}
    </HoldMenuControllerContext.Provider>
  );
}

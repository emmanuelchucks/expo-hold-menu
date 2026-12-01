import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  KeyboardController,
  KeyboardEvents,
  useKeyboardController,
} from "react-native-keyboard-controller";
import type { HoldMenuKeyboardAdapter } from "./types";

const DISMISS_TIMEOUT_MS = 600;
const PAUSE_COMMIT_TIMEOUT_MS = 400;

/**
 * Keyboard adapter for `react-native-keyboard-controller`.
 *
 * Pass the returned adapter to `<HoldMenuProvider keyboardAdapter={adapter}>`:
 * - `isVisible` / `dismiss` coordinate keyboard dismissal before lifting a message so the row
 *   settles to its resting frame before snapshot capture.
 * - `pauseForEmojiKeyboard` disables `KeyboardProvider` while the iOS "+" emoji keyboard is up
 *   (preventing chat composers from jumping behind the overlay) and re-enables it on close or unmount.
 */
export function useKeyboardControllerAdapter(): HoldMenuKeyboardAdapter {
  const { enabled, setEnabled } = useKeyboardController();

  const enabledRef = useRef(enabled);
  useLayoutEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  // Resolvers waiting for React to commit `setEnabled(false)` to native `KeyboardControllerView`.
  const pauseCommitWaitersRef = useRef<Array<() => void>>([]);
  const pausedCountRef = useRef(0);
  const wasEnabledBeforePauseRef = useRef(false);

  useLayoutEffect(() => {
    if (!enabled && pauseCommitWaitersRef.current.length > 0) {
      const waiters = pauseCommitWaitersRef.current;
      pauseCommitWaitersRef.current = [];
      for (const resolve of waiters) resolve();
    }
  }, [enabled]);

  // Safety net: if the provider unmounts while paused for the emoji keyboard, restore enabled state.
  useEffect(() => {
    return () => {
      if (pausedCountRef.current > 0 && wasEnabledBeforePauseRef.current) {
        pausedCountRef.current = 0;
        wasEnabledBeforePauseRef.current = false;
        setEnabled(true);
      }
      const waiters = pauseCommitWaitersRef.current;
      pauseCommitWaitersRef.current = [];
      for (const resolve of waiters) resolve();
    };
  }, [setEnabled]);

  return useMemo<HoldMenuKeyboardAdapter>(
    () => ({
      isVisible: () => KeyboardController.isVisible(),
      dismiss: () => {
        if (!KeyboardController.isVisible()) {
          return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            sub.remove();
            clearTimeout(timer);
            resolve();
          };
          const sub = KeyboardEvents.addListener("keyboardDidHide", finish);
          const timer = setTimeout(finish, DISMISS_TIMEOUT_MS);
          void KeyboardController.dismiss().then(() => {
            // On some platforms `dismiss()` resolves once hidden; allow `keyboardDidHide` or timeout to finish cleanly.
            if (!KeyboardController.isVisible()) finish();
          });
        });
      },
      pauseForEmojiKeyboard: () => {
        const alreadyPaused = pausedCountRef.current > 0;
        if (!alreadyPaused) {
          wasEnabledBeforePauseRef.current = enabledRef.current;
        }
        pausedCountRef.current += 1;

        let resumed = false;
        const resume = () => {
          if (resumed) return;
          resumed = true;
          pausedCountRef.current = Math.max(0, pausedCountRef.current - 1);
          if (pausedCountRef.current === 0 && wasEnabledBeforePauseRef.current) {
            wasEnabledBeforePauseRef.current = false;
            setEnabled(true);
          }
        };

        if (!enabledRef.current) {
          return Promise.resolve(resume);
        }

        return new Promise<() => void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(resume);
          };
          const timer = setTimeout(finish, PAUSE_COMMIT_TIMEOUT_MS);
          pauseCommitWaitersRef.current.push(finish);
          setEnabled(false);
        });
      },
    }),
    [setEnabled],
  );
}

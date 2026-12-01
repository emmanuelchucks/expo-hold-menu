import type { HoldMenuKeyboardAdapter } from "./types";

/**
 * Optional adapter subpath for react-native-keyboard-controller (M4 completes full
 * KeyboardProvider pause/resume around iOS "+" emoji keyboard).
 */
export function useKeyboardControllerAdapter(): HoldMenuKeyboardAdapter {
  return {
    isVisible: () => false,
    dismiss: async () => {},
  };
}

import { useCallback, useContext, useMemo } from "react";
import type { AccessibilityActionEvent, AccessibilityActionInfo } from "react-native";
import { DEFAULT_LABELS, HoldMenuProviderContext, RowHoldContext } from "./context";
import type { RowHoldState } from "./context";

const FALLBACK_ROW_STATE: RowHoldState = {
  isHolding: false,
  isOpen: false,
  ownsPressFeedback: false,
  open: async () => false,
};

/**
 * Returns the hold/open state and imperative `open()` trigger of the enclosing `<HoldMenu>`.
 * Safe to call outside `<HoldMenu>` (returns resting state).
 */
export function useHoldMenuState(): RowHoldState {
  const row = useContext(RowHoldContext);
  return row ?? FALLBACK_ROW_STATE;
}

export interface HoldMenuAccessibilityActionProps {
  accessibilityActions: readonly AccessibilityActionInfo[];
  onAccessibilityAction: (event: AccessibilityActionEvent) => void;
}

/**
 * Returns `accessibilityActions` and `onAccessibilityAction` props that add a VoiceOver/TalkBack
 * custom action opening the enclosing `<HoldMenu>`. Attach these to an inner focusable element
 * (for example, a chat bubble Pressable) when it owns screen-reader focus.
 */
export function useHoldMenuAccessibilityAction(
  label?: string,
): HoldMenuAccessibilityActionProps {
  const provider = useContext(HoldMenuProviderContext);
  const row = useContext(RowHoldContext);
  const resolvedLabel = label ?? provider?.labels.moreAction ?? DEFAULT_LABELS.moreAction;

  const accessibilityActions = useMemo<readonly AccessibilityActionInfo[]>(
    () => [{ name: "holdMenu", label: resolvedLabel }],
    [resolvedLabel],
  );

  const onAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === "holdMenu") {
        void row?.open();
      }
    },
    [row],
  );

  return { accessibilityActions, onAccessibilityAction };
}

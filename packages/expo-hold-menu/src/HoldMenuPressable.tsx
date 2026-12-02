import type { ReactNode } from "react";
import { useCallback, useMemo } from "react";
import type {
  AccessibilityActionEvent,
  GestureResponderEvent,
  PressableProps,
  PressableStateCallbackType,
  StyleProp,
  ViewStyle,
} from "react-native";
import { Pressable } from "react-native";
import { useHoldMenuAccessibilityAction, useHoldMenuState } from "./hooks";

export interface HoldMenuPressableProps extends PressableProps {
  /** Custom label for the screen-reader custom action opening the enclosing `<HoldMenu>`. */
  holdMenuActionLabel?: string;
}

/**
 * Optional inner `<Pressable>` for use inside `<HoldMenu>`. Suppresses the pressed visual state
 * while the enclosing hold menu is holding or open (preventing a stuck pressed highlight in the
 * lifted snapshot), blocks stray `onPress` firing on secondary-click/hold release, and wires the
 * VoiceOver/TalkBack custom action to open the enclosing menu.
 */
export function HoldMenuPressable({
  style,
  children,
  onPress,
  accessibilityActions,
  onAccessibilityAction,
  holdMenuActionLabel,
  ...rest
}: HoldMenuPressableProps): ReactNode {
  const { isHolding, isOpen, ownsPressFeedback } = useHoldMenuState();
  const blockPress = isHolding || isOpen;
  // When inside an active native <HoldMenu>, the native squeeze owns press visual feedback so the
  // trigger never dims and snaps back mid-hold before lifting.
  const suppressPressedVisual = blockPress || ownsPressFeedback;
  const holdAction = useHoldMenuAccessibilityAction(holdMenuActionLabel);

  const mergedAccessibilityActions = useMemo(() => {
    if (!accessibilityActions || accessibilityActions.length === 0) {
      return [...holdAction.accessibilityActions];
    }
    const hasHoldMenu = accessibilityActions.some((a) => a.name === "holdMenu");
    return hasHoldMenu
      ? [...accessibilityActions]
      : [...accessibilityActions, ...holdAction.accessibilityActions];
  }, [accessibilityActions, holdAction.accessibilityActions]);

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === "holdMenu") {
        holdAction.onAccessibilityAction(event);
      }
      onAccessibilityAction?.(event);
    },
    [holdAction, onAccessibilityAction],
  );

  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      if (blockPress) return;
      onPress?.(event);
    },
    [blockPress, onPress],
  );

  const resolvedStyle: PressableProps["style"] =
    typeof style === "function"
      ? (state: PressableStateCallbackType): StyleProp<ViewStyle> =>
          style(suppressPressedVisual ? { ...state, pressed: false } : state)
      : style;

  const resolvedChildren: PressableProps["children"] =
    typeof children === "function"
      ? (state: PressableStateCallbackType) =>
          children(suppressPressedVisual ? { ...state, pressed: false } : state)
      : children;

  return (
    <Pressable
      accessibilityActions={mergedAccessibilityActions}
      onAccessibilityAction={handleAccessibilityAction}
      onPress={onPress ? handlePress : undefined}
      style={resolvedStyle}
      {...rest}
    >
      {resolvedChildren}
    </Pressable>
  );
}

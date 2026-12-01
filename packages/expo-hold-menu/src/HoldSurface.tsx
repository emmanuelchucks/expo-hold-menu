import type { ReactNode } from "react";
import { useImperativeHandle, useRef } from "react";
import { I18nManager, StyleSheet, View } from "react-native";
import {
  NativeHoldMenuView,
  warnMissingNativeOnce,
} from "./native/HoldMenuNativeView";
import type { NativeHoldMenuHandle } from "./native/HoldMenuNativeView";
import type { HoldSurfaceProps } from "./types";

/**
 * Tier 2 primitive: native long-press, secondary-click, press-shrink, ancestor gesture
 * cancellation, and single-menu coordinator without prescribing the overlay UI.
 *
 * Emits source geometry (`frame`) and stage events only; render your custom overlay in a portal
 * (inside the active RN `<Modal>` if used within a modal) and pass `hideSourceWhileHeld` to hide
 * the source row while your custom copy is elevated.
 */
export function HoldSurface({
  itemKey,
  disabled = false,
  hideSourceWhileHeld = false,
  trackFinger = false,
  style,
  children,
  ref,
  onHoldStart,
  onFingerMove,
  onFingerRelease,
  onClose,
  ...rest
}: HoldSurfaceProps): ReactNode {
  const nativeRef = useRef<NativeHoldMenuHandle | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      open: async () => (await nativeRef.current?.open()) ?? false,
      close: async () => (await nativeRef.current?.close()) ?? false,
    }),
    [],
  );

  if (__DEV__) {
    const flattened = StyleSheet.flatten(style as never) as { transform?: unknown } | undefined;
    if (flattened?.transform !== undefined) {
      console.warn(
        `[expo-hold-menu] Avoid setting style.transform on <HoldSurface itemKey="${itemKey}">; ` +
          "the native wrapper owns the press-shrink transform.",
      );
    }
  }

  if (NativeHoldMenuView === null) {
    warnMissingNativeOnce();
    return (
      <View style={style} {...rest}>
        {children}
      </View>
    );
  }

  return (
    <NativeHoldMenuView
      alignRight={false}
      atRest={false}
      disabled={disabled}
      hapticsEnabled
      headless
      hideSourceWhileHeld={hideSourceWhileHeld}
      itemKey={itemKey}
      lazyMenu={false}
      onClose={({ nativeEvent }) => {
        const reason =
          nativeEvent.reason === "picked" || nativeEvent.reason === "dismissed"
            ? nativeEvent.reason
            : "cancelled";
        onClose?.(reason);
      }}
      onFingerMove={
        trackFinger && onFingerMove !== undefined
          ? ({ nativeEvent }) => {
              onFingerMove(nativeEvent);
            }
          : undefined
      }
      onFingerRelease={
        onFingerRelease !== undefined
          ? ({ nativeEvent }) => {
              onFingerRelease({
                x: typeof nativeEvent.x === "number" ? nativeEvent.x : null,
                y: typeof nativeEvent.y === "number" ? nativeEvent.y : null,
              });
            }
          : undefined
      }
      onHoldStart={({ nativeEvent }) => {
        onHoldStart?.({
          itemKey: nativeEvent.itemKey,
          frame: nativeEvent.frame ?? { x: 0, y: 0, width: 0, height: 0 },
        });
      }}
      ref={nativeRef}
      rtl={I18nManager.isRTL}
      style={style}
      trackFinger={trackFinger}
      {...rest}
    >
      {children}
    </NativeHoldMenuView>
  );
}

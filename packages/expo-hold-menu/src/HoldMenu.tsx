import type { ComponentRef, ReactNode, Ref } from "react";
import {
  Children,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { View } from "react-native";
import {
  AccessibilityInfo,
  BackHandler,
  findNodeHandle,
  I18nManager,
  Platform,
  StyleSheet,
  View as RNView,
} from "react-native";
import {
  compileParts,
  extractTrigger,
  HoldMenuActions,
  HoldMenuItem,
  HoldMenuReactions,
  HoldMenuSection,
  HoldMenuTrigger,
} from "./compound";
import type { HoldMenuRootProps } from "./compound";
import {
  DEFAULT_LABELS,
  HoldMenuControllerContext,
  HoldMenuProviderContext,
  RowHoldContext,
} from "./context";
import type { HoldMenuStage, RowHoldState } from "./context";
import { defaultKeyboardAdapter } from "./HoldMenuProvider";
import {
  NativeHoldMenuView,
  warnMissingNativeOnce,
} from "./native/HoldMenuNativeView";
import type {
  NativeHoldMenuHandle,
  NativeMenuPayload,
} from "./native/HoldMenuNativeView";
import { mergeThemes, normalizeMenu } from "./normalize";
import type { FrozenHoldCallbacks } from "./normalize";
import type {
  HoldMenuActionEntry,
  HoldMenuCloseReason,
  HoldMenuConfig,
  HoldMenuFocusTarget,
  HoldMenuHandle,
  HoldMenuProps,
  HoldMenuReactionsConfig,
  HoldMenuTheme,
  HoldMenuWrapperProps,
} from "./types";

interface HoldMenuCoreProps extends HoldMenuWrapperProps {
  itemKey: string;
  alignment?: "leading" | "trailing" | undefined;
  disabled?: boolean | undefined;
  theme?: Partial<HoldMenuTheme> | undefined;
  returnFocusRef?: HoldMenuFocusTarget | undefined;
  onHoldStart?: (() => void) | undefined;
  onOpen?: (() => void) | undefined;
  onClose?: ((reason: HoldMenuCloseReason) => void) | undefined;
  ref?: Ref<HoldMenuHandle> | undefined;
  actions?: readonly HoldMenuActionEntry[] | undefined;
  reactions?: HoldMenuReactionsConfig | null | undefined;
  lazyGetMenu?: (() => HoldMenuConfig | null) | undefined;
  children: ReactNode;
}

function warnDevTreeConflicts(node: ReactNode, itemKey: string, depth = 0): void {
  if (!__DEV__ || depth > 4 || node === null || node === undefined || typeof node === "boolean") {
    return;
  }
  Children.forEach(node, (child) => {
    if (!isValidElement(child)) return;
    const props = child.props as Record<string, unknown>;
    const typeName =
      typeof child.type === "string"
        ? child.type
        : (child.type as { displayName?: string; name?: string })?.displayName ??
          (child.type as { name?: string })?.name ??
          "";
    if (depth === 0 && props.style !== undefined && typeof props.style !== "function") {
      const childStyle = StyleSheet.flatten(props.style as never) as Record<string, unknown> | undefined;
      if (childStyle) {
        const marginKeys = [
          "margin",
          "marginTop",
          "marginBottom",
          "marginLeft",
          "marginRight",
          "marginHorizontal",
          "marginVertical",
          "marginStart",
          "marginEnd",
        ];
        const found = marginKeys.find((k) => typeof childStyle[k] === "number" && (childStyle[k] as number) !== 0);
        if (found) {
          console.warn(
            `[expo-hold-menu] Direct child of <HoldMenu itemKey="${itemKey}"> has outer ${found}. ` +
              "Outer margins inside <HoldMenu> become invisible space inside the lifted frame and widen the gap to the reaction bar/menu; move them onto <HoldMenu style={...}> instead.",
          );
        }
      }
    }
    if (props.selectable === true && (typeName === "Text" || typeName === "RCTText")) {
      console.warn(
        `[expo-hold-menu] <Text selectable> inside <HoldMenu itemKey="${itemKey}"> conflicts with long-press selection. ` +
          "Disable `selectable` on text inside a hold menu trigger and expose a Copy action instead.",
      );
    }
    if (typeName === "LinkPreview" || typeName === "Link.Preview") {
      console.warn(
        `[expo-hold-menu] <Link.Preview> inside <HoldMenu itemKey="${itemKey}"> competes for the same long-press gesture.`,
      );
    }
    if (props.children !== undefined) {
      warnDevTreeConflicts(props.children as ReactNode, itemKey, depth + 1);
    }
  });
}

function HoldMenuCore({
  itemKey,
  alignment = "leading",
  disabled = false,
  theme,
  returnFocusRef,
  onHoldStart,
  onOpen,
  onClose,
  ref,
  actions,
  reactions,
  lazyGetMenu,
  style,
  children,
  ...rest
}: HoldMenuCoreProps): ReactNode {
  const provider = useContext(HoldMenuProviderContext);
  const controller = useContext(HoldMenuControllerContext);

  const keyboardAdapter = provider?.keyboardAdapter ?? defaultKeyboardAdapter;
  const labels = provider?.labels ?? DEFAULT_LABELS;
  const androidIconFont = provider?.androidIconFont;
  const mergedTheme = useMemo(
    () => mergeThemes(provider?.theme, theme),
    [provider?.theme, theme],
  );

  const nativeRef = useRef<NativeHoldMenuHandle | null>(null);
  const [stage, setStage] = useState<HoldMenuStage>("resting");
  const [atRest, setAtRest] = useState(false);
  const [lazyPayload, setLazyPayload] = useState<NativeMenuPayload | null>(null);

  const stageRef = useRef<HoldMenuStage>("resting");
  const activeTokenRef = useRef<number>(0);
  const frozenCallbacksRef = useRef<{ token: number; callbacks: FrozenHoldCallbacks } | null>(null);
  const emojiResumeRef = useRef<(() => void | Promise<void>) | null>(null);
  const pendingPickRef = useRef<Promise<void> | null>(null);
  const warnedConflictsRef = useRef<string | null>(null);

  const isLazy = lazyGetMenu !== undefined;

  if (__DEV__) {
    const flattened = StyleSheet.flatten(style as never) as { transform?: unknown } | undefined;
    if (flattened?.transform !== undefined) {
      console.warn(
        `[expo-hold-menu] Avoid setting style.transform on <HoldMenu itemKey="${itemKey}">; ` +
          "the native wrapper owns the press-shrink transform.",
      );
    }
    if (warnedConflictsRef.current !== itemKey) {
      warnedConflictsRef.current = itemKey;
      warnDevTreeConflicts(children, itemKey);
    }
  }

  // Declarative normalization (skipped in lazy mode).
  const declarativeNormalized = useMemo(() => {
    if (isLazy) return null;
    return normalizeMenu({
      config: { actions, reactions },
      token: 0,
      theme: mergedTheme,
      labels,
      androidIconFont,
    });
  }, [isLazy, actions, reactions, mergedTheme, labels, androidIconFont]);

  const declarativeNormalizedRef = useRef(declarativeNormalized);
  declarativeNormalizedRef.current = declarativeNormalized;

  const lazyGetMenuRef = useRef(lazyGetMenu);
  lazyGetMenuRef.current = lazyGetMenu;

  const mergedThemeRef = useRef(mergedTheme);
  mergedThemeRef.current = mergedTheme;

  const labelsRef = useRef(labels);
  labelsRef.current = labels;

  const androidIconFontRef = useRef(androidIconFont);
  androidIconFontRef.current = androidIconFont;

  const keyboardAdapterRef = useRef(keyboardAdapter);
  keyboardAdapterRef.current = keyboardAdapter;

  const updateStage = useCallback(
    (next: HoldMenuStage) => {
      stageRef.current = next;
      setStage(next);
      controller?._setStage(itemKey, next);
    },
    [controller, itemKey],
  );

  const resumeEmojiKeyboardIfPaused = useCallback((): void | Promise<void> => {
    const resume = emojiResumeRef.current;
    if (resume) {
      emojiResumeRef.current = null;
      return resume();
    }
    return undefined;
  }, []);

  // Reset transient state if this row is recycled for a new itemKey.
  const prevItemKeyRef = useRef(itemKey);
  useEffect(() => {
    if (prevItemKeyRef.current !== itemKey) {
      const oldKey = prevItemKeyRef.current;
      prevItemKeyRef.current = itemKey;
      activeTokenRef.current = 0;
      frozenCallbacksRef.current = null;
      resumeEmojiKeyboardIfPaused();
      stageRef.current = "resting";
      setStage("resting");
      setAtRest(false);
      setLazyPayload(null);
      controller?._setStage(oldKey, "resting");
    }
  }, [itemKey, controller, resumeEmojiKeyboardIfPaused]);

  // Cleanup on unmount.
  useEffect(() => {
    return () => {
      resumeEmojiKeyboardIfPaused();
      controller?._setStage(prevItemKeyRef.current, "resting");
    };
  }, [controller, resumeEmojiKeyboardIfPaused]);

  // Android hardware back closes the emoji sheet or overlay first.
  useEffect(() => {
    if (Platform.OS !== "android" || stage !== "open") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      void nativeRef.current?.back?.();
      return true;
    });
    return () => sub.remove();
  }, [stage]);

  const openMenu = useCallback(async (): Promise<boolean> => {
    if (disabled || NativeHoldMenuView === null) return false;
    return (await nativeRef.current?.open()) ?? false;
  }, [disabled]);

  const closeMenu = useCallback(async (): Promise<boolean> => {
    if (NativeHoldMenuView === null) return false;
    return (await nativeRef.current?.close()) ?? false;
  }, []);

  const handle = useMemo<HoldMenuHandle>(
    () => ({ open: openMenu, close: closeMenu }),
    [openMenu, closeMenu],
  );

  useImperativeHandle(ref, () => handle, [handle]);

  useEffect(() => {
    if (!controller) return;
    return controller._register(itemKey, handle);
  }, [controller, itemKey, handle]);

  const handleHoldStart = useCallback(
    ({ nativeEvent }: { nativeEvent: { itemKey: string; token: number } }) => {
      if (nativeEvent.itemKey !== itemKey) return;
      const token = nativeEvent.token;
      activeTokenRef.current = token;

      if (isLazy) {
        const config = lazyGetMenuRef.current?.() ?? null;
        if (config === null) {
          activeTokenRef.current = 0;
          void nativeRef.current?.cancelHold();
          return;
        }
        const normalized = normalizeMenu({
          config,
          token,
          theme: mergedThemeRef.current,
          labels: labelsRef.current,
          androidIconFont: androidIconFontRef.current,
        });
        if (normalized.isEmpty) {
          activeTokenRef.current = 0;
          void nativeRef.current?.cancelHold();
          return;
        }
        frozenCallbacksRef.current = { token, callbacks: normalized.callbacks };
        setLazyPayload(normalized.payload);
      } else {
        const decl = declarativeNormalizedRef.current;
        if (!decl || decl.isEmpty) {
          activeTokenRef.current = 0;
          void nativeRef.current?.cancelHold();
          return;
        }
        frozenCallbacksRef.current = { token, callbacks: decl.callbacks };
      }

      updateStage("waiting");
      onHoldStart?.();

      const adapter = keyboardAdapterRef.current;
      if (adapter.isVisible()) {
        setAtRest(false);
        void adapter.dismiss().then(() => {
          if (activeTokenRef.current === token) {
            setAtRest(true);
          }
        });
      } else {
        setAtRest(true);
      }
    },
    [itemKey, isLazy, onHoldStart, updateStage],
  );

  const handleOpen = useCallback(
    ({ nativeEvent }: { nativeEvent: { itemKey: string } }) => {
      if (nativeEvent.itemKey !== itemKey) return;
      // Pre-arm `atRest` back to false once open so a rapid close -> re-hold always transitions false -> true.
      setAtRest(false);
      updateStage("open");
      onOpen?.();
    },
    [itemKey, onOpen, updateStage],
  );

  const handlePick = useCallback(
    ({
      nativeEvent,
    }: {
      nativeEvent:
        | { itemKey: string; kind: "emoji"; emoji: string }
        | { itemKey: string; kind: "action"; id: string }
        | { itemKey: string; kind: "more" };
    }) => {
      const frozen = frozenCallbacksRef.current;
      if (!frozen) return;
      const run = () => {
        if (nativeEvent.kind === "emoji") {
          frozen.callbacks.onSelectEmoji?.(nativeEvent.emoji);
        } else if (nativeEvent.kind === "action") {
          frozen.callbacks.actions.get(nativeEvent.id)?.();
        } else if (nativeEvent.kind === "more") {
          frozen.callbacks.onMorePress?.();
        }
      };
      // If KeyboardProvider was paused for the iOS "+" emoji keyboard, re-enable it BEFORE
      // running the picked callback (e.g. Reply/Edit focusing the composer).
      const resumed = resumeEmojiKeyboardIfPaused();
      if (resumed && typeof (resumed as Promise<void>).then === "function") {
        const pending = (resumed as Promise<void>).then(run);
        pendingPickRef.current = pending;
        void pending.finally(() => {
          if (pendingPickRef.current === pending) pendingPickRef.current = null;
        });
      } else {
        run();
      }
    },
    [resumeEmojiKeyboardIfPaused],
  );

  const handleEmojiKeyboard = useCallback(
    ({ nativeEvent }: { nativeEvent: { itemKey: string } }) => {
      if (nativeEvent.itemKey !== itemKey) return;
      const expectedToken = activeTokenRef.current;
      const pause = keyboardAdapterRef.current.pauseForEmojiKeyboard;
      if (!pause) {
        void nativeRef.current?.typeEmoji?.();
        return;
      }
      resumeEmojiKeyboardIfPaused();
      void pause().then((resume) => {
        if (stageRef.current === "open" && activeTokenRef.current === expectedToken) {
          emojiResumeRef.current = resume;
          void nativeRef.current?.typeEmoji?.();
        } else {
          resume();
        }
      });
    },
    [itemKey, resumeEmojiKeyboardIfPaused],
  );

  const handleClose = useCallback(
    ({ nativeEvent }: { nativeEvent: { itemKey: string; reason: string } }) => {
      if (nativeEvent.itemKey !== itemKey) return;
      const reason: HoldMenuCloseReason =
        nativeEvent.reason === "picked" || nativeEvent.reason === "dismissed"
          ? nativeEvent.reason
          : "cancelled";
      resumeEmojiKeyboardIfPaused();
      activeTokenRef.current = 0;
      frozenCallbacksRef.current = null;
      setAtRest(false);
      setLazyPayload(null);
      updateStage("resting");

      const focusTarget =
        typeof returnFocusRef === "function" ? returnFocusRef() : returnFocusRef?.current;
      if (focusTarget) {
        const a11y = AccessibilityInfo as typeof AccessibilityInfo & {
          sendAccessibilityEvent?: (handle: ComponentRef<typeof View>, eventType: "focus") => void;
        };
        if (typeof a11y.sendAccessibilityEvent === "function") {
          a11y.sendAccessibilityEvent(focusTarget, "focus");
        } else {
          const tag = findNodeHandle(focusTarget);
          if (typeof tag === "number") {
            AccessibilityInfo.setAccessibilityFocus(tag);
          }
        }
      }

      const pendingPick = pendingPickRef.current;
      if (pendingPick) {
        void pendingPick.finally(() => onClose?.(reason));
      } else {
        onClose?.(reason);
      }
    },
    [onClose, resumeEmojiKeyboardIfPaused, returnFocusRef, updateStage],
  );

  const effectiveDisabled =
    disabled || (!isLazy && (declarativeNormalized === null || declarativeNormalized.isEmpty));

  const rowState = useMemo<RowHoldState>(
    () => ({
      isHolding: stage === "waiting",
      isOpen: stage === "open",
      open: openMenu,
    }),
    [stage, openMenu],
  );

  if (NativeHoldMenuView === null) {
    warnMissingNativeOnce();
    return (
      <RowHoldContext.Provider value={rowState}>
        <RNView style={style} {...rest}>
          {children}
        </RNView>
      </RowHoldContext.Provider>
    );
  }

  const rtl = I18nManager.isRTL;
  const alignRight = rtl ? alignment === "leading" : alignment === "trailing";

  return (
    <RowHoldContext.Provider value={rowState}>
      <NativeHoldMenuView
        alignRight={alignRight}
        atRest={atRest}
        canPauseKeyboard={Boolean(keyboardAdapter.pauseForEmojiKeyboard)}
        declarativePayload={isLazy ? null : (declarativeNormalized?.payload ?? null)}
        disabled={effectiveDisabled}
        hapticsEnabled={mergedTheme?.haptics?.enabled ?? true}
        headless={false}
        hideSourceWhileHeld={false}
        itemKey={itemKey}
        lazyMenu={isLazy}
        menuPayload={lazyPayload}
        onClose={handleClose}
        onEmojiKeyboard={handleEmojiKeyboard}
        onHoldStart={handleHoldStart}
        onOpen={handleOpen}
        onPick={handlePick}
        ref={nativeRef}
        rtl={rtl}
        style={style}
        trackFinger={false}
        {...rest}
      >
        {children}
      </NativeHoldMenuView>
    </RowHoldContext.Provider>
  );
}

/**
 * Layer 1A: plug-and-play native hold menu (data-driven `actions`/`reactions` or lazy `getMenu`).
 */
function HoldMenuBase(props: HoldMenuProps): ReactNode {
  if ("getMenu" in props && props.getMenu !== undefined) {
    const { getMenu, ...rest } = props;
    return <HoldMenuCore {...rest} lazyGetMenu={getMenu} />;
  }
  const { actions, reactions, ...rest } = props;
  return <HoldMenuCore {...rest} actions={actions} reactions={reactions} />;
}

/**
 * Layer 1B: compound JSX hold menu. Mounts only `<HoldMenu.Trigger>` at rest and lazily compiles
 * `<HoldMenu.Reactions>`, `<HoldMenu.Actions>`, `<HoldMenu.Section>`, and `<HoldMenu.Item>` on hold start.
 */
function HoldMenuRoot({ children, ...rest }: HoldMenuRootProps): ReactNode {
  const childrenRef = useRef(children);
  childrenRef.current = children;

  const trigger = extractTrigger(children);
  const compileLazy = useCallback(() => compileParts(childrenRef.current), []);

  return (
    <HoldMenuCore {...rest} lazyGetMenu={compileLazy}>
      {trigger}
    </HoldMenuCore>
  );
}
HoldMenuRoot.displayName = "HoldMenu.Root";

export type HoldMenuComponent = typeof HoldMenuBase & {
  Root: typeof HoldMenuRoot;
  Trigger: typeof HoldMenuTrigger;
  Reactions: typeof HoldMenuReactions;
  Actions: typeof HoldMenuActions;
  Section: typeof HoldMenuSection;
  Item: typeof HoldMenuItem;
};

export const HoldMenu: HoldMenuComponent = Object.assign(HoldMenuBase, {
  Root: HoldMenuRoot,
  Trigger: HoldMenuTrigger,
  Reactions: HoldMenuReactions,
  Actions: HoldMenuActions,
  Section: HoldMenuSection,
  Item: HoldMenuItem,
});

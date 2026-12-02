import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, ReactNode, Ref } from "react";
import {
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Header,
  Menu,
  MenuItem,
  MenuSection,
  Popover,
  Separator,
  Toolbar,
} from "react-aria-components";
import { StyleSheet, View as RNView } from "react-native";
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
import { mergeThemes, normalizeMenu } from "./normalize";
import type { NormalizedMenu } from "./normalize";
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

const TOUCH_LONG_PRESS_MS = 400;
const TOUCH_MOVE_SLOP_PX = 10;

let activeWebCloser: (() => void) | null = null;

function useResolvedDark(scheme: HoldMenuTheme["colorScheme"]): boolean {
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    if (scheme === "light" || scheme === "dark") return;
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [scheme]);

  if (scheme === "dark") return true;
  if (scheme === "light") return false;
  return systemDark;
}

function resolveWebColors(theme: HoldMenuTheme | undefined, dark: boolean) {
  const defaults = dark
    ? {
        surface: "rgba(32, 32, 36, 0.96)",
        surfaceBorder: "rgba(255, 255, 255, 0.14)",
        text: "#F5F5F7",
        secondaryText: "#A1A1AA",
        destructive: "#FF6961",
        highlight: "rgba(255, 255, 255, 0.10)",
        reactionSelected: "rgba(10, 132, 255, 0.28)",
        separator: "rgba(255, 255, 255, 0.12)",
      }
    : {
        surface: "rgba(255, 255, 255, 0.96)",
        surfaceBorder: "rgba(0, 0, 0, 0.10)",
        text: "#111113",
        secondaryText: "#5A5A60",
        destructive: "#D70015",
        highlight: "rgba(0, 0, 0, 0.06)",
        reactionSelected: "rgba(0, 122, 255, 0.16)",
        separator: "rgba(0, 0, 0, 0.09)",
      };
  const overrides = dark ? theme?.colors?.dark : theme?.colors?.light;
  const pick = (key: keyof typeof defaults): string => {
    const val = overrides?.[key];
    return typeof val === "string" ? val : defaults[key];
  };
  return {
    surface: pick("surface"),
    surfaceBorder: pick("surfaceBorder"),
    text: pick("text"),
    secondaryText: pick("secondaryText"),
    destructive: pick("destructive"),
    highlight: pick("highlight"),
    reactionSelected: pick("reactionSelected"),
    separator: pick("separator"),
  };
}

interface HoldMenuCoreWebProps extends HoldMenuWrapperProps {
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

function HoldMenuWebCore({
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
}: HoldMenuCoreWebProps): ReactNode {
  const provider = useContext(HoldMenuProviderContext);
  const controller = useContext(HoldMenuControllerContext);

  const labels = provider?.labels ?? DEFAULT_LABELS;
  const mergedTheme = useMemo(
    () => mergeThemes(provider?.theme, theme),
    [provider?.theme, theme],
  );
  const dark = useResolvedDark(mergedTheme?.colorScheme);
  const colors = useMemo(() => resolveWebColors(mergedTheme, dark), [mergedTheme, dark]);

  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [stage, setStage] = useState<HoldMenuStage>("resting");
  const [activeMenu, setActiveMenu] = useState<NormalizedMenu | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const touchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTouchOpenAtRef = useRef<number>(0);
  const closingReasonRef = useRef<HoldMenuCloseReason>("dismissed");

  const lazyGetMenuRef = useRef(lazyGetMenu);
  lazyGetMenuRef.current = lazyGetMenu;

  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const reactionsRef = useRef(reactions);
  reactionsRef.current = reactions;

  const cancelTouchTimer = useCallback(() => {
    if (touchTimerRef.current !== null) {
      clearTimeout(touchTimerRef.current);
      touchTimerRef.current = null;
    }
    touchStartRef.current = null;
  }, []);

  const closeRef = useRef<() => void>(() => {});
  const closeFromOutside = useCallback(() => {
    closeRef.current();
  }, []);

  const closeInternal = useCallback(
    (reason: HoldMenuCloseReason): boolean => {
      cancelTouchTimer();
      if (stage === "resting" && activeMenu === null) return false;
      closingReasonRef.current = reason;
      if (activeWebCloser === closeFromOutside) {
        activeWebCloser = null;
      }
      setActiveMenu(null);
      setHoveredId(null);
      setStage("resting");
      controller?._setStage(itemKey, "resting");
      const target =
        typeof returnFocusRef === "function" ? returnFocusRef() : returnFocusRef?.current;
      const focusable = target as unknown as { focus?: () => void } | null | undefined;
      focusable?.focus?.();
      onClose?.(reason);
      return true;
    },
    [activeMenu, cancelTouchTimer, closeFromOutside, controller, itemKey, onClose, returnFocusRef, stage],
  );

  closeRef.current = () => {
    closeInternal("dismissed");
  };

  const openInternal = useCallback((): boolean => {
    if (disabled) return false;
    const config: HoldMenuConfig | null =
      lazyGetMenuRef.current !== undefined
        ? lazyGetMenuRef.current()
        : { actions: actionsRef.current, reactions: reactionsRef.current };
    if (config === null) return false;
    const normalized = normalizeMenu({
      config,
      token: 1,
      theme: mergedTheme,
      labels,
      androidIconFont: provider?.androidIconFont,
    });
    if (normalized.isEmpty) return false;

    if (activeWebCloser && activeWebCloser !== closeFromOutside) {
      activeWebCloser();
    }
    activeWebCloser = closeFromOutside;

    onHoldStart?.();
    setActiveMenu(normalized);
    setStage("open");
    controller?._setStage(itemKey, "open");
    onOpen?.();
    return true;
  }, [closeFromOutside, controller, disabled, itemKey, labels, mergedTheme, onHoldStart, onOpen, provider?.androidIconFont]);

  const openAsync = useCallback(async () => openInternal(), [openInternal]);
  const closeAsync = useCallback(async () => closeInternal("dismissed"), [closeInternal]);

  const handle = useMemo<HoldMenuHandle>(
    () => ({ open: openAsync, close: closeAsync }),
    [openAsync, closeAsync],
  );

  useImperativeHandle(ref, () => handle, [handle]);

  useEffect(() => {
    if (!controller) return;
    return controller._register(itemKey, handle);
  }, [controller, itemKey, handle]);

  useEffect(() => {
    return () => {
      cancelTouchTimer();
      if (activeWebCloser === closeFromOutside) {
        activeWebCloser = null;
      }
      controller?._setStage(itemKey, "resting");
    };
  }, [cancelTouchTimer, closeFromOutside, controller, itemKey]);

  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (disabled) return;
      event.preventDefault();
      // Suppress Android Chrome's delayed contextmenu event right after touch long-press already opened.
      if (stage === "open" || Date.now() - lastTouchOpenAtRef.current < 600) return;
      openInternal();
    },
    [disabled, openInternal, stage],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (disabled) return;
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        openInternal();
      }
    },
    [disabled, openInternal],
  );

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (disabled || event.pointerType !== "touch") return;
      cancelTouchTimer();
      touchStartRef.current = { x: event.clientX, y: event.clientY };
      setStage("waiting");
      controller?._setStage(itemKey, "waiting");
      touchTimerRef.current = setTimeout(() => {
        touchTimerRef.current = null;
        if (openInternal()) {
          lastTouchOpenAtRef.current = Date.now();
        } else {
          setStage("resting");
          controller?._setStage(itemKey, "resting");
        }
      }, TOUCH_LONG_PRESS_MS);
    },
    [cancelTouchTimer, controller, disabled, itemKey, openInternal],
  );

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (touchTimerRef.current === null || touchStartRef.current === null) return;
      const dx = event.clientX - touchStartRef.current.x;
      const dy = event.clientY - touchStartRef.current.y;
      if (Math.hypot(dx, dy) > TOUCH_MOVE_SLOP_PX) {
        cancelTouchTimer();
        setStage("resting");
        controller?._setStage(itemKey, "resting");
      }
    },
    [cancelTouchTimer, controller, itemKey],
  );

  const handlePointerEnd = useCallback(() => {
    if (touchTimerRef.current !== null) {
      cancelTouchTimer();
      setStage("resting");
      controller?._setStage(itemKey, "resting");
    }
  }, [cancelTouchTimer, controller, itemKey]);

  const rowState = useMemo<RowHoldState>(
    () => ({
      isHolding: stage === "waiting",
      isOpen: stage === "open",
      ownsPressFeedback: false,
      open: openAsync,
    }),
    [stage, openAsync],
  );

  const isOpen = stage === "open" && activeMenu !== null;
  const panelRadius = mergedTheme?.radii?.panel ?? 14;
  const barRadius = mergedTheme?.radii?.bar ?? 24;
  const fontFamily =
    mergedTheme?.typography?.fontFamily ??
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const titleSize = mergedTheme?.typography?.titleSize ?? 15;
  const subtitleSize = mergedTheme?.typography?.subtitleSize ?? 12;
  const emojiSize = mergedTheme?.typography?.emojiSize ?? 22;

  // React Aria's start/end placements automatically flip with document/locale direction.
  const popoverPlacement = alignment === "trailing" ? "bottom end" : "bottom start";

  const showReactions =
    activeMenu?.reactions !== null &&
    activeMenu?.reactions !== undefined &&
    (activeMenu.reactions.emojis.length > 0 ||
      (activeMenu.reactions.moreButton !== "none" &&
        activeMenu.reactions.onMorePress !== undefined));

  const wrapperFlatStyle = StyleSheet.flatten(style as never) as CSSProperties | undefined;

  return (
    <RowHoldContext.Provider value={rowState}>
      <div
        aria-expanded={isOpen}
        aria-haspopup="menu"
        data-hold-menu-item={itemKey}
        data-hold-menu-open={isOpen ? "true" : undefined}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
        onPointerCancel={handlePointerEnd}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        ref={triggerRef}
        style={{
          display: "flex",
          flexDirection: "column",
          ...wrapperFlatStyle,
          WebkitTouchCallout: "none",
          userSelect: stage === "waiting" ? "none" : wrapperFlatStyle?.userSelect,
        }}
        tabIndex={disabled ? undefined : 0}
      >
        <RNView {...rest}>{children}</RNView>
      </div>

      <Popover
        containerPadding={12}
        isOpen={isOpen}
        offset={8}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            closeInternal("dismissed");
          }
        }}
        placement={popoverPlacement}
        shouldFlip
        style={{
          zIndex: 9999,
          outline: "none",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          fontFamily,
        }}
        triggerRef={triggerRef}
      >
        {showReactions && activeMenu?.reactions && (
          <Toolbar
            aria-label="Reactions"
            data-hold-menu-reactions=""
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "6px 8px",
              borderRadius: barRadius,
              backgroundColor: colors.surface,
              border: `1px solid ${colors.surfaceBorder}`,
              boxShadow: "0 10px 30px rgba(0, 0, 0, 0.18)",
              backdropFilter: "blur(20px)",
              WebkitBackdropFilter: "blur(20px)",
              alignSelf: alignment === "trailing" ? "flex-end" : "flex-start",
            }}
          >
            {activeMenu.reactions.emojis.map((emoji) => {
              const selected = activeMenu.reactions?.selected?.includes(emoji) ?? false;
              const isHovered = hoveredId === `emoji:${emoji}`;
              return (
                <button
                  aria-label={labels.reactWith(emoji)}
                  aria-pressed={selected}
                  data-hold-menu-reaction={emoji}
                  key={emoji}
                  onClick={() => {
                    const cb = activeMenu.callbacks.onSelectEmoji;
                    closeInternal("picked");
                    cb?.(emoji);
                  }}
                  onMouseEnter={() => setHoveredId(`emoji:${emoji}`)}
                  onMouseLeave={() => setHoveredId(null)}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 19,
                    border: "none",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: emojiSize,
                    lineHeight: 1,
                    backgroundColor: selected
                      ? colors.reactionSelected
                      : isHovered
                        ? colors.highlight
                        : "transparent",
                    transform: isHovered ? "scale(1.16)" : "scale(1)",
                    transition: "transform 140ms ease, background-color 140ms ease",
                  }}
                  type="button"
                >
                  {emoji}
                </button>
              );
            })}
            {activeMenu.reactions.moreButton !== "none" &&
              activeMenu.reactions.onMorePress !== undefined && (
                <button
                  aria-label={labels.moreEmoji}
                  data-hold-menu-more=""
                  onClick={() => {
                    const cb = activeMenu.callbacks.onMorePress;
                    closeInternal("picked");
                    cb?.();
                  }}
                  onMouseEnter={() => setHoveredId("more")}
                  onMouseLeave={() => setHoveredId(null)}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    border: "none",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 18,
                    fontWeight: 600,
                    color: colors.secondaryText,
                    backgroundColor: hoveredId === "more" ? colors.highlight : "transparent",
                  }}
                  type="button"
                >
                  +
                </button>
              )}
          </Toolbar>
        )}

        {activeMenu && activeMenu.sections.length > 0 && (
          <Menu
            aria-label="Actions"
            data-hold-menu-actions=""
            onAction={(key) => {
              const id = String(key);
              const fn = activeMenu.callbacks.actions.get(id);
              closeInternal("picked");
              fn?.();
            }}
            style={{
              minWidth: 220,
              maxWidth: 300,
              padding: "4px 0",
              borderRadius: panelRadius,
              backgroundColor: colors.surface,
              border: `1px solid ${colors.surfaceBorder}`,
              boxShadow: "0 14px 36px rgba(0, 0, 0, 0.22)",
              backdropFilter: "blur(20px)",
              WebkitBackdropFilter: "blur(20px)",
              outline: "none",
              overflow: "hidden",
            }}
          >
            {activeMenu.sections.map((section, sectionIdx) => (
              <MenuSection key={section.id}>
                {sectionIdx > 0 && (
                  <Separator
                    style={{
                      height: 1,
                      backgroundColor: colors.separator,
                      margin: "4px 0",
                    }}
                  />
                )}
                {section.title && (
                  <Header
                    style={{
                      padding: "6px 14px 4px",
                      fontSize: 11,
                      fontWeight: 600,
                      letterSpacing: "0.02em",
                      color: colors.secondaryText,
                    }}
                  >
                    {section.title}
                  </Header>
                )}
                {section.items.map((item) => {
                  const destructive = item.role === "destructive";
                  return (
                    <MenuItem
                      data-hold-menu-action={item.id}
                      id={item.id}
                      isDisabled={item.disabled === true}
                      key={item.id}
                      style={({ isFocused, isHovered }) => ({
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        padding: "9px 14px",
                        cursor: item.disabled ? "default" : "pointer",
                        opacity: item.disabled ? 0.42 : 1,
                        outline: "none",
                        backgroundColor:
                          !item.disabled && (isFocused || isHovered)
                            ? colors.highlight
                            : "transparent",
                        color: destructive ? colors.destructive : colors.text,
                      })}
                      textValue={item.title}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                        {item.checked && (
                          <span aria-hidden="true" style={{ fontSize: 13, fontWeight: 700 }}>
                            ✓
                          </span>
                        )}
                        <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                          <span style={{ fontSize: titleSize, fontWeight: 500, lineHeight: 1.25 }}>
                            {item.title}
                          </span>
                          {item.subtitle && (
                            <span
                              style={{
                                fontSize: subtitleSize,
                                color: colors.secondaryText,
                                lineHeight: 1.25,
                              }}
                            >
                              {item.subtitle}
                            </span>
                          )}
                        </span>
                      </span>
                      {item.icon?.web !== undefined && (
                        <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0 }}>
                          {item.icon.web}
                        </span>
                      )}
                    </MenuItem>
                  );
                })}
              </MenuSection>
            ))}
          </Menu>
        )}
      </Popover>
    </RowHoldContext.Provider>
  );
}

function HoldMenuWebBase(props: HoldMenuProps): ReactNode {
  if ("getMenu" in props && props.getMenu !== undefined) {
    const { getMenu, ...rest } = props;
    return <HoldMenuWebCore {...rest} lazyGetMenu={getMenu} />;
  }
  const { actions, reactions, ...rest } = props;
  return <HoldMenuWebCore {...rest} actions={actions} reactions={reactions} />;
}

function HoldMenuWebRoot({ children, ...rest }: HoldMenuRootProps): ReactNode {
  const childrenRef = useRef(children);
  childrenRef.current = children;

  const trigger = extractTrigger(children);
  const compileLazy = useCallback(() => compileParts(childrenRef.current), []);

  return (
    <HoldMenuWebCore {...rest} lazyGetMenu={compileLazy}>
      {trigger}
    </HoldMenuWebCore>
  );
}
HoldMenuWebRoot.displayName = "HoldMenu.Root";

export type HoldMenuComponent = typeof HoldMenuWebBase & {
  Root: typeof HoldMenuWebRoot;
  Trigger: typeof HoldMenuTrigger;
  Reactions: typeof HoldMenuReactions;
  Actions: typeof HoldMenuActions;
  Section: typeof HoldMenuSection;
  Item: typeof HoldMenuItem;
};

export const HoldMenu: HoldMenuComponent = Object.assign(HoldMenuWebBase, {
  Root: HoldMenuWebRoot,
  Trigger: HoldMenuTrigger,
  Reactions: HoldMenuReactions,
  Actions: HoldMenuActions,
  Section: HoldMenuSection,
  Item: HoldMenuItem,
});

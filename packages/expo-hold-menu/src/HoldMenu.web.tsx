import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode, RefObject } from "react";
import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Overlay, useContextMenu } from "react-aria";
import {
  Menu,
  MenuItem,
  MenuSection,
  Popover,
  Text,
  Toolbar,
} from "react-aria-components";
import { StyleSheet, View as RNView } from "react-native";
import type { ViewStyle } from "react-native";
import type {
  HoldMenuActionsProps,
  HoldMenuContentProps,
  HoldMenuContextValue,
  HoldMenuGroupProps,
  HoldMenuItemIconProps,
  HoldMenuItemProps,
  HoldMenuItemTitleProps,
  HoldMenuMoreReactionsProps,
  HoldMenuOpenOptions,
  HoldMenuReactionProps,
  HoldMenuReactionsProps,
  HoldMenuRootProps,
  HoldMenuTriggerProps,
} from "./types.js";

const REST_BEFORE_SHRINK_MS = 150;
const TOUCH_SLOP_PX = 10;
const MIN_POPOVER_ROOM_PX = 240;
const WEB_STYLE_TAG_ID = "expo-hold-menu-styles";

type OpenSource = "pointer" | "keyboard" | "programmatic";

type AnchorSpec =
  | { kind: "element"; ref: RefObject<Element | null> }
  | { kind: "point"; x: number; y: number };

interface WebOpenState {
  isOpen: boolean;
  seq: number;
  anchor: AnchorSpec | null;
  source: OpenSource;
}

const CLOSED_STATE: WebOpenState = {
  isOpen: false,
  seq: 0,
  anchor: null,
  source: "programmatic",
};

interface WebRootStore {
  getTriggerId: () => string;
  setTriggerId: (id: string | undefined) => void;
  getState: () => WebOpenState;
  getIsOpen: () => boolean;
  subscribe: (listener: () => void) => () => void;
  setTriggerElement: (el: Element | null) => void;
  getTriggerElement: () => Element | null;
  setAlign: (align: "start" | "end") => void;
  getAlign: () => "start" | "end";
  setDisabled: (disabled: boolean) => void;
  setOpenChangeHandler: (handler: (open: boolean) => void) => void;
  open: (options?: HoldMenuOpenOptions) => Promise<boolean>;
  openAt: (anchor: AnchorSpec, source: OpenSource) => boolean;
  confirmOpen: () => void;
  cancelEmptyOpen: () => void;
  close: (afterClose?: () => void) => Promise<boolean>;
  closeSync: (afterClose?: () => void) => boolean;
  handleRecycle: () => void;
  handleUnmountOrHide: () => void;
}

let activeWebStore: WebRootStore | null = null;

function ensureDefaultStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(WEB_STYLE_TAG_ID)) return;
  const styleEl = document.createElement("style");
  styleEl.id = WEB_STYLE_TAG_ID;
  styleEl.textContent = `
@keyframes expoHoldMenuPop {
  from { opacity: 0; transform: scale(0.96); }
  to { opacity: 1; transform: scale(1); }
}
:where([data-hold-menu-trigger]) {
  -webkit-touch-callout: none;
  transition: transform 160ms cubic-bezier(0.2, 0.9, 0.3, 1);
}
:where([data-hold-menu-trigger][data-hold-menu-pressing]) {
  -webkit-user-select: none;
  user-select: none;
}
:where([data-hold-menu-trigger][data-hold-menu-open]) {
  position: relative;
}
:where([data-hold-menu-trigger][data-hold-menu-open])::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 0 0 2px #0F172A;
  pointer-events: none;
  z-index: 1;
}
:where([data-hold-menu-content]) {
  z-index: 9999;
  outline: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  animation: expoHoldMenuPop 140ms cubic-bezier(0.2, 0.9, 0.3, 1);
}
:where([data-hold-menu-content][data-align="end"]) {
  align-items: flex-end;
}
:where([data-hold-menu-reactions]) {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 9999px;
  background-color: rgba(255, 255, 255, 0.96);
  border: 1px solid rgba(0, 0, 0, 0.10);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
}
:where([data-hold-menu-reaction]) {
  width: 38px;
  height: 38px;
  border-radius: 9999px;
  border: none;
  padding: 0;
  margin: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  line-height: 1;
  background-color: transparent;
  transition: transform 140ms ease, background-color 140ms ease;
}
:where([data-hold-menu-reaction]:hover),
:where([data-hold-menu-reaction]:focus-visible) {
  background-color: rgba(0, 0, 0, 0.06);
  transform: scale(1.16);
  outline: none;
}
:where([data-hold-menu-reaction][data-selected]) {
  background-color: rgba(0, 122, 255, 0.16);
}
:where([data-hold-menu-more]) {
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  border: none;
  padding: 0;
  margin: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  font-weight: 600;
  color: #5A5A60;
  background-color: transparent;
  transition: background-color 140ms ease;
}
:where([data-hold-menu-more]:hover),
:where([data-hold-menu-more]:focus-visible) {
  background-color: rgba(0, 0, 0, 0.06);
  outline: none;
}
:where([data-hold-menu-actions]) {
  min-width: 220px;
  max-width: 300px;
  padding: 4px 0;
  border-radius: 14px;
  background-color: rgba(255, 255, 255, 0.96);
  border: 1px solid rgba(0, 0, 0, 0.10);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.22);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  outline: none;
  overflow-x: hidden;
  overflow-y: auto;
  max-height: min(60vh, 420px);
}
:where([data-hold-menu-group] + [data-hold-menu-group]) {
  border-top: 1px solid rgba(0, 0, 0, 0.09);
  margin-top: 4px;
  padding-top: 4px;
}
:where([data-hold-menu-item]) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.25;
  color: #111113;
  background-color: transparent;
  cursor: pointer;
  outline: none;
  user-select: none;
}
:where([data-hold-menu-item][data-hovered]),
:where([data-hold-menu-item][data-focused]) {
  background-color: rgba(0, 0, 0, 0.06);
}
:where([data-hold-menu-item][data-destructive]) {
  color: #D70015;
}
:where([data-hold-menu-item][data-disabled]) {
  opacity: 0.42;
  cursor: default;
  background-color: transparent;
}
:where([data-hold-menu-item-title]) {
  min-width: 0;
}
:where([data-hold-menu-item-icon]) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
@media (prefers-color-scheme: dark) {
  :where([data-hold-menu-reactions]),
  :where([data-hold-menu-actions]) {
    background-color: rgba(32, 32, 36, 0.96);
    border-color: rgba(255, 255, 255, 0.14);
  }
  :where([data-hold-menu-reaction]:hover),
  :where([data-hold-menu-reaction]:focus-visible),
  :where([data-hold-menu-more]:hover),
  :where([data-hold-menu-more]:focus-visible),
  :where([data-hold-menu-item][data-hovered]),
  :where([data-hold-menu-item][data-focused]) {
    background-color: rgba(255, 255, 255, 0.10);
  }
  :where([data-hold-menu-reaction][data-selected]) {
    background-color: rgba(10, 132, 255, 0.28);
  }
  :where([data-hold-menu-more]) {
    color: #A1A1AA;
  }
  :where([data-hold-menu-group] + [data-hold-menu-group]) {
    border-top-color: rgba(255, 255, 255, 0.12);
  }
  :where([data-hold-menu-item]) {
    color: #F5F5F7;
  }
  :where([data-hold-menu-trigger][data-hold-menu-open])::after {
    box-shadow: inset 0 0 0 2px #E0F2FE;
  }
  :where([data-hold-menu-item][data-destructive]) {
    color: #FF6961;
  }
}
@media (prefers-reduced-motion: reduce) {
  :where([data-hold-menu-trigger]),
  :where([data-hold-menu-content]),
  :where([data-hold-menu-reaction]),
  :where([data-hold-menu-more]) {
    animation: none;
    transition: none;
  }
}
`;
  document.head.appendChild(styleEl);
}

function resolveAnchorForElement(el: Element | null, align: "start" | "end"): AnchorSpec | null {
  if (el === null || typeof window === "undefined") return null;
  const rect = el.getBoundingClientRect();
  if ((rect.width > 0 || rect.height > 0) && window.innerHeight > 0) {
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const spaceBelow = vh - rect.bottom;
    const spaceAbove = rect.top;
    if (spaceBelow < MIN_POPOVER_ROOM_PX && spaceAbove < MIN_POPOVER_ROOM_PX) {
      const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
      const alignRight = align === "end" ? !isRtl : isRtl;
      const rawX = alignRight ? rect.right : rect.left;
      const x = Math.min(Math.max(rawX, 16), Math.max(16, vw - 16));
      const visTop = Math.max(rect.top, 16);
      const visBottom = Math.min(rect.bottom, vh - 16);
      const y = visBottom > visTop ? (visTop + visBottom) / 2 : vh / 2;
      return { kind: "point", x, y };
    }
  }
  return { kind: "element", ref: { current: el } };
}

function computePressedScale(el: Element | null): number {
  if (el === null || typeof window === "undefined") return 0.96;
  const rect = el.getBoundingClientRect();
  const visW = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
  const visH = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
  const longestVisible = Math.max(visW, visH, 1);
  return 1 - Math.min(0.04, 12 / longestVisible);
}

function appendScaleTransform(
  style: HoldMenuTriggerProps["style"],
  scale: number,
): ViewStyle {
  const flat = StyleSheet.flatten(style) as ViewStyle | undefined;
  const existing = flat?.transform;
  if (Array.isArray(existing)) {
    return { transform: [...existing, { scale }] };
  }
  if (typeof existing === "string" && existing.length > 0) {
    return { transform: `${existing} scale(${scale})` as unknown as ViewStyle["transform"] };
  }
  return { transform: [{ scale }] };
}

function createWebRootStore(defaultTriggerId: string): WebRootStore {
  let state: WebOpenState = CLOSED_STATE;
  let nextSeq = 1;
  let announcedOpen = false;
  let activeTriggerId = defaultTriggerId;
  let triggerElement: Element | null = null;
  let contentAlign: "start" | "end" = "start";
  let disabled = false;
  let onOpenChange: (open: boolean) => void = () => {};
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const store: WebRootStore = {
    getTriggerId: () => activeTriggerId,
    setTriggerId: (nextId) => {
      activeTriggerId = nextId ?? defaultTriggerId;
    },
    getState: () => state,
    getIsOpen: () => state.isOpen,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setTriggerElement: (el) => {
      triggerElement = el;
    },
    getTriggerElement: () => triggerElement,
    setAlign: (nextAlign) => {
      contentAlign = nextAlign;
    },
    getAlign: () => contentAlign,
    setDisabled: (nextDisabled) => {
      disabled = nextDisabled;
    },
    setOpenChangeHandler: (handler) => {
      onOpenChange = handler;
    },
    openAt: (anchor, source) => {
      if (disabled) return false;
      if (activeWebStore !== null && activeWebStore !== store) {
        activeWebStore.closeSync();
      }
      const wasOpen = state.isOpen;
      activeWebStore = store;
      if (!wasOpen) {
        announcedOpen = false;
      }
      state = { isOpen: true, seq: nextSeq++, anchor, source };
      emit();
      return true;
    },
    open: async (options) => {
      if (disabled) return false;
      if (options?.anchorRef?.current) {
        return store.openAt({ kind: "element", ref: options.anchorRef }, "programmatic");
      }
      const fallback = resolveAnchorForElement(triggerElement, contentAlign);
      if (fallback === null) {
        if (triggerElement === null) return false;
        return store.openAt({ kind: "element", ref: { current: triggerElement } }, "programmatic");
      }
      return store.openAt(fallback, "programmatic");
    },
    confirmOpen: () => {
      if (state.isOpen && !announcedOpen) {
        announcedOpen = true;
        onOpenChange(true);
      }
    },
    cancelEmptyOpen: () => {
      if (!state.isOpen) return;
      if (activeWebStore === store) {
        activeWebStore = null;
      }
      announcedOpen = false;
      state = CLOSED_STATE;
      emit();
    },
    closeSync: (afterClose) => {
      if (!state.isOpen) return false;
      const wasAnnounced = announcedOpen;
      if (activeWebStore === store) {
        activeWebStore = null;
      }
      announcedOpen = false;
      state = CLOSED_STATE;
      emit();
      if (wasAnnounced) {
        onOpenChange(false);
      }
      if (afterClose) {
        // Run after Popover unmounts and React Aria finishes restoring focus so handlers
        // like Reply focusing a text input are not overwritten by FocusScope restore.
        setTimeout(afterClose, 0);
      }
      return true;
    },
    close: async (afterClose) => store.closeSync(afterClose),
    handleRecycle: () => {
      store.closeSync();
    },
    handleUnmountOrHide: () => {
      store.closeSync();
    },
  };

  return store;
}

const WebRootContext = createContext<WebRootStore | null>(null);

interface WebContentCounter {
  register: () => () => void;
  getCount: () => number;
}

function createWebContentCounter(): WebContentCounter {
  let count = 0;
  return {
    register: () => {
      count += 1;
      return () => {
        count -= 1;
      };
    },
    getCount: () => count,
  };
}

const WebContentCounterContext = createContext<WebContentCounter | null>(null);

export function useHoldMenu(): HoldMenuContextValue {
  const store = useContext(WebRootContext);
  const isOpen = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getIsOpen : returnFalse,
    returnFalse,
  );
  if (store === null) {
    return FALLBACK_CONTEXT_VALUE;
  }
  return { isOpen, open: store.open };
}

const noopSubscribe = () => () => {};
const returnFalse = () => false;
const FALLBACK_CONTEXT_VALUE: HoldMenuContextValue = {
  isOpen: false,
  open: async () => false,
};

export async function dismissHoldMenu(): Promise<boolean> {
  if (activeWebStore === null) return false;
  return activeWebStore.close();
}

// MARK: - Compound Parts

function HoldMenuRoot({ recyclingKey, onOpenChange, ref, children }: HoldMenuRootProps): ReactNode {
  const triggerId = useId();
  const [store] = useState(() => createWebRootStore(triggerId));
  const prevRecyclingKeyRef = useRef(recyclingKey);
  const onOpenChangeRef = useRef(onOpenChange);

  useLayoutEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  useLayoutEffect(() => {
    store.setOpenChangeHandler((open) => {
      onOpenChangeRef.current?.(open);
    });
  }, [store]);

  useLayoutEffect(() => {
    if (prevRecyclingKeyRef.current !== recyclingKey) {
      prevRecyclingKeyRef.current = recyclingKey;
      store.handleRecycle();
    }
  }, [recyclingKey, store]);

  useImperativeHandle(
    ref,
    () => ({
      open: store.open,
      close: () => store.close(),
    }),
    [store],
  );

  useEffect(() => {
    return () => {
      store.handleUnmountOrHide();
    };
  }, [store]);

  return <WebRootContext value={store}>{children}</WebRootContext>;
}
HoldMenuRoot.displayName = "HoldMenu.Root";

function TriggerRenderChildren({
  store,
  render,
}: {
  store: WebRootStore;
  render: (props: HoldMenuContextValue) => ReactNode;
}): ReactNode {
  const isOpen = useSyncExternalStore(store.subscribe, store.getIsOpen, returnFalse);
  return render({ isOpen, open: store.open });
}

function HoldMenuTrigger({
  disabled = false,
  className,
  tabIndex,
  style,
  children,
  ...rest
}: HoldMenuTriggerProps): ReactNode {
  const store = useContext(WebRootContext);
  const triggerElRef = useRef<Element | null>(null);
  const shrinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastPointerTypeRef = useRef<string | null>(null);
  const [pressedScale, setPressedScale] = useState<number | null>(null);

  const isOpen = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getIsOpen : returnFalse,
    returnFalse,
  );

  useEffect(() => {
    ensureDefaultStyles();
  }, []);

  useLayoutEffect(() => {
    store?.setDisabled(disabled);
  }, [disabled, store]);

  const clearShrinkTimer = () => {
    touchStartRef.current = null;
    if (shrinkTimerRef.current !== null) {
      clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }
    setPressedScale(null);
  };

  useEffect(() => {
    return () => {
      if (shrinkTimerRef.current !== null) {
        clearTimeout(shrinkTimerRef.current);
        shrinkTimerRef.current = null;
      }
    };
  }, []);

  const { contextMenuProps } = useContextMenu(
    disabled || store === null
      ? {}
      : {
          onContextMenu: (event) => {
            clearShrinkTimer();
            if (typeof window !== "undefined") {
              window.getSelection?.()?.removeAllRanges?.();
            }
            const rect = event.target.getBoundingClientRect();
            const clientX = rect.left + event.x;
            const clientY = rect.top + event.y;
            if (clientX === 0 && clientY === 0) {
              if (store.getIsOpen()) return;
              const anchor = resolveAnchorForElement(triggerElRef.current, store.getAlign()) ?? {
                kind: "element",
                ref: triggerElRef,
              };
              store.openAt(anchor, "keyboard");
              return;
            }
            if (lastPointerTypeRef.current === "touch") {
              const anchor = resolveAnchorForElement(triggerElRef.current, store.getAlign()) ?? {
                kind: "element",
                ref: triggerElRef,
              };
              store.openAt(anchor, "pointer");
              return;
            }
            store.openAt({ kind: "point", x: clientX, y: clientY }, "pointer");
          },
        },
  );

  const webClassStyle =
    className !== undefined
      ? ({ $$css: true, _: className } as unknown as ViewStyle)
      : undefined;
  const shrinkStyle =
    pressedScale !== null ? appendScaleTransform(style, pressedScale) : undefined;
  const composedStyle =
    webClassStyle !== undefined || shrinkStyle !== undefined
      ? [webClassStyle, style, shrinkStyle]
      : style;

  const content =
    typeof children === "function" ? (
      store ? (
        <TriggerRenderChildren render={children} store={store} />
      ) : (
        children(FALLBACK_CONTEXT_VALUE)
      )
    ) : (
      children
    );

  const userProps = rest as Record<string, unknown>;
  const userOnPointerDownCapture = userProps.onPointerDownCapture as
    | ((event: PointerEvent<Element>) => void)
    | undefined;
  const userOnPointerDown = userProps.onPointerDown as
    | ((event: PointerEvent<Element>) => void)
    | undefined;
  const userOnPointerMove = userProps.onPointerMove as
    | ((event: PointerEvent<Element>) => void)
    | undefined;
  const userOnPointerUp = userProps.onPointerUp as
    | ((event: PointerEvent<Element>) => void)
    | undefined;
  const userOnPointerCancel = userProps.onPointerCancel as
    | ((event: PointerEvent<Element>) => void)
    | undefined;
  const userOnKeyDown = userProps.onKeyDown as
    | ((event: KeyboardEvent<Element>) => void)
    | undefined;
  const userDataSet = userProps.dataSet as Record<string, string | undefined> | undefined;
  const userId = userProps.id as string | undefined;

  useLayoutEffect(() => {
    store?.setTriggerId(userId);
  }, [store, userId]);

  const viewDomProps = {
    ...rest,
    ...contextMenuProps,
    onPointerDownCapture: (event: PointerEvent<Element>) => {
      lastPointerTypeRef.current = event.pointerType;
      userOnPointerDownCapture?.(event);
    },
    onPointerDown: (event: PointerEvent<Element>) => {
      lastPointerTypeRef.current = event.pointerType;
      userOnPointerDown?.(event);
      contextMenuProps.onPointerDown?.(event as never);
      if (disabled || store === null || event.pointerType !== "touch") return;
      touchStartRef.current = { x: event.clientX, y: event.clientY };
      if (shrinkTimerRef.current !== null) {
        clearTimeout(shrinkTimerRef.current);
      }
      shrinkTimerRef.current = setTimeout(() => {
        shrinkTimerRef.current = null;
        setPressedScale(computePressedScale(triggerElRef.current));
      }, REST_BEFORE_SHRINK_MS);
    },
    onPointerMove: (event: PointerEvent<Element>) => {
      userOnPointerMove?.(event);
      contextMenuProps.onPointerMove?.(event as never);
      const start = touchStartRef.current;
      if (start === null || event.pointerType !== "touch") return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > TOUCH_SLOP_PX) {
        clearShrinkTimer();
      }
    },
    onPointerUp: (event: PointerEvent<Element>) => {
      userOnPointerUp?.(event);
      contextMenuProps.onPointerUp?.(event as never);
      clearShrinkTimer();
    },
    onPointerCancel: (event: PointerEvent<Element>) => {
      userOnPointerCancel?.(event);
      contextMenuProps.onPointerCancel?.(event as never);
      clearShrinkTimer();
    },
    onKeyDown: (event: KeyboardEvent<Element>) => {
      lastPointerTypeRef.current = null;
      userOnKeyDown?.(event);
      contextMenuProps.onKeyDown?.(event as never);
      if (disabled || store === null) return;
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        const anchor = resolveAnchorForElement(triggerElRef.current, store.getAlign()) ?? {
          kind: "element",
          ref: triggerElRef,
        };
        store.openAt(anchor, "keyboard");
      }
    },
    dataSet: {
      ...userDataSet,
      holdMenuTrigger: "",
      ...(isOpen ? { holdMenuOpen: "" } : {}),
      ...(pressedScale !== null ? { holdMenuPressing: "" } : {}),
    },
    id: userId ?? store?.getTriggerId(),
    ...(disabled ? {} : tabIndex !== undefined ? { tabIndex } : {}),
    style: composedStyle,
    ref: (node: unknown) => {
      const el = node instanceof Element ? node : null;
      triggerElRef.current = el;
      store?.setTriggerElement(el);
    },
  };

  return <RNView {...(viewDomProps as Record<string, unknown>)}>{content}</RNView>;
}
HoldMenuTrigger.displayName = "HoldMenu.Trigger";

function WebContentCommitter({
  counter,
  openState,
  popoverElRef,
  store,
}: {
  counter: WebContentCounter;
  openState: WebOpenState;
  popoverElRef: RefObject<HTMLDivElement | null>;
  store: WebRootStore;
}): null {
  useEffect(() => {
    if (counter.getCount() === 0) {
      store.cancelEmptyOpen();
      return;
    }
    store.confirmOpen();

    const el = popoverElRef.current;
    // If opened by keyboard and there are no Actions (so React Aria <Menu autoFocus="first"> isn't
    // mounted), focus the first reaction button instead of leaving focus on the outer popover box.
    if (
      el !== null &&
      openState.source === "keyboard" &&
      el.querySelector("[data-hold-menu-actions]") === null
    ) {
      const firstReaction = el.querySelector<HTMLElement>(
        "[data-hold-menu-reaction], [data-hold-menu-more]",
      );
      firstReaction?.focus();
    }
  }, [counter, openState.seq, openState.source, popoverElRef, store]);

  return null;
}

function HoldMenuContentOpen({
  store,
  openState,
  align,
  className,
  style,
  testID,
  children,
}: {
  store: WebRootStore;
  openState: WebOpenState;
  align: "start" | "end";
  className: string | undefined;
  style: CSSProperties | undefined;
  testID: string | undefined;
  children: ReactNode;
}): ReactNode {
  const [counter] = useState(createWebContentCounter);
  const popoverElRef = useRef<HTMLDivElement | null>(null);
  const pointAnchorRef = useRef<HTMLDivElement | null>(null);

  const placement = align === "end" ? "bottom end" : "bottom start";
  const anchor = openState.anchor;
  const triggerRef: RefObject<Element | null> =
    anchor?.kind === "element" ? anchor.ref : pointAnchorRef;

  return (
    <WebContentCounterContext value={counter}>
      {anchor?.kind === "point" && (
        <Overlay>
          <div
            aria-hidden="true"
            data-hold-menu-anchor=""
            ref={pointAnchorRef}
            style={{
              position: "fixed",
              left: anchor.x,
              top: anchor.y,
              width: 1,
              height: 1,
              pointerEvents: "none",
              opacity: 0,
            }}
          />
        </Overlay>
      )}
      <Popover
        {...(className !== undefined ? { className } : {})}
        {...(style !== undefined ? { style } : {})}
        aria-labelledby={store.getTriggerId()}
        containerPadding={12}
        data-align={align}
        data-hold-menu-content=""
        data-testid={testID}
        isOpen
        offset={8}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            store.closeSync();
          }
        }}
        placement={placement}
        ref={popoverElRef}
        shouldFlip
        triggerRef={triggerRef}
      >
        <Suspense fallback={null}>
          {children}
          <WebContentCommitter
            counter={counter}
            openState={openState}
            popoverElRef={popoverElRef}
            store={store}
          />
        </Suspense>
      </Popover>
    </WebContentCounterContext>
  );
}

function HoldMenuContent({
  align = "start",
  className,
  style,
  testID,
  children,
}: HoldMenuContentProps): ReactNode {
  const store = useContext(WebRootContext);
  const openState = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getState : returnClosedState,
    returnClosedState,
  );

  useLayoutEffect(() => {
    store?.setAlign(align);
  }, [align, store]);

  if (store === null || !openState.isOpen) {
    return null;
  }

  return (
    <HoldMenuContentOpen
      align={align}
      className={className}
      openState={openState}
      store={store}
      style={style}
      testID={testID}
    >
      {children}
    </HoldMenuContentOpen>
  );
}
HoldMenuContent.displayName = "HoldMenu.Content";

const returnClosedState = () => CLOSED_STATE;

function HoldMenuReactions({
  accessibilityLabel,
  className,
  style,
  children,
}: HoldMenuReactionsProps): ReactNode {
  const store = useContext(WebRootContext);
  const labelledBy = accessibilityLabel === undefined ? store?.getTriggerId() : undefined;
  return (
    <Toolbar
      {...(accessibilityLabel !== undefined ? { "aria-label": accessibilityLabel } : {})}
      {...(labelledBy !== undefined ? { "aria-labelledby": labelledBy } : {})}
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-hold-menu-reactions=""
    >
      {children}
    </Toolbar>
  );
}
HoldMenuReactions.displayName = "HoldMenu.Reactions";

function HoldMenuReaction({
  emoji,
  onSelect,
  selected = false,
  accessibilityLabel,
  testID,
  className,
  style,
}: HoldMenuReactionProps): ReactNode {
  const store = useContext(WebRootContext);
  const counter = useContext(WebContentCounterContext);
  useLayoutEffect(() => counter?.register(), [counter]);
  return (
    <button
      aria-label={accessibilityLabel ?? emoji}
      aria-pressed={selected}
      className={className}
      data-hold-menu-reaction={emoji}
      data-selected={selected ? "" : undefined}
      data-testid={testID}
      onClick={() => {
        if (store !== null) {
          store.closeSync(onSelect);
        } else {
          onSelect();
        }
      }}
      style={style}
      type="button"
    >
      {emoji}
    </button>
  );
}
HoldMenuReaction.displayName = "HoldMenu.Reaction";

function HoldMenuMoreReactions({
  onPress,
  accessibilityLabel,
  testID,
  className,
  style,
}: HoldMenuMoreReactionsProps): ReactNode {
  const store = useContext(WebRootContext);
  const counter = useContext(WebContentCounterContext);
  const enabled = typeof onPress === "function";
  useLayoutEffect(() => (enabled ? counter?.register() : undefined), [counter, enabled]);
  // On Web, MoreReactions renders only when an app-owned `onPress` handler is provided.
  if (!enabled) {
    return null;
  }
  return (
    <button
      aria-label={accessibilityLabel}
      className={className}
      data-hold-menu-more=""
      data-testid={testID}
      onClick={() => {
        if (store !== null) {
          store.closeSync(onPress);
        } else {
          onPress();
        }
      }}
      style={style}
      type="button"
    >
      +
    </button>
  );
}
HoldMenuMoreReactions.displayName = "HoldMenu.MoreReactions";

function HoldMenuActions({
  accessibilityLabel,
  className,
  style,
  children,
}: HoldMenuActionsProps): ReactNode {
  const store = useContext(WebRootContext);
  const openState = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getState : returnClosedState,
    returnClosedState,
  );
  const labelledBy = accessibilityLabel === undefined ? store?.getTriggerId() : undefined;
  return (
    <Menu
      {...(accessibilityLabel !== undefined ? { "aria-label": accessibilityLabel } : {})}
      {...(labelledBy !== undefined ? { "aria-labelledby": labelledBy } : {})}
      {...(openState.source === "keyboard" ? { autoFocus: "first" as const } : {})}
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-hold-menu-actions=""
    >
      {children}
    </Menu>
  );
}
HoldMenuActions.displayName = "HoldMenu.Actions";

function HoldMenuGroup({ className, style, children }: HoldMenuGroupProps): ReactNode {
  return (
    <MenuSection
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-hold-menu-group=""
    >
      {children}
    </MenuSection>
  );
}
HoldMenuGroup.displayName = "HoldMenu.Group";

function HoldMenuItem({
  onSelect,
  destructive = false,
  disabled = false,
  testID,
  className,
  style,
  children,
}: HoldMenuItemProps): ReactNode {
  const store = useContext(WebRootContext);
  const counter = useContext(WebContentCounterContext);
  useLayoutEffect(() => counter?.register(), [counter]);
  return (
    <MenuItem
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-destructive={destructive ? "" : undefined}
      data-hold-menu-item=""
      data-testid={testID}
      isDisabled={disabled}
      onAction={() => {
        if (store !== null) {
          store.closeSync(onSelect);
        } else {
          onSelect();
        }
      }}
    >
      {children}
    </MenuItem>
  );
}
HoldMenuItem.displayName = "HoldMenu.Item";

function HoldMenuItemTitle({ className, style, children }: HoldMenuItemTitleProps): ReactNode {
  return (
    <Text
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-hold-menu-item-title=""
      slot="label"
    >
      {children}
    </Text>
  );
}
HoldMenuItemTitle.displayName = "HoldMenu.ItemTitle";

function HoldMenuItemIcon({ className, style, children }: HoldMenuItemIconProps): ReactNode {
  if (children === undefined || children === null) {
    return null;
  }
  return (
    <span aria-hidden="true" className={className} data-hold-menu-item-icon="" style={style}>
      {children}
    </span>
  );
}
HoldMenuItemIcon.displayName = "HoldMenu.ItemIcon";

export const HoldMenu = {
  Root: HoldMenuRoot,
  Trigger: HoldMenuTrigger,
  Content: HoldMenuContent,
  Reactions: HoldMenuReactions,
  Reaction: HoldMenuReaction,
  MoreReactions: HoldMenuMoreReactions,
  Actions: HoldMenuActions,
  Group: HoldMenuGroup,
  Item: HoldMenuItem,
  ItemTitle: HoldMenuItemTitle,
  ItemIcon: HoldMenuItemIcon,
} as const;

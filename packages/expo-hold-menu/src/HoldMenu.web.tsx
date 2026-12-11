import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode, RefObject } from "react";
import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
// The same entry points React Aria Components imports, so a bundler that resolves the package root and its
// subpaths to different builds (Metro does) still gives both one React Aria: one locale context, one modality.
import { I18nProvider, isRTL, useLocale } from "react-aria/I18nProvider";
import { Overlay } from "react-aria/Overlay";
import { useContextMenu } from "react-aria/useContextMenu";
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
  HoldMenuEmojiPickerProps,
  HoldMenuOpenOptions,
  HoldMenuReactionProps,
  HoldMenuReactionsProps,
  HoldMenuRootProps,
  HoldMenuTriggerProps,
} from "./types.js";
import { row } from "./HoldMenuLayout.js";
import { requireRoot, ScopeContext, useScope } from "./scope.js";

const REST_BEFORE_SHRINK_MS = 150;
const TOUCH_SLOP_PX = 10;
// The room a side of the trigger needs for the menu to go there whole; short of it on both sides, the menu
// overlaps the trigger instead.
const MIN_POPOVER_ROOM_PX = 240;
// How much of a trigger with no room around it stays in view above the menu: native's `leastShown`.
const LEAST_SHOWN_PX = 44;
const ANCHOR_MARGIN_PX = 16;
// The popover's distance from the viewport's edges (React Aria's `containerPadding`).
const CONTAINER_PADDING_PX = 12;
// The Web's least touch target: WCAG 2.2's 24 × 24 CSS px (2.5.8, Target Size (Minimum)).
const LEAST_TARGET_PX = 24;
const WEB_STYLE_TAG_ID = "expo-hold-menu-styles";

type OpenSource = "pointer" | "keyboard" | "programmatic";

type AnchorSpec =
  | { kind: "element"; ref: RefObject<Element | null> }
  | { kind: "point"; x: number; y: number };

type Scheme = "light" | "dark";
type Direction = "ltr" | "rtl";

interface WebOpenState {
  isOpen: boolean;
  seq: number;
  anchor: AnchorSpec | null;
  source: OpenSource;
  scheme: Scheme;
  reading: Reading;
}

const CLOSED_STATE: WebOpenState = {
  isOpen: false,
  seq: 0,
  anchor: null,
  source: "programmatic",
  scheme: "light",
  reading: { direction: "ltr", lang: null },
};
const returnClosedState = () => CLOSED_STATE;

const DARK_MARK = ".dark, [data-theme='dark']";
const SCHEME_MARK = ".dark, .light, [data-theme='dark'], [data-theme='light']";

// Light or dark for a menu opened from `el`, read once per open: a single `color-scheme` the page
// declares there, then the common `.dark` / `data-theme` marker, then the OS (a page that declares
// neither, like a stock Expo Web app, follows it). Resolved here rather than with CSS `light-dark()`,
// which Safari before 17.5 drops, leaving the surfaces transparent.
function resolveScheme(el: Element | null): Scheme {
  if (typeof window === "undefined") return "light";
  const at = el ?? document.documentElement;
  const declared = (getComputedStyle(at).colorScheme || "").split(" ");
  if (declared.includes("dark") !== declared.includes("light")) {
    return declared.includes("dark") ? "dark" : "light";
  }
  const marked = at.closest(SCHEME_MARK);
  if (marked !== null) return marked.matches(DARK_MARK) ? "dark" : "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

interface Reading {
  direction: Direction;
  lang: string | null;
}

// How the app renders the trigger, read once per open: its computed `direction`, which follows `dir` wherever the
// page sets it (React Native Web writes it from `I18nManager`), not the browser's language, which React Aria would
// use; and the language the page declares for it (`lang`).
function resolveReading(el: Element | null): Reading {
  if (typeof window === "undefined") return { direction: "ltr", lang: null };
  const at = el ?? document.documentElement;
  const lang = at.closest("[lang]")?.getAttribute("lang") || null;
  return { direction: getComputedStyle(at).direction === "rtl" ? "rtl" : "ltr", lang };
}

// React Aria takes the menu's direction from its locale, so the menu gets a locale that reads the trigger's way:
// React Aria's own (the app's `I18nProvider`, else the browser's) when it does, else the page's language for the
// trigger (an Arabic page in an English browser), else the app's language in a script that reads that way (which
// WebKit, going by CLDR, doesn't treat as such), else a language that does.
function localeReading(locale: string, reading: Reading): string {
  const rtl = reading.direction === "rtl";
  const candidates = [locale, reading.lang, `${new Intl.Locale(locale).language}-${rtl ? "Arab" : "Latn"}`];
  return candidates.find((c) => c !== null && readsRtl(c) === rtl) ?? (rtl ? "ar" : "en");
}

// Whether a language tag reads right to left; a page's `lang` can be anything, so a malformed one reads neither way.
function readsRtl(tag: string): boolean | null {
  try {
    return isRTL(tag);
  } catch {
    return null;
  }
}

// The room React Aria fits the popover into: the visual viewport, as its `calculatePosition` measures it.
function viewportSize(): { width: number; height: number } {
  const root = document.documentElement;
  return {
    width: window.visualViewport?.width ?? root.clientWidth,
    height: window.visualViewport?.height ?? root.clientHeight,
  };
}

interface WebRootStore {
  getState: () => WebOpenState;
  getIsOpen: () => boolean;
  subscribe: (listener: () => void) => () => void;
  setTriggerElement: (el: Element | null) => void;
  getTriggerElement: () => Element | null;
  setAlign: (align: "start" | "end") => void;
  getAlign: () => "start" | "end";
  setOpenChangeHandler: (handler: (open: boolean) => void) => void;
  open: (options?: HoldMenuOpenOptions) => Promise<boolean>;
  openAt: (anchor: AnchorSpec, source: OpenSource) => boolean;
  confirmOpen: () => void;
  cancelEmptyOpen: () => void;
  markRow: (el: Element | null) => void;
  close: (afterClose?: () => void) => Promise<boolean>;
  closeSync: (afterClose?: () => void) => boolean;
}

let activeWebStore: WebRootStore | null = null;
// A closed menu's pick waiting for the next task; a newer open runs it first, so it lands before.
let landing: (() => void) | null = null;

// Rendered with React 19's `<style href precedence>`, which dedupes it and works with SSR.
// `@layer base` keeps these defaults below app styles, including Tailwind's components and utilities.
// Dark colours apply under `data-hold-menu-scheme="dark"`, which each open sets (see `resolveScheme`).
const DEFAULT_STYLES = `@layer base {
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
:where([data-hold-menu-content]:not(:has([data-hold-menu-item], [data-hold-menu-reaction], [data-hold-menu-more]))) {
  visibility: hidden;
}
:where([data-hold-menu-content]) {
  z-index: 9999;
  outline: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
/* React Aria shows the popover once it's placed (on touch, after it has seen whether a keyboard opens), and marks
   that moment, so the pop plays where it can be seen. */
:where([data-hold-menu-content][data-entering]) {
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
  /* Within the viewport less React Aria's container padding (12px a side), down to 200% zoom on a phone. */
  box-sizing: border-box;
  min-width: min(220px, calc(100vw - 24px));
  max-width: min(300px, calc(100vw - 24px));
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
@media (prefers-reduced-motion: reduce) {
  :where([data-hold-menu-trigger]),
  :where([data-hold-menu-content]),
  :where([data-hold-menu-reaction]),
  :where([data-hold-menu-more]) {
    animation: none;
    transition: none;
  }
}
/* After the light colours above, so they win in a menu opened from a dark page. */
:where([data-hold-menu-content][data-hold-menu-scheme="dark"]) {
  color-scheme: dark;
}
:where([data-hold-menu-trigger][data-hold-menu-open][data-hold-menu-scheme="dark"])::after {
  box-shadow: inset 0 0 0 2px #E0F2FE;
}
:where([data-hold-menu-scheme="dark"] [data-hold-menu-reactions]),
:where([data-hold-menu-scheme="dark"] [data-hold-menu-actions]) {
  background-color: rgba(32, 32, 36, 0.96);
  border-color: rgba(255, 255, 255, 0.14);
}
:where([data-hold-menu-scheme="dark"] [data-hold-menu-reaction]:hover),
:where([data-hold-menu-scheme="dark"] [data-hold-menu-reaction]:focus-visible),
:where([data-hold-menu-scheme="dark"] [data-hold-menu-more]:hover),
:where([data-hold-menu-scheme="dark"] [data-hold-menu-more]:focus-visible),
:where([data-hold-menu-scheme="dark"] [data-hold-menu-item][data-hovered]),
:where([data-hold-menu-scheme="dark"] [data-hold-menu-item][data-focused]) {
  background-color: rgba(255, 255, 255, 0.10);
}
:where([data-hold-menu-scheme="dark"] [data-hold-menu-reaction][data-selected]) {
  background-color: rgba(10, 132, 255, 0.28);
}
:where([data-hold-menu-scheme="dark"] [data-hold-menu-more]) {
  color: #A1A1AA;
}
:where([data-hold-menu-scheme="dark"] [data-hold-menu-group] + [data-hold-menu-group]) {
  border-top-color: rgba(255, 255, 255, 0.12);
}
:where([data-hold-menu-scheme="dark"] [data-hold-menu-item]) {
  color: #F5F5F7;
}
:where([data-hold-menu-scheme="dark"] [data-hold-menu-item][data-destructive]) {
  color: #FF6961;
}
/* Last, so it wins over the display rules above: a part with nothing to show takes no space. */
:where([data-hold-menu-reactions]:not(:has([data-hold-menu-reaction], [data-hold-menu-more]))),
:where([data-hold-menu-actions]:not(:has([data-hold-menu-item]))) {
  display: none;
}
}
`;

function DefaultStyles(): ReactNode {
  return (
    <style href={WEB_STYLE_TAG_ID} precedence="low">
      {DEFAULT_STYLES}
    </style>
  );
}

function resolveAnchorForElement(el: Element | null, align: "start" | "end"): AnchorSpec | null {
  if (el === null || typeof window === "undefined") return null;
  const rect = el.getBoundingClientRect();
  const { width: vw, height: vh } = viewportSize();
  if ((rect.width > 0 || rect.height > 0) && vh > 0) {
    const spaceBelow = vh - rect.bottom;
    const spaceAbove = rect.top;
    if (spaceBelow < MIN_POPOVER_ROOM_PX && spaceAbove < MIN_POPOVER_ROOM_PX) {
      // No room on either side: as native's cut, the trigger's start stays in view and the menu covers the rest
      // of it, taking the screen below, where its actions scroll rather than squash.
      const alignRight = (align === "end") !== (resolveReading(el).direction === "rtl");
      const rawX = alignRight ? rect.right : rect.left;
      const x = Math.min(Math.max(rawX, ANCHOR_MARGIN_PX), Math.max(ANCHOR_MARGIN_PX, vw - ANCHOR_MARGIN_PX));
      const y = Math.min(Math.max(rect.top, ANCHOR_MARGIN_PX) + LEAST_SHOWN_PX, vh - ANCHOR_MARGIN_PX);
      return { kind: "point", x, y };
    }
  }
  return { kind: "element", ref: { current: el } };
}

/**
 * A hold puts the on-screen keyboard down and it stays down after the pick, as native does before the lift. On
 * Web the keyboard follows focus, and a touch hold leaves it in the text field, where React Aria would hand it
 * back on close. So focus moves to the message first (or, if it can't take focus, just leaves where it was), and
 * that is where it returns, as a screen reader expects. Keyboard and mouse opens keep their full focus restore.
 */
function takeFocusForTouchOpen(trigger: Element | null): void {
  if (!(trigger instanceof HTMLElement)) return;
  trigger.focus({ preventScroll: true });
  const active = document.activeElement;
  if (active !== trigger && active instanceof HTMLElement && active !== document.body) active.blur();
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

function createWebRootStore(): WebRootStore {
  let state: WebOpenState = CLOSED_STATE;
  let nextSeq = 1;
  let announcedOpen = false;
  let triggerElement: Element | null = null;
  let contentAlign: "start" | "end" = "start";
  let onOpenChange: (open: boolean) => void = () => {};
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const store: WebRootStore = {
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
    setOpenChangeHandler: (handler) => {
      onOpenChange = handler;
    },
    openAt: (anchor, source) => {
      landing?.();
      const previous = activeWebStore;
      if (!state.isOpen) {
        announcedOpen = false;
      }
      activeWebStore = store;
      state = {
        isOpen: true,
        seq: nextSeq++,
        anchor,
        source,
        scheme: resolveScheme(triggerElement),
        reading: resolveReading(triggerElement),
      };
      // Closed after this one owns the slot: if its onOpenChange(false) opens yet another menu,
      // that one closes this one, and the newest still wins.
      if (previous !== null && previous !== store) previous.closeSync();
      emit();
      return state.isOpen;
    },
    open: async (options) => {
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
    markRow: (el) => {
      if (el !== null) store.confirmOpen();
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
      if (afterClose === undefined) {
        if (wasAnnounced) onOpenChange(false);
        return true;
      }
      // A pick runs on the next task, after the popover has unmounted, then the close is
      // reported, as on native.
      const land = () => {
        if (landing !== land) return;
        landing = null;
        try {
          afterClose();
        } finally {
          if (wasAnnounced) onOpenChange(false);
        }
      };
      landing = land;
      setTimeout(land, 0);
      return true;
    },
    close: async (afterClose) => store.closeSync(afterClose),
  };

  return store;
}

const WebRootContext = createContext<WebRootStore | null>(null);
const REACTION_ROWS = "[data-hold-menu-reaction], [data-hold-menu-more]";

/**
 * Lays the bar's cells across the room the viewport gives it, by native's rule (`HoldMenuLayout.row`): short of
 * room, the ends close in to the bar's vertical padding, then the cells narrow to the least touch target, then
 * trailing unselected emoji drop; the emoji button stays. It measures the bar as styled, so an app's own sizes
 * are the ones fitted, and runs as the bar mounts, before React Aria places the popover, and on resize.
 */
function fitReactionRow(bar: HTMLElement | null): (() => void) | undefined {
  if (bar === null) return undefined;
  const cells = [...bar.children].filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.matches(REACTION_ROWS),
  );
  if (cells.length === 0) return undefined;
  const style = getComputedStyle(bar);
  const gap = parseFloat(style.columnGap) || 0;
  const padding = parseFloat(style.paddingInlineStart) || 0;
  const leastPadding = Math.min(padding, parseFloat(style.paddingTop) || 0);
  const borders = (parseFloat(style.borderInlineStartWidth) || 0) + (parseFloat(style.borderInlineEndWidth) || 0);
  const cell = Math.max(...cells.map((el) => el.offsetWidth));
  const dropped = new Set<HTMLElement>();
  let fitted = false;

  const fit = () => {
    const room = viewportSize().width - 2 * CONTAINER_PADDING_PX - borders;
    // Counted in pitches, a cell and one gap, so the gap stays as the cells narrow.
    const fits = row(cells.length, room, cell + gap, LEAST_TARGET_PX + gap, padding - gap / 2, leastPadding - gap / 2);
    const whole = fits.count === cells.length && fits.pitch >= cell + gap && fits.inset >= padding - gap / 2;
    if (whole && !fitted) return;
    fitted = true;
    // Trailing unselected emoji first, then (every one selected) the last emoji; never the emoji button.
    const emoji = cells.filter((el) => el.matches("[data-hold-menu-reaction]")).reverse();
    const order = [...emoji.filter((el) => !el.matches("[data-selected]")), ...emoji.filter((el) => el.matches("[data-selected]"))];
    const nextDropped = new Set(order.slice(0, Math.max(0, cells.length - fits.count)));
    for (const el of cells) {
      if (nextDropped.has(el)) {
        el.style.display = "none";
      } else {
        if (dropped.has(el)) el.style.removeProperty("display");
        el.style.width = `${fits.pitch - gap}px`;
      }
    }
    dropped.clear();
    for (const el of nextDropped) dropped.add(el);
    bar.style.paddingInline = `${fits.inset + gap / 2}px`;
  };

  fit();
  window.addEventListener("resize", fit);
  return () => window.removeEventListener("resize", fit);
}

/**
 * An Escape press closes the menu on its keydown (React Aria). Its keyup is the end of the same press,
 * so when the menu did close, it takes that too: a layer beneath that closes on keyup, as React Native
 * Web's `<Modal>` does, would otherwise close with it. A new press starting first hands the keyup back.
 */
function endEscapePressHere(event: globalThis.KeyboardEvent, menuOpen: () => boolean): void {
  if (event.key !== "Escape" || event.repeat) return;
  // This press's keydown has already passed the window, so only later events reach these.
  const takeKeyUp = (up: globalThis.KeyboardEvent) => {
    if (up.key !== "Escape") return;
    if (!menuOpen()) up.stopPropagation();
    stop();
  };
  const onNextPress = (down: globalThis.KeyboardEvent) => {
    if (!down.repeat) stop();
  };
  const stop = () => {
    window.removeEventListener("keyup", takeKeyUp, true);
    window.removeEventListener("keydown", onNextPress, true);
  };
  window.addEventListener("keyup", takeKeyUp, true);
  window.addEventListener("keydown", onNextPress, true);
}

const TriggerIdContext = createContext<string | undefined>(undefined);

export function useHoldMenu(): HoldMenuContextValue {
  const store = requireRoot(useContext(WebRootContext), "Root", "useHoldMenu()");
  const isOpen = useSyncExternalStore(store.subscribe, store.getIsOpen, returnFalse);
  return { isOpen, open: store.open, close: closeStore(store) };
}

const noop = () => {};
const noopSubscribe = () => () => {};
const returnFalse = () => false;
const FALLBACK_CONTEXT_VALUE: HoldMenuContextValue = {
  isOpen: false,
  open: async () => false,
  close: async () => false,
};
const closeStore = (store: WebRootStore) => () => store.close();

export async function dismissHoldMenu(): Promise<boolean> {
  if (activeWebStore === null) return false;
  return activeWebStore.close();
}

// MARK: - Compound Parts

function HoldMenuRoot({ recyclingKey, onOpenChange, ref, children }: HoldMenuRootProps): ReactNode {
  const triggerId = useId();
  const [store] = useState(createWebRootStore);

  // The store calls this from event handlers, after commit.
  useLayoutEffect(() => {
    store.setOpenChangeHandler(onOpenChange ?? noop);
  }, [onOpenChange, store]);

  // Closes on unmount, when an <Activity> hides the row, and when a recycling list reuses it
  // for another item.
  useLayoutEffect(() => () => void store.closeSync(), [recyclingKey, store]);

  useImperativeHandle(ref, () => ({ open: store.open, close: () => store.close() }), [store]);

  return (
    <WebRootContext value={store}>
      <TriggerIdContext value={triggerId}>{children}</TriggerIdContext>
    </WebRootContext>
  );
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
  return render({ isOpen, open: store.open, close: closeStore(store) });
}

function HoldMenuTrigger({
  disabled = false,
  tabIndex,
  style,
  children,
  ...rest
}: HoldMenuTriggerProps): ReactNode {
  const store = requireRoot(useContext(WebRootContext), "Trigger");
  const triggerId = useContext(TriggerIdContext);
  const triggerElRef = useRef<Element | null>(null);
  const shrinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastPointerTypeRef = useRef<string | null>(null);
  const [pressedScale, setPressedScale] = useState<number | null>(null);

  const openState = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getState : returnClosedState,
    returnClosedState,
  );
  const isOpen = openState.isOpen;

  const clearShrinkTimer = () => {
    touchStartRef.current = null;
    if (shrinkTimerRef.current !== null) {
      clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }
    setPressedScale(null);
  };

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
              takeFocusForTouchOpen(triggerElRef.current);
              store.openAt(anchor, "pointer");
              return;
            }
            store.openAt({ kind: "point", x: clientX, y: clientY }, "pointer");
          },
        },
  );

  // Read with `disabled`, so turning it on mid-press ends the shrink.
  const pressing = !disabled && pressedScale !== null;
  const shrinkStyle = pressing ? appendScaleTransform(style, pressedScale) : undefined;
  const composedStyle = shrinkStyle !== undefined ? [style, shrinkStyle] : style;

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

  // Stable, so React attaches it once. Its cleanup ends any press with the node (unmount, or an
  // <Activity> hiding it mid-press), so the trigger doesn't come back shrunk.
  const attachTrigger = useCallback(
    (node: unknown) => {
      const el = node instanceof Element ? node : null;
      triggerElRef.current = el;
      store?.setTriggerElement(el);
      return () => {
        if (shrinkTimerRef.current !== null) clearTimeout(shrinkTimerRef.current);
        shrinkTimerRef.current = null;
        touchStartRef.current = null;
        setPressedScale(null);
        triggerElRef.current = null;
        store?.setTriggerElement(null);
      };
    },
    [store],
  );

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
      ...(isOpen ? { holdMenuOpen: "", holdMenuScheme: openState.scheme } : {}),
      ...(pressing ? { holdMenuPressing: "" } : {}),
    },
    // Reactions and Actions are labelled by the trigger, so its id comes from the Root.
    id: triggerId,
    ...(disabled ? {} : tabIndex !== undefined ? { tabIndex } : {}),
    style: composedStyle,
    ref: attachTrigger,
  };

  return (
    <>
      <DefaultStyles />
      <RNView {...(viewDomProps as Record<string, unknown>)}>{content}</RNView>
    </>
  );
}
HoldMenuTrigger.displayName = "HoldMenu.Trigger";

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
  const triggerId = useContext(TriggerIdContext);
  const pointAnchorRef = useRef<HTMLDivElement | null>(null);
  const { locale } = useLocale();

  const placement = align === "end" ? "bottom end" : "bottom start";
  const anchor = openState.anchor;
  const triggerRef: RefObject<Element | null> =
    anchor?.kind === "element" ? anchor.ref : pointAnchorRef;

  // Each signal below is a ref on the element it describes, so it fires when that element is
  // really in the DOM (after anything suspending has resolved; the boundary is outside):
  // - a row (reaction, emoji button, action) mounting announces the menu open;
  // - a popover with neither reactions nor an actions list is empty and closes.
  // React Aria builds an actions list's items in a later pass, so a list that turns out empty
  // can't be told apart here; the stylesheet keeps such a popover invisible instead.
  const source = openState.source;
  const attachPopover = useCallback(
    (el: HTMLDivElement | null) => {
      if (el === null) return;
      const reaction = el.querySelector<HTMLElement>(REACTION_ROWS);
      if (reaction === null && el.querySelector("[data-hold-menu-actions]") === null) {
        store.cancelEmptyOpen();
        return;
      }
      if (source === "keyboard" && el.querySelector("[data-hold-menu-actions]") === null) {
        reaction?.focus();
      }
      const onKeyDown = (event: globalThis.KeyboardEvent) => endEscapePressHere(event, store.getIsOpen);
      el.addEventListener("keydown", onKeyDown, true);
      return () => el.removeEventListener("keydown", onKeyDown, true);
    },
    [source, store],
  );

  return (
    <>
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
      <I18nProvider locale={localeReading(locale, openState.reading)}>
        <Popover
          {...(className !== undefined ? { className } : {})}
          {...(style !== undefined ? { style } : {})}
          {...(triggerId !== undefined ? { "aria-labelledby": triggerId } : {})}
          containerPadding={CONTAINER_PADDING_PX}
          data-align={align}
          data-hold-menu-content=""
          data-hold-menu-scheme={openState.scheme}
          data-testid={testID}
          isOpen
          offset={8}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              store.closeSync();
            }
          }}
          placement={placement}
          ref={attachPopover}
          shouldFlip
          triggerRef={triggerRef}
        >
          <ScopeContext value="content">{children}</ScopeContext>
        </Popover>
      </I18nProvider>
    </>
  );
}

function HoldMenuContent({
  align = "start",
  className,
  style,
  testID,
  children,
}: HoldMenuContentProps): ReactNode {
  const store = requireRoot(useContext(WebRootContext), "Content");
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

  // The boundary sits outside the popover so it only mounts once its content is complete.
  return (
    <Suspense fallback={null} key={openState.seq}>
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
    </Suspense>
  );
}
HoldMenuContent.displayName = "HoldMenu.Content";


function HoldMenuReactions({
  accessibilityLabel,
  className,
  style,
  children,
}: HoldMenuReactionsProps): ReactNode {
  useScope("Reactions", "Content", "content");
  const triggerId = useContext(TriggerIdContext);
  const labelledBy = accessibilityLabel === undefined ? triggerId : undefined;
  return (
    <Toolbar
      ref={fitReactionRow}
      {...(accessibilityLabel !== undefined ? { "aria-label": accessibilityLabel } : {})}
      {...(labelledBy !== undefined ? { "aria-labelledby": labelledBy } : {})}
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-hold-menu-reactions=""
    >
      <ScopeContext value="reactions">{children}</ScopeContext>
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
  useScope("Reaction", "Reactions", "reactions");
  const store = useContext(WebRootContext);
  return (
    <button
      ref={store?.markRow}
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

// Browsers have no emoji picker to open, so a sibling `<HoldMenu.MoreReactions>` takes the emoji button.
function HoldMenuEmojiPicker(_props: HoldMenuEmojiPickerProps): ReactNode {
  useScope("EmojiPicker", "Reactions", "reactions");
  return null;
}
HoldMenuEmojiPicker.displayName = "HoldMenu.EmojiPicker";

function HoldMenuMoreReactions({
  onSelect,
  accessibilityLabel,
  testID,
  className,
  style,
}: HoldMenuMoreReactionsProps): ReactNode {
  useScope("MoreReactions", "Reactions", "reactions");
  const store = useContext(WebRootContext);
  return (
    <button
      ref={store?.markRow}
      aria-label={accessibilityLabel}
      className={className}
      data-hold-menu-more=""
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
  useScope("Actions", "Content", "content");
  const store = useContext(WebRootContext);
  const openState = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getState : returnClosedState,
    returnClosedState,
  );
  const triggerId = useContext(TriggerIdContext);
  const labelledBy = accessibilityLabel === undefined ? triggerId : undefined;
  return (
    <Menu
      {...(accessibilityLabel !== undefined ? { "aria-label": accessibilityLabel } : {})}
      {...(labelledBy !== undefined ? { "aria-labelledby": labelledBy } : {})}
      {...(openState.source === "keyboard" ? { autoFocus: "first" as const } : {})}
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-hold-menu-actions=""
    >
      <ScopeContext value="actions">{children}</ScopeContext>
    </Menu>
  );
}
HoldMenuActions.displayName = "HoldMenu.Actions";

function HoldMenuGroup({ className, style, children }: HoldMenuGroupProps): ReactNode {
  useScope("Group", "Actions", "actions");
  return (
    <MenuSection
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-hold-menu-group=""
    >
      <ScopeContext value="group">{children}</ScopeContext>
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
  useScope("Item", "Actions", "actions", "group");
  const store = useContext(WebRootContext);
  return (
    <MenuItem
      ref={store?.markRow}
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
      <ScopeContext value="item">{children}</ScopeContext>
    </MenuItem>
  );
}
HoldMenuItem.displayName = "HoldMenu.Item";

function HoldMenuItemTitle({ className, style, children }: HoldMenuItemTitleProps): ReactNode {
  useScope("ItemTitle", "Item", "item");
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
  useScope("ItemIcon", "Item", "item");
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
  EmojiPicker: HoldMenuEmojiPicker,
  MoreReactions: HoldMenuMoreReactions,
  Actions: HoldMenuActions,
  Group: HoldMenuGroup,
  Item: HoldMenuItem,
  ItemTitle: HoldMenuItemTitle,
  ItemIcon: HoldMenuItemIcon,
} as const;

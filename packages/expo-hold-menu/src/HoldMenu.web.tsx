import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, ReactNode, RefObject } from "react";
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
// Subpaths only: Metro bundles every module a package root re-exports, and resolves a root to a different build
// from its subpaths, which would split React Aria's locale context in two. React Aria Components' entry points
// carry its own pin of React Aria; `useContextMenu` is the one hook it doesn't re-export.
import { I18nProvider, isRTL, useLocale } from "react-aria-components/I18nProvider";
import { Menu, MenuItem, MenuSection } from "react-aria-components/Menu";
import { Popover } from "react-aria-components/Popover";
import { Text } from "react-aria-components/Text";
import { Toolbar } from "react-aria-components/Toolbar";
import { useContextMenu } from "react-aria/useContextMenu";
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
import { itemTitleIn, warnUntitledItem } from "./types.js";
import { row } from "./HoldMenuLayout.js";
import { requireRoot, ScopeContext, useScope } from "./scope.js";

const REST_BEFORE_SHRINK_MS = 150;
// How long an open may wait for its menu to show (Content suspending, or an action list whose items all turn out
// absent) before it ends without a menu: native's present timeout.
const PRESENT_TIMEOUT_MS = 1000;
const TOUCH_SLOP_PX = 10;
// The room a side of the trigger needs for the menu to go there whole; short of it on both sides, the menu
// overlaps the trigger instead.
const MIN_POPOVER_ROOM_PX = 240;
// How much of a trigger with no room around it stays in view above the menu: native's `leastShown`.
const LEAST_SHOWN_PX = 44;
// The popover's distance from the viewport's edges (React Aria's `containerPadding`).
const CONTAINER_PADDING_PX = 12;
// The Web's least touch target: WCAG 2.2's 24 × 24 CSS px (2.5.8, Target Size (Minimum)).
const LEAST_TARGET_PX = 24;
const WEB_STYLE_TAG_ID = "expo-hold-menu-styles";
// Set by the library on the popover and read only by the default styles, as the room it measured; they aren't for
// apps to set, and an app's own class on a part still wins over the defaults that read them.
const ROOM = "--_hold-menu-room";
const CELL = "--_hold-menu-cell";
const INSET = "--_hold-menu-inset";

// What opened the menu: a mouse opens it at the pointer; a touch or a pen on the message, anchored to it; a key or a
// screen reader, anchored to it with focus in the menu.
type OpenSource = "mouse" | "touch" | "keyboard" | "programmatic";

interface Anchor {
  ref: RefObject<Element | null>;
  // Where a mouse opened it, in client coordinates.
  point: { x: number; y: number } | null;
}

type Scheme = "light" | "dark";
type Direction = "ltr" | "rtl";

// An open is `opening` from the opener until its menu has something to show (Content may suspend), then `open`.
type Phase = "closed" | "opening" | "open";

interface WebOpenState {
  phase: Phase;
  seq: number;
  anchor: Anchor | null;
  source: OpenSource;
  scheme: Scheme;
  reading: Reading;
}

const CLOSED_STATE: WebOpenState = {
  phase: "closed",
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

// How the app renders the trigger, read once per open: its computed `direction`, which follows `dir` on `<html>` or an
// ancestor (React Native Web's `I18nManager` sets none), not the browser's language, which React Aria would use; and
// the language the page declares for it (`lang`).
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
  if (readsRtl(locale) === rtl) return locale;
  if (reading.lang !== null && readsRtl(reading.lang) === rtl) return reading.lang;
  const inScript = inScriptOf(locale, rtl ? "Arab" : "Latn");
  return inScript !== null && readsRtl(inScript) === rtl ? inScript : rtl ? "ar" : "en";
}

function inScriptOf(locale: string, script: string): string | null {
  try {
    return `${new Intl.Locale(locale).language}-${script}`;
  } catch {
    return null;
  }
}

// Whether a language tag reads right to left; a page's `lang` can be anything, so a malformed one reads neither way.
function readsRtl(tag: string): boolean | null {
  try {
    return isRTL(tag);
  } catch {
    return null;
  }
}

// What's on screen, in client coordinates: the visual viewport (less the on-screen keyboard, panned when pinch-zoomed),
// which React Aria fits the popover into.
function viewRect(): DOMRect {
  const vv = window.visualViewport;
  if (vv) return new DOMRect(vv.offsetLeft, vv.offsetTop, vv.width, vv.height);
  const root = document.documentElement;
  return new DOMRect(0, 0, root.clientWidth, root.clientHeight);
}

function intersect(a: DOMRect, b: DOMRect): DOMRect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null;
}

// The part of `el` that can be seen: inside the view and every ancestor that clips it, such as a chat list
// scrolled under the app's header.
function shownRect(el: Element): DOMRect | null {
  let shown = intersect(el.getBoundingClientRect(), viewRect());
  // The page's own `<html>` and `<body>` clip to the view, already taken, not to their scrolled boxes.
  for (
    let at = el.parentElement;
    at !== null && at !== document.body && at !== document.documentElement && shown !== null;
    at = at.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(at);
    if (overflowX !== "visible" || overflowY !== "visible") shown = intersect(shown, at.getBoundingClientRect());
  }
  return shown;
}

/**
 * The rect React Aria places the menu against, worked out each time it places it (opening, and any resize of the
 * window or the visual viewport, such as the keyboard going down): the part of the trigger that can be seen; or, with
 * no room above or below it, as native's cut, only its first 44 px, so the menu covers the rest and its actions scroll
 * rather than squash.
 */
function anchorRect(el: Element): DOMRect | undefined {
  const shown = shownRect(el);
  if (shown === null) return undefined;
  const view = viewRect();
  if (shown.top - view.top >= MIN_POPOVER_ROOM_PX || view.bottom - shown.bottom >= MIN_POPOVER_ROOM_PX) return shown;
  return new DOMRect(shown.x, shown.y, shown.width, Math.min(LEAST_SHOWN_PX, shown.height));
}

/**
 * Whether the user can see `el`: it's drawn (not under `display: none`, as an inactive screen or a hidden `<Activity>`
 * leaves it, nor `visibility: hidden`), and what's drawn on top where it shows (or, off screen, mid-view) isn't part
 * of a modal dialog it isn't in, one marked `aria-modal` as React Native Web's `<Modal>` is. Read from what's drawn,
 * not the page's order: a closed or hidden dialog draws nothing, and a dialog's place in the page isn't its place on
 * screen.
 */
function seenByUser(el: Element): boolean {
  const drawn = typeof el.checkVisibility === "function"
    ? el.checkVisibility({ visibilityProperty: true })
    : el.getClientRects().length > 0;
  if (!el.isConnected || !drawn) return false;
  const at = shownRect(el) ?? viewRect();
  const top = document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
  const modal = top?.closest('[aria-modal="true"]');
  return modal == null || modal.contains(el);
}

interface WebRootStore {
  getState: () => WebOpenState;
  getIsOpen: () => boolean;
  subscribe: (listener: () => void) => () => void;
  setTriggerElement: (el: Element | null) => void;
  getTriggerElement: () => Element | null;
  setOpenChangeHandler: (handler: (open: boolean) => void) => void;
  open: (options?: HoldMenuOpenOptions) => Promise<boolean>;
  openAt: (anchor: Anchor, source: OpenSource, answer?: (opened: boolean) => void) => void;
  showOpen: () => void;
  cancelOpening: () => void;
  close: () => Promise<boolean>;
  closeSync: (afterClose?: () => void) => boolean;
}

let activeWebStore: WebRootStore | null = null;
// A closed menu's pick waiting for the next task; a newer open runs it first, so it lands before. Until it has
// landed and its `onOpenChange(false)` has run, that menu's close is under way, and `close()` waits for it.
let landing: { store: WebRootStore; land: () => void; landed: Promise<void> } | null = null;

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
/* Until the open has something to show, the popover is there only to mount its parts. */
:where([data-hold-menu-content][data-hold-menu-opening]) {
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
  padding: 6px var(${INSET}, 8px);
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
  /* Short of room, cells narrow as circles, whatever size the app gives them. */
  max-inline-size: var(${CELL}, none);
  max-block-size: var(${CELL}, none);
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
  max-inline-size: var(${CELL}, none);
  max-block-size: var(${CELL}, none);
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
  /* Within the room the screen gives the menu, down to 200% zoom on a phone; \`100vw\` would count a scrollbar. */
  box-sizing: border-box;
  min-width: min(220px, var(${ROOM}, calc(100vw - 24px)));
  max-width: min(300px, var(${ROOM}, calc(100vw - 24px)));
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
/*
 * A line between groups, as iOS and Android draw them: a run of items placed straight in Actions is a group of its
 * own, and a group with no items is none. So a line goes before a group, or before an item that follows a group,
 * when an item or a group with items comes earlier.
 */
:where([data-hold-menu-group]:not(:has([data-hold-menu-item]))) {
  display: none;
}
:where(:is([data-hold-menu-item], [data-hold-menu-group]:has([data-hold-menu-item])) ~ [data-hold-menu-group]:has([data-hold-menu-item])),
:where(:is([data-hold-menu-item], [data-hold-menu-group]:has([data-hold-menu-item])) ~ [data-hold-menu-group] + [data-hold-menu-item]),
:where([data-hold-menu-group]:has([data-hold-menu-item]) + [data-hold-menu-item]) {
  position: relative;
  margin-top: 9px;
}
:where(:is([data-hold-menu-item], [data-hold-menu-group]:has([data-hold-menu-item])) ~ [data-hold-menu-group]:has([data-hold-menu-item]))::before,
:where(:is([data-hold-menu-item], [data-hold-menu-group]:has([data-hold-menu-item])) ~ [data-hold-menu-group] + [data-hold-menu-item])::before,
:where([data-hold-menu-group]:has([data-hold-menu-item]) + [data-hold-menu-item])::before {
  content: "";
  position: absolute;
  top: -5px;
  left: 0;
  right: 0;
  height: 1px;
  background-color: rgba(0, 0, 0, 0.09);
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
:where([data-hold-menu-scheme="dark"] [data-hold-menu-actions] > *)::before {
  background-color: rgba(255, 255, 255, 0.12);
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
/* A reaction left out for room stays out over an app's own \`display\` on the cells: an important declaration in a
   layer wins over every normal one. */
:where([data-hold-menu-dropped]) {
  display: none !important;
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

/**
 * A hold puts the on-screen keyboard down and it stays down after the pick, as native does before the lift. On
 * Web the keyboard follows focus, and a touch hold leaves it in the text field, where React Aria would hand it
 * back on close. So focus moves to the message first, and that is where it returns, as a screen reader expects;
 * a message that can't take focus (no `tabIndex`) leaves focus where it was, unless that's a text field, which
 * lets go of it. Keyboard and mouse opens keep their full focus restore.
 */
function takeFocusForTouchOpen(trigger: Element | null): void {
  if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
  const active = document.activeElement;
  if (active !== trigger && active instanceof HTMLElement && takesText(active)) active.blur();
}

const NOT_TEXT_INPUTS = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

// Whether focus here brings up the on-screen keyboard.
function takesText(el: HTMLElement): boolean {
  if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !NOT_TEXT_INPUTS.has(el.type);
}

/**
 * What fired a `contextmenu`. Pointer Events make it a PointerEvent, with no pointer type when a key or a screen
 * reader (VoiceOver's Control-Option-Shift-M) fired it; engines that still fire a MouseEvent, and React Aria's own
 * opens (an iPhone's long press, a Mac's Control-Enter), are told by whether a pointer is pressing the trigger.
 */
function openerOf(event: Event | null, pressing: string | null): "mouse" | "touch" | "pen" | "keyboard" {
  const type = event !== null && "pointerType" in event ? (event as globalThis.PointerEvent).pointerType : pressing;
  return type === "mouse" || type === "touch" || type === "pen" ? type : "keyboard";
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
  // The open still waiting for its menu to show: its `open()`'s answer, and the time it may wait.
  let answerOpen: ((opened: boolean) => void) | null = null;
  let presentTimer: ReturnType<typeof setTimeout> | null = null;
  let triggerElement: Element | null = null;
  let onOpenChange: (open: boolean) => void = () => {};
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  // Each open is answered once: `true` as its menu shows, `false` if it ends first.
  const settle = (opened: boolean) => {
    if (presentTimer !== null) clearTimeout(presentTimer);
    presentTimer = null;
    const answer = answerOpen;
    answerOpen = null;
    answer?.(opened);
  };

  // As native, a menu opens only where the user is looking: in a tab that's showing, for a trigger they can see,
  // pointing at something they can see.
  const seen = (anchor: Anchor) =>
    document.visibilityState !== "hidden" &&
    triggerElement !== null &&
    seenByUser(triggerElement) &&
    (anchor.ref.current === null || anchor.ref.current === triggerElement || seenByUser(anchor.ref.current));

  const store: WebRootStore = {
    getState: () => state,
    getIsOpen: () => state.phase === "open",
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
    setOpenChangeHandler: (handler) => {
      onOpenChange = handler;
    },
    // A pick still waiting to land runs first, so the open sees what it did. One open at a time on a trigger, as on
    // native; the app's own `open()` also needs the user to see it (a touch, a click or a key is on it already).
    openAt: (anchor, source, answer) => {
      landing?.land();
      if (state.phase !== "closed" || (source === "programmatic" && !seen(anchor))) {
        answer?.(false);
        return;
      }
      const previous = activeWebStore;
      activeWebStore = store;
      answerOpen = answer ?? null;
      const seq = nextSeq++;
      presentTimer = setTimeout(() => {
        if (state.seq === seq) store.cancelOpening();
      }, PRESENT_TIMEOUT_MS);
      state = {
        phase: "opening",
        seq,
        anchor,
        source,
        scheme: resolveScheme(triggerElement),
        reading: resolveReading(triggerElement),
      };
      // Closed after this one owns the slot: if its onOpenChange(false) opens yet another menu,
      // that one closes this one, and the newest still wins.
      if (previous !== null && previous !== store) previous.closeSync();
      emit();
    },
    open: (options) =>
      new Promise((resolve) => {
        const ref = options?.anchorRef?.current ? options.anchorRef : { current: triggerElement };
        store.openAt({ ref, point: null }, "programmatic", resolve);
      }),
    // A part with something to show has mounted, in the commit the popover mounts in. Asked again here, since Content
    // may have loaded for a while: a modal can have come over the trigger, or its screen gone.
    showOpen: () => {
      if (state.phase !== "opening" || state.anchor === null) return;
      if (!seen(state.anchor)) {
        store.cancelOpening();
        return;
      }
      state = { ...state, phase: "open" };
      settle(true);
      emit();
      onOpenChange(true);
    },
    cancelOpening: () => {
      if (state.phase !== "opening") return;
      if (activeWebStore === store) {
        activeWebStore = null;
      }
      state = CLOSED_STATE;
      settle(false);
      emit();
    },
    closeSync: (afterClose) => {
      if (state.phase === "closed") return false;
      const wasOpen = state.phase === "open";
      if (activeWebStore === store) {
        activeWebStore = null;
      }
      state = CLOSED_STATE;
      settle(false);
      emit();
      if (afterClose === undefined) {
        if (wasOpen) onOpenChange(false);
        return true;
      }
      // A pick runs on the next task, after the popover has unmounted, then the close is
      // reported, as on native.
      let resolve = () => {};
      const landed = new Promise<void>((done) => {
        resolve = done;
      });
      const land = () => {
        if (landing?.land !== land) return;
        landing = null;
        try {
          afterClose();
        } finally {
          try {
            if (wasOpen) onOpenChange(false);
          } finally {
            resolve();
          }
        }
      };
      landing = { store, land, landed };
      setTimeout(land, 0);
      return true;
    },
    // `true` once a menu that was showing is gone and `onOpenChange(false)` has run, as native's: at once for an open
    // menu, or once a pick already made has landed. `false` when no menu was showing, ending one still opening.
    close: async () => {
      if (state.phase === "opening") {
        store.closeSync();
        return false;
      }
      if (state.phase === "open") return store.closeSync();
      if (landing?.store !== store) return false;
      await landing.landed;
      return true;
    },
  };

  return store;
}

// A part with something to show (a reaction, the emoji button, an action) shows the menu as it mounts. An action
// mounts in React Aria's collection, in the commit the popover mounts in and a pass before its row reaches the page,
// so a popover with none of these is known to be empty as it mounts.
function useShowsMenu(store: WebRootStore): void {
  useLayoutEffect(() => store.showOpen(), [store]);
}

const WebRootContext = createContext<WebRootStore | null>(null);
const NO_ELEMENT: RefObject<Element | null> = { current: null };
const REACTION_ROWS = "[data-hold-menu-reaction], [data-hold-menu-more]";
const SHOWN_ROWS = ":is([data-hold-menu-reaction], [data-hold-menu-more]):not([data-hold-menu-dropped])";

/**
 * Lays the menu out across the room the screen gives it (the visual viewport less React Aria's container padding):
 * the action list's width, and the reaction bar by native's rule (`HoldMenuLayout.row`): short of room, the ends
 * close in to the bar's vertical padding, then the cells narrow to the least touch target (or the app's own size,
 * if smaller), then trailing unselected emoji drop; the emoji button stays. It measures the bar as the app styles
 * it, each time from the bar as it is with nothing fitted, and runs as the popover mounts (before React Aria places
 * it), when the page's width changes (a rotation, page zoom, a resized window, or React Aria's scroll lock taking the
 * scrollbar away as the menu opens), and when the bar's reactions or their `selected` change. A pinch zoom changes
 * only the visual viewport, and React Aria holds the menu still through it, so the bar keeps its fit too; the
 * on-screen keyboard changes only the visual viewport's height.
 */
function fitToRoom(popover: HTMLElement): () => void {
  const fit = () => layOut(popover);
  fit();
  const observer = new MutationObserver(fit);
  observer.observe(popover, {
    childList: true,
    subtree: true,
    attributeFilter: ["data-selected", "data-hold-menu-reaction"],
  });
  const page = new ResizeObserver(() => fit());
  page.observe(document.documentElement, { box: "border-box" });
  return () => {
    observer.disconnect();
    page.disconnect();
    unfit(popover);
  };
}

function unfit(popover: HTMLElement): void {
  for (const name of [ROOM, CELL, INSET]) popover.style.removeProperty(name);
  for (const el of popover.querySelectorAll("[data-hold-menu-dropped]")) el.removeAttribute("data-hold-menu-dropped");
}

function layOut(popover: HTMLElement): void {
  unfit(popover);
  const room = viewRect().width - 2 * CONTAINER_PADDING_PX;
  popover.style.setProperty(ROOM, `${room}px`);
  const bar = popover.querySelector<HTMLElement>("[data-hold-menu-reactions]");
  const cells = [...(bar?.children ?? [])].filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.matches(REACTION_ROWS),
  );
  if (bar === null || cells.length === 0) return;
  const style = getComputedStyle(bar);
  const gap = parseFloat(style.columnGap) || 0;
  const padding = parseFloat(style.paddingInlineStart) || 0;
  const borders = (parseFloat(style.borderInlineStartWidth) || 0) + (parseFloat(style.borderInlineEndWidth) || 0);
  // Layout widths, not drawn ones: a focused or hovered cell is scaled up.
  const cell = Math.max(...cells.map((el) => el.offsetWidth));
  if (cell === 0) return;
  // Counted in pitches, a cell and one gap, so the gap stays as the cells narrow.
  const fitRow = (inset: number, minInset: number) =>
    row(cells.length, room - borders, cell + gap, Math.min(cell, LEAST_TARGET_PX) + gap, inset, minInset);
  let fits = fitRow(padding - gap / 2, Math.min(padding, parseFloat(style.paddingTop) || 0) - gap / 2);
  if (fits.count === cells.length && fits.pitch >= cell + gap && fits.inset >= padding - gap / 2) return;
  popover.style.setProperty(INSET, `${fits.inset + gap / 2}px`);
  // An app's own padding on the bar wins over the default's, so its ends stay where the app put them.
  const ends = parseFloat(getComputedStyle(bar).paddingInlineStart) || 0;
  if (Math.abs(ends - (fits.inset + gap / 2)) > 0.5) fits = fitRow(ends - gap / 2, ends - gap / 2);
  popover.style.setProperty(CELL, `${fits.pitch - gap}px`);
  // Trailing unselected emoji first, then (every one selected) the last emoji; never the emoji button.
  const emoji = cells.filter((el) => el.matches("[data-hold-menu-reaction]")).reverse();
  const order = [...emoji.filter((el) => !el.matches("[data-selected]")), ...emoji.filter((el) => el.matches("[data-selected]"))];
  for (const el of order.slice(0, Math.max(0, cells.length - fits.count))) el.setAttribute("data-hold-menu-dropped", "");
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
const returnFalse = () => false;
const closeStore = (store: WebRootStore) => () => store.close();

export async function dismissHoldMenu(): Promise<boolean> {
  return (activeWebStore ?? landing?.store)?.close() ?? false;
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
  // The pointer pressing the trigger, and the `contextmenu` event React Aria is handling, read by `openerOf`.
  const pressingRef = useRef<string | null>(null);
  const contextMenuEventRef = useRef<Event | null>(null);
  // An iPhone's long press dispatches its own `pointercancel` just before React Aria opens, so a cancel (or a
  // release) clears the press a microtask later, once that open has read it.
  const releasePressing = (event: globalThis.PointerEvent) => {
    if (event.type === "pointerup" && event.button === 2) return;
    const pressed = pressingRef.current;
    queueMicrotask(() => {
      if (pressingRef.current === pressed) pressingRef.current = null;
    });
  };
  const [pressedScale, setPressedScale] = useState<number | null>(null);

  const openState = useSyncExternalStore(
    store.subscribe,
    store.getState,
    returnClosedState,
  );
  const isOpen = openState.phase === "open";

  const clearShrinkTimer = () => {
    touchStartRef.current = null;
    if (shrinkTimerRef.current !== null) {
      clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }
    setPressedScale(null);
  };

  const { contextMenuProps } = useContextMenu(
    disabled
      ? {}
      : {
          onContextMenu: (event) => {
            clearShrinkTimer();
            window.getSelection()?.removeAllRanges();
            const opener = openerOf(contextMenuEventRef.current, pressingRef.current);
            pressingRef.current = null;
            if (opener === "mouse") {
              const rect = event.target.getBoundingClientRect();
              store.openAt({ ref: triggerElRef, point: { x: rect.left + event.x, y: rect.top + event.y } }, "mouse");
              return;
            }
            if (opener === "keyboard") {
              // Most often `Shift+F10`'s own `contextmenu`, after its keydown below opened the menu.
              store.openAt({ ref: triggerElRef, point: null }, "keyboard");
              return;
            }
            // A pen on a touch screen is held like a finger. An Apple Pencil never gets here: iPadOS fires no
            // `contextmenu`, and React Aria's long press takes only touch and mouse.
            takeFocusForTouchOpen(triggerElRef.current);
            store.openAt({ ref: triggerElRef, point: null }, "touch");
          },
        },
  );

  // Read with `disabled`, so turning it on mid-press ends the shrink.
  const pressing = !disabled && pressedScale !== null;
  const shrinkStyle = pressing ? appendScaleTransform(style, pressedScale) : undefined;
  const composedStyle = shrinkStyle !== undefined ? [style, shrinkStyle] : style;

  const content =
    typeof children === "function" ? <TriggerRenderChildren render={children} store={store} /> : children;

  const userProps = rest as Record<string, unknown>;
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
      store.setTriggerElement(el);
      return () => {
        if (shrinkTimerRef.current !== null) clearTimeout(shrinkTimerRef.current);
        shrinkTimerRef.current = null;
        touchStartRef.current = null;
        setPressedScale(null);
        triggerElRef.current = null;
        store.setTriggerElement(null);
      };
    },
    [store],
  );

  const viewDomProps = {
    ...rest,
    ...contextMenuProps,
    onContextMenu: (event: MouseEvent<Element>) => {
      contextMenuEventRef.current = event.nativeEvent;
      try {
        contextMenuProps.onContextMenu?.(event as never);
      } finally {
        contextMenuEventRef.current = null;
      }
    },
    onPointerDown: (event: PointerEvent<Element>) => {
      pressingRef.current = event.pointerType;
      // A release away from the trigger never reaches its own `onPointerUp`.
      window.addEventListener("pointerup", releasePressing, { once: true });
      userOnPointerDown?.(event);
      contextMenuProps.onPointerDown?.(event as never);
      if (disabled || event.pointerType !== "touch") return;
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
      // A long press opens while the pointer is down, as does a Mac's right-click; Windows opens a right-click's
      // menu on release, so that press counts until its `contextmenu`.
      if (event.button !== 2) pressingRef.current = null;
      userOnPointerUp?.(event);
      contextMenuProps.onPointerUp?.(event as never);
      clearShrinkTimer();
    },
    onPointerCancel: (event: PointerEvent<Element>) => {
      releasePressing(event.nativeEvent);
      userOnPointerCancel?.(event);
      contextMenuProps.onPointerCancel?.(event as never);
      clearShrinkTimer();
    },
    onKeyDown: (event: KeyboardEvent<Element>) => {
      pressingRef.current = null;
      userOnKeyDown?.(event);
      contextMenuProps.onKeyDown?.(event as never);
      // One press, one open: a held key's repeats don't open it again.
      if (disabled || event.repeat) return;
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        store.openAt({ ref: triggerElRef, point: null }, "keyboard");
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
  const { locale } = useLocale();

  const placement = align === "end" ? "bottom end" : "bottom start";
  const anchor = openState.anchor ?? { ref: NO_ELEMENT, point: null };
  const point = anchor.point;
  // React Aria calls it each time it places the menu; it's the same function for the whole open.
  const getTargetRect = useCallback(
    (target: Element) => (point !== null ? new DOMRect(point.x, point.y, 0, 0) : anchorRect(target)),
    [point],
  );

  // The popover mounts with the parts it shows (a reaction, the emoji button, an action), each of which shows the menu as
  // it mounts; with none, there's nothing to show and the open ends. Until it shows, it's hidden and not modal: React
  // Aria's underlay, scroll lock, `inert` and focus come with the menu, not before it. A keyboard open of a menu with
  // no actions starts on the bar once it shows (React Aria starts on the first action).
  const source = openState.source;
  const shown = openState.phase === "open";
  const attachPopover = useCallback(
    (el: HTMLDivElement | null) => {
      if (el === null) return;
      if (!shown && store.getState().phase !== "open") {
        store.cancelOpening();
        return;
      }
      const unfitToRoom = fitToRoom(el);
      if (shown && source === "keyboard" && el.querySelector("[data-hold-menu-actions]") === null) {
        el.querySelector<HTMLElement>(SHOWN_ROWS)?.focus();
      }
      const onKeyDown = (event: globalThis.KeyboardEvent) => endEscapePressHere(event, store.getIsOpen);
      el.addEventListener("keydown", onKeyDown, true);
      return () => {
        el.removeEventListener("keydown", onKeyDown, true);
        unfitToRoom();
      };
    },
    [shown, source, store],
  );

  return (
    <I18nProvider locale={localeReading(locale, openState.reading)}>
      <Popover
        {...(className !== undefined ? { className } : {})}
        {...(style !== undefined ? { style } : {})}
        {...(triggerId !== undefined ? { "aria-labelledby": triggerId } : {})}
        {...(openState.reading.lang !== null ? { lang: openState.reading.lang } : {})}
        containerPadding={CONTAINER_PADDING_PX}
        data-align={align}
        data-hold-menu-content=""
        data-hold-menu-opening={shown ? undefined : ""}
        data-hold-menu-scheme={openState.scheme}
        data-testid={testID}
        getTargetRect={getTargetRect}
        isNonModal={!shown}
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
        triggerRef={anchor.ref}
      >
        <ScopeContext value="content">{children}</ScopeContext>
      </Popover>
    </I18nProvider>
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
    store.subscribe,
    store.getState,
    returnClosedState,
  );

  if (openState.phase === "closed") {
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
  const store = requireRoot(useContext(WebRootContext), "Reaction");
  useShowsMenu(store);
  return (
    <button
      aria-label={accessibilityLabel ?? emoji}
      aria-pressed={selected}
      className={className}
      data-hold-menu-reaction={emoji}
      data-selected={selected ? "" : undefined}
      data-testid={testID}
      onClick={() => {
        store.closeSync(onSelect);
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
  const store = requireRoot(useContext(WebRootContext), "MoreReactions");
  useShowsMenu(store);
  return (
    <button
      aria-label={accessibilityLabel}
      className={className}
      data-hold-menu-more=""
      data-testid={testID}
      onClick={() => {
        store.closeSync(onSelect);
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
  const store = requireRoot(useContext(WebRootContext), "Actions");
  const openState = useSyncExternalStore(
    store.subscribe,
    store.getState,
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
  const store = requireRoot(useContext(WebRootContext), "Item");
  useShowsMenu(store);
  // React Aria's typeahead matches the letters typed against this; it can't read it from the rendered title.
  const title = itemTitleIn(children, HoldMenuItemTitle);
  if (title === undefined && process.env.NODE_ENV !== "production") warnUntitledItem();
  return (
    <MenuItem
      {...(title !== undefined ? { textValue: title } : {})}
      {...(className !== undefined ? { className } : {})}
      {...(style !== undefined ? { style } : {})}
      data-destructive={destructive ? "" : undefined}
      data-hold-menu-item=""
      data-testid={testID}
      isDisabled={disabled}
      onAction={() => {
        store.closeSync(onSelect);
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

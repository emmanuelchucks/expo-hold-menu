import type { ReactNode } from "react";
import {
  createContext,
  Suspense,
  use,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { Platform, processColor, View } from "react-native";
import type { AccessibilityActionEvent, AccessibilityActionInfo } from "react-native";
import { dismissNativeHoldMenu, NativeParts } from "./native/HoldMenuNativeView.js";
import type { NativeHoldMenuHandle } from "./native/HoldMenuNativeView.js";
import type {
  HoldMenuActionsProps,
  HoldMenuContentProps,
  HoldMenuContextValue,
  HoldMenuEmojiPickerProps,
  HoldMenuGroupProps,
  HoldMenuItemIconProps,
  HoldMenuItemProps,
  HoldMenuItemTitleProps,
  HoldMenuMaterialColors,
  HoldMenuMoreReactionsProps,
  HoldMenuReactionProps,
  HoldMenuReactionsProps,
  HoldMenuRootProps,
  HoldMenuTriggerProps,
} from "./types.js";
import { itemTitleIn, itemTitleText, warnUntitledItem } from "./types.js";
import {
  materialSymbol,
  retryFailedSymbols,
  subscribeMaterialSymbols,
  warmMaterialSymbols,
} from "./materialSymbol.js";
import { requireRoot, ScopeContext, useScope } from "./scope.js";

// Native answers `open()` and `close()` with the hold's token as soon as it knows, but the hold's `onOpen` and
// `onClose` reach JS later: Fabric queues view events for its next batch, while a promise settles at once. So an
// answer waits here until its event has run, and `onOpenChange` has run before `open()` or `close()` resolves.
// Tokens rise across all triggers, and native reports a hold's close before the next hold starts.
let openedThrough = 0;
let closedThrough = 0;
const waiting = new Set<() => void>();

function reported(opened: number, closed: number) {
  openedThrough = Math.max(openedThrough, opened);
  closedThrough = Math.max(closedThrough, closed);
  for (const check of waiting) check();
}

function until(done: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (!done()) return;
      waiting.delete(check);
      resolve();
    };
    waiting.add(check);
    check();
  });
}

async function openAnswer(answer: Promise<number>): Promise<boolean> {
  const token = await answer;
  if (token === 0) return false;
  await until(() => openedThrough >= token || closedThrough >= token);
  return true;
}

async function closeAnswer(answer: Promise<number>): Promise<boolean> {
  const token = await answer;
  if (token === 0) return false;
  await until(() => closedThrough >= token);
  return true;
}

// Native owns the menu; this store only mirrors its events so `Content` mounts while a hold
// is live and `isOpen` readers re-render, without re-rendering the Root's subtree.
function createRootStore() {
  let holdToken: number | null = null;
  let isOpen = false;
  let handle: NativeHoldMenuHandle | null = null;
  let onOpenChange: (open: boolean) => void = () => {};
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  // Native also reports a hold that ends before the menu opens (empty content, timeout),
  // so `onOpenChange` fires only on real open/closed transitions.
  const closed = () => {
    const wasOpen = isOpen;
    const token = holdToken;
    holdToken = null;
    isOpen = false;
    emit();
    try {
      if (wasOpen) onOpenChange(false);
    } finally {
      if (token !== null) reported(0, token);
    }
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getHoldToken: () => holdToken,
    getIsOpen: () => isOpen,
    holdStarted(event: { nativeEvent: { token: number } }) {
      holdToken = event.nativeEvent.token;
      retryFailedSymbols();
      emit();
    },
    setOpenChangeHandler(handler: (open: boolean) => void) {
      onOpenChange = handler;
    },
    opened() {
      if (isOpen) return;
      isOpen = true;
      emit();
      try {
        onOpenChange(true);
      } finally {
        if (holdToken !== null) reported(holdToken, 0);
      }
    },
    closed,
    // Stable ref callback. Its cleanup runs on unmount and when an `<Activity>` hides the
    // trigger: the native view may be gone before it can report closing, so close it and
    // settle the state here.
    attach(next: NativeHoldMenuHandle | null) {
      handle = next;
      if (Platform.OS === "android") warmMaterialSymbols();
      return () => {
        if (handle === next) handle = null;
        if (holdToken === null && !isOpen) return;
        next?.close().catch(() => 0);
        closed();
      };
    },
    open: (): Promise<boolean> => (handle === null ? Promise.resolve(false) : openAnswer(handle.open())),
    close: (): Promise<boolean> => (handle === null ? Promise.resolve(false) : closeAnswer(handle.close())),
  };
}

type RootStore = ReturnType<typeof createRootStore>;

interface RootContextValue {
  store: RootStore;
  attachTrigger: RootStore["attach"];
  holdStarted: RootStore["holdStarted"];
  opened: RootStore["opened"];
  closed: RootStore["closed"];
  menuId: string;
  recyclingKey: string | null | undefined;
}

const RootContext = createContext<RootContextValue | null>(null);

function useRoot(part: string, user?: string): RootContextValue {
  return requireRoot(use(RootContext), part, user);
}

const noop = () => {};
const returnNull = () => null;
const returnFalse = () => false;

// Part views carry props and events only; they take no space in the caller's layout.
const PART_STYLE = { position: "absolute", width: 0, height: 0 } as const;

// MARK: - Public hook & global dismiss

export function useHoldMenu(): HoldMenuContextValue {
  const { store } = useRoot("Root", "useHoldMenu()");
  const isOpen = useSyncExternalStore(store.subscribe, store.getIsOpen, returnFalse);
  return { isOpen, open: store.open, close: store.close };
}

export function dismissHoldMenu(): Promise<boolean> {
  return closeAnswer(dismissNativeHoldMenu());
}

// MARK: - Parts

function HoldMenuRoot({ recyclingKey, onOpenChange, ref, children }: HoldMenuRootProps): ReactNode {
  const menuId = useId();
  const [store] = useState(createRootStore);
  // The store calls this from native events and ref cleanup, which run after commit.
  useLayoutEffect(() => {
    store.setOpenChangeHandler(onOpenChange ?? noop);
  }, [onOpenChange, store]);
  useImperativeHandle(ref, () => ({ open: store.open, close: store.close }), [store]);
  const { attach: attachTrigger, holdStarted, opened, closed } = store;
  return (
    <RootContext value={{ store, attachTrigger, holdStarted, opened, closed, menuId, recyclingKey }}>
      {children}
    </RootContext>
  );
}
HoldMenuRoot.displayName = "HoldMenu.Root";

function TriggerRenderChildren({
  store,
  render,
}: {
  store: RootStore;
  render: (props: HoldMenuContextValue) => ReactNode;
}): ReactNode {
  const isOpen = useSyncExternalStore(store.subscribe, store.getIsOpen, returnFalse);
  return render({ isOpen, open: store.open, close: store.close });
}

const OPEN_ACTION = "longpress";

// The open action is RN's own `longpress`, named by the app's label. Android's TalkBack has its own
// words for an unlabelled one; on iOS an unlabelled action would read out "longpress", so it's left
// to VoiceOver's double-tap-and-hold, which reaches the hold like a finger does.
// Disabled gives a list, never `undefined`: React Native's Android view manager skips a missing
// list and keeps offering the old one.
function openActions(
  appActions: readonly AccessibilityActionInfo[] | undefined,
  disabled: boolean,
): readonly AccessibilityActionInfo[] | undefined {
  const others = appActions?.filter((action) => action.name !== OPEN_ACTION) ?? [];
  if (disabled) return others;
  const named = appActions?.find((action) => action.name === OPEN_ACTION);
  if (named !== undefined) return appActions;
  if (Platform.OS === "android") return [...others, { name: OPEN_ACTION }];
  return appActions;
}

function HoldMenuTrigger({
  disabled = false,
  style,
  accessibilityActions,
  onAccessibilityAction,
  children,
  ...viewProps
}: HoldMenuTriggerProps): ReactNode {
  const { store, attachTrigger, holdStarted, opened, closed, menuId, recyclingKey } = useRoot("Trigger");
  const content =
    typeof children === "function" ? <TriggerRenderChildren render={children} store={store} /> : children;

  if (NativeParts === null) {
    return (
      <View
        {...viewProps}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        style={style}
      >
        {content}
      </View>
    );
  }

  return (
    <NativeParts.Trigger
      {...viewProps}
      accessibilityActions={openActions(accessibilityActions, disabled)}
      disabled={disabled}
      menuId={menuId}
      onClose={closed}
      onAccessibilityAction={(event: AccessibilityActionEvent) => {
        if (event.nativeEvent.actionName === OPEN_ACTION && !disabled) void store.open();
        onAccessibilityAction?.(event);
      }}
      onHoldStart={holdStarted}
      onOpen={opened}
      recyclingKey={recyclingKey}
      ref={attachTrigger}
      style={style}
    >
      {content}
    </NativeParts.Trigger>
  );
}
HoldMenuTrigger.displayName = "HoldMenu.Trigger";

const MATERIAL_ROLES = [
  "surfaceContainer",
  "surfaceContainerHigh",
  "surfaceContainerHighest",
  "onSurface",
  "onSurfaceVariant",
  "outlineVariant",
  "error",
] as const satisfies readonly (keyof HoldMenuMaterialColors)[];

let warnedColors = false;

/** Every role as the ARGB int native draws, or `undefined` (Material You) when one is missing or isn't a colour. */
function nativeColors(colors: HoldMenuMaterialColors): Record<string, number> | undefined {
  const parsed: Record<string, number> = {};
  for (const role of MATERIAL_ROLES) {
    const color = processColor(colors[role]);
    if (typeof color !== "number") {
      if (__DEV__ && !warnedColors) {
        warnedColors = true;
        console.warn(
          `[expo-hold-menu] materialColors.${role} is ${String(colors[role])}, which isn't a colour React Native ` +
            "reads, so the menu keeps Material You's colours. Pass all seven roles.",
        );
      }
      return undefined;
    }
    parsed[role] = color;
  }
  return parsed;
}

function HoldMenuContent({ align = "start", materialColors, testID, children }: HoldMenuContentProps): ReactNode {
  const { store, menuId } = useRoot("Content");
  const token = useSyncExternalStore(store.subscribe, store.getHoldToken, returnNull);
  if (token === null || NativeParts === null) return null;
  // The boundary sits outside the native view so the trigger only ever sees complete content.
  return (
    <Suspense fallback={null} key={token}>
      <NativeParts.Content
        align={align}
        menuId={menuId}
        rowTestID={testID}
        style={PART_STYLE}
        token={token}
        materialColors={Platform.OS === "android" && materialColors != null ? nativeColors(materialColors) : undefined}
      >
        <ScopeContext value="content">{children}</ScopeContext>
      </NativeParts.Content>
    </Suspense>
  );
}
HoldMenuContent.displayName = "HoldMenu.Content";

function HoldMenuReactions({ accessibilityLabel, children }: HoldMenuReactionsProps): ReactNode {
  useScope("Reactions", "Content", "content");
  if (NativeParts === null) return null;
  return (
    <NativeParts.Reactions label={accessibilityLabel}>
      <ScopeContext value="reactions">{children}</ScopeContext>
    </NativeParts.Reactions>
  );
}
HoldMenuReactions.displayName = "HoldMenu.Reactions";

function HoldMenuReaction({
  emoji,
  onSelect,
  selected = false,
  accessibilityLabel,
  testID,
}: HoldMenuReactionProps): ReactNode {
  useScope("Reaction", "Reactions", "reactions");
  if (NativeParts === null) return null;
  return (
    <NativeParts.Reaction
      emoji={emoji}
      label={accessibilityLabel}
      onSelect={() => {
        onSelect();
      }}
      rowTestID={testID}
      selected={selected}
    />
  );
}
HoldMenuReaction.displayName = "HoldMenu.Reaction";

function HoldMenuEmojiPicker({
  onSelect,
  accessibilityLabel,
  testID,
}: HoldMenuEmojiPickerProps): ReactNode {
  useScope("EmojiPicker", "Reactions", "reactions");
  if (NativeParts === null) return null;
  return (
    <NativeParts.EmojiPicker
      label={accessibilityLabel}
      onSelect={(event) => {
        onSelect(event.nativeEvent.emoji);
      }}
      rowTestID={testID}
    />
  );
}
HoldMenuEmojiPicker.displayName = "HoldMenu.EmojiPicker";

function HoldMenuMoreReactions({
  onSelect,
  accessibilityLabel,
  testID,
}: HoldMenuMoreReactionsProps): ReactNode {
  useScope("MoreReactions", "Reactions", "reactions");
  if (NativeParts === null) return null;
  return (
    <NativeParts.MoreReactions
      label={accessibilityLabel}
      onSelect={() => {
        onSelect();
      }}
      rowTestID={testID}
    />
  );
}
HoldMenuMoreReactions.displayName = "HoldMenu.MoreReactions";

function HoldMenuActions({ accessibilityLabel, children }: HoldMenuActionsProps): ReactNode {
  useScope("Actions", "Content", "content");
  if (NativeParts === null) return null;
  return (
    <NativeParts.Actions label={accessibilityLabel}>
      <ScopeContext value="actions">{children}</ScopeContext>
    </NativeParts.Actions>
  );
}
HoldMenuActions.displayName = "HoldMenu.Actions";

function HoldMenuGroup({ children }: HoldMenuGroupProps): ReactNode {
  useScope("Group", "Actions", "actions");
  if (NativeParts === null) return null;
  return (
    <NativeParts.Group>
      <ScopeContext value="group">{children}</ScopeContext>
    </NativeParts.Group>
  );
}
HoldMenuGroup.displayName = "HoldMenu.Group";

function HoldMenuItem({
  onSelect,
  destructive = false,
  disabled = false,
  testID,
  children,
}: HoldMenuItemProps): ReactNode {
  useScope("Item", "Actions", "actions", "group");
  if (__DEV__ && itemTitleIn(children, HoldMenuItemTitle) === undefined) warnUntitledItem();
  if (NativeParts === null) return null;
  return (
    <NativeParts.Item
      destructive={destructive}
      itemDisabled={disabled}
      onSelect={() => {
        onSelect();
      }}
      rowTestID={testID}
    >
      <ScopeContext value="item">{children}</ScopeContext>
    </NativeParts.Item>
  );
}
HoldMenuItem.displayName = "HoldMenu.Item";

function HoldMenuItemTitle({ children }: HoldMenuItemTitleProps): ReactNode {
  useScope("ItemTitle", "Item", "item");
  if (NativeParts === null) return null;
  return <NativeParts.ItemTitle text={itemTitleText(children)} />;
}
HoldMenuItemTitle.displayName = "HoldMenu.ItemTitle";

function HoldMenuItemIcon({ sf, md }: HoldMenuItemIconProps): ReactNode {
  useScope("ItemIcon", "Item", "item");
  // Asking starts the drawing (cached per symbol); Android holds the menu back while any icon is
  // pending, so it presents once with every icon in place, without suspending.
  const mdSource = useSyncExternalStore(subscribeMaterialSymbols, () =>
    Platform.OS === "android" && md !== undefined ? materialSymbol(md) : null,
  );
  if (NativeParts === null) return null;
  return (
    <NativeParts.ItemIcon
      md={md}
      mdPending={mdSource === undefined}
      mdSource={mdSource ?? undefined}
      sf={sf}
    />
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

import type { ReactNode } from "react";
import {
  createContext,
  Suspense,
  use,
  useId,
  useImperativeHandle,
  useState,
  useSyncExternalStore,
} from "react";
import { View } from "react-native";
import { dismissNativeHoldMenu, NativeParts } from "./native/HoldMenuNativeView.js";
import type { NativeHoldMenuHandle } from "./native/HoldMenuNativeView.js";
import type {
  HoldMenuActionsProps,
  HoldMenuContentProps,
  HoldMenuContextValue,
  HoldMenuGroupProps,
  HoldMenuItemIconProps,
  HoldMenuItemProps,
  HoldMenuItemTitleProps,
  HoldMenuMoreReactionsProps,
  HoldMenuReactionProps,
  HoldMenuReactionsProps,
  HoldMenuRootProps,
  HoldMenuTriggerProps,
} from "./types.js";
import { itemTitleText } from "./types.js";

// Native owns the menu; this store only mirrors its events so `Content` mounts while a hold
// is live and `isOpen` readers re-render, without re-rendering the Root's subtree.
function createRootStore() {
  let holdToken: number | null = null;
  let isOpen = false;
  let handle: NativeHoldMenuHandle | null = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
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
      emit();
    },
    opened() {
      isOpen = true;
      emit();
    },
    closed() {
      holdToken = null;
      isOpen = false;
      emit();
    },
    // Stable ref callback. Its cleanup runs on unmount and when an `<Activity>` hides the
    // trigger, so a menu can never outlive the row that opened it.
    attach(next: NativeHoldMenuHandle | null) {
      handle = next;
      return () => {
        if (handle === next) handle = null;
        if (next !== null && (holdToken !== null || isOpen)) {
          next.close().catch(() => false);
        }
      };
    },
    open: (): Promise<boolean> => (handle === null ? Promise.resolve(false) : handle.open()),
    close: (): Promise<boolean> => (handle === null ? Promise.resolve(false) : handle.close()),
  };
}

type RootStore = ReturnType<typeof createRootStore>;

interface RootContextValue {
  store: RootStore;
  attachTrigger: RootStore["attach"];
  holdStarted: RootStore["holdStarted"];
  menuId: string;
  recyclingKey: string | undefined;
  onOpenChange: ((open: boolean) => void) | undefined;
}

const RootContext = createContext<RootContextValue | null>(null);

type Scope = "content" | "reactions" | "actions" | "item";
const ScopeContext = createContext<Scope | null>(null);

function useRoot(part: string): RootContextValue {
  const root = use(RootContext);
  if (root === null) {
    throw new Error(`[expo-hold-menu] <HoldMenu.${part}> must be inside <HoldMenu.Root>.`);
  }
  return root;
}

function useScope(part: string, parent: string, ...allowed: Scope[]): void {
  const scope = use(ScopeContext);
  if (scope === null || !allowed.includes(scope)) {
    throw new Error(`[expo-hold-menu] <HoldMenu.${part}> must be inside <HoldMenu.${parent}>.`);
  }
}

const returnNull = () => null;
const returnFalse = () => false;

// Part views carry props and events only; they take no space in the caller's layout.
const PART_STYLE = { position: "absolute", width: 0, height: 0 } as const;

// MARK: - Public hook & global dismiss

export function useHoldMenu(): HoldMenuContextValue {
  const { store } = useRoot("Root (useHoldMenu)");
  const isOpen = useSyncExternalStore(store.subscribe, store.getIsOpen, returnFalse);
  return { isOpen, open: store.open, close: store.close };
}

export function dismissHoldMenu(): Promise<boolean> {
  return dismissNativeHoldMenu();
}

// MARK: - Parts

function HoldMenuRoot({ recyclingKey, onOpenChange, ref, children }: HoldMenuRootProps): ReactNode {
  const menuId = useId();
  const [store] = useState(createRootStore);
  useImperativeHandle(ref, () => ({ open: store.open, close: store.close }), [store]);
  const { attach: attachTrigger, holdStarted } = store;
  return (
    <RootContext value={{ store, attachTrigger, holdStarted, menuId, recyclingKey, onOpenChange }}>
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

function HoldMenuTrigger({ disabled = false, style, children, ...viewProps }: HoldMenuTriggerProps): ReactNode {
  const { store, attachTrigger, holdStarted, menuId, recyclingKey, onOpenChange } = useRoot("Trigger");
  const content =
    typeof children === "function" ? <TriggerRenderChildren render={children} store={store} /> : children;

  if (NativeParts === null) {
    return (
      <View {...viewProps} style={style}>
        {content}
      </View>
    );
  }

  return (
    <NativeParts.Trigger
      {...viewProps}
      disabled={disabled}
      menuId={menuId}
      onClose={() => {
        store.closed();
        onOpenChange?.(false);
      }}
      onHoldStart={holdStarted}
      onOpen={() => {
        store.opened();
        onOpenChange?.(true);
      }}
      recyclingKey={recyclingKey}
      ref={attachTrigger}
      style={style}
    >
      {content}
    </NativeParts.Trigger>
  );
}
HoldMenuTrigger.displayName = "HoldMenu.Trigger";

function HoldMenuContent({ align = "start", testID, children }: HoldMenuContentProps): ReactNode {
  const { store, menuId } = useRoot("Content");
  const token = useSyncExternalStore(store.subscribe, store.getHoldToken, returnNull);
  if (token === null || NativeParts === null) return null;
  // The boundary sits outside the native view so the trigger only ever sees complete content.
  return (
    <Suspense fallback={null} key={token}>
      <NativeParts.Content align={align} menuId={menuId} rowTestID={testID} style={PART_STYLE} token={token}>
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

function HoldMenuMoreReactions({
  onSelect,
  onPress,
  accessibilityLabel,
  testID,
}: HoldMenuMoreReactionsProps): ReactNode {
  useScope("MoreReactions", "Reactions", "reactions");
  if (NativeParts === null) return null;
  return (
    <NativeParts.MoreReactions
      customPicker={onPress !== undefined}
      label={accessibilityLabel}
      onPress={() => {
        onPress?.();
      }}
      onSelect={(event) => {
        onSelect?.(event.nativeEvent.emoji);
      }}
      rowTestID={testID}
      systemPicker={onSelect !== undefined}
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
  return <NativeParts.Group>{children}</NativeParts.Group>;
}
HoldMenuGroup.displayName = "HoldMenu.Group";

function HoldMenuItem({
  onSelect,
  destructive = false,
  disabled = false,
  testID,
  children,
}: HoldMenuItemProps): ReactNode {
  useScope("Item", "Actions", "actions");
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

function HoldMenuItemIcon({ ios, android }: HoldMenuItemIconProps): ReactNode {
  useScope("ItemIcon", "Item", "item");
  if (NativeParts === null) return null;
  return (
    <NativeParts.ItemIcon
      androidAutoMirrored={android?.autoMirrored}
      androidFontFamily={android?.fontFamily}
      androidGlyph={android?.glyph}
      sf={ios}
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
  MoreReactions: HoldMenuMoreReactions,
  Actions: HoldMenuActions,
  Group: HoldMenuGroup,
  Item: HoldMenuItem,
  ItemTitle: HoldMenuItemTitle,
  ItemIcon: HoldMenuItemIcon,
} as const;

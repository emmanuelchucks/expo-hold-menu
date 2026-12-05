import type { ReactNode } from "react";
import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { StyleSheet, View } from "react-native";
import type { ViewStyle } from "react-native";
import {
  dismissNativeHoldMenu,
  NativeHoldMenuView,
  warnMissingNativeOnce,
} from "./native/HoldMenuNativeView.js";
import type {
  NativeActionItemRecord,
  NativeGroupRecord,
  NativeHoldMenuHandle,
  NativeMenuPayload,
  NativePickEvent,
  NativeReactionItemRecord,
  NativeReactionsRecord,
} from "./native/HoldMenuNativeView.js";
import type {
  HoldMenuActionsProps,
  HoldMenuAndroidIcon,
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

// MARK: - Per-Root External Store (zero Root re-renders on open/close)

interface ActiveCallbacks {
  actions: Array<() => void>;
  reactions: Array<() => void>;
  moreSelect: ((emoji: string) => void) | null;
  morePress: (() => void) | null;
}

interface RootStore {
  getHoldToken: () => number | null;
  getIsOpen: () => boolean;
  subscribeHold: (listener: () => void) => () => void;
  subscribeOpen: (listener: () => void) => () => void;
  attachNative: (handle: NativeHoldMenuHandle | null) => void;
  setOpenChangeHandler: (handler: (open: boolean) => void) => void;
  open: (options?: HoldMenuOpenOptions) => Promise<boolean>;
  close: () => Promise<boolean>;
  handleNativeHoldStart: (token: number) => void;
  handleNativeOpen: () => void;
  handleNativePick: (event: NativePickEvent) => void;
  handleNativeClose: () => void;
  present: (token: number, payload: NativeMenuPayload, callbacks: ActiveCallbacks) => void;
  cancelHold: (token: number) => void;
  hasHandledToken: (token: number) => boolean;
  markContentMounted: (token: number) => void;
  hasContentMounted: (token: number) => boolean;
  handleUnmountOrHide: () => void;
}

function createRootStore(): RootStore {
  let holdToken: number | null = null;
  let isOpen = false;
  let handledToken: number | null = null;
  let mountedContentToken: number | null = null;
  let nativeHandle: NativeHoldMenuHandle | null = null;
  let callbacks: ActiveCallbacks | null = null;
  let onOpenChange: (open: boolean) => void = () => {};

  const holdListeners = new Set<() => void>();
  const openListeners = new Set<() => void>();

  const emitHold = () => {
    for (const listener of holdListeners) listener();
  };
  const emitOpen = () => {
    for (const listener of openListeners) listener();
  };

  return {
    getHoldToken: () => holdToken,
    getIsOpen: () => isOpen,
    subscribeHold: (listener) => {
      holdListeners.add(listener);
      return () => {
        holdListeners.delete(listener);
      };
    },
    subscribeOpen: (listener) => {
      openListeners.add(listener);
      return () => {
        openListeners.delete(listener);
      };
    },
    attachNative: (handle) => {
      nativeHandle = handle;
    },
    setOpenChangeHandler: (handler) => {
      onOpenChange = handler;
    },
    open: async (_options?: HoldMenuOpenOptions) => {
      if (nativeHandle === null) return false;
      return nativeHandle.open();
    },
    close: async () => {
      if (nativeHandle === null) return false;
      return nativeHandle.close();
    },
    handleNativeHoldStart: (token) => {
      holdToken = token;
      handledToken = null;
      callbacks = null;
      emitHold();
    },
    handleNativeOpen: () => {
      if (!isOpen) {
        isOpen = true;
        emitOpen();
        onOpenChange(true);
      }
    },
    handleNativePick: (event) => {
      const current = callbacks;
      if (current === null) return;
      switch (event.kind) {
        case "reaction":
          current.reactions[event.index]?.();
          break;
        case "emoji":
          current.moreSelect?.(event.emoji);
          break;
        case "action":
          current.actions[event.index]?.();
          break;
        case "more":
          current.morePress?.();
          break;
      }
    },
    handleNativeClose: () => {
      const wasOpen = isOpen;
      callbacks = null;
      handledToken = null;
      if (holdToken !== null) {
        holdToken = null;
        emitHold();
      }
      if (wasOpen) {
        isOpen = false;
        emitOpen();
        onOpenChange(false);
      }
    },
    present: (token, payload, nextCallbacks) => {
      if (holdToken !== token) return;
      callbacks = nextCallbacks;
      if (handledToken === token) return;
      handledToken = token;
      void nativeHandle?.present(payload);
    },
    cancelHold: (token) => {
      if (holdToken !== token || handledToken === token) return;
      handledToken = token;
      callbacks = null;
      void nativeHandle?.cancelHold(token);
    },
    hasHandledToken: (token) => handledToken === token,
    markContentMounted: (token) => {
      mountedContentToken = token;
    },
    hasContentMounted: (token) => mountedContentToken === token,
    handleUnmountOrHide: () => {
      if (holdToken !== null || isOpen) {
        const handle = nativeHandle;
        const wasOpen = isOpen;
        callbacks = null;
        handledToken = null;
        holdToken = null;
        isOpen = false;
        emitHold();
        if (wasOpen) {
          emitOpen();
          onOpenChange(false);
        }
        void handle?.close();
      }
    },
  };
}

// MARK: - Collector Structures (effect-only registration, zero render-phase mutations)

interface CollectedReactionEntry {
  emoji: string;
  selected: boolean;
  accessibilityLabel: string | undefined;
  testID: string | undefined;
  onSelect: () => void;
}

interface CollectedMoreEntry {
  hasSelect: boolean;
  hasPress: boolean;
  accessibilityLabel: string;
  testID: string | undefined;
  onSelect: ((emoji: string) => void) | null;
  onPress: (() => void) | null;
}

interface ReactionsCollector {
  items: CollectedReactionEntry[];
  more: CollectedMoreEntry | null;
  getAccessibilityLabel: () => string | undefined;
  setAccessibilityLabel: (label: string | undefined) => void;
  registerReaction: (entry: CollectedReactionEntry) => () => void;
  registerMore: (entry: CollectedMoreEntry) => () => void;
}

function createReactionsCollector(): ReactionsCollector {
  const items: CollectedReactionEntry[] = [];
  let accessibilityLabel: string | undefined;
  const collector: ReactionsCollector = {
    items,
    more: null,
    getAccessibilityLabel: () => accessibilityLabel,
    setAccessibilityLabel: (label) => {
      accessibilityLabel = label;
    },
    registerReaction: (entry) => {
      items.push(entry);
      return () => {
        const idx = items.indexOf(entry);
        if (idx >= 0) items.splice(idx, 1);
      };
    },
    registerMore: (entry) => {
      collector.more = entry;
      return () => {
        if (collector.more === entry) collector.more = null;
      };
    },
  };
  return collector;
}

interface CollectedIcon {
  ios?: string | undefined;
  android?: HoldMenuAndroidIcon | undefined;
}

interface CollectedActionEntry {
  title: string;
  iosIcon: string | undefined;
  androidFontFamily: string | undefined;
  androidGlyph: string | undefined;
  androidAutoMirrored: boolean | undefined;
  destructive: boolean;
  disabled: boolean;
  testID: string | undefined;
  onSelect: () => void;
}

type ActionsNode =
  | { kind: "item"; item: CollectedActionEntry }
  | { kind: "group"; items: CollectedActionEntry[] };

interface ActionsCollector {
  nodes: ActionsNode[];
  getAccessibilityLabel: () => string | undefined;
  setAccessibilityLabel: (label: string | undefined) => void;
  registerItem: (item: CollectedActionEntry) => () => void;
  registerGroup: (items: CollectedActionEntry[]) => () => void;
}

function createActionsCollector(): ActionsCollector {
  const nodes: ActionsNode[] = [];
  let accessibilityLabel: string | undefined;
  return {
    nodes,
    getAccessibilityLabel: () => accessibilityLabel,
    setAccessibilityLabel: (label) => {
      accessibilityLabel = label;
    },
    registerItem: (item) => {
      const node: ActionsNode = { kind: "item", item };
      nodes.push(node);
      return () => {
        const idx = nodes.indexOf(node);
        if (idx >= 0) nodes.splice(idx, 1);
      };
    },
    registerGroup: (items) => {
      const node: ActionsNode = { kind: "group", items };
      nodes.push(node);
      return () => {
        const idx = nodes.indexOf(node);
        if (idx >= 0) nodes.splice(idx, 1);
      };
    },
  };
}

interface GroupCollector {
  items: CollectedActionEntry[];
  registerItem: (item: CollectedActionEntry) => () => void;
}

function createGroupCollector(): GroupCollector {
  const items: CollectedActionEntry[] = [];
  return {
    items,
    registerItem: (item) => {
      items.push(item);
      return () => {
        const idx = items.indexOf(item);
        if (idx >= 0) items.splice(idx, 1);
      };
    },
  };
}

interface ItemCollector {
  getTitle: () => string;
  getIcon: () => CollectedIcon | null;
  setTitle: (title: string) => void;
  setIcon: (icon: CollectedIcon | null) => void;
  linkEntry: (entry: CollectedActionEntry) => () => void;
}

function createItemCollector(): ItemCollector {
  let title = "";
  let icon: CollectedIcon | null = null;
  let linkedEntry: CollectedActionEntry | null = null;
  return {
    getTitle: () => title,
    getIcon: () => icon,
    setTitle: (nextTitle) => {
      title = nextTitle;
      if (linkedEntry !== null) {
        linkedEntry.title = nextTitle;
      }
    },
    setIcon: (nextIcon) => {
      icon = nextIcon;
      if (linkedEntry !== null) {
        linkedEntry.iosIcon = nextIcon?.ios;
        linkedEntry.androidFontFamily = nextIcon?.android?.fontFamily;
        linkedEntry.androidGlyph = nextIcon?.android?.glyph;
        linkedEntry.androidAutoMirrored = nextIcon?.android?.autoMirrored;
      }
    },
    linkEntry: (entry) => {
      linkedEntry = entry;
      return () => {
        if (linkedEntry === entry) linkedEntry = null;
      };
    },
  };
}

interface ContentCollector {
  reactions: ReactionsCollector | null;
  actions: ActionsCollector | null;
  registerReactions: (collector: ReactionsCollector) => () => void;
  registerActions: (collector: ActionsCollector) => () => void;
}

function createContentCollector(): ContentCollector {
  const content: ContentCollector = {
    reactions: null,
    actions: null,
    registerReactions: (reactions) => {
      content.reactions = reactions;
      return () => {
        if (content.reactions === reactions) content.reactions = null;
      };
    },
    registerActions: (actions) => {
      content.actions = actions;
      return () => {
        if (content.actions === actions) content.actions = null;
      };
    },
  };
  return content;
}

// MARK: - Contexts

interface RootContextValue {
  store: RootStore;
  recyclingKey: string | undefined;
}

const RootContext = createContext<RootContextValue | null>(null);
const ContentCollectorContext = createContext<ContentCollector | null>(null);
const ReactionsCollectorContext = createContext<ReactionsCollector | null>(null);
const ActionsCollectorContext = createContext<ActionsCollector | null>(null);
const GroupCollectorContext = createContext<GroupCollector | null>(null);
const ItemCollectorContext = createContext<ItemCollector | null>(null);

function extractText(node: ReactNode): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  return "";
}

// MARK: - Public Hook & Global Dismiss

export function useHoldMenu(): HoldMenuContextValue {
  const ctx = useContext(RootContext);
  const store = ctx?.store ?? null;

  const isOpen = useSyncExternalStore(
    store ? store.subscribeOpen : noopSubscribe,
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

export function dismissHoldMenu(): Promise<boolean> {
  return dismissNativeHoldMenu();
}

// MARK: - Compound Parts

function ContentPresenceGuard({ store }: { store: RootStore }): null {
  const holdToken = useSyncExternalStore(store.subscribeHold, store.getHoldToken, returnNull);

  useEffect(() => {
    if (
      holdToken !== null &&
      !store.hasHandledToken(holdToken) &&
      !store.hasContentMounted(holdToken)
    ) {
      store.cancelHold(holdToken);
    }
  }, [holdToken, store]);

  return null;
}

const returnNull = () => null;

function HoldMenuRoot({ recyclingKey, onOpenChange, ref, children }: HoldMenuRootProps): ReactNode {
  const [store] = useState(createRootStore);
  const onOpenChangeRef = useRef(onOpenChange);

  useLayoutEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  useLayoutEffect(() => {
    store.setOpenChangeHandler((open) => {
      onOpenChangeRef.current?.(open);
    });
  }, [store]);

  useImperativeHandle(
    ref,
    () => ({
      open: store.open,
      close: store.close,
    }),
    [store],
  );

  useEffect(() => {
    return () => {
      store.handleUnmountOrHide();
    };
  }, [store]);

  return (
    <RootContext value={{ store, recyclingKey }}>
      {children}
      <ContentPresenceGuard store={store} />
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
  const isOpen = useSyncExternalStore(store.subscribeOpen, store.getIsOpen, returnFalse);
  return render({ isOpen, open: store.open });
}

const OUTER_LAYOUT_KEYS = new Set([
  "alignSelf",
  "aspectRatio",
  "bottom",
  "display",
  "end",
  "flex",
  "flexBasis",
  "flexGrow",
  "flexShrink",
  "height",
  "inset",
  "insetBlock",
  "insetBlockEnd",
  "insetBlockStart",
  "insetInline",
  "insetInlineEnd",
  "insetInlineStart",
  "left",
  "margin",
  "marginBlock",
  "marginBlockEnd",
  "marginBlockStart",
  "marginBottom",
  "marginEnd",
  "marginHorizontal",
  "marginInline",
  "marginInlineEnd",
  "marginInlineStart",
  "marginLeft",
  "marginRight",
  "marginStart",
  "marginTop",
  "marginVertical",
  "maxHeight",
  "maxWidth",
  "minHeight",
  "minWidth",
  "position",
  "right",
  "start",
  "top",
  "transform",
  "transformOrigin",
  "width",
  "zIndex",
]);

function outerConstrainsHeight(outer: Record<string, unknown> | undefined): boolean {
  if (!outer) return false;
  return (
    outer.height !== undefined ||
    outer.minHeight !== undefined ||
    outer.aspectRatio !== undefined ||
    (typeof outer.flex === "number" && outer.flex > 0) ||
    (typeof outer.flexGrow === "number" && outer.flexGrow > 0) ||
    outer.inset !== undefined ||
    outer.insetBlock !== undefined ||
    (outer.top !== undefined && outer.bottom !== undefined) ||
    (outer.insetBlockStart !== undefined && outer.insetBlockEnd !== undefined)
  );
}

function splitTriggerStyle(
  style: HoldMenuTriggerProps["style"],
): {
  outerStyle: ViewStyle | undefined;
  innerStyle: ViewStyle | undefined;
  fillHeight: boolean;
} {
  const flat = StyleSheet.flatten(style) as Record<string, unknown> | undefined;
  if (!flat) return { outerStyle: undefined, innerStyle: undefined, fillHeight: false };
  let outer: Record<string, unknown> | undefined;
  let inner: Record<string, unknown> | undefined;
  for (const [key, value] of Object.entries(flat)) {
    if (value === undefined) continue;
    if (OUTER_LAYOUT_KEYS.has(key)) {
      (outer ??= {})[key] = value;
    } else {
      (inner ??= {})[key] = value;
    }
  }
  return {
    outerStyle: outer as ViewStyle | undefined,
    innerStyle: inner as ViewStyle | undefined,
    fillHeight: outerConstrainsHeight(outer),
  };
}

function HoldMenuTrigger({
  disabled = false,
  className: _className,
  tabIndex: _tabIndex,
  style,
  children,
  ...viewProps
}: HoldMenuTriggerProps): ReactNode {
  const ctx = useContext(RootContext);
  const store = ctx?.store ?? null;

  useEffect(() => {
    if (NativeHoldMenuView === null) {
      warnMissingNativeOnce();
    }
  }, []);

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

  if (NativeHoldMenuView === null || store === null) {
    return (
      <View {...viewProps} style={style}>
        {content}
      </View>
    );
  }

  // Keep layout & transform styles on the native wrapper, and move visual/box styles
  // (backgroundColor, border*, padding*, shadow*, elevation, opacity) onto an inner view
  // so press-shrink, lifted snapshot capture, and source hiding always include them.
  const { outerStyle, innerStyle, fillHeight } = splitTriggerStyle(style);

  return (
    <NativeHoldMenuView
      {...viewProps}
      disabled={disabled}
      onClose={() => {
        store.handleNativeClose();
      }}
      onHoldStart={(event) => {
        store.handleNativeHoldStart(event.nativeEvent.token);
      }}
      onOpen={() => {
        store.handleNativeOpen();
      }}
      onPick={(event) => {
        store.handleNativePick(event.nativeEvent);
      }}
      recyclingKey={ctx?.recyclingKey}
      ref={(handle) => {
        store.attachNative(handle);
      }}
      style={outerStyle}
    >
      {innerStyle !== undefined ? (
        <View style={fillHeight ? [{ flexGrow: 1 }, innerStyle] : innerStyle}>{content}</View>
      ) : (
        content
      )}
    </NativeHoldMenuView>
  );
}
HoldMenuTrigger.displayName = "HoldMenu.Trigger";

function HoldMenuContentCommitter({
  collector,
  store,
  holdToken,
  align,
  testID,
}: {
  collector: ContentCollector;
  store: RootStore;
  holdToken: number;
  align: "start" | "end";
  testID: string | undefined;
}): null {
  useLayoutEffect(() => {
    const groups: NativeGroupRecord[] = [];
    const actionCallbacks: Array<() => void> = [];

    if (collector.actions !== null) {
      let currentBareGroup: NativeActionItemRecord[] = [];
      const flushBare = () => {
        if (currentBareGroup.length > 0) {
          groups.push({ items: currentBareGroup });
          currentBareGroup = [];
        }
      };

      const toRecord = (entry: CollectedActionEntry): NativeActionItemRecord => {
        actionCallbacks.push(entry.onSelect);
        const record: NativeActionItemRecord = {
          title: entry.title,
          destructive: entry.destructive,
          disabled: entry.disabled,
        };
        if (entry.iosIcon !== undefined) record.iosIcon = entry.iosIcon;
        if (entry.androidFontFamily !== undefined) {
          record.androidFontFamily = entry.androidFontFamily;
        }
        if (entry.androidGlyph !== undefined) record.androidGlyph = entry.androidGlyph;
        if (entry.androidAutoMirrored !== undefined) {
          record.androidAutoMirrored = entry.androidAutoMirrored;
        }
        if (entry.testID !== undefined) record.testID = entry.testID;
        return record;
      };

      for (const node of collector.actions.nodes) {
        if (node.kind === "item") {
          currentBareGroup.push(toRecord(node.item));
        } else {
          flushBare();
          if (node.items.length > 0) {
            groups.push({ items: node.items.map(toRecord) });
          }
        }
      }
      flushBare();
    }

    let reactionsRecord: NativeReactionsRecord | null = null;
    const reactionCallbacks: Array<() => void> = [];
    let moreSelect: ((emoji: string) => void) | null = null;
    let morePress: (() => void) | null = null;

    if (collector.reactions !== null) {
      const reactionItems: NativeReactionItemRecord[] = collector.reactions.items.map((entry) => {
        reactionCallbacks.push(entry.onSelect);
        const itemRecord: NativeReactionItemRecord = {
          emoji: entry.emoji,
          selected: entry.selected,
        };
        if (entry.accessibilityLabel !== undefined) {
          itemRecord.accessibilityLabel = entry.accessibilityLabel;
        }
        if (entry.testID !== undefined) itemRecord.testID = entry.testID;
        return itemRecord;
      });

      const more = collector.reactions.more;
      let moreMode: NativeReactionsRecord["moreMode"] = "none";
      if (more !== null) {
        if (more.hasSelect) {
          moreMode = "native";
          moreSelect = more.onSelect;
          morePress = more.onPress;
        } else if (more.hasPress) {
          moreMode = "callback";
          morePress = more.onPress;
        }
      }

      if (reactionItems.length > 0 || moreMode !== "none") {
        const reactionsA11y = collector.reactions.getAccessibilityLabel();
        reactionsRecord = {
          items: reactionItems,
          moreMode,
          hasMoreFallback: more !== null && more.hasSelect && more.hasPress,
        };
        if (reactionsA11y !== undefined) reactionsRecord.accessibilityLabel = reactionsA11y;
        if (more?.accessibilityLabel !== undefined) {
          reactionsRecord.moreAccessibilityLabel = more.accessibilityLabel;
        }
        if (more?.testID !== undefined) reactionsRecord.moreTestID = more.testID;
      }
    }

    if (groups.length === 0 && reactionsRecord === null) {
      store.cancelHold(holdToken);
      return;
    }

    const actionsA11y = collector.actions?.getAccessibilityLabel();
    const payload: NativeMenuPayload = {
      token: holdToken,
      align,
      groups,
    };
    if (testID !== undefined) payload.testID = testID;
    if (actionsA11y !== undefined) payload.actionsAccessibilityLabel = actionsA11y;
    if (reactionsRecord !== null) payload.reactions = reactionsRecord;

    store.present(holdToken, payload, {
      actions: actionCallbacks,
      reactions: reactionCallbacks,
      moreSelect,
      morePress,
    });
  }, [align, collector, holdToken, store, testID]);

  return null;
}

function HoldMenuContentBody({
  store,
  holdToken,
  align,
  testID,
  children,
}: {
  store: RootStore;
  holdToken: number;
  align: "start" | "end";
  testID: string | undefined;
  children: ReactNode;
}): ReactNode {
  const [collector] = useState(createContentCollector);

  useLayoutEffect(() => {
    store.markContentMounted(holdToken);
  }, [holdToken, store]);

  return (
    <ContentCollectorContext value={collector}>
      <Suspense fallback={null}>
        {children}
        <HoldMenuContentCommitter
          align={align}
          collector={collector}
          holdToken={holdToken}
          store={store}
          testID={testID}
        />
      </Suspense>
    </ContentCollectorContext>
  );
}

function HoldMenuContent({
  align = "start",
  testID,
  children,
}: HoldMenuContentProps): ReactNode {
  const ctx = useContext(RootContext);
  const store = ctx?.store ?? null;

  const holdToken = useSyncExternalStore(
    store ? store.subscribeHold : noopSubscribe,
    store ? store.getHoldToken : returnNull,
    returnNull,
  );

  if (store === null || holdToken === null) {
    return null;
  }

  return (
    <HoldMenuContentBody
      align={align}
      holdToken={holdToken}
      key={holdToken}
      store={store}
      testID={testID}
    >
      {children}
    </HoldMenuContentBody>
  );
}
HoldMenuContent.displayName = "HoldMenu.Content";

function HoldMenuReactions({ accessibilityLabel, children }: HoldMenuReactionsProps): ReactNode {
  const contentCollector = useContext(ContentCollectorContext);
  const [collector] = useState(createReactionsCollector);

  useLayoutEffect(() => {
    collector.setAccessibilityLabel(accessibilityLabel);
  }, [accessibilityLabel, collector]);

  useLayoutEffect(() => {
    if (contentCollector === null) return;
    return contentCollector.registerReactions(collector);
  }, [collector, contentCollector]);

  return <ReactionsCollectorContext value={collector}>{children}</ReactionsCollectorContext>;
}
HoldMenuReactions.displayName = "HoldMenu.Reactions";

function HoldMenuReaction({
  emoji,
  onSelect,
  selected = false,
  accessibilityLabel,
  testID,
}: HoldMenuReactionProps): null {
  const reactionsCollector = useContext(ReactionsCollectorContext);
  const onSelectRef = useRef(onSelect);

  useLayoutEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useLayoutEffect(() => {
    if (reactionsCollector === null) return;
    return reactionsCollector.registerReaction({
      emoji,
      selected,
      accessibilityLabel,
      testID,
      onSelect: () => {
        onSelectRef.current();
      },
    });
  }, [accessibilityLabel, emoji, reactionsCollector, selected, testID]);

  return null;
}
HoldMenuReaction.displayName = "HoldMenu.Reaction";

function HoldMenuMoreReactions({
  onSelect,
  onPress,
  accessibilityLabel,
  testID,
}: HoldMenuMoreReactionsProps): null {
  const reactionsCollector = useContext(ReactionsCollectorContext);
  const hasSelect = typeof onSelect === "function";
  const hasPress = typeof onPress === "function";
  const onSelectRef = useRef(onSelect);
  const onPressRef = useRef(onPress);

  useLayoutEffect(() => {
    onSelectRef.current = onSelect;
    onPressRef.current = onPress;
  }, [onPress, onSelect]);

  useLayoutEffect(() => {
    if (reactionsCollector === null) return;
    return reactionsCollector.registerMore({
      hasSelect,
      hasPress,
      accessibilityLabel,
      testID,
      onSelect: hasSelect
        ? (emoji) => {
            onSelectRef.current?.(emoji);
          }
        : null,
      onPress: hasPress
        ? () => {
            onPressRef.current?.();
          }
        : null,
    });
  }, [accessibilityLabel, hasPress, hasSelect, reactionsCollector, testID]);

  return null;
}
HoldMenuMoreReactions.displayName = "HoldMenu.MoreReactions";

function HoldMenuActions({ accessibilityLabel, children }: HoldMenuActionsProps): ReactNode {
  const contentCollector = useContext(ContentCollectorContext);
  const [collector] = useState(createActionsCollector);

  useLayoutEffect(() => {
    collector.setAccessibilityLabel(accessibilityLabel);
  }, [accessibilityLabel, collector]);

  useLayoutEffect(() => {
    if (contentCollector === null) return;
    return contentCollector.registerActions(collector);
  }, [collector, contentCollector]);

  return <ActionsCollectorContext value={collector}>{children}</ActionsCollectorContext>;
}
HoldMenuActions.displayName = "HoldMenu.Actions";

function HoldMenuGroup({ children }: HoldMenuGroupProps): ReactNode {
  const actionsCollector = useContext(ActionsCollectorContext);
  const [collector] = useState(createGroupCollector);

  useLayoutEffect(() => {
    if (actionsCollector === null) return;
    return actionsCollector.registerGroup(collector.items);
  }, [actionsCollector, collector]);

  return <GroupCollectorContext value={collector}>{children}</GroupCollectorContext>;
}
HoldMenuGroup.displayName = "HoldMenu.Group";

function HoldMenuItem({
  onSelect,
  destructive = false,
  disabled = false,
  testID,
  children,
}: HoldMenuItemProps): ReactNode {
  const groupCollector = useContext(GroupCollectorContext);
  const actionsCollector = useContext(ActionsCollectorContext);
  const [itemCollector] = useState(createItemCollector);
  const onSelectRef = useRef(onSelect);

  useLayoutEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useLayoutEffect(() => {
    const icon = itemCollector.getIcon();
    const entry: CollectedActionEntry = {
      title: itemCollector.getTitle(),
      iosIcon: icon?.ios,
      androidFontFamily: icon?.android?.fontFamily,
      androidGlyph: icon?.android?.glyph,
      androidAutoMirrored: icon?.android?.autoMirrored,
      destructive,
      disabled,
      testID,
      onSelect: () => {
        onSelectRef.current();
      },
    };
    const unlink = itemCollector.linkEntry(entry);

    const unregister =
      groupCollector !== null
        ? groupCollector.registerItem(entry)
        : actionsCollector !== null
          ? actionsCollector.registerItem(entry)
          : undefined;

    return () => {
      unlink();
      unregister?.();
    };
  }, [actionsCollector, destructive, disabled, groupCollector, itemCollector, testID]);

  return <ItemCollectorContext value={itemCollector}>{children}</ItemCollectorContext>;
}
HoldMenuItem.displayName = "HoldMenu.Item";

function HoldMenuItemTitle({ children }: HoldMenuItemTitleProps): null {
  const itemCollector = useContext(ItemCollectorContext);
  const text = extractText(children);
  const hasNonTextChildren =
    text === "" &&
    children !== undefined &&
    children !== null &&
    children !== false &&
    children !== "";

  useLayoutEffect(() => {
    if (__DEV__ && hasNonTextChildren) {
      console.warn(
        "[expo-hold-menu] <HoldMenu.ItemTitle> expects string or number children on iOS and Android; non-text elements render an empty title.",
      );
    }
    if (itemCollector === null) return;
    itemCollector.setTitle(text);
    return () => {
      itemCollector.setTitle("");
    };
  }, [hasNonTextChildren, itemCollector, text]);

  return null;
}
HoldMenuItemTitle.displayName = "HoldMenu.ItemTitle";

function HoldMenuItemIcon({ ios, android }: HoldMenuItemIconProps): null {
  const itemCollector = useContext(ItemCollectorContext);
  const androidFontFamily = android?.fontFamily;
  const androidGlyph = android?.glyph;
  const androidAutoMirrored = android?.autoMirrored;

  useLayoutEffect(() => {
    if (itemCollector === null) return;
    itemCollector.setIcon({
      ios,
      android:
        androidFontFamily !== undefined && androidGlyph !== undefined
          ? {
              fontFamily: androidFontFamily,
              glyph: androidGlyph,
              autoMirrored: androidAutoMirrored,
            }
          : undefined,
    });
    return () => {
      itemCollector.setIcon(null);
    };
  }, [androidAutoMirrored, androidFontFamily, androidGlyph, ios, itemCollector]);

  return null;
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

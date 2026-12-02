// @vitest-environment jsdom
import React, { useImperativeHandle } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  NativeHoldMenuHandle,
  NativeHoldMenuViewProps,
} from "../../packages/expo-hold-menu/src/native/HoldMenuNativeView";

type RecordedView = {
  props: NativeHoldMenuViewProps;
  calls: {
    open: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    cancelHold: ReturnType<typeof vi.fn>;
    back: ReturnType<typeof vi.fn>;
    typeEmoji: ReturnType<typeof vi.fn>;
  };
};

const {
  recordedViews,
  backHandlers,
  setAccessibilityFocusSpy,
  mockPlatform,
  mockKeyboardController,
} = vi.hoisted(() => {
  const views = new Map<string, RecordedView>();
  const backSubs = new Set<() => boolean>();
  const focusSpy = vi.fn();
  const platform = { OS: "ios" as "ios" | "android" };
  const rkc = {
    visible: false,
    enabled: true,
    setEnabledCalls: [] as boolean[],
    dismissSpy: vi.fn(async () => {
      rkc.visible = false;
      for (const cb of rkc.hideListeners) cb({ height: 0 });
    }),
    hideListeners: new Set<(e: { height: number }) => void>(),
  };
  return {
    recordedViews: views,
    backHandlers: backSubs,
    setAccessibilityFocusSpy: focusSpy,
    mockPlatform: platform,
    mockKeyboardController: rkc,
  };
});

vi.mock("react-native", () => {
  const View = React.forwardRef<HTMLDivElement, Record<string, unknown>>((props, ref) =>
    React.createElement("div", { ref, "data-rn": "View", ...props }),
  );
  const Pressable = React.forwardRef<HTMLButtonElement, Record<string, unknown>>(
    ({ style, children, onPress, accessibilityActions, onAccessibilityAction, ...rest }, ref) => {
      const state = { pressed: true };
      const resolvedStyle = typeof style === "function" ? style(state) : style;
      const resolvedChildren = typeof children === "function" ? children(state) : children;
      return React.createElement(
        "button",
        {
          ref,
          type: "button",
          "data-rn": "Pressable",
          "data-pressed-style": JSON.stringify(resolvedStyle ?? null),
          "data-a11y-actions": JSON.stringify(accessibilityActions ?? []),
          onClick: onPress,
          onDoubleClick: () =>
            (onAccessibilityAction as ((e: { nativeEvent: { actionName: string } }) => void) | undefined)?.({
              nativeEvent: { actionName: "holdMenu" },
            }),
          ...rest,
        },
        resolvedChildren as React.ReactNode,
      );
    },
  );
  return {
    View,
    Pressable,
    Text: (props: Record<string, unknown>) => React.createElement("span", props),
    Platform: mockPlatform,
    I18nManager: { isRTL: false },
    StyleSheet: { flatten: (s: unknown) => s },
    processColor: (c: unknown) => (typeof c === "string" ? 0xff112233 : c),
    Keyboard: {
      isVisible: () => false,
      dismiss: vi.fn(),
    },
    AccessibilityInfo: {
      setAccessibilityFocus: setAccessibilityFocusSpy,
    },
    findNodeHandle: (target: unknown) => (target ? 42 : null),
    BackHandler: {
      addEventListener: (_event: string, cb: () => boolean) => {
        backHandlers.add(cb);
        return {
          remove: () => {
            backHandlers.delete(cb);
          },
        };
      },
    },
  };
});

vi.mock("expo-modules-core", () => {
  const FakeNativeView = (props: NativeHoldMenuViewProps) => {
    const calls = React.useMemo(
      () => ({
        open: vi.fn(async () => true),
        close: vi.fn(async () => true),
        cancelHold: vi.fn(async () => undefined),
        back: vi.fn(async () => undefined),
        typeEmoji: vi.fn(async () => undefined),
      }),
      [],
    );

    useImperativeHandle(
      props.ref as React.Ref<NativeHoldMenuHandle>,
      () => calls,
      [calls],
    );

    recordedViews.set(props.itemKey, { props, calls });
    return React.createElement(
      "div",
      { "data-native-hold-menu": props.itemKey },
      props.children,
    );
  };

  return {
    requireOptionalNativeModule: () => ({
      dismissAll: vi.fn(async () => true),
      closeNextAfter: vi.fn(),
    }),
    requireNativeViewManager: () => FakeNativeView,
  };
});

vi.mock("react-native-keyboard-controller", () => {
  return {
    useKeyboardController: () => {
      const [enabled, setEnabledState] = React.useState(mockKeyboardController.enabled);
      const setEnabled: React.Dispatch<React.SetStateAction<boolean>> = React.useCallback(
        (next) => {
          const val = typeof next === "function" ? next(mockKeyboardController.enabled) : next;
          mockKeyboardController.enabled = val;
          mockKeyboardController.setEnabledCalls.push(val);
          setEnabledState(val);
        },
        [],
      );
      return { enabled, setEnabled };
    },
    KeyboardController: {
      isVisible: () => mockKeyboardController.visible,
      dismiss: () => mockKeyboardController.dismissSpy(),
    },
    KeyboardEvents: {
      addListener: (_name: string, cb: (e: { height: number }) => void) => {
        mockKeyboardController.hideListeners.add(cb);
        return {
          remove: () => {
            mockKeyboardController.hideListeners.delete(cb);
          },
        };
      },
    },
  };
});

import {
  createHoldMenuController,
  HoldMenu,
  HoldMenuControllerScope,
  HoldMenuPressable,
  HoldMenuProvider,
  HoldSurface,
  useHoldMenuState,
} from "../../packages/expo-hold-menu/src/index";
import { useKeyboardControllerAdapter } from "../../packages/expo-hold-menu/src/keyboard-controller";
import type { HoldMenuHandle, HoldMenuKeyboardAdapter } from "../../packages/expo-hold-menu/src/types";

describe("expo-hold-menu native React layer", () => {
  beforeEach(() => {
    recordedViews.clear();
    backHandlers.clear();
    setAccessibilityFocusSpy.mockClear();
    mockPlatform.OS = "ios";
    mockKeyboardController.visible = false;
    mockKeyboardController.enabled = true;
    mockKeyboardController.setEnabledCalls = [];
    mockKeyboardController.dismissSpy.mockClear();
    mockKeyboardController.hideListeners.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("Layer 1A declarative: compiles payload, freezes callbacks across re-renders, resets atRest on open", () => {
    const firstReply = vi.fn();
    const secondReply = vi.fn();
    const onReact = vi.fn();
    const onClose = vi.fn();

    const makeTree = (replyFn: () => void) => (
      <HoldMenu
        actions={[
          { id: "reply", title: "Reply", icon: { ios: "arrowshape.turn.up.left", android: "reply" }, onPress: replyFn },
          {
            id: "danger",
            items: [{ id: "delete", title: "Delete", role: "destructive", onPress: vi.fn() }],
          },
        ]}
        alignment="trailing"
        itemKey="m1"
        onClose={onClose}
        reactions={{
          emojis: ["👍", "❤️"],
          selected: ["👍"],
          moreButton: "native",
          onSelect: onReact,
        }}
      >
        <div>Hello</div>
      </HoldMenu>
    );

    const { rerender } = render(makeTree(firstReply));
    const entry = recordedViews.get("m1");
    expect(entry).toBeDefined();
    expect(entry?.props.alignRight).toBe(true);
    expect(entry?.props.lazyMenu).toBe(false);
    expect(entry?.props.declarativePayload?.sections).toHaveLength(2);
    expect(entry?.props.declarativePayload?.reactions?.emojis).toEqual(["👍", "❤️"]);

    act(() => {
      recordedViews.get("m1")?.props.onHoldStart?.({
        nativeEvent: { itemKey: "m1", token: 7, frame: { x: 10, y: 20, width: 100, height: 40 } },
      });
    });
    expect(recordedViews.get("m1")?.props.atRest).toBe(true);

    act(() => {
      recordedViews.get("m1")?.props.onOpen?.({ nativeEvent: { itemKey: "m1" } });
    });
    // Pre-arms atRest back to false once open so a rapid re-hold still flips false -> true.
    expect(recordedViews.get("m1")?.props.atRest).toBe(false);

    // Re-render with a new callback while menu is open: frozen callback must still fire!
    rerender(makeTree(secondReply));

    act(() => {
      recordedViews.get("m1")?.props.onPick?.({
        nativeEvent: { itemKey: "m1", kind: "action", id: "reply" },
      });
    });
    expect(firstReply).toHaveBeenCalledTimes(1);
    expect(secondReply).not.toHaveBeenCalled();

    act(() => {
      recordedViews.get("m1")?.props.onClose?.({
        nativeEvent: { itemKey: "m1", reason: "picked" },
      });
    });
    expect(onClose).toHaveBeenCalledWith("picked");
  });

  it("Layer 1A lazy getMenu(): only evaluates on hold start and cancels on null", () => {
    const getMenu = vi.fn(() => null);
    render(
      <HoldMenu getMenu={getMenu} itemKey="m-null">
        <div>Row</div>
      </HoldMenu>,
    );

    expect(getMenu).not.toHaveBeenCalled();
    expect(recordedViews.get("m-null")?.props.lazyMenu).toBe(true);

    act(() => {
      recordedViews.get("m-null")?.props.onHoldStart?.({
        nativeEvent: { itemKey: "m-null", token: 11, frame: { x: 0, y: 0, width: 50, height: 30 } },
      });
    });

    expect(getMenu).toHaveBeenCalledTimes(1);
    expect(recordedViews.get("m-null")?.calls.cancelHold).toHaveBeenCalledTimes(1);
  });

  it("Layer 1B compound <HoldMenu.Root>: mounts only trigger at rest and compiles parts lazily", () => {
    const onCopy = vi.fn();
    const onSelect = vi.fn();

    const { container } = render(
      <HoldMenu.Root itemKey="m-compound">
        <HoldMenu.Trigger>
          <span data-testid="bubble">Bubble</span>
        </HoldMenu.Trigger>
        <HoldMenu.Reactions emojis={["🔥", "🎉"]} onSelect={onSelect} />
        <HoldMenu.Actions>
          <HoldMenu.Item id="copy" onPress={onCopy} title="Copy" />
          <HoldMenu.Section id="more" title="More">
            <HoldMenu.Item id="pin" onPress={vi.fn()} title="Pin" />
          </HoldMenu.Section>
        </HoldMenu.Actions>
      </HoldMenu.Root>,
    );

    expect(container.querySelector('[data-testid="bubble"]')?.textContent).toBe("Bubble");
    expect(recordedViews.get("m-compound")?.props.menuPayload).toBeNull();

    act(() => {
      recordedViews.get("m-compound")?.props.onHoldStart?.({
        nativeEvent: { itemKey: "m-compound", token: 3, frame: { x: 0, y: 0, width: 100, height: 40 } },
      });
    });

    const payload = recordedViews.get("m-compound")?.props.menuPayload;
    expect(payload?.token).toBe(3);
    expect(payload?.reactions?.emojis).toEqual(["🔥", "🎉"]);
    expect(payload?.sections.map((s) => s.items.map((i) => i.id))).toEqual([["copy"], ["pin"]]);

    act(() => {
      recordedViews.get("m-compound")?.props.onPick?.({
        nativeEvent: { itemKey: "m-compound", kind: "emoji", emoji: "🔥" },
      });
      recordedViews.get("m-compound")?.props.onPick?.({
        nativeEvent: { itemKey: "m-compound", kind: "action", id: "copy" },
      });
    });

    expect(onSelect).toHaveBeenCalledWith({ kind: "emoji", emoji: "🔥" });
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it("coordinates two-gate keyboard dismissal and iOS emoji keyboard pause/resume", async () => {
    let resolveDismiss!: () => void;
    const resumeSpy = vi.fn();
    const adapter: HoldMenuKeyboardAdapter = {
      isVisible: () => true,
      dismiss: () =>
        new Promise<void>((resolve) => {
          resolveDismiss = resolve;
        }),
      pauseForEmojiKeyboard: async () => resumeSpy,
    };

    render(
      <HoldMenuProvider keyboardAdapter={adapter}>
        <HoldMenu
          actions={[{ id: "copy", title: "Copy", onPress: vi.fn() }]}
          itemKey="m-kb"
          reactions={{ emojis: ["👍"], moreButton: "native", onSelect: vi.fn() }}
        >
          <div>Msg</div>
        </HoldMenu>
      </HoldMenuProvider>,
    );

    act(() => {
      recordedViews.get("m-kb")?.props.onHoldStart?.({
        nativeEvent: { itemKey: "m-kb", token: 9, frame: { x: 0, y: 0, width: 100, height: 40 } },
      });
    });
    expect(recordedViews.get("m-kb")?.props.atRest).toBe(false);

    await act(async () => {
      resolveDismiss();
      await Promise.resolve();
    });
    expect(recordedViews.get("m-kb")?.props.atRest).toBe(true);

    act(() => {
      recordedViews.get("m-kb")?.props.onOpen?.({ nativeEvent: { itemKey: "m-kb" } });
    });

    await act(async () => {
      recordedViews.get("m-kb")?.props.onEmojiKeyboard?.({ nativeEvent: { itemKey: "m-kb" } });
      await Promise.resolve();
    });
    expect(recordedViews.get("m-kb")?.calls.typeEmoji).toHaveBeenCalledTimes(1);
    expect(resumeSpy).not.toHaveBeenCalled();

    act(() => {
      recordedViews.get("m-kb")?.props.onClose?.({
        nativeEvent: { itemKey: "m-kb", reason: "dismissed" },
      });
    });
    expect(resumeSpy).toHaveBeenCalledTimes(1);
  });

  it("intercepts Android hardware BackHandler while open and cleans up on close", () => {
    mockPlatform.OS = "android";

    render(
      <HoldMenu actions={[{ id: "a", title: "A", onPress: vi.fn() }]} itemKey="m-back">
        <div>Row</div>
      </HoldMenu>,
    );

    expect(backHandlers.size).toBe(0);

    act(() => {
      recordedViews.get("m-back")?.props.onHoldStart?.({
        nativeEvent: { itemKey: "m-back", token: 1, frame: { x: 0, y: 0, width: 50, height: 30 } },
      });
      recordedViews.get("m-back")?.props.onOpen?.({ nativeEvent: { itemKey: "m-back" } });
    });
    expect(backHandlers.size).toBe(1);

    const [handler] = [...backHandlers];
    expect(handler?.()).toBe(true);
    expect(recordedViews.get("m-back")?.calls.back).toHaveBeenCalledTimes(1);

    act(() => {
      recordedViews.get("m-back")?.props.onClose?.({
        nativeEvent: { itemKey: "m-back", reason: "dismissed" },
      });
    });
    expect(backHandlers.size).toBe(0);
  });

  it("supports scoped HoldMenuController, HoldMenuPressable suppression, and HoldSurface", async () => {
    const controller = createHoldMenuController();
    const states: Array<{ activeKey: string | null; stage: string }> = [];
    controller.subscribe((s) => states.push(s));

    const onPress = vi.fn();
    const surfaceStart = vi.fn();
    const handleRef = React.createRef<HoldMenuHandle>();

    function Probe() {
      const { isHolding, isOpen } = useHoldMenuState();
      return <span data-testid="probe">{`${isHolding}:${isOpen}`}</span>;
    }

    const { container } = render(
      <HoldMenuControllerScope value={controller}>
        <HoldMenu
          actions={[{ id: "copy", title: "Copy", onPress: vi.fn() }]}
          itemKey="m-ctrl"
          ref={handleRef}
        >
          <HoldMenuPressable
            onPress={onPress}
            style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
          >
            <Probe />
          </HoldMenuPressable>
        </HoldMenu>
        <HoldSurface
          hideSourceWhileHeld
          itemKey="surf-1"
          onHoldStart={surfaceStart}
          trackFinger
        >
          <div>Surface</div>
        </HoldSurface>
      </HoldMenuControllerScope>,
    );

    const btn = container.querySelector('[data-rn="Pressable"]') as HTMLButtonElement;
    expect(btn.getAttribute("data-pressed-style")).toBe('{"opacity":0.5}');
    btn.click();
    expect(onPress).toHaveBeenCalledTimes(1);

    await act(async () => {
      expect(await controller.open("m-ctrl")).toBe(true);
    });
    expect(recordedViews.get("m-ctrl")?.calls.open).toHaveBeenCalledTimes(1);

    act(() => {
      recordedViews.get("m-ctrl")?.props.onHoldStart?.({
        nativeEvent: { itemKey: "m-ctrl", token: 5, frame: { x: 0, y: 0, width: 100, height: 40 } },
      });
    });

    expect(controller.getState()).toEqual({ activeKey: "m-ctrl", stage: "waiting" });
    expect(btn.getAttribute("data-pressed-style")).toBe('{"opacity":1}');
    btn.click();
    expect(onPress).toHaveBeenCalledTimes(1);

    act(() => {
      recordedViews.get("surf-1")?.props.onHoldStart?.({
        nativeEvent: {
          itemKey: "surf-1",
          token: 6,
          frame: { x: 12, y: 34, width: 200, height: 60 },
        },
      });
    });
    expect(surfaceStart).toHaveBeenCalledWith({
      itemKey: "surf-1",
      frame: { x: 12, y: 34, width: 200, height: 60 },
    });
    expect(states).toContainEqual({ activeKey: "m-ctrl", stage: "waiting" });
  });

  it("useKeyboardControllerAdapter pauses KeyboardProvider and restores on resume or unmount", async () => {
    let capturedAdapter: HoldMenuKeyboardAdapter | null = null;
    function Harness() {
      capturedAdapter = useKeyboardControllerAdapter();
      return null;
    }

    const { unmount } = render(<Harness />);
    expect(capturedAdapter).not.toBeNull();

    let pausePromise!: Promise<() => void>;
    act(() => {
      pausePromise = capturedAdapter!.pauseForEmojiKeyboard!();
    });
    const resume = await pausePromise;
    expect(mockKeyboardController.enabled).toBe(false);

    act(() => {
      resume();
    });
    expect(mockKeyboardController.enabled).toBe(true);

    // Pause again and unmount without calling resume: unmount cleanup must restore enabled=true!
    let pausePromise2!: Promise<() => void>;
    act(() => {
      pausePromise2 = capturedAdapter!.pauseForEmojiKeyboard!();
    });
    await pausePromise2;
    expect(mockKeyboardController.enabled).toBe(false);
    unmount();
    expect(mockKeyboardController.enabled).toBe(true);
  });

  it("resets frozen callbacks and resumes emoji keyboard on list recycling (itemKey change)", async () => {
    const resumeSpy = vi.fn();
    const actionA = vi.fn();
    const adapter: HoldMenuKeyboardAdapter = {
      isVisible: () => false,
      dismiss: async () => {},
      pauseForEmojiKeyboard: async () => resumeSpy,
    };

    const { rerender } = render(
      <HoldMenuProvider keyboardAdapter={adapter}>
        <HoldMenu actions={[{ id: "copy", title: "Copy", onPress: actionA }]} itemKey="row-a">
          <div>A</div>
        </HoldMenu>
      </HoldMenuProvider>,
    );

    act(() => {
      recordedViews.get("row-a")?.props.onHoldStart?.({
        nativeEvent: { itemKey: "row-a", token: 1, frame: { x: 0, y: 0, width: 80, height: 40 } },
      });
      recordedViews.get("row-a")?.props.onOpen?.({ nativeEvent: { itemKey: "row-a" } });
    });

    await act(async () => {
      recordedViews.get("row-a")?.props.onEmojiKeyboard?.({ nativeEvent: { itemKey: "row-a" } });
      await Promise.resolve();
    });
    expect(resumeSpy).not.toHaveBeenCalled();

    // Recycle row to itemKey="row-b" while open.
    rerender(
      <HoldMenuProvider keyboardAdapter={adapter}>
        <HoldMenu actions={[{ id: "copy", title: "Copy", onPress: vi.fn() }]} itemKey="row-b">
          <div>B</div>
        </HoldMenu>
      </HoldMenuProvider>,
    );

    expect(resumeSpy).toHaveBeenCalledTimes(1);
    // Stale pick after recycle must NOT fire row-a's callback.
    act(() => {
      recordedViews.get("row-b")?.props.onPick?.({
        nativeEvent: { itemKey: "row-a", kind: "action", id: "copy" },
      });
    });
    expect(actionA).not.toHaveBeenCalled();
  });

  it("omits nullish keys in serialized native payloads (actionsOnly & reactionsOnly)", () => {
    const assertNoNullishKeys = (value: unknown, path = "payload") => {
      if (Array.isArray(value)) {
        value.forEach((v, i) => assertNoNullishKeys(v, `${path}[${i}]`));
        return;
      }
      if (value && typeof value === "object") {
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
          expect(v, `${path}.${k} should not be null`).not.toBeNull();
          expect(v, `${path}.${k} should not be undefined`).not.toBeUndefined();
          assertNoNullishKeys(v, `${path}.${k}`);
        }
      }
    };

    const { rerender } = render(
      <HoldMenu
        actions={[{ id: "copy", title: "Copy", onPress: vi.fn() }]}
        itemKey="m-comp"
        reactions={null}
      >
        <div>Actions only</div>
      </HoldMenu>,
    );

    const actionsOnly = recordedViews.get("m-comp")?.props;
    expect(actionsOnly?.disabled).toBe(false);
    expect(actionsOnly?.declarativePayload).toBeDefined();
    expect("reactions" in (actionsOnly?.declarativePayload ?? {})).toBe(false);
    assertNoNullishKeys(actionsOnly?.declarativePayload);

    rerender(
      <HoldMenu
        actions={[]}
        itemKey="m-comp"
        reactions={{ emojis: ["👍", "❤️"], moreButton: "native", onSelect: vi.fn() }}
      >
        <div>Reactions only</div>
      </HoldMenu>,
    );

    const reactionsOnly = recordedViews.get("m-comp")?.props;
    expect(reactionsOnly?.disabled).toBe(false);
    expect(reactionsOnly?.declarativePayload?.sections).toEqual([]);
    expect(reactionsOnly?.declarativePayload?.reactions?.emojis).toEqual(["👍", "❤️"]);
    assertNoNullishKeys(reactionsOnly?.declarativePayload);
  });

  it("delivers pick callbacks before onClose('picked') even when emoji keyboard resume is async", async () => {
    const order: string[] = [];
    let resolveResume!: () => void;
    const adapter: HoldMenuKeyboardAdapter = {
      isVisible: () => false,
      dismiss: async () => {},
      pauseForEmojiKeyboard: async () => () =>
        new Promise<void>((resolve) => {
          resolveResume = resolve;
        }),
    };

    render(
      <HoldMenuProvider keyboardAdapter={adapter}>
        <HoldMenu
          actions={[{ id: "reply", title: "Reply", onPress: () => order.push("pick:reply") }]}
          itemKey="m-order"
          onClose={(reason) => order.push(`close:${reason}`)}
          reactions={{
            emojis: ["😂"],
            moreButton: "native",
            onSelect: ({ emoji }) => order.push(`pick:${emoji}`),
          }}
        >
          <div>Msg</div>
        </HoldMenu>
      </HoldMenuProvider>,
    );

    act(() => {
      recordedViews.get("m-order")?.props.onHoldStart?.({
        nativeEvent: { itemKey: "m-order", token: 1, frame: { x: 0, y: 0, width: 100, height: 40 } },
      });
      recordedViews.get("m-order")?.props.onOpen?.({ nativeEvent: { itemKey: "m-order" } });
    });

    await act(async () => {
      recordedViews.get("m-order")?.props.onEmojiKeyboard?.({ nativeEvent: { itemKey: "m-order" } });
      await Promise.resolve();
    });

    act(() => {
      recordedViews.get("m-order")?.props.onPick?.({
        nativeEvent: { itemKey: "m-order", kind: "emoji", emoji: "😂" },
      });
      recordedViews.get("m-order")?.props.onClose?.({
        nativeEvent: { itemKey: "m-order", reason: "picked" },
      });
    });

    expect(order).toEqual([]);
    await act(async () => {
      resolveResume();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(order).toEqual(["pick:😂", "close:picked"]);
  });
});

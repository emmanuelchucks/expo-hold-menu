// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Activity, createContext, createRef, StrictMode, useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  NativeHoldMenuHandle,
  NativeHoldMenuViewProps,
  NativeMenuPayload,
  NativePickEvent,
} from "../../packages/expo-hold-menu/src/native/HoldMenuNativeView";
import type { HoldMenuHandle } from "../../packages/expo-hold-menu/src/types";

interface RecordedNativeView {
  props: NativeHoldMenuViewProps;
  handle: NativeHoldMenuHandle;
  presented: NativeMenuPayload[];
  cancelledTokens: number[];
  openCalls: number;
  closeCalls: number;
}

const { nativeViews, mockDismiss } = vi.hoisted(() => ({
  nativeViews: [] as RecordedNativeView[],
  mockDismiss: vi.fn(async () => true),
}));

vi.mock("expo-modules-core", () => {
  return {
    requireOptionalNativeModule: () => ({
      dismiss: mockDismiss,
    }),
    requireNativeViewManager: () => {
      return function MockNativeHoldMenuView(props: NativeHoldMenuViewProps) {
        const entry =
          nativeViews.find((v) => v.props.testID === props.testID && props.testID !== undefined) ??
          null;
        const record: RecordedNativeView = entry ?? {
          props,
          presented: [],
          cancelledTokens: [],
          openCalls: 0,
          closeCalls: 0,
          handle: {
            open: async () => {
              record.openCalls += 1;
              return true;
            },
            close: async () => {
              record.closeCalls += 1;
              return true;
            },
            present: async (payload) => {
              record.presented.push(payload);
            },
            cancelHold: async (token) => {
              record.cancelledTokens.push(token);
            },
          },
        };
        record.props = props;
        if (!entry) nativeViews.push(record);
        if (typeof props.ref === "function") {
          props.ref(record.handle);
        }
        return <div data-native-hold-menu="">{props.children}</div>;
      };
    },
  };
});

import {
  dismissHoldMenu,
  HoldMenu,
  useHoldMenu,
} from "../../packages/expo-hold-menu/src/HoldMenu";

const I18nContext = createContext({
  reply: "Responder",
  copy: "Copiar",
  del: "Eliminar",
  more: "Más emojis",
});

function ReplyAction({ onSelect }: { onSelect: () => void }) {
  const t = useContext(I18nContext);
  return (
    <HoldMenu.Item onSelect={onSelect} testID="action-reply">
      <HoldMenu.ItemTitle>{t.reply}</HoldMenu.ItemTitle>
      <HoldMenu.ItemIcon
        android={{ fontFamily: "MaterialSymbols", glyph: "reply", autoMirrored: true }}
        ios="arrowshape.turn.up.left"
      />
    </HoldMenu.Item>
  );
}

describe("HoldMenu (native)", () => {
  beforeEach(() => {
    nativeViews.length = 0;
    mockDismiss.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("mounts Content children only on hold, supports wrapped hook components, and dispatches by index", () => {
    const contentMountSpy = vi.fn();
    const onReply = vi.fn();
    const onDelete = vi.fn();
    const onReact0 = vi.fn();
    const onReact1 = vi.fn();
    const onMoreEmoji = vi.fn();
    const onOpenChange = vi.fn();

    function SpyAction() {
      contentMountSpy();
      return <ReplyAction onSelect={onReply} />;
    }

    render(
      <HoldMenu.Root onOpenChange={onOpenChange} recyclingKey="msg-1">
        <HoldMenu.Trigger testID="trigger-1">
          <span>Hello</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content align="end" testID="menu-1">
          <HoldMenu.Reactions>
            <HoldMenu.Reaction emoji="❤️" onSelect={onReact0} selected testID="rx-0" />
            <HoldMenu.Reaction emoji="❤️" onSelect={onReact1} testID="rx-1" />
            <HoldMenu.MoreReactions accessibilityLabel="More emoji" onSelect={onMoreEmoji} />
          </HoldMenu.Reactions>
          <HoldMenu.Actions>
            <HoldMenu.Group>
              <SpyAction />
            </HoldMenu.Group>
            <HoldMenu.Group>
              <HoldMenu.Item destructive onSelect={onDelete} testID="action-delete">
                <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon ios="trash" />
              </HoldMenu.Item>
            </HoldMenu.Group>
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    // Zero Content fibers mounted at rest.
    expect(contentMountSpy).toHaveBeenCalledTimes(0);
    const nv = nativeViews[0]!;
    expect(nv.props.recyclingKey).toBe("msg-1");
    expect(nv.presented).toHaveLength(0);

    // Simulate native hold start.
    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 42 } });
    });

    expect(contentMountSpy).toHaveBeenCalledTimes(1);
    expect(nv.presented).toHaveLength(1);

    const payload = nv.presented[0]!;
    const assertNoUndefinedOwnKeys = (value: unknown, path = "payload"): void => {
      if (Array.isArray(value)) {
        value.forEach((item, index) => assertNoUndefinedOwnKeys(item, `${path}[${index}]`));
        return;
      }
      if (value !== null && typeof value === "object") {
        for (const [k, v] of Object.entries(value)) {
          expect(v, `${path}.${k} must be omitted rather than undefined`).not.toBeUndefined();
          assertNoUndefinedOwnKeys(v, `${path}.${k}`);
        }
      }
    };
    assertNoUndefinedOwnKeys(payload);
    expect(payload.token).toBe(42);
    expect(payload.align).toBe("end");
    expect(payload.testID).toBe("menu-1");
    expect(payload.reactions?.items).toStrictEqual([
      { emoji: "❤️", selected: true, testID: "rx-0" },
      { emoji: "❤️", selected: false, testID: "rx-1" },
    ]);
    expect(payload.reactions?.moreMode).toBe("native");
    expect(payload.reactions?.hasMoreFallback).toBe(false);
    expect(payload.groups).toHaveLength(2);
    expect(payload.groups[0]?.items[0]).toEqual({
      title: "Responder",
      iosIcon: "arrowshape.turn.up.left",
      androidFontFamily: "MaterialSymbols",
      androidGlyph: "reply",
      androidAutoMirrored: true,
      destructive: false,
      disabled: false,
      testID: "action-reply",
    });
    expect(payload.groups[1]?.items[0]?.destructive).toBe(true);

    act(() => {
      nv.props.onOpen?.();
    });
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    // Pick second duplicate emoji by index (disambiguates identical emoji).
    const pickRx1: NativePickEvent = { kind: "reaction", index: 1 };
    act(() => {
      nv.props.onPick?.({ nativeEvent: pickRx1 });
      nv.props.onClose?.();
    });
    expect(onReact1).toHaveBeenCalledTimes(1);
    expect(onReact0).toHaveBeenCalledTimes(0);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    // Pick emoji from native picker & action on subsequent holds.
    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 43 } });
    });
    act(() => {
      nv.props.onOpen?.();
      nv.props.onPick?.({ nativeEvent: { kind: "emoji", emoji: "🔥" } });
      nv.props.onClose?.();
    });
    expect(onMoreEmoji).toHaveBeenCalledWith("🔥");

    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 44 } });
    });
    act(() => {
      nv.props.onOpen?.();
      nv.props.onPick?.({ nativeEvent: { kind: "action", index: 1 } });
      nv.props.onClose?.();
    });
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("cancels silently when Content is empty or omitted without firing onOpenChange", () => {
    const onOpenChange = vi.fn();

    render(
      <HoldMenu.Root onOpenChange={onOpenChange}>
        <HoldMenu.Trigger testID="empty-trigger">
          <span>Empty</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content>
          <HoldMenu.Actions>{null}</HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    const nv = nativeViews[0]!;
    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 7 } });
    });

    expect(nv.presented).toHaveLength(0);
    expect(nv.cancelledTokens).toEqual([7]);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("splits fixed-size Trigger layout styles from visual styles with flexGrow: 1 on the inner wrapper", () => {
    const { container } = render(
      <HoldMenu.Root>
        <HoldMenu.Trigger
          style={{
            position: "absolute",
            inset: 0,
            width: 240,
            height: 180,
            borderRadius: 16,
            overflow: "hidden",
            backgroundColor: "#5856D6",
          }}
          testID="photo-trigger"
        >
          <span data-testid="photo-child">Photo</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content>
          <HoldMenu.Actions>
            <HoldMenu.Item onSelect={() => {}}>
              <HoldMenu.ItemTitle>Save</HoldMenu.ItemTitle>
            </HoldMenu.Item>
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    const nv = nativeViews[0]!;
    expect(nv.props.style).toEqual({
      position: "absolute",
      inset: 0,
      width: 240,
      height: 180,
    });
    const innerWrapper = container.querySelector("[data-testid='photo-child']")?.parentElement;
    expect(innerWrapper).not.toBeNull();
    expect(innerWrapper?.style.flexGrow).toBe("1");
    expect(innerWrapper?.style.borderRadius).toBe("16px");
    expect(innerWrapper?.style.overflow).toBe("hidden");
  });

  it("does NOT set flexGrow on auto-height Triggers so intrinsic cards never stretch in ScrollView", () => {
    const { container } = render(
      <HoldMenu.Root>
        <HoldMenu.Trigger
          style={{
            alignSelf: "flex-start",
            transform: [{ rotate: "-1.5deg" }],
            backgroundColor: "#4F46E5",
            paddingHorizontal: 16,
            paddingVertical: 14,
            borderRadius: 14,
          }}
          testID="auto-height-trigger"
        >
          <span data-testid="tilted-child">Hold me</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content>
          <HoldMenu.Actions>
            <HoldMenu.Item onSelect={() => {}}>
              <HoldMenu.ItemTitle>Confirm</HoldMenu.ItemTitle>
            </HoldMenu.Item>
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    const nv = nativeViews[0]!;
    expect(nv.props.style).toEqual({
      alignSelf: "flex-start",
      transform: [{ rotate: "-1.5deg" }],
    });
    const innerWrapper = container.querySelector("[data-testid='tilted-child']")?.parentElement;
    expect(innerWrapper).not.toBeNull();
    expect(innerWrapper?.style.flexGrow).toBe("");
    expect(innerWrapper?.style.borderRadius).toBe("14px");
  });

  it("waits for a suspending child inside Content instead of cancelling before resolution", async () => {
    let resolveData!: () => void;
    let ready = false;
    const pending = new Promise<void>((resolve) => {
      resolveData = () => {
        ready = true;
        resolve();
      };
    });

    function AsyncLabelItem() {
      if (!ready) throw pending;
      return (
        <HoldMenu.Item onSelect={() => {}}>
          <HoldMenu.ItemTitle>Loaded</HoldMenu.ItemTitle>
        </HoldMenu.Item>
      );
    }

    render(
      <HoldMenu.Root>
        <HoldMenu.Trigger testID="suspense-trigger">
          <span>Async</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content>
          <HoldMenu.Actions>
            <AsyncLabelItem />
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    const nv = nativeViews[0]!;
    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 19 } });
    });

    // Must NOT cancel while Suspense is pending.
    expect(nv.cancelledTokens).toEqual([]);
    expect(nv.presented).toHaveLength(0);

    await act(async () => {
      resolveData();
      await pending;
    });

    expect(nv.cancelledTokens).toEqual([]);
    expect(nv.presented).toHaveLength(1);
    expect(nv.presented[0]?.groups[0]?.items[0]?.title).toBe("Loaded");
  });

  it("works cleanly under StrictMode and preserves JSX order for bare items mixed with groups", () => {
    render(
      <StrictMode>
        <HoldMenu.Root>
          <HoldMenu.Trigger testID="strict-trigger">
            <span>Strict</span>
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => {}}>
                <HoldMenu.ItemTitle>First</HoldMenu.ItemTitle>
              </HoldMenu.Item>
              <HoldMenu.Group>
                <HoldMenu.Item onSelect={() => {}}>
                  <HoldMenu.ItemTitle>Grouped</HoldMenu.ItemTitle>
                </HoldMenu.Item>
              </HoldMenu.Group>
              <HoldMenu.Item onSelect={() => {}}>
                <HoldMenu.ItemTitle>Last</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </StrictMode>,
    );

    const nv = nativeViews[0]!;
    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 11 } });
    });

    expect(nv.presented).toHaveLength(1);
    expect(nv.presented[0]?.groups.map((g) => g.items.map((i) => i.title))).toEqual([
      ["First"],
      ["Grouped"],
      ["Last"],
    ]);
  });

  it("dismisses an open menu when an enclosing React 19 <Activity> hides and reopens cleanly on return", () => {
    const onOpenChange = vi.fn();

    function StatusPill() {
      const { isOpen } = useHoldMenu();
      return <span data-open={String(isOpen)}>pill</span>;
    }

    const { rerender, container } = render(
      <Activity mode="visible">
        <HoldMenu.Root onOpenChange={onOpenChange}>
          <HoldMenu.Trigger testID="activity-trigger">
            <StatusPill />
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => {}}>
                <HoldMenu.ItemTitle>Copy</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </Activity>,
    );

    const nv = nativeViews[0]!;
    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 1 } });
      nv.props.onOpen?.();
    });
    expect(container.querySelector("[data-open]")?.getAttribute("data-open")).toBe("true");

    // Hide the Activity (simulating tab switch without unmounting).
    rerender(
      <Activity mode="hidden">
        <HoldMenu.Root onOpenChange={onOpenChange}>
          <HoldMenu.Trigger testID="activity-trigger">
            <StatusPill />
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => {}}>
                <HoldMenu.ItemTitle>Copy</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </Activity>,
    );

    expect(nv.closeCalls).toBe(1);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    // Return to visible and verify fresh hold works cleanly.
    rerender(
      <Activity mode="visible">
        <HoldMenu.Root onOpenChange={onOpenChange}>
          <HoldMenu.Trigger testID="activity-trigger">
            <StatusPill />
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => {}}>
                <HoldMenu.ItemTitle>Copy</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </Activity>,
    );

    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 2 } });
      nv.props.onOpen?.();
    });
    expect(nv.presented).toHaveLength(2);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it("exposes imperative ref handle and global dismissHoldMenu()", async () => {
    const ref = createRef<HoldMenuHandle>();
    render(
      <HoldMenu.Root ref={ref}>
        <HoldMenu.Trigger testID="ref-trigger">
          <span>Ref</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content>
          <HoldMenu.Actions>
            <HoldMenu.Item onSelect={() => {}}>
              <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
            </HoldMenu.Item>
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    const nv = nativeViews[0]!;
    expect(await ref.current?.open()).toBe(true);
    expect(nv.openCalls).toBe(1);
    expect(await ref.current?.close()).toBe(true);
    expect(nv.closeCalls).toBe(1);
    expect(await dismissHoldMenu()).toBe(true);
    expect(mockDismiss).toHaveBeenCalledTimes(1);
  });

  it("cancels immediately when Content is omitted and avoids re-rendering static Trigger children on open/close", () => {
    const staticRenderSpy = vi.fn();
    function StaticBubble() {
      staticRenderSpy();
      return <span>Static</span>;
    }

    render(
      <HoldMenu.Root>
        <HoldMenu.Trigger testID="no-content-trigger">
          <StaticBubble />
        </HoldMenu.Trigger>
      </HoldMenu.Root>,
    );

    const nv = nativeViews[0]!;
    expect(staticRenderSpy).toHaveBeenCalledTimes(1);

    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 99 } });
    });

    expect(nv.cancelledTokens).toEqual([99]);
    expect(staticRenderSpy).toHaveBeenCalledTimes(1);
  });

  it("supports MoreReactions fallback matrix (both handlers vs onPress-only) and Trigger render function", () => {
    const onSelect = vi.fn();
    const onPress = vi.fn();
    const states: boolean[] = [];

    render(
      <HoldMenu.Root>
        <HoldMenu.Trigger testID="more-both-trigger">
          {({ isOpen }) => {
            states.push(isOpen);
            return <span>Row</span>;
          }}
        </HoldMenu.Trigger>
        <HoldMenu.Content>
          <HoldMenu.Reactions>
            <HoldMenu.MoreReactions
              accessibilityLabel="More"
              onPress={onPress}
              onSelect={onSelect}
            />
          </HoldMenu.Reactions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    const nv = nativeViews[0]!;
    act(() => {
      nv.props.onHoldStart?.({ nativeEvent: { token: 5 } });
    });
    expect(nv.presented[0]?.reactions?.moreMode).toBe("native");
    expect(nv.presented[0]?.reactions?.hasMoreFallback).toBe(true);

    act(() => {
      nv.props.onOpen?.();
    });
    expect(states.at(-1)).toBe(true);

    act(() => {
      nv.props.onPick?.({ nativeEvent: { kind: "more" } });
      nv.props.onClose?.();
    });
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledTimes(0);
    expect(states.at(-1)).toBe(false);
  });
});

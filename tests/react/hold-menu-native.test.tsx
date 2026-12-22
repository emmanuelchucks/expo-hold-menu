// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Activity, Component, createContext, createElement, createRef, StrictMode, use, useContext } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HoldMenuHandle } from "../../packages/expo-hold-menu/src/types";

type Props = Record<string, unknown> & { children?: ReactNode };

// A stand-in for the native layer. Like expo's requireNativeView, each view is a class
// component, so React attaches and detaches its ref the way it does in an app (including
// under <Activity>). Part views render as host elements so tests can read the tree native sees.
// Native answers `open()`, `close()` and `dismiss()` with the hold's token, 0 for none; tests set what it says.
const { triggers, partProps, answers, mockDismiss } = vi.hoisted(() => ({
  triggers: [] as Array<{ props: Props; open: number; close: number }>,
  partProps: new Map<Element, Props>(),
  answers: { open: 0, close: 0 },
  mockDismiss: vi.fn(async () => 0),
}));

vi.mock("expo", () => ({
  requireOptionalNativeModule: () => ({ dismiss: mockDismiss }),
  requireNativeView: (_module: string, name: string) => {
    if (name === "HoldMenuView") {
      return class NativeTrigger extends Component<Props> {
        record = { props: this.props, open: 0, close: 0 };
        constructor(props: Props) {
          super(props);
          triggers.push(this.record);
        }
        open = async () => {
          this.record.open += 1;
          return answers.open;
        };
        close = async () => {
          this.record.close += 1;
          return answers.close;
        };
        render() {
          this.record.props = this.props;
          return createElement("div", { "data-trigger": "" }, this.props.children);
        }
      };
    }
    return class NativePart extends Component<Props> {
      render() {
        return createElement(
          "part",
          {
            "data-part": name.replace(/^HoldMenu|View$/g, ""),
            ref: (el: Element | null) => {
              if (el) partProps.set(el, this.props);
            },
          },
          this.props.children,
        );
      }
    };
  },
}));

// An Android trigger looks up expo-symbols as it mounts; these tests draw no `md` icons (see hold-menu-icons).
vi.mock("../../packages/expo-hold-menu/node_modules/expo-symbols", () => ({
  getMaterialSymbolSourceAsync: undefined,
  unstable_getMaterialSymbolSourceAsync: undefined,
}));

import { Platform } from "react-native";
import { dismissHoldMenu, HoldMenu, useHoldMenu } from "../../packages/expo-hold-menu/src/HoldMenu";

function trigger(index = 0) {
  const t = triggers[index];
  if (!t) throw new Error(`no trigger ${index}`);
  return t;
}

function hold(token: number, index = 0) {
  act(() => {
    (trigger(index).props.onHoldStart as (e: unknown) => void)({ nativeEvent: { token } });
  });
}

function nativeEvent(name: string, payload: unknown = {}, index = 0) {
  act(() => {
    (trigger(index).props[name] as (e: unknown) => void)({ nativeEvent: payload });
  });
}

function parts(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("[data-part]")).map((el) => {
    const props = partProps.get(el) ?? {};
    const detail = props.text ?? props.emoji ?? props.rowTestID;
    return detail === undefined ? String(el.getAttribute("data-part")) : `${el.getAttribute("data-part")}:${String(detail)}`;
  });
}

function fire(container: HTMLElement, selector: string, event = "onSelect", payload: unknown = {}) {
  const el = container.querySelector(selector);
  if (!el) throw new Error(`no ${selector}`);
  act(() => {
    (partProps.get(el)?.[event] as (e: unknown) => void)({ nativeEvent: payload });
  });
}

const I18n = createContext({ reply: "Responder" });

function ReplyItem({ onSelect }: { onSelect: () => void }) {
  const t = useContext(I18n);
  return (
    <HoldMenu.Item onSelect={onSelect} testID="reply">
      <HoldMenu.ItemTitle>{t.reply}</HoldMenu.ItemTitle>
      <HoldMenu.ItemIcon md="reply" sf="arrowshape.turn.up.backward" />
    </HoldMenu.Item>
  );
}

function Menu({ onReply = () => {}, onCopy = () => {}, onDelete = () => {} }) {
  return (
    <HoldMenu.Content>
      <HoldMenu.Reactions>
        <HoldMenu.Reaction emoji="👍" onSelect={() => {}} />
        <HoldMenu.EmojiPicker accessibilityLabel="More" onSelect={() => {}} />
        <HoldMenu.MoreReactions accessibilityLabel="More" onSelect={() => {}} />
      </HoldMenu.Reactions>
      <HoldMenu.Actions>
        <ReplyItem onSelect={onReply} />
        <HoldMenu.Group>
          <HoldMenu.Item onSelect={onCopy} testID="copy">
            <HoldMenu.ItemTitle>
              Copy {2}
              {false}
              {null}
            </HoldMenu.ItemTitle>
          </HoldMenu.Item>
        </HoldMenu.Group>
        <HoldMenu.Item destructive onSelect={onDelete} testID="delete">
          <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
        </HoldMenu.Item>
      </HoldMenu.Actions>
    </HoldMenu.Content>
  );
}

describe("HoldMenu (native)", () => {
  beforeEach(() => {
    Platform.OS = "ios";
    triggers.length = 0;
    partProps.clear();
    mockDismiss.mockClear();
  });
  afterEach(cleanup);

  it("mounts the parts as native views in JSX order only while a hold is live", () => {
    const { container } = render(
      <StrictMode>
        <HoldMenu.Root>
          <HoldMenu.Trigger>
            <span>bubble</span>
          </HoldMenu.Trigger>
          <Menu />
        </HoldMenu.Root>
      </StrictMode>,
    );
    expect(parts(container)).toEqual([]);

    hold(7);
    expect(parts(container)).toEqual([
      "Content",
      "Reactions",
      "Reaction:👍",
      "EmojiPicker",
      "MoreReactions",
      "Actions",
      "Item:reply",
      "ItemTitle:Responder",
      "ItemIcon",
      "Group",
      "Item:copy",
      "ItemTitle:Copy 2",
      "Item:delete",
      "ItemTitle:Delete",
    ]);
    const group = container.querySelector('[data-part="Group"]')!;
    expect(group.querySelectorAll('[data-part="Item"]')).toHaveLength(1);
    const content = partProps.get(container.querySelector('[data-part="Content"]')!)!;
    expect(content.token).toBe(7);
    expect(content.menuId).toBe(trigger().props.menuId);

    nativeEvent("onClose");
    expect(parts(container)).toEqual([]);
  });

  it("delivers each pick to the part that was chosen, with its current handler", () => {
    const onReply = vi.fn();
    const onDelete = vi.fn();
    const onEmoji = vi.fn();
    const onMore = vi.fn();
    function App({ version }: { version: number }) {
      return (
        <HoldMenu.Root>
          <HoldMenu.Trigger>
            <span />
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Reactions>
              <HoldMenu.EmojiPicker accessibilityLabel="More" onSelect={onEmoji} />
              <HoldMenu.MoreReactions accessibilityLabel="More" onSelect={onMore} />
            </HoldMenu.Reactions>
            <HoldMenu.Actions>
              <ReplyItem onSelect={() => onReply(version)} />
              <HoldMenu.Item onSelect={onDelete} testID="delete">
                <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      );
    }
    const { container, rerender } = render(<App version={1} />);
    hold(1);
    rerender(<App version={2} />);

    fire(container, '[data-part="Item"]');
    expect(onReply).toHaveBeenCalledWith(2);
    expect(onDelete).not.toHaveBeenCalled();
    fire(container, '[data-part="EmojiPicker"]', "onSelect", { emoji: "🦄" });
    expect(onEmoji).toHaveBeenCalledWith("🦄");
    expect(onMore).not.toHaveBeenCalled();
    fire(container, '[data-part="MoreReactions"]');
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("closes the native menu when an <Activity> hides the trigger, and keeps one ref across renders", () => {
    const onOpenChange = vi.fn();
    function App({ mode, label }: { mode: "visible" | "hidden"; label: string }) {
      return (
        <Activity mode={mode}>
          <HoldMenu.Root onOpenChange={onOpenChange}>
            <HoldMenu.Trigger>
              <span>{label}</span>
            </HoldMenu.Trigger>
            <Menu />
          </HoldMenu.Root>
        </Activity>
      );
    }
    const { rerender } = render(<App label="a" mode="visible" />);
    hold(1);
    nativeEvent("onOpen");
    rerender(<App label="b" mode="visible" />);
    expect(trigger().close).toBe(0);

    rerender(<App label="b" mode="hidden" />);
    expect(trigger().close).toBe(1);
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it("reports open/close only on real transitions, including a hold that never opens", () => {
    const onOpenChange = vi.fn();
    render(
      <HoldMenu.Root onOpenChange={onOpenChange}>
        <HoldMenu.Trigger>
          <span />
        </HoldMenu.Trigger>
        <Menu />
      </HoldMenu.Root>,
    );
    hold(1);
    nativeEvent("onClose");
    expect(onOpenChange).not.toHaveBeenCalled();

    hold(2);
    nativeEvent("onOpen");
    nativeEvent("onOpen");
    nativeEvent("onClose");
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it("gives Android the app's Material colours as ints, and Material You when they're absent or one is wrong", () => {
    const colors = {
      surfaceContainer: "#ffffff",
      surfaceContainerHigh: "#fafafa",
      surfaceContainerHighest: "#f0f0f0",
      onSurface: "#141414",
      onSurfaceVariant: "#626262",
      outlineVariant: "#e3e7ee",
      error: "#c7382e",
    };
    const passed = (materialColors: unknown) => {
      const { container, unmount } = render(
        <HoldMenu.Root>
          <HoldMenu.Trigger>
            <span>Hi</span>
          </HoldMenu.Trigger>
          <HoldMenu.Content materialColors={materialColors as typeof colors}>
            <HoldMenu.Actions />
          </HoldMenu.Content>
        </HoldMenu.Root>,
      );
      hold(1);
      const content = container.querySelector('[data-part="Content"]');
      if (content === null) throw new Error("no Content");
      const given = partProps.get(content)?.materialColors;
      unmount();
      triggers.length = 0;
      return given;
    };
    // iOS draws the system's glass whatever it's given.
    expect(passed(colors)).toBeUndefined();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    Platform.OS = "android";
    try {
      // A whole palette, as Expo UI's hook gives, with a role the menu doesn't draw.
      expect(passed({ ...colors, primary: "#000000" })).toEqual(
        Object.fromEntries(Object.entries(colors).map(([role, hex]) => [role, parseInt(`ff${hex.slice(1)}`, 16) | 0])),
      );
      expect(passed(undefined)).toBeUndefined();
      expect(passed(null)).toBeUndefined();
      expect(warn).not.toHaveBeenCalled();
      expect(passed({ ...colors, onSurface: undefined })).toBeUndefined();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("materialColors.onSurface is undefined"));
      expect(passed({ ...colors, error: "var(--danger)" })).toBeUndefined();
    } finally {
      Platform.OS = "ios";
      warn.mockRestore();
    }
  });

  it("closes the native menu when the row unmounts mid-hold", () => {
    const { unmount } = render(
      <HoldMenu.Root>
        <HoldMenu.Trigger>
          <span />
        </HoldMenu.Trigger>
        <Menu />
      </HoldMenu.Root>,
    );
    const t = trigger();
    hold(1);
    unmount();
    expect(t.close).toBe(1);
  });

  it("mounts Content only once a suspending child has resolved", async () => {
    let resolve: (title: string) => void = () => {};
    const title = new Promise<string>((r) => {
      resolve = r;
    });
    function LateItem() {
      return (
        <HoldMenu.Item onSelect={() => {}}>
          <HoldMenu.ItemTitle>{use(title)}</HoldMenu.ItemTitle>
        </HoldMenu.Item>
      );
    }
    const { container } = render(
      <HoldMenu.Root>
        <HoldMenu.Trigger>
          <span>bubble</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content>
          <HoldMenu.Actions>
            <LateItem />
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );
    await act(async () => {
      (trigger().props.onHoldStart as (e: unknown) => void)({ nativeEvent: { token: 3 } });
    });
    expect(parts(container)).toEqual([]);
    expect(container.textContent).toBe("bubble");
    await act(async () => {
      resolve("Translate");
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(parts(container)).toEqual(["Content", "Actions", "Item", "ItemTitle:Translate"]);
  });

  it("reports open state to onOpenChange, useHoldMenu, the render function and the ref", async () => {
    const onOpenChange = vi.fn();
    const ref = createRef<HoldMenuHandle>();
    function Pill() {
      const { isOpen, close } = useHoldMenu();
      return <button data-hook-open={String(isOpen)} onClick={() => void close()} type="button" />;
    }
    const { container } = render(
      <HoldMenu.Root onOpenChange={onOpenChange} ref={ref}>
        <HoldMenu.Trigger>
          {({ isOpen }) => (
            <>
              <span data-open={String(isOpen)} />
              <Pill />
            </>
          )}
        </HoldMenu.Trigger>
        <Menu />
      </HoldMenu.Root>,
    );
    hold(1);
    nativeEvent("onOpen");
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(container.querySelector("[data-open]")?.getAttribute("data-open")).toBe("true");
    const pill = container.querySelector<HTMLButtonElement>("[data-hook-open]")!;
    expect(pill.dataset.hookOpen).toBe("true");

    await act(async () => {
      pill.click();
      await ref.current!.open();
    });
    expect(trigger().close).toBe(1);
    expect(trigger().open).toBe(1);

    nativeEvent("onClose");
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(container.querySelector("[data-open]")?.getAttribute("data-open")).toBe("false");

    await expect(dismissHoldMenu()).resolves.toBe(false);
    expect(mockDismiss).toHaveBeenCalledTimes(1);
  });

  // Tokens rise across tests, as native's do across holds, since the store's record of reported holds is module-wide.
  it("answers open(), close() and dismissHoldMenu() only once the hold's own event has run onOpenChange", async () => {
    const order: string[] = [];
    const ref = createRef<HoldMenuHandle>();
    const { unmount } = render(
      <HoldMenu.Root onOpenChange={(open) => order.push(`onOpenChange(${open})`)} ref={ref}>
        <HoldMenu.Trigger>
          <span />
        </HoldMenu.Trigger>
        <Menu />
      </HoldMenu.Root>,
    );
    const answered = (name: string, answer: Promise<boolean>) => answer.then((value) => order.push(`${name} ${value}`));
    const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

    // Native's answer comes first, as Fabric queues the event for its next batch.
    answers.open = 101;
    const opening = answered("open", ref.current!.open());
    hold(101);
    await flush();
    expect(order).toEqual([]);
    nativeEvent("onOpen");
    await act(() => opening);
    expect(order).toEqual(["onOpenChange(true)", "open true"]);

    answers.close = 101;
    const closing = answered("close", ref.current!.close());
    await flush();
    expect(order).toHaveLength(2);
    nativeEvent("onClose");
    await act(() => closing);
    expect(order.slice(2)).toEqual(["onOpenChange(false)", "close true"]);

    // The event first: the answer finds it already run.
    hold(102);
    nativeEvent("onOpen");
    nativeEvent("onClose");
    answers.close = 102;
    await expect(ref.current!.close()).resolves.toBe(true);

    answers.close = 0;
    await expect(ref.current!.close()).resolves.toBe(false);

    hold(103);
    nativeEvent("onOpen");
    mockDismiss.mockResolvedValueOnce(103);
    const dismissing = answered("dismiss", dismissHoldMenu());
    await flush();
    expect(order.at(-1)).toBe("onOpenChange(true)");
    nativeEvent("onClose");
    await act(() => dismissing);
    expect(order.slice(-2)).toEqual(["onOpenChange(false)", "dismiss true"]);

    // A row unmounted mid-close never gets its `onClose`; its ref cleanup reports the close instead.
    hold(104);
    nativeEvent("onOpen");
    answers.close = 104;
    const unmounting = answered("close", ref.current!.close());
    await flush();
    unmount();
    await act(() => unmounting);
    expect(order.slice(-2)).toEqual(["onOpenChange(false)", "close true"]);
    answers.open = 0;
    answers.close = 0;
  });

  it("passes disabled to the native trigger and still forwards the app's own open()", async () => {
    const ref = createRef<HoldMenuHandle>();
    render(
      <HoldMenu.Root ref={ref}>
        <HoldMenu.Trigger disabled>
          <span />
        </HoldMenu.Trigger>
        <Menu />
      </HoldMenu.Root>,
    );
    expect(trigger().props.disabled).toBe(true);
    await act(async () => {
      await ref.current!.open();
    });
    expect(trigger().open).toBe(1);
  });

  it("opens from RN's own longpress accessibility action, named by the app", async () => {
    const onAction = vi.fn();
    function App({ disabled = false, label }: { disabled?: boolean; label?: string }) {
      return (
        <HoldMenu.Root>
          <HoldMenu.Trigger
            accessibilityActions={[
              { name: "activate" },
              ...(label === undefined ? [] : [{ name: "longpress", label }]),
            ]}
            disabled={disabled}
            onAccessibilityAction={onAction}
          >
            <span />
          </HoldMenu.Trigger>
          <Menu />
        </HoldMenu.Root>
      );
    }
    const { rerender } = render(<App label="Afficher le menu" />);
    expect(trigger().props.accessibilityActions).toEqual([
      { name: "activate" },
      { name: "longpress", label: "Afficher le menu" },
    ]);
    await act(async () => {
      (trigger().props.onAccessibilityAction as (e: unknown) => void)({ nativeEvent: { actionName: "longpress" } });
    });
    expect(trigger().open).toBe(1);
    expect(onAction).toHaveBeenCalledTimes(1);

    // Unnamed: TalkBack speaks its own words on Android; iOS gets no "longpress" read aloud.
    rerender(<App />);
    expect(trigger().props.accessibilityActions).toEqual([{ name: "activate" }]);
    Platform.OS = "android";
    rerender(<App />);
    expect(trigger().props.accessibilityActions).toEqual([{ name: "activate" }, { name: "longpress" }]);

    rerender(<App disabled label="Show menu" />);
    expect(trigger().props.accessibilityActions).toEqual([{ name: "activate" }]);
  });

  it("stops offering the open action when a Trigger with no actions of its own turns disabled", () => {
    Platform.OS = "android";
    function App({ disabled }: { disabled: boolean }) {
      return (
        <HoldMenu.Root>
          <HoldMenu.Trigger disabled={disabled}>
            <span />
          </HoldMenu.Trigger>
          <Menu />
        </HoldMenu.Root>
      );
    }
    const { rerender } = render(<App disabled={false} />);
    expect(trigger().props.accessibilityActions).toEqual([{ name: "longpress" }]);
    // An empty list, not undefined: Android's view manager ignores a missing list and keeps the old one.
    rerender(<App disabled />);
    expect(trigger().props.accessibilityActions).toEqual([]);
  });

  it("throws a clear error for parts used outside their parent", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() =>
      render(
        <HoldMenu.Root>
          <HoldMenu.Trigger>
            <HoldMenu.Item onSelect={() => {}}>
              <HoldMenu.ItemTitle>Lost</HoldMenu.ItemTitle>
            </HoldMenu.Item>
          </HoldMenu.Trigger>
        </HoldMenu.Root>,
      ),
    ).toThrow("<HoldMenu.Item> must be inside <HoldMenu.Actions>");
    render(
      <HoldMenu.Root>
        <HoldMenu.Trigger>x</HoldMenu.Trigger>
        <HoldMenu.Content>
          <HoldMenu.Actions>
            <HoldMenu.Group>
              <HoldMenu.Group>{null}</HoldMenu.Group>
            </HoldMenu.Group>
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );
    expect(() => hold(1, triggers.length - 1)).toThrow("<HoldMenu.Group> must be inside <HoldMenu.Actions>");
    expect(() => render(<HoldMenu.Trigger>x</HoldMenu.Trigger>)).toThrow(
      "<HoldMenu.Trigger> must be inside <HoldMenu.Root>",
    );
    vi.mocked(console.error).mockRestore();
  });
});

// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Activity, createRef, use } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dismissHoldMenu,
  HoldMenu,
  useHoldMenu,
} from "../../packages/expo-hold-menu/src/HoldMenu.web";
import type { HoldMenuHandle } from "../../packages/expo-hold-menu/src/types";

// React 19's StrictMode mounts, unmounts and remounts every effect and ref callback, as an app in development does.
configure({ reactStrictMode: true });

// A mouse's right-click: the press, then the `contextmenu` it fires.
function rightClick(el: HTMLElement, at: { clientX: number; clientY: number }): void {
  fireEvent.pointerDown(el, { pointerType: "mouse", button: 2, ...at });
  fireEvent.contextMenu(el, { button: 2, ...at });
}

// jsdom lays nothing out, so there's nothing for the menu to watch resize.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let osDark = false;
window.matchMedia = ((query: string) => ({
  matches: query === "(prefers-color-scheme: dark)" && osDark,
})) as unknown as typeof window.matchMedia;

describe("HoldMenu (web)", () => {
  afterEach(() => {
    cleanup();
    osDark = false;
    document.documentElement.className = "";
  });

  it("mounts Content only when open, injects zero-specificity :where() CSS, and forwards className", async () => {
    const mountSpy = vi.fn();
    const onCopy = vi.fn();
    const onHeart = vi.fn();
    const onOpenChange = vi.fn();

    function WrappedCopy() {
      mountSpy();
      return (
        <HoldMenu.Item className="custom-item" onSelect={onCopy} testID="copy-item">
          <HoldMenu.ItemTitle>Copy</HoldMenu.ItemTitle>
        </HoldMenu.Item>
      );
    }

    const { container } = render(
      <HoldMenu.Root onOpenChange={onOpenChange}>
        <HoldMenu.Trigger>
          <span>Hello web</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content align="end" className="custom-popover" testID="web-menu">
          <HoldMenu.Reactions className="custom-bar">
            <HoldMenu.Reaction emoji="❤️" onSelect={onHeart} selected testID="rx-heart" />
            <HoldMenu.EmojiPicker accessibilityLabel="More emoji" onSelect={() => {}} />
          </HoldMenu.Reactions>
          <HoldMenu.Actions className="custom-actions">
            <HoldMenu.Group>
              <WrappedCopy />
            </HoldMenu.Group>
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    // Zero Content fibers mounted at rest.
    expect(mountSpy).toHaveBeenCalledTimes(0);

    // Defaults are one layered, zero-specificity stylesheet with no public CSS variables.
    const styleEl = document.querySelector('style[data-href="expo-hold-menu-styles"]');
    expect(styleEl?.textContent).toContain("@layer base");
    expect(styleEl?.textContent).toContain(":where([data-hold-menu-actions])");
    // The only custom properties are the library's own, which it sets on the popover as it fits the menu to the room.
    const customProperties = new Set(styleEl?.textContent?.match(/--[\w-]+/g));
    expect([...customProperties].sort()).toEqual(["--_hold-menu-cell", "--_hold-menu-inset", "--_hold-menu-room"]);
    // Dark colours hang off the scheme each open resolves; no `light-dark()`, which older Safari drops.
    expect(styleEl?.textContent).toContain('[data-hold-menu-scheme="dark"]');
    expect(styleEl?.textContent).not.toContain("light-dark(");
    expect(styleEl?.textContent).not.toContain("prefers-color-scheme");

    const trigger = container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!;
    await act(async () => {
      rightClick(trigger, { clientX: 120, clientY: 160 });
    });

    expect(mountSpy).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId("web-menu").className).toContain("custom-popover");
    expect(screen.getByTestId("copy-item").className).toContain("custom-item");

    // Browsers have no system emoji picker, so EmojiPicker alone shows no emoji button.
    expect(document.querySelector("[data-hold-menu-more]")).toBeNull();

    // Zero hard-coded English aria-labels ("Reactions", "Actions", "React with").
    const reactionsBar = document.querySelector("[data-hold-menu-reactions]")!;
    expect(reactionsBar.getAttribute("aria-label")).toBeNull();
    expect(reactionsBar.getAttribute("aria-labelledby")).toBe(trigger.id);
    expect(screen.getByTestId("rx-heart").getAttribute("aria-label")).toBe("❤️");

    // The popover unmounts at once; the pick runs after it, then the close is reported (as on native).
    fireEvent.click(screen.getByTestId("rx-heart"));
    expect(screen.queryByTestId("web-menu")).toBeNull();
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });
    expect(onHeart).toHaveBeenCalledTimes(1);
    expect(onHeart.mock.invocationCallOrder[0]).toBeLessThan(onOpenChange.mock.invocationCallOrder.at(-1)!);
  });

  it("opens via Shift+F10 and focuses first action item, and supports open({ anchorRef })", async () => {
    const menuRef = createRef<HoldMenuHandle>();
    const pillRef = createRef<HTMLButtonElement>();
    const onMorePress = vi.fn();

    function TriggerInner() {
      const { isOpen, open } = useHoldMenu();
      return (
        <div>
          <span data-is-open={String(isOpen)}>Bubble</span>
          <button
            onClick={() => void open({ anchorRef: pillRef })}
            ref={pillRef}
            type="button"
          >
            Hover pill
          </button>
        </div>
      );
    }

    const { container } = render(
      <HoldMenu.Root ref={menuRef}>
        <HoldMenu.Trigger>
          <TriggerInner />
        </HoldMenu.Trigger>
        <HoldMenu.Content testID="kb-menu">
          <HoldMenu.Reactions>
            <HoldMenu.Reaction emoji="👍" onSelect={() => {}} />
            <HoldMenu.MoreReactions
              accessibilityLabel="Pick another emoji"
              onSelect={onMorePress}
              testID="more-btn"
            />
          </HoldMenu.Reactions>
          <HoldMenu.Actions>
            <HoldMenu.Item onSelect={() => {}} testID="first-action">
              <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
            </HoldMenu.Item>
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );

    const trigger = container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!;
    await act(async () => {
      fireEvent.keyDown(trigger, { key: "F10", shiftKey: true });
    });

    expect(screen.getByTestId("kb-menu")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId("first-action"));
    expect(screen.getByTestId("more-btn")).toBeTruthy();

    await act(async () => {
      expect(await dismissHoldMenu()).toBe(true);
    });
    expect(screen.queryByTestId("kb-menu")).toBeNull();

    // Open anchored to hover pill via useHoldMenu().open({ anchorRef }).
    fireEvent.click(screen.getByText("Hover pill"));
    expect(screen.getByTestId("kb-menu")).toBeTruthy();
    fireEvent.click(screen.getByTestId("more-btn"));
    await waitFor(() => {
      expect(onMorePress).toHaveBeenCalledTimes(1);
    });
  });

  it("ignores the user's openers on a disabled Trigger but opens from the app's own open()", async () => {
    const menuRef = createRef<HoldMenuHandle>();
    const onOpenChange = vi.fn();
    const { container } = render(
      <HoldMenu.Root onOpenChange={onOpenChange} ref={menuRef}>
        <HoldMenu.Trigger disabled tabIndex={0}>
          <span>Button-only row</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content testID="disabled-menu">
          <HoldMenu.Actions>
            <HoldMenu.Item onSelect={() => {}}>
              <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
            </HoldMenu.Item>
          </HoldMenu.Actions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );
    const trigger = container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!;
    expect(trigger.hasAttribute("tabindex")).toBe(false);
    await act(async () => {
      rightClick(trigger, { clientX: 80, clientY: 90 });
      fireEvent.keyDown(trigger, { key: "F10", shiftKey: true });
      fireEvent.keyDown(trigger, { key: "ContextMenu" });
    });
    expect(screen.queryByTestId("disabled-menu")).toBeNull();

    await act(async () => {
      expect(await menuRef.current!.open()).toBe(true);
    });
    expect(screen.getByTestId("disabled-menu")).toBeTruthy();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it("a touch hold takes focus out of a text field, and leaves a button focused, when the trigger can't take focus", async () => {
    function Row() {
      return (
        <>
          <input data-testid="composer" />
          <button data-testid="send" type="button">
            Send
          </button>
          <HoldMenu.Root>
            <HoldMenu.Trigger accessible>
              <span>Bubble</span>
            </HoldMenu.Trigger>
            <HoldMenu.Content testID="touch-menu">
              <HoldMenu.Actions>
                <HoldMenu.Item onSelect={() => {}}>
                  <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
                </HoldMenu.Item>
              </HoldMenu.Actions>
            </HoldMenu.Content>
          </HoldMenu.Root>
        </>
      );
    }
    const { container } = render(<Row />);
    const trigger = container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!;
    const hold = async () => {
      await act(async () => {
        fireEvent.pointerDown(trigger, { pointerType: "touch", clientX: 10, clientY: 10 });
        fireEvent.contextMenu(trigger, { clientX: 10, clientY: 10 });
      });
      expect(screen.getByTestId("touch-menu")).toBeTruthy();
    };

    // React Aria takes focus into the menu and, as it closes, hands it back to where it was.
    const holdAndClose = async (from: HTMLElement) => {
      from.focus();
      await hold();
      await act(async () => {
        await dismissHoldMenu();
      });
      await waitFor(() => expect(screen.queryByTestId("touch-menu")).toBeNull());
    };

    await holdAndClose(screen.getByTestId("send"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("send")));

    // A text field lets go of focus first, so the keyboard goes down and stays down.
    await holdAndClose(screen.getByTestId("composer"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.activeElement).not.toBe(screen.getByTestId("composer"));
  });

  it("ends the active menu before a newer one opens: its pick lands, its close is reported, then the new one opens", async () => {
    const events: string[] = [];
    const refA = createRef<HoldMenuHandle>();
    const refB = createRef<HoldMenuHandle>();
    function Row({ name, menuRef }: { name: string; menuRef: typeof refA }) {
      return (
        <HoldMenu.Root onOpenChange={(open) => events.push(`${name} ${open ? "open" : "closed"}`)} ref={menuRef}>
          <HoldMenu.Trigger>
            <span>Row {name}</span>
          </HoldMenu.Trigger>
          <HoldMenu.Content testID={`menu-${name}`}>
            <HoldMenu.Reactions>
              <HoldMenu.Reaction emoji="👍" onSelect={() => events.push(`${name} 👍`)} testID={`like-${name}`} />
            </HoldMenu.Reactions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      );
    }
    render(
      <>
        <Row menuRef={refA} name="A" />
        <Row menuRef={refB} name="B" />
      </>,
    );

    // Open, then replaced while open.
    await act(async () => {
      await refA.current!.open();
    });
    await act(async () => {
      await refB.current!.open();
    });
    expect(events).toEqual(["A open", "A closed", "B open"]);
    expect(document.querySelectorAll("[data-hold-menu-content]")).toHaveLength(1);
    expect(screen.getByTestId("menu-B")).toBeTruthy();

    // Replaced in the same task as a pick: the pick and the close land before the newer menu opens.
    events.length = 0;
    await act(async () => {
      fireEvent.click(screen.getByTestId("like-B"));
      await refA.current!.open();
    });
    expect(events).toEqual(["B 👍", "B closed", "A open"]);
    expect(document.querySelectorAll("[data-hold-menu-content]")).toHaveLength(1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(events).toEqual(["B 👍", "B closed", "A open"]);
  });

  it("opens light or dark from the OS on a page that declares neither, and from a .dark marker over the OS", async () => {
    const menuRef = createRef<HoldMenuHandle>();
    render(
      <HoldMenu.Root ref={menuRef}>
        <HoldMenu.Trigger>
          <span>Row</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content testID="scheme-menu">
          <HoldMenu.Reactions>
            <HoldMenu.Reaction emoji="👍" onSelect={() => {}} />
          </HoldMenu.Reactions>
        </HoldMenu.Content>
      </HoldMenu.Root>,
    );
    const schemeOnOpen = async () => {
      await act(async () => {
        await menuRef.current!.open();
      });
      const scheme = screen.getByTestId("scheme-menu").getAttribute("data-hold-menu-scheme");
      await act(async () => {
        await menuRef.current!.close();
      });
      return scheme;
    };
    expect(await schemeOnOpen()).toBe("light");
    osDark = true;
    expect(await schemeOnOpen()).toBe("dark");
    osDark = false;
    document.documentElement.className = "dark";
    expect(await schemeOnOpen()).toBe("dark");
  });

  it("ends a press-shrink when disabled turns on mid-press", () => {
    vi.useFakeTimers();
    function App({ disabled }: { disabled: boolean }) {
      return (
        <HoldMenu.Root>
          <HoldMenu.Trigger disabled={disabled}>
            <span>Row</span>
          </HoldMenu.Trigger>
        </HoldMenu.Root>
      );
    }
    const { container, rerender } = render(<App disabled={false} />);
    const trigger = () => container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!;
    fireEvent.pointerDown(trigger(), { pointerType: "touch", clientX: 10, clientY: 10 });
    rerender(<App disabled />);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(trigger().hasAttribute("data-hold-menu-pressing")).toBe(false);
    expect(trigger().style.transform).toBe("");
    vi.useRealTimers();
  });

  it("drops a press-shrink when an <Activity> hides the trigger mid-press", () => {
    vi.useFakeTimers();
    function App({ mode }: { mode: "visible" | "hidden" }) {
      return (
        <Activity mode={mode}>
          <HoldMenu.Root>
            <HoldMenu.Trigger>
              <span>Row</span>
            </HoldMenu.Trigger>
          </HoldMenu.Root>
        </Activity>
      );
    }
    const { container, rerender } = render(<App mode="visible" />);
    const trigger = () => container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!;
    fireEvent.pointerDown(trigger(), { pointerType: "touch", clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(trigger().hasAttribute("data-hold-menu-pressing")).toBe(true);

    rerender(<App mode="hidden" />);
    rerender(<App mode="visible" />);
    expect(trigger().hasAttribute("data-hold-menu-pressing")).toBe(false);
    vi.useRealTimers();
  });

  it("dismisses when an enclosing React 19 <Activity> turns hidden", async () => {
    const onOpenChange = vi.fn();

    const { rerender, container } = render(
      <Activity mode="visible">
        <HoldMenu.Root onOpenChange={onOpenChange}>
          <HoldMenu.Trigger>
            <span>Activity row</span>
          </HoldMenu.Trigger>
          <HoldMenu.Content testID="act-menu">
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => {}}>
                <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </Activity>,
    );

    const trigger = container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!;
    await act(async () => {
      rightClick(trigger, { clientX: 80, clientY: 90 });
    });
    expect(screen.getByTestId("act-menu")).toBeTruthy();

    rerender(
      <Activity mode="hidden">
        <HoldMenu.Root onOpenChange={onOpenChange}>
          <HoldMenu.Trigger>
            <span>Activity row</span>
          </HoldMenu.Trigger>
          <HoldMenu.Content testID="act-menu">
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => {}}>
                <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </Activity>,
    );

    expect(screen.queryByTestId("act-menu")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("cancels an open whose Content renders nothing, without reporting it open", async () => {
    const onOpenChange = vi.fn();
    const { container } = render(
      <HoldMenu.Root onOpenChange={onOpenChange}>
        <HoldMenu.Trigger>
          <span>Row</span>
        </HoldMenu.Trigger>
        <HoldMenu.Content testID="empty-menu">{null}</HoldMenu.Content>
      </HoldMenu.Root>,
    );
    await act(async () => {
      rightClick(container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!, { clientX: 20, clientY: 20 });
    });
    expect(screen.queryByTestId("empty-menu")).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("closes an open menu when recyclingKey changes, and the next open is the new item's", async () => {
    const onOpenChange = vi.fn();
    const onSelect = vi.fn();
    function Row({ id }: { id: string }) {
      return (
        <HoldMenu.Root onOpenChange={onOpenChange} recyclingKey={id}>
          <HoldMenu.Trigger>
            <span>Message {id}</span>
          </HoldMenu.Trigger>
          <HoldMenu.Content testID="row-menu">
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => onSelect(id)}>
                <HoldMenu.ItemTitle>Reply to {id}</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      );
    }
    const { container, rerender } = render(<Row id="a" />);
    const trigger = () => container.querySelector<HTMLElement>("[data-hold-menu-trigger]")!;
    await act(async () => {
      rightClick(trigger(), { clientX: 20, clientY: 20 });
    });
    expect(screen.getByText("Reply to a")).toBeTruthy();
    expect(onOpenChange.mock.calls).toEqual([[true]]);

    rerender(<Row id="b" />);
    expect(screen.queryByTestId("row-menu")).toBeNull();
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    expect(trigger().textContent).toBe("Message b");

    await act(async () => {
      rightClick(trigger(), { clientX: 20, clientY: 20 });
    });
    expect(screen.queryByText("Reply to a")).toBeNull();
    fireEvent.click(screen.getByText("Reply to b"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  describe("open() answers whether a menu opened", () => {
    const never = new Promise<never>(() => {});
    function Suspends(): null {
      return use(never);
    }
    function Row({
      name,
      menuRef,
      onOpenChange,
      content = "menu",
    }: {
      name: string;
      menuRef: ReturnType<typeof createRef<HoldMenuHandle>>;
      onOpenChange?: (open: boolean) => void;
      content?: "menu" | "suspends" | "absent";
    }) {
      return (
        <HoldMenu.Root onOpenChange={onOpenChange} ref={menuRef}>
          <HoldMenu.Trigger>
            <span>Row {name}</span>
          </HoldMenu.Trigger>
          <HoldMenu.Content testID={`menu-${name}`}>
            {content === "suspends" ? <Suspends /> : null}
            <HoldMenu.Actions>
              {content === "absent" ? null : (
                <HoldMenu.Item onSelect={() => {}}>
                  <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
                </HoldMenu.Item>
              )}
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      );
    }
    // Starts an open and lets React render it; `answer` is open()'s promise, not yet awaited.
    const start = async (menuRef: ReturnType<typeof createRef<HoldMenuHandle>>) => {
      let answer!: Promise<boolean>;
      await act(async () => {
        answer = menuRef.current!.open();
      });
      return { answer };
    };
    const opened = async (menuRef: ReturnType<typeof createRef<HoldMenuHandle>>) => (await start(menuRef)).answer;

    it("true once the menu is on screen, after onOpenChange(true); false over a menu already open, which stays", async () => {
      const events: string[] = [];
      const ref = createRef<HoldMenuHandle>();
      render(<Row menuRef={ref} name="A" onOpenChange={(open) => events.push(`open ${open}`)} />);
      const { answer } = await start(ref);
      expect(events).toEqual(["open true"]);
      expect(await answer.then((yes) => (events.push(`answer ${yes}`), yes))).toBe(true);
      expect(events).toEqual(["open true", "answer true"]);
      const popover = screen.getByTestId("menu-A");

      expect(await opened(ref)).toBe(false);
      expect(screen.getByTestId("menu-A")).toBe(popover);
      expect(events).toEqual(["open true", "answer true"]);
    });

    it("false when no menu shows: empty Content, a close before it shows, a newer open, a modal over it, a hidden tab", async () => {
      const onOpenChange = vi.fn();
      const empty = createRef<HoldMenuHandle>();
      const slow = createRef<HoldMenuHandle>();
      const other = createRef<HoldMenuHandle>();
      render(
        <>
          <HoldMenu.Root onOpenChange={onOpenChange} ref={empty}>
            <HoldMenu.Trigger>
              <span>Empty</span>
            </HoldMenu.Trigger>
            <HoldMenu.Content>{null}</HoldMenu.Content>
          </HoldMenu.Root>
          <Row content="absent" menuRef={slow} name="slow" onOpenChange={onOpenChange} />
          <Row menuRef={other} name="other" />
        </>,
      );

      expect(await opened(empty)).toBe(false);

      const closed = await start(slow);
      expect(screen.getByTestId("menu-slow")).toBeTruthy();
      await act(async () => {
        expect(await dismissHoldMenu()).toBe(true);
      });
      expect(await closed.answer).toBe(false);

      const replaced = await start(slow);
      expect(await opened(other)).toBe(true);
      expect(await replaced.answer).toBe(false);
      await act(async () => {
        await dismissHoldMenu();
      });
      expect(onOpenChange).not.toHaveBeenCalled();

      const modal = document.body.appendChild(document.createElement("div"));
      modal.setAttribute("aria-modal", "true");
      try {
        expect(await opened(other)).toBe(false);
        expect(screen.queryByTestId("menu-other")).toBeNull();
      } finally {
        modal.remove();
      }

      const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      try {
        expect(await opened(other)).toBe(false);
        expect(screen.queryByTestId("menu-other")).toBeNull();
      } finally {
        visibility.mockRestore();
      }
    });

    it("true for a trigger inside the topmost modal dialog", async () => {
      const ref = createRef<HoldMenuHandle>();
      render(
        <>
          <div aria-modal="true" />
          <div aria-modal="true">
            <Row menuRef={ref} name="A" />
          </div>
        </>,
      );
      expect(await opened(ref)).toBe(true);
    });

    it("false after native's 1 s when Content is still suspended or every action is absent, and the open ends", async () => {
      const onOpenChange = vi.fn();
      const slow = createRef<HoldMenuHandle>();
      const absent = createRef<HoldMenuHandle>();
      render(
        <>
          <Row content="suspends" menuRef={slow} name="slow" onOpenChange={onOpenChange} />
          <Row content="absent" menuRef={absent} name="absent" onOpenChange={onOpenChange} />
        </>,
      );
      // React's act waits on the suspended Content, so its answer is in by the time act returns.
      for (const ref of [slow, absent]) {
        const at = performance.now();
        const { answer } = await start(ref);
        await act(async () => {
          expect(await answer).toBe(false);
        });
        expect(performance.now() - at).toBeGreaterThan(900);
        expect(document.querySelector("[data-hold-menu-content]")).toBeNull();
      }
      expect(onOpenChange).not.toHaveBeenCalled();
    });
  });
});

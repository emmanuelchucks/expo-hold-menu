// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  View: (props: Record<string, unknown>) => React.createElement("div", props),
  StyleSheet: { flatten: (s: unknown) => s },
  Platform: { OS: "web" },
  Keyboard: { isVisible: () => false, dismiss: vi.fn() },
}));

import { HoldMenu } from "../../packages/expo-hold-menu/src/HoldMenu.web";

describe("expo-hold-menu Web (React Aria)", () => {
  afterEach(() => {
    cleanup();
  });

  it("opens on right-click, selects reaction and action, and supports Shift+F10", () => {
    const order: string[] = [];
    const onReact = vi.fn(() => order.push("react"));
    const onReply = vi.fn(() => order.push("reply"));
    const onClose = vi.fn((reason: string) => order.push(`close:${reason}`));

    const { container } = render(
      <HoldMenu
        actions={[
          { id: "reply", title: "Reply", subtitle: "Quote message", onPress: onReply },
          { id: "disabled-item", title: "Disabled", disabled: true, onPress: vi.fn() },
        ]}
        itemKey="web-1"
        onClose={onClose}
        reactions={{
          emojis: ["👍", "❤️"],
          selected: ["👍"],
          moreButton: "callback",
          onSelect: onReact,
          onMorePress: vi.fn(),
        }}
      >
        <span>Message body</span>
      </HoldMenu>,
    );

    const trigger = container.querySelector('[data-hold-menu-item="web-1"]') as HTMLElement;
    expect(trigger).not.toBeNull();

    // Right-click opens popover with reactions + actions.
    fireEvent.contextMenu(trigger);
    const thumbBtn = document.querySelector('[data-hold-menu-reaction="👍"]') as HTMLButtonElement;
    expect(thumbBtn).not.toBeNull();
    expect(thumbBtn.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-hold-menu-action="reply"]')).not.toBeNull();
    expect(
      document.querySelector('[data-hold-menu-action="disabled-item"]')?.getAttribute("aria-disabled"),
    ).toBe("true");

    // Pick a reaction.
    fireEvent.click(thumbBtn);
    expect(onReact).toHaveBeenCalledWith({ kind: "emoji", emoji: "👍" });
    expect(onClose).toHaveBeenCalledWith("picked");
    expect(document.querySelector('[data-hold-menu-actions]')).toBeNull();

    // Open again via Shift+F10 keyboard shortcut and trigger an action.
    fireEvent.keyDown(trigger, { key: "F10", shiftKey: true });
    const replyItem = document.querySelector('[data-hold-menu-action="reply"]') as HTMLElement;
    expect(replyItem).not.toBeNull();
    fireEvent.click(replyItem);
    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenLastCalledWith("picked");
    expect(order).toEqual(["react", "close:picked", "reply", "close:picked"]);
  });

  it("enforces single-menu coordination across multiple web <HoldMenu.Root> items", () => {
    const onCloseA = vi.fn();
    const { container } = render(
      <div>
        <HoldMenu.Root itemKey="a" onClose={onCloseA}>
          <HoldMenu.Trigger>
            <span>Row A</span>
          </HoldMenu.Trigger>
          <HoldMenu.Actions>
            <HoldMenu.Item id="copy-a" onPress={vi.fn()} title="Copy A" />
          </HoldMenu.Actions>
        </HoldMenu.Root>
        <HoldMenu.Root itemKey="b">
          <HoldMenu.Trigger>
            <span>Row B</span>
          </HoldMenu.Trigger>
          <HoldMenu.Actions>
            <HoldMenu.Item id="copy-b" onPress={vi.fn()} title="Copy B" />
          </HoldMenu.Actions>
        </HoldMenu.Root>
      </div>,
    );

    const triggerA = container.querySelector('[data-hold-menu-item="a"]') as HTMLElement;
    const triggerB = container.querySelector('[data-hold-menu-item="b"]') as HTMLElement;

    act(() => {
      fireEvent.contextMenu(triggerA);
    });
    expect(document.querySelector('[data-hold-menu-action="copy-a"]')).not.toBeNull();

    act(() => {
      fireEvent.contextMenu(triggerB);
    });
    expect(onCloseA).toHaveBeenCalledWith("dismissed");
    expect(document.querySelector('[data-hold-menu-action="copy-a"]')).toBeNull();
    expect(document.querySelector('[data-hold-menu-action="copy-b"]')).not.toBeNull();
  });
});

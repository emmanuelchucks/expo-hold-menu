// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

type Props = Record<string, unknown> & { children?: ReactNode };

// Where the native module isn't linked (Expo Go), the Trigger is a plain React Native View.
const { views } = vi.hoisted(() => ({ views: [] as Props[] }));

vi.mock("react-native", async () => ({
  ...(await vi.importActual<object>("./react-native-stub")),
  View: (props: Props) => {
    views.push(props);
    return createElement("div", null, props.children);
  },
}));

vi.mock("expo", () => ({
  requireOptionalNativeModule: () => null,
  requireNativeView: () => null,
}));

import { HoldMenu } from "../../packages/expo-hold-menu/src/HoldMenu";

describe("HoldMenu without its native module", () => {
  afterEach(() => {
    cleanup();
    views.length = 0;
  });

  it("renders the Trigger as a View that keeps the app's own accessibility actions", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const actions = [{ name: "activate", label: "Open link" }];
    const onAction = vi.fn();
    const { container } = render(
      <HoldMenu.Root>
        <HoldMenu.Trigger accessibilityActions={actions} accessible onAccessibilityAction={onAction} testID="bubble">
          <span>Hello</span>
        </HoldMenu.Trigger>
      </HoldMenu.Root>,
    );
    expect(container.textContent).toBe("Hello");
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ accessibilityActions: actions, accessible: true, onAccessibilityAction: onAction, testID: "bubble" });
    vi.mocked(console.warn).mockRestore();
  });
});

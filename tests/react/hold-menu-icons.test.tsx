// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Component, createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Props = Record<string, unknown> & { children?: ReactNode };

// Android, where `md` icons are drawn by expo-symbols before the menu presents.
const { triggers, iconProps } = vi.hoisted(() => ({
  triggers: [] as Props[],
  iconProps: [] as Props[],
}));

vi.mock("react-native", async () => ({
  ...(await vi.importActual<object>("./react-native-stub")),
  Platform: { OS: "android" },
}));

vi.mock("expo-modules-core", () => ({
  requireOptionalNativeModule: () => ({ dismiss: async () => true }),
  requireNativeViewManager: (_module: string, name: string) =>
    class NativeView extends Component<Props> {
      open = async () => true;
      close = async () => true;
      render() {
        if (name === "HoldMenuView") triggers.push(this.props);
        if (name === "HoldMenuItemIconView") iconProps.push(this.props);
        return createElement("div", null, this.props.children);
      }
    },
}));

type Loader = (name: string, size: number, color: string) => Promise<{ uri: string }>;

type ExpoSymbols = { getMaterialSymbolSourceAsync?: Loader; unstable_getMaterialSymbolSourceAsync?: Loader };

// `null` is an app without expo-symbols: importing it fails, as Metro's optional `import()` does.
async function setup(expoSymbols: ExpoSymbols | null) {
  vi.resetModules();
  vi.doMock("../../packages/expo-hold-menu/node_modules/expo-symbols", () => {
    if (expoSymbols === null) throw new Error("Cannot find module 'expo-symbols'");
    return { getMaterialSymbolSourceAsync: undefined, unstable_getMaterialSymbolSourceAsync: undefined, ...expoSymbols };
  });
  const { HoldMenu } = await import("../../packages/expo-hold-menu/src/HoldMenu");
  render(
    <HoldMenu.Root>
      <HoldMenu.Trigger>
        <span />
      </HoldMenu.Trigger>
      <HoldMenu.Content>
        <HoldMenu.Actions>
          <HoldMenu.Item onSelect={() => {}}>
            <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
            <HoldMenu.ItemIcon md="reply" sf="arrowshape.turn.up.backward" />
          </HoldMenu.Item>
          <HoldMenu.Item onSelect={() => {}}>
            <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
            <HoldMenu.ItemIcon md="delete" sf="trash" />
          </HoldMenu.Item>
        </HoldMenu.Actions>
      </HoldMenu.Content>
    </HoldMenu.Root>,
  );
  // The trigger's mount looks up expo-symbols, before any hold.
  await act(() => vi.dynamicImportSettled());
}

function hold(token: number) {
  act(() => {
    const trigger = triggers[triggers.length - 1]!;
    (trigger.onHoldStart as (e: unknown) => void)({ nativeEvent: { token } });
  });
}

function latestIcon(md: string): Props {
  const icon = iconProps.findLast((props) => props.md === md);
  if (!icon) throw new Error(`no icon ${md}`);
  return icon;
}

describe("HoldMenu.ItemIcon md (Android)", () => {
  beforeEach(() => {
    triggers.length = 0;
    iconProps.length = 0;
  });
  afterEach(() => {
    cleanup();
  });

  it("loads the symbol font when the trigger mounts, draws every icon at once, and marks them pending until drawn", async () => {
    const draws = new Map<string, (uri: string) => void>();
    const load = vi.fn<Loader>(
      (name) => new Promise((resolve) => draws.set(name, (uri) => resolve({ uri }))),
    );
    await setup({ unstable_getMaterialSymbolSourceAsync: load });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith("more_horiz", 24, "white");

    hold(1);
    expect(load.mock.calls.map(([name]) => name)).toEqual(["more_horiz", "reply", "delete"]);
    expect(latestIcon("reply")).toMatchObject({ mdPending: true, mdSource: undefined });
    expect(latestIcon("delete")).toMatchObject({ mdPending: true, mdSource: undefined });

    await act(async () => {
      draws.get("reply")!("file:///cache/reply.png");
      draws.get("delete")!("file:///cache/delete.png");
    });
    expect(latestIcon("reply")).toMatchObject({ mdPending: false, mdSource: "file:///cache/reply.png" });
    expect(latestIcon("delete")).toMatchObject({ mdPending: false, mdSource: "file:///cache/delete.png" });
  });

  it("opens without the icon when a symbol fails to draw, and tries again on the next hold", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let fail = true;
    const load = vi.fn<Loader>(async (name) => {
      if (fail && name === "reply") throw new Error("disk full");
      return { uri: `file:///cache/${name}.png` };
    });
    await setup({ unstable_getMaterialSymbolSourceAsync: load });
    hold(1);
    await act(async () => {});
    expect(latestIcon("reply")).toMatchObject({ mdPending: false, mdSource: undefined });
    expect(latestIcon("delete")).toMatchObject({ mdPending: false, mdSource: "file:///cache/delete.png" });
    const replyDraws = () => load.mock.calls.filter(([name]) => name === "reply").length;
    expect(replyDraws()).toBe(1);

    fail = false;
    act(() => {
      (triggers[triggers.length - 1]!.onClose as () => void)();
    });
    hold(2);
    await act(async () => {});
    expect(replyDraws()).toBe(2);
    expect(latestIcon("reply")).toMatchObject({ mdPending: false, mdSource: "file:///cache/reply.png" });
    warn.mockRestore();
  });

  it("without expo-symbols, icons are left out at once with one warning naming the import error, and nothing waits", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setup(null);
    hold(1);
    expect(latestIcon("reply")).toMatchObject({ mdPending: false, mdSource: undefined });
    expect(latestIcon("delete")).toMatchObject({ mdPending: false, mdSource: undefined });
    const warnings = warn.mock.calls.map(([message]) => String(message)).filter((m) => m.includes("expo-symbols"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("npx expo install expo-symbols");
    expect(warnings[0]).toContain("couldn't be imported: Error:");
    warn.mockRestore();
  });

  it("with an expo-symbols that has no renderer, icons are left out and the warning says so", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setup({});
    hold(1);
    expect(latestIcon("reply")).toMatchObject({ mdPending: false, mdSource: undefined });
    const warnings = warn.mock.calls.map(([message]) => String(message)).filter((m) => m.includes("expo-symbols"));
    expect(warnings).toEqual([
      "[expo-hold-menu] <HoldMenu.ItemIcon md> needs getMaterialSymbolSourceAsync from expo-symbols, and this version of expo-symbols has none",
    ]);
    warn.mockRestore();
  });

  it("uses expo-symbols' stable getMaterialSymbolSourceAsync over the unstable one", async () => {
    const stable = vi.fn<Loader>(async (name) => ({ uri: `file:///cache/${name}.png` }));
    const unstable = vi.fn<Loader>(async (name) => ({ uri: `file:///old/${name}.png` }));
    await setup({ getMaterialSymbolSourceAsync: stable, unstable_getMaterialSymbolSourceAsync: unstable });
    hold(1);
    await act(async () => {});
    expect(unstable).not.toHaveBeenCalled();
    expect(latestIcon("reply")).toMatchObject({ mdPending: false, mdSource: "file:///cache/reply.png" });
  });
});

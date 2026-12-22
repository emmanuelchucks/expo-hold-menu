import { createElement } from "react";
import type { ReactNode } from "react";

// Minimal stub for Vitest so Vite never attempts to parse react-native's Flow source.
// Individual tests override behaviors via `vi.mock("react-native", ...)`.
export const StyleSheet = {
  flatten: (style: unknown): unknown => {
    if (!Array.isArray(style)) return style;
    return Object.assign({}, ...style.filter((s) => s && typeof s === "object"));
  },
};

export function View({
  dataSet,
  testID,
  style,
  children,
  ...rest
}: {
  dataSet?: Record<string, string | undefined>;
  testID?: string;
  style?: unknown;
  children?: ReactNode;
  [key: string]: unknown;
}): ReactNode {
  const domProps: Record<string, unknown> = { ...rest };
  if (style !== undefined) {
    domProps.style = StyleSheet.flatten(style);
  }
  if (testID !== undefined) {
    domProps["data-testid"] = testID;
  }
  if (dataSet !== undefined) {
    for (const [key, value] of Object.entries(dataSet)) {
      if (value === undefined) continue;
      const attr = `data-${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
      domProps[attr] = value;
    }
  }
  return createElement("div", domProps, children);
}

/** Stands in for React Native's parser, for `#rrggbb` alone: ARGB as Android's signed int, `undefined` for anything else. */
export const processColor = (color: unknown): number | undefined =>
  typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? parseInt(`ff${color.slice(1)}`, 16) | 0 : undefined;

export const Platform = { OS: "ios" as string };

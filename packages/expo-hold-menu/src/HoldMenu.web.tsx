import type { ReactNode } from "react";
import { View } from "react-native";
import type { HoldMenuProps } from "./types";

/**
 * Web entry scaffold for <HoldMenu> (M4 fills in full React Aria popover implementation).
 */
export function HoldMenu({ style, children }: HoldMenuProps): ReactNode {
  return <View style={style}>{children}</View>;
}

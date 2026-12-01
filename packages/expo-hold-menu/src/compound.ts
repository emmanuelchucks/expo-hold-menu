import type { ReactElement, ReactNode } from "react";
import { Fragment, isValidElement } from "react";
import type {
  HoldMenuAction,
  HoldMenuActionEntry,
  HoldMenuConfig,
  HoldMenuReactionsConfig,
  HoldMenuWrapperProps,
  HoldMenuCloseReason,
  HoldMenuHandle,
  HoldMenuTheme,
} from "./types";
import type { ComponentRef, Ref, RefObject } from "react";
import type { View } from "react-native";

export interface HoldMenuTriggerProps {
  children: ReactNode;
}

export interface HoldMenuActionsProps {
  children: ReactNode;
}

export interface HoldMenuSectionProps {
  id: string;
  title?: string;
  children: ReactNode;
}

export type HoldMenuItemProps = HoldMenuAction;
export type HoldMenuReactionsProps = HoldMenuReactionsConfig;

export interface HoldMenuRootProps extends HoldMenuWrapperProps {
  itemKey: string;
  alignment?: "leading" | "trailing" | undefined;
  disabled?: boolean | undefined;
  theme?: Partial<HoldMenuTheme> | undefined;
  returnFocusRef?:
    | RefObject<ComponentRef<typeof View> | null>
    | (() => ComponentRef<typeof View> | null)
    | undefined;
  onHoldStart?: (() => void) | undefined;
  onOpen?: (() => void) | undefined;
  onClose?: ((reason: HoldMenuCloseReason) => void) | undefined;
  ref?: Ref<HoldMenuHandle> | undefined;
  children: ReactNode;
}

// Marker components (never mounted into the native tree directly; lazily compiled on hold start).
export function HoldMenuTrigger(_props: HoldMenuTriggerProps): ReactNode {
  return null;
}
HoldMenuTrigger.displayName = "HoldMenu.Trigger";

export function HoldMenuReactions(_props: HoldMenuReactionsProps): ReactNode {
  return null;
}
HoldMenuReactions.displayName = "HoldMenu.Reactions";

export function HoldMenuActions(_props: HoldMenuActionsProps): ReactNode {
  return null;
}
HoldMenuActions.displayName = "HoldMenu.Actions";

export function HoldMenuSection(_props: HoldMenuSectionProps): ReactNode {
  return null;
}
HoldMenuSection.displayName = "HoldMenu.Section";

export function HoldMenuItem(_props: HoldMenuItemProps): ReactNode {
  return null;
}
HoldMenuItem.displayName = "HoldMenu.Item";

function flattenElements(nodes: ReactNode): ReactElement[] {
  const out: ReactElement[] = [];
  const visit = (node: ReactNode) => {
    if (node === null || node === undefined || typeof node === "boolean") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (isValidElement(node)) {
      if (node.type === Fragment) {
        visit((node.props as { children?: ReactNode }).children);
      } else {
        out.push(node);
      }
    }
  };
  visit(nodes);
  return out;
}

export function extractTrigger(children: ReactNode): ReactNode {
  const elements = flattenElements(children);
  const triggers = elements.filter((el) => el.type === HoldMenuTrigger);
  if (__DEV__ && triggers.length !== 1) {
    console.error(
      `[expo-hold-menu] <HoldMenu.Root> requires exactly one <HoldMenu.Trigger> child (found ${triggers.length}).`,
    );
  }
  const trigger = triggers[0];
  return trigger ? (trigger.props as HoldMenuTriggerProps).children : null;
}

function compileActionItems(nodes: ReactNode): HoldMenuAction[] {
  const items: HoldMenuAction[] = [];
  for (const el of flattenElements(nodes)) {
    if (el.type === HoldMenuItem) {
      items.push(el.props as HoldMenuItemProps);
    } else if (__DEV__) {
      console.warn(
        "[expo-hold-menu] Unexpected element inside <HoldMenu.Section>; only <HoldMenu.Item> is inspected lazily. " +
          "Do not wrap <HoldMenu.Item> in custom components — use Layer 1A getMenu() for dynamic composition.",
      );
    }
  }
  return items;
}

/**
 * Lazily compiles compound JSX children (<HoldMenu.Reactions>, <HoldMenu.Actions>,
 * <HoldMenu.Section>, <HoldMenu.Item>) into a HoldMenuConfig at hold time.
 */
export function compileParts(children: ReactNode): HoldMenuConfig {
  const elements = flattenElements(children);
  let reactions: HoldMenuReactionsConfig | null = null;
  const actions: HoldMenuActionEntry[] = [];

  for (const el of elements) {
    if (el.type === HoldMenuTrigger) continue;
    if (el.type === HoldMenuReactions) {
      reactions = el.props as HoldMenuReactionsProps;
      continue;
    }
    if (el.type === HoldMenuActions) {
      for (const child of flattenElements((el.props as HoldMenuActionsProps).children)) {
        if (child.type === HoldMenuItem) {
          actions.push(child.props as HoldMenuItemProps);
        } else if (child.type === HoldMenuSection) {
          const secProps = child.props as HoldMenuSectionProps;
          actions.push({
            id: secProps.id,
            title: secProps.title,
            items: compileActionItems(secProps.children),
          });
        } else if (__DEV__) {
          console.warn(
            "[expo-hold-menu] Unexpected element inside <HoldMenu.Actions>; only <HoldMenu.Item> and <HoldMenu.Section> " +
              "are inspected lazily. Use getMenu() if you need custom wrapper components.",
          );
        }
      }
      continue;
    }
    if (__DEV__) {
      console.warn(
        "[expo-hold-menu] Unexpected child inside <HoldMenu.Root>; expected HoldMenu.Trigger, HoldMenu.Reactions, or HoldMenu.Actions.",
      );
    }
  }

  return { actions, reactions };
}

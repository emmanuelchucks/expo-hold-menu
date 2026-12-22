import type { ComponentType, ReactNode, Ref } from "react";
import type { ProcessedColorValue, ViewProps } from "react-native";
import type { HoldMenuMaterialColors } from "../types.js";
import { requireNativeView, requireOptionalNativeModule } from "expo";

/** Native answers with the hold's token: the menu that opened, or that is closing. 0 when there's none. */
export interface NativeHoldMenuHandle {
  open: () => Promise<number>;
  close: () => Promise<number>;
}

interface NativeHoldMenuViewProps extends ViewProps {
  menuId: string;
  recyclingKey?: string | null | undefined;
  disabled?: boolean | undefined;
  onHoldStart: (event: { nativeEvent: { token: number } }) => void;
  onOpen: () => void;
  onClose: () => void;
  ref?: Ref<NativeHoldMenuHandle>;
  children: ReactNode;
}

interface PartProps extends Pick<ViewProps, "style"> {
  children?: ReactNode;
}

// `rowTestID`, not `testID`: React Native would put `testID` on the hidden part view; this one tags the row the menu draws.
interface NativeParts {
  Trigger: ComponentType<NativeHoldMenuViewProps>;
  Content: ComponentType<
    PartProps & {
      menuId: string;
      token: number;
      align: string;
      materialColors?: Record<keyof HoldMenuMaterialColors, ProcessedColorValue | null | undefined>;
      rowTestID?: string | undefined;
    }
  >;
  Reactions: ComponentType<PartProps & { label?: string | undefined }>;
  Reaction: ComponentType<
    PartProps & {
      emoji: string;
      selected: boolean;
      label?: string | undefined;
      rowTestID?: string | undefined;
      onSelect: () => void;
    }
  >;
  EmojiPicker: ComponentType<
    PartProps & {
      label: string;
      rowTestID?: string | undefined;
      onSelect: (event: { nativeEvent: { emoji: string } }) => void;
    }
  >;
  MoreReactions: ComponentType<
    PartProps & {
      label: string;
      rowTestID?: string | undefined;
      onSelect: () => void;
    }
  >;
  Actions: ComponentType<PartProps & { label?: string | undefined }>;
  Group: ComponentType<PartProps>;
  Item: ComponentType<
    PartProps & {
      destructive: boolean;
      itemDisabled: boolean;
      rowTestID?: string | undefined;
      onSelect: () => void;
    }
  >;
  ItemTitle: ComponentType<PartProps & { text: string }>;
  ItemIcon: ComponentType<
    PartProps & {
      sf?: string | undefined;
      md?: string | undefined;
      mdPending: boolean;
      mdSource?: string | undefined;
    }
  >;
}

const nativeModule = requireOptionalNativeModule<{ dismiss: () => Promise<number> }>("ExpoHoldMenu");

function view<P extends object>(name: string): ComponentType<P> {
  return requireNativeView<P>("ExpoHoldMenu", name);
}

/** `null` where the native module isn't linked (for example Expo Go): children render plainly. */
export const NativeParts: NativeParts | null =
  nativeModule === null
    ? null
    : {
        Trigger: view("HoldMenuView"),
        Content: view("HoldMenuContentView"),
        Reactions: view("HoldMenuReactionsView"),
        Reaction: view("HoldMenuReactionView"),
        EmojiPicker: view("HoldMenuEmojiPickerView"),
        MoreReactions: view("HoldMenuMoreReactionsView"),
        Actions: view("HoldMenuActionsView"),
        Group: view("HoldMenuGroupView"),
        Item: view("HoldMenuItemView"),
        ItemTitle: view("HoldMenuItemTitleView"),
        ItemIcon: view("HoldMenuItemIconView"),
      };

if (__DEV__ && nativeModule === null) {
  console.warn(
    "[expo-hold-menu] Native module 'ExpoHoldMenu' is not linked (for example in Expo Go). " +
      "Children render directly; create a development build to enable native hold menus.",
  );
}

export function dismissNativeHoldMenu(): Promise<number> {
  return nativeModule === null ? Promise.resolve(0) : nativeModule.dismiss();
}

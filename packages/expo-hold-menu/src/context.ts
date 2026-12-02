import { createContext } from "react";
import type {
  HoldMenuHandle,
  HoldMenuKeyboardAdapter,
  HoldMenuLabels,
  HoldMenuTheme,
} from "./types";

export interface HoldMenuProviderValue {
  theme?: HoldMenuTheme | undefined;
  keyboardAdapter: HoldMenuKeyboardAdapter;
  androidIconFont?: string | undefined;
  labels: HoldMenuLabels;
}

export const DEFAULT_LABELS: HoldMenuLabels = {
  closeMenu: "Close menu",
  moreEmoji: "More emoji",
  reactWith: (emoji: string) => `React with ${emoji}`,
  moreAction: "More",
};

export interface RowHoldState {
  isHolding: boolean;
  isOpen: boolean;
  ownsPressFeedback: boolean;
  open: () => Promise<boolean>;
}

export const HoldMenuProviderContext = createContext<HoldMenuProviderValue | null>(null);
export const RowHoldContext = createContext<RowHoldState | null>(null);

export type HoldMenuStage = "resting" | "waiting" | "open";

export interface HoldMenuControllerState {
  readonly activeKey: string | null;
  readonly stage: HoldMenuStage;
}

export interface HoldMenuController {
  open: (itemKey: string) => Promise<boolean>;
  close: () => Promise<boolean>;
  getState: () => HoldMenuControllerState;
  subscribe: (listener: (state: HoldMenuControllerState) => void) => () => void;
  /** @internal */
  _register: (itemKey: string, handle: HoldMenuHandle) => () => void;
  /** @internal */
  _setStage: (itemKey: string, stage: HoldMenuStage) => void;
}

export const HoldMenuControllerContext = createContext<HoldMenuController | null>(null);

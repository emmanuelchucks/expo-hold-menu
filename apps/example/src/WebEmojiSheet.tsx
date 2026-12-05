import type { ReactNode } from "react";

export interface WebEmojiSheetProps {
  open: boolean;
  dark: boolean;
  onPick: (emoji: string) => void;
  onClose: () => void;
}

export function WebEmojiSheet(_props: WebEmojiSheetProps): ReactNode {
  return null;
}

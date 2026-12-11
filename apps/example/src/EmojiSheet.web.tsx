import type { ReactNode } from "react";
import { Dialog } from "react-aria-components/Dialog";
import { Modal, ModalOverlay } from "react-aria-components/Modal";
import { EXTRA_EMOJIS } from "./data";

export interface EmojiSheetProps {
  open: boolean;
  dark: boolean;
  onPick: (emoji: string) => void;
  onClose: () => void;
}

export function EmojiSheet({ open, dark, onPick, onClose }: EmojiSheetProps): ReactNode {
  return (
    <ModalOverlay
      isDismissable
      isOpen={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        backgroundColor: "rgba(0, 0, 0, 0.36)",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
      }}
    >
      <Modal
        style={{
          width: "100%",
          maxWidth: 420,
          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,
          backgroundColor: dark ? "#1C1E22" : "#FFFFFF",
          border: `1px solid ${dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.08)"}`,
          boxShadow: "0 -12px 36px rgba(0,0,0,0.25)",
          padding: 18,
          boxSizing: "border-box",
          outline: "none",
        }}
      >
        <Dialog aria-label="Emoji picker" style={{ outline: "none" }}>
          <div
            style={{
              width: 36,
              height: 4,
              borderRadius: 99,
              margin: "0 auto 14px",
              backgroundColor: dark ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.18)",
            }}
          />
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
              gap: 8,
            }}
          >
            {EXTRA_EMOJIS.map((emoji) => (
              <button
                data-testid={`sheet-emoji-${emoji}`}
                key={emoji}
                onClick={() => {
                  onPick(emoji);
                  onClose();
                }}
                style={{
                  height: 46,
                  borderRadius: 12,
                  border: "none",
                  backgroundColor: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)",
                  fontSize: 24,
                  cursor: "pointer",
                }}
                type="button"
              >
                {emoji}
              </button>
            ))}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

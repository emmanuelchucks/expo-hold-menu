import type { HoldMenuTheme } from "expo-hold-menu";

export interface ChatMessage {
  id: string;
  mine: boolean;
  sender: string;
  text: string;
  time: string;
  reactions: Record<string, boolean>;
  pinned?: boolean;
  edited?: boolean;
  canEdit?: boolean;
  collapsible?: boolean;
}

const TALL_INCOMING_TEXT = Array.from(
  { length: 20 },
  (_, i) =>
    `${i + 1}. Incoming tall paragraph — checking how a very tall message from someone else lifts, shrinks, and fades cleanly whether near the top, middle, or right above the keyboard.`,
).join("\n\n");

const TALL_OUTGOING_TEXT = Array.from(
  { length: 20 },
  (_, i) =>
    `${i + 1}. Outgoing tall paragraph — checking trailing alignment on my own very tall message when collapsed vs expanded with Read more and with the keyboard up or down.`,
).join("\n\n");

export const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "msg-1",
    mine: false,
    sender: "Kofi",
    text: "Did you test the hold menu on a long multi-line message near the top of the screen?",
    time: "09:41",
    reactions: { "👍": true },
  },
  {
    id: "msg-2",
    mine: true,
    sender: "You",
    text: "Yeah! Long-press any bubble here — or slide straight from the bubble onto a reaction or action without lifting your thumb.",
    time: "09:42",
    reactions: { "❤️": true },
    canEdit: true,
  },
  {
    id: "msg-3",
    mine: false,
    sender: "Kofi",
    text: "Nice. Let's also check what happens with a tall message that takes up a bunch of vertical space:\n\n1. Lifted preview keeps crisp corners and shadow\n2. Reaction bar sits cleanly above\n3. Action list fits below or beside without clipping\n4. Keyboard dismisses cleanly before lifting when the composer is focused.",
    time: "09:43",
    reactions: {},
  },
  {
    id: "msg-4",
    mine: true,
    sender: "You",
    text: "Short one 👌",
    time: "09:44",
    reactions: { "🔥": true },
    canEdit: true,
  },
  {
    id: "msg-5",
    mine: false,
    sender: "Kofi",
    text: "Try tapping the + button in the reaction bar to pick any emoji from the system picker, or tap an already-selected reaction to toggle it off.",
    time: "09:45",
    reactions: {},
  },
  {
    id: "msg-6",
    mine: true,
    sender: "You",
    text: "And right-click or Shift+F10 works on web via React Aria with full keyboard navigation.",
    time: "09:46",
    reactions: {},
    canEdit: true,
  },
  {
    id: "msg-7",
    mine: false,
    sender: "Kofi",
    text: TALL_INCOMING_TEXT,
    time: "09:47",
    reactions: { "👍": true },
    collapsible: true,
  },
  {
    id: "msg-8",
    mine: true,
    sender: "You",
    text: TALL_OUTGOING_TEXT,
    time: "09:48",
    reactions: { "❤️": true },
    canEdit: true,
    collapsible: true,
  },
  {
    id: "msg-9",
    mine: false,
    sender: "Kofi",
    text: "Last message right above the composer — great for testing bottom-edge + keyboard-up holds.",
    time: "09:49",
    reactions: {},
  },
];

export const QUICK_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

export const CUSTOM_THEMES: Record<string, { label: string; theme: HoldMenuTheme }> = {
  system: {
    label: "System",
    theme: {
      colorScheme: "system",
      backdrop: { kind: "platform" },
    },
  },
  midnight: {
    label: "Midnight Violet",
    theme: {
      colorScheme: "dark",
      androidDynamicColor: false,
      backdrop: { kind: "blur", androidBlurRadius: 28 },
      radii: { panel: 18, bar: 28 },
      colors: {
        dark: {
          surface: "#1E1B2E",
          surfaceBorder: "#3A3356",
          text: "#F5F3FF",
          secondaryText: "#A79DC7",
          destructive: "#FB7185",
          highlight: "rgba(167, 139, 250, 0.22)",
          reactionSelected: "rgba(139, 92, 246, 0.36)",
          separator: "rgba(167, 139, 250, 0.16)",
        },
      },
    },
  },
  espresso: {
    label: "Warm Paper",
    theme: {
      colorScheme: "light",
      androidDynamicColor: false,
      backdrop: { kind: "scrim" },
      radii: { panel: 14, bar: 24 },
      colors: {
        light: {
          surface: "#FDF8F3",
          surfaceBorder: "#E7DACB",
          text: "#2C1E14",
          secondaryText: "#7C6757",
          destructive: "#C83E2B",
          highlight: "rgba(140, 88, 48, 0.10)",
          reactionSelected: "rgba(196, 114, 48, 0.22)",
          separator: "rgba(140, 88, 48, 0.14)",
          scrim: "rgba(28, 18, 10, 0.34)",
        },
      },
    },
  },
};

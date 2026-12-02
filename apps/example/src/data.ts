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
    `${i + 1}. Stop ${i + 1} along the coast road — quick detour for fresh coconut water, a photo break by the cliffs, and catching up before we roll on to the next town.`,
).join("\n\n");

const TALL_OUTGOING_TEXT = Array.from(
  { length: 20 },
  (_, i) =>
    `${i + 1}. Packing note ${i + 1} — spare charger, sunscreen, extra film roll, light jacket for the evening breeze, and a dry bag for the beach stop.`,
).join("\n\n");

export const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "msg-1",
    mine: false,
    sender: "Kofi",
    text: "Are we still on for dinner in Osu tonight? Thinking we meet around 7 before it gets packed.",
    time: "09:41",
    reactions: { "👍": true },
  },
  {
    id: "msg-2",
    mine: true,
    sender: "You",
    text: "100%! Just wrapping up a quick deploy, then I'll head over. Should we grab the terrace table?",
    time: "09:42",
    reactions: { "❤️": true },
    canEdit: true,
  },
  {
    id: "msg-3",
    mine: false,
    sender: "Kofi",
    text: "Yes, terrace is way better once the breeze kicks in. Rough plan for Saturday too:\n\n1. Coffee at Jamestown around 9:30\n2. Pick up Ama and head down to Labadi\n3. Lunch by the water before the afternoon sun\n4. Back in town before 6 for the game",
    time: "09:43",
    reactions: {},
  },
  {
    id: "msg-4",
    mine: true,
    sender: "You",
    text: "Sounds solid 👌",
    time: "09:44",
    reactions: { "🔥": true },
    canEdit: true,
  },
  {
    id: "msg-5",
    mine: false,
    sender: "Kofi",
    text: "Also let me know if Kwame is joining so I can add one more seat to the booking.",
    time: "09:45",
    reactions: {},
  },
  {
    id: "msg-6",
    mine: true,
    sender: "You",
    text: "He just texted — he's in, bringing his camera too.",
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
    text: "Awesome, see you at 7!",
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
      androidDynamicColor: false,
      backdrop: { kind: "platform" },
    },
  },
  dynamic: {
    label: "Material You",
    theme: {
      colorScheme: "system",
      androidDynamicColor: true,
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

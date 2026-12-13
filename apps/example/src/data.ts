export interface ChatMessage {
  id: string;
  mine: boolean;
  sender: string;
  text: string;
  time: string;
  reactions: Record<string, boolean>;
  pinned?: boolean;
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

// Showcase mode (README clips) reads as a real chat, so its tall messages are written out rather than one line
// repeated: Kofi's plan runs well past a screen (Android shows its start, cut), mine a little over one (iOS shrinks
// it whole). The harness keeps the repeated fixtures above, which its drivers find by text.
const SHOWCASE_TALL_INCOMING_TEXT = [
  "1. Leave Osu at 7:30 sharp so we beat the Kasoa traffic. I'll pick up Ama on the way, she said she'll be ready.",
  "2. Breakfast at the waakye spot near Kasoa junction. Get there early, she sells out of the shito by 9.",
  "3. Quick stop at Winneba for fuel and water. There's a clean washroom at the Total station if anyone needs it.",
  "4. Kakum by 11 for the canopy walk. Bring cash for the ranger, the card machine was down last time.",
  "5. Lunch at the hans cottage with the crocodiles. Their red red is worth the wait, order before you sit.",
  "6. Cape Coast Castle tour at 2. Tickets are at the gate; the 2 o'clock guide is the good one.",
  "7. Walk down to the beach behind the castle for photos while the light is still soft.",
  "8. Coconut stand by the fishing boats, then drive along the coast road to Elmina before sunset.",
  "9. Elmina for the sunset and the fish market. Kwame wants grilled tilapia, so we'll find the woman he likes.",
  "10. Head back by 7. Whoever isn't driving keeps the playlist going and the driver awake.",
  "11. Drop Ama in Kasoa, then straight to the stadium for the 9 o'clock game.",
  "12. If we're late, we'll catch the second half at the spot in Osu instead, no stress.",
  "Sunday is free, so nobody has to rush back. If the weather holds we can do Kokrobite in the morning instead.",
  "Ama says her cousin has a room in Cape Coast if we want to stay the night and come back slowly. I said we'd decide on the day.",
  "Budget: fuel split four ways, everyone pays their own food, and I'll cover the canopy tickets since I owe Kwame from last time.",
  "Anything I've missed, tell me before Friday so I can sort it.",
].join("\n\n");

const SHOWCASE_TALL_OUTGOING_TEXT = [
  "Packing list so far, add anything I've missed:",
  "• Power bank and both chargers, the long cable too",
  "• Sunscreen, hats and the big umbrella for the beach",
  "• Two cool boxes: one for drinks, one for the food",
  "• Cash in small notes for the canopy walk and the stands",
  "• Swimming things and a towel each",
  "• The speaker, charged, and the aux cable for the car",
  "• Ama's camera bag, she asked me to bring it",
  "• Plastic bags for wet clothes on the way back",
  "• First aid kit from the car, check the plasters",
  "• Mosquito spray for the evening at Elmina",
  "• Snacks for the drive: plantain chips, groundnuts, the biscuits Kwame likes",
  "• A light jacket each, the breeze gets cold after sunset",
  "• Kwame's spare phone charger, he will forget his",
].join("\n\n");

export const SHOWCASE_MESSAGES: ChatMessage[] = INITIAL_MESSAGES.map((m) =>
  m.id === "msg-7"
    ? { ...m, text: SHOWCASE_TALL_INCOMING_TEXT }
    : m.id === "msg-8"
      ? { ...m, text: SHOWCASE_TALL_OUTGOING_TEXT }
      : m,
);

export const QUICK_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;
export const EXTRA_EMOJIS = [
  "🔥",
  "🎉",
  "👏",
  "🙌",
  "💯",
  "✨",
  "🚀",
  "🫡",
  "🤝",
  "🥳",
  "🤯",
  "🫶",
  "👀",
  "☕",
  "🌴",
  "📸",
] as const;

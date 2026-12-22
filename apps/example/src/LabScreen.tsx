import type { ComponentRef, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  AppState,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { dismissHoldMenu, HoldMenu, useHoldMenu } from "expo-hold-menu";
import type { HoldMenuHandle } from "expo-hold-menu";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useDark } from "./appearance";
import { QUICK_EMOJIS } from "./data";


/**
 * Edge-case verification lab:
 * - HoldMenu inside a React Native <Modal> (Android Back + iOS modal VC), with a Reply that focuses the
 *   modal's composer and a Delete that removes the trigger
 * - Trigger with user `style.transform` (Android inner GroupView container)
 * - Programmatic ref `open()` + global `dismissHoldMenu()`, and what `open()` answers, twice at once; `close()` twice
 *   during one close and once after, each logged against `onOpenChange(false)`
 * - Empty Content silent cancellation
 * - Inner RNGH Gesture.Tap() coexistence
 * - A menu opened only from its own button (`disabled` trigger + `open()`), with items straight in its list on both
 *   sides of a group (a line between each)
 * - A newer open replacing a menu that's open, or closing with a pick (on the screen and inside the <Modal>)
 * - What the Modal's menu and the actions-only menu told the app (open, pick, close), in order with the time
 * - A Modal that closes by itself
 * - `disabled` turning on mid-press
 * - A reaction arriving while the menu is open, on a bar whose parts carry the app's class names
 * - An actions-only menu whose first action is unavailable (where screen-reader focus starts)
 * - `dismissHoldMenu()` from JS while the app is in the background, as a server message might
 * - A menu in the app's own Material colours, with its emoji sheet
 * - Things pressed inside the bubble as the hold begins (a Pressable, a link in text), which the
 *   lifted picture must show at rest, with no signal from the app; red is "pressed"
 * - An `open()` that lands 2 s after its button, maybe once the app has gone, the screen is off, the shade or a
 *   <Modal> is over it, or a finger is pressing the trigger, its long press off or not (whose own Pressable must not
 *   then take the tap), or a finger once touched a trigger whose long press is off and whose content takes no touch
 */
function MenuButton(): ReactNode {
  const { open } = useHoldMenu();
  return (
    <Pressable
      accessibilityLabel="Message options"
      accessibilityRole="button"
      onPress={() => void open()}
      style={styles.button}
      testID="button-only-open"
    >
      <Text style={styles.buttonText}>⋯</Text>
    </Pressable>
  );
}

/**
 * Two menus, B opening by itself some time after A: a newer open replaces one that's open, or closing with a pick.
 * The log shows what the app was told, in order.
 */
function ReplacePair({ dark, delay, prefix = "" }: { dark: boolean; delay: number; prefix?: string }): ReactNode {
  const refs = { A: useRef<HoldMenuHandle>(null), B: useRef<HoldMenuHandle>(null) };
  const [entries, setEntries] = useState<string[]>([]);
  const note = (entry: string) => setEntries((prev) => [...prev, entry]);
  return (
    <>
      <Pressable
        onPress={() => {
          setEntries([]);
          void refs.A.current?.open();
          setTimeout(() => void refs.B.current?.open(), delay);
        }}
        style={styles.button}
        testID={`${prefix}replace-btn`}
      >
        <Text style={styles.buttonText}>Open A, then B {delay / 1000} s later</Text>
      </Pressable>
      <Text style={{ color: dark ? "#9CA3AF" : "#4B5563" }} testID={`${prefix}replace-log`}>
        {entries.length > 0 ? entries.join(" › ") : "Pick from A just before B opens, or don't"}
      </Text>
      <View style={styles.btnRow}>
        {(["A", "B"] as const).map((name) => (
          <HoldMenu.Root
            key={name}
            onOpenChange={(open) => note(`${name} ${open ? "open" : "closed"}`)}
            ref={refs[name]}
          >
            <HoldMenu.Trigger testID={`${prefix}replace-${name}`}>
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
                <Text style={{ color: dark ? "#F3F4F6" : "#111827" }}>Menu {name}</Text>
              </View>
            </HoldMenu.Trigger>
            <HoldMenu.Content>
              <HoldMenu.Actions>
                <HoldMenu.Item onSelect={() => note(`${name} picked`)} testID={`${prefix}replace-pick-${name}`}>
                  <HoldMenu.ItemTitle>Pick from {name}</HoldMenu.ItemTitle>
                </HoldMenu.Item>
              </HoldMenu.Actions>
            </HoldMenu.Content>
          </HoldMenu.Root>
        ))}
      </View>
    </>
  );
}

/** The app's own palette for each scheme, as a brand's would be: warm, so none of it can be the wallpaper's. */
const BRAND_COLORS = {
  light: {
    surfaceContainer: "#FFF4E5",
    surfaceContainerHigh: "rgb(255, 224, 184)",
    surfaceContainerHighest: "#FFD699",
    onSurface: "#4A2500",
    onSurfaceVariant: "#8A5A2B",
    outlineVariant: "#E0B27A",
    error: "#D00000",
  },
  dark: {
    surfaceContainer: "#2B1A0A",
    surfaceContainerHigh: "rgb(58, 36, 16)",
    surfaceContainerHighest: "#4A3018",
    onSurface: "#FFE8CC",
    onSurfaceVariant: "#D0A070",
    outlineVariant: "#6B4A28",
    error: "#FF6040",
  },
};

function BrandMenu({ dark, note }: { dark: boolean; note: (entry: string) => void }): ReactNode {
  return (
    <HoldMenu.Root onOpenChange={(open) => note(open ? "brand open" : "brand closed")}>
      <HoldMenu.Trigger testID="brand-trigger">
        <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
          <Text style={{ color: dark ? "#F3F4F6" : "#111827" }}>Hold me: my menu is the app's colours</Text>
        </View>
      </HoldMenu.Trigger>
      <HoldMenu.Content materialColors={dark ? BRAND_COLORS.dark : BRAND_COLORS.light}>
        <HoldMenu.Reactions>
          <HoldMenu.Reaction emoji="👍" onSelect={() => note("brand 👍")} selected />
          <HoldMenu.EmojiPicker
            accessibilityLabel="More emoji"
            onSelect={(emoji) => note(`brand ${emoji}`)}
            testID="brand-more"
          />
        </HoldMenu.Reactions>
        <HoldMenu.Actions>
          <HoldMenu.Item onSelect={() => note("brand picked")} testID="brand-reply">
            <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
            <HoldMenu.ItemIcon md="reply" sf="arrowshape.turn.up.backward" />
          </HoldMenu.Item>
          <HoldMenu.Item disabled onSelect={() => note("BUG: picked an unavailable action")}>
            <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
            <HoldMenu.ItemIcon md="forward" sf="arrowshape.turn.up.forward" />
          </HoldMenu.Item>
          <HoldMenu.Group>
            <HoldMenu.Item destructive onSelect={() => note("brand deleted")} testID="brand-delete">
              <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon md="delete" sf="trash" />
            </HoldMenu.Item>
          </HoldMenu.Group>
        </HoldMenu.Actions>
      </HoldMenu.Content>
    </HoldMenu.Root>
  );
}

/** Controls that show their press, inside a bubble: the hold takes the touch, so none is pressed in the picture. */
function PressedInside({ dark, note }: { dark: boolean; note: (entry: string) => void }): ReactNode {
  const [linkPressed, setLinkPressed] = useState(false);
  return (
    <HoldMenu.Root onOpenChange={(open) => note(open ? "pressed open" : "pressed closed")}>
      <HoldMenu.Trigger testID="pressed-trigger">
        <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6", gap: 8 }]}>
          <Pressable
            onPress={() => note("BUG if held: Pressable pressed")}
            style={({ pressed }) => [styles.button, pressed && styles.pressedMark]}
            testID="pressed-pressable"
          >
            <Text style={styles.buttonText}>Pressable</Text>
          </Pressable>
          <Text style={{ color: dark ? "#F3F4F6" : "#111827" }} testID="pressed-text">
            <Text
              onPress={() => note("BUG if held: link pressed")}
              onPressIn={() => setLinkPressed(true)}
              onPressOut={() => setLinkPressed(false)}
              style={linkPressed ? styles.pressedMark : { color: "#007AFF" }}
            >
              A link inside the text
            </Text>
          </Text>
        </View>
      </HoldMenu.Trigger>
      <HoldMenu.Content>
        <HoldMenu.Actions>
          <HoldMenu.Item onSelect={() => note("pressed picked")}>
            <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
          </HoldMenu.Item>
        </HoldMenu.Actions>
      </HoldMenu.Content>
    </HoldMenu.Root>
  );
}

/** React Native stops its timers in the background, so this waits on native round trips instead. */
async function nativeDelay(ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until) await AccessibilityInfo.isReduceMotionEnabled();
}

/**
 * Calls `dismissHoldMenu()` 2 s after the app next goes to the background, as a server message might.
 */
let pendingDismiss: { remove(): void } | null = null;

function cancelDismissInBackground(): void {
  pendingDismiss?.remove();
  pendingDismiss = null;
}

function dismissInBackground(note: (entry: string) => void): void {
  cancelDismissInBackground();
  const sub = AppState.addEventListener("change", async (state) => {
    if (state !== "background") return;
    cancelDismissInBackground();
    await nativeDelay(2000);
    note("dismissed");
    void dismissHoldMenu();
  });
  pendingDismiss = sub;
}

export function LabScreen(): ReactNode {
  const dark = useDark();
  const [modalOpen, setModalOpen] = useState(false);
  // A page sheet leaves the screen under it in the window (dimmed on iOS); a full-screen Modal takes it out.
  const [modalSheet, setModalSheet] = useState(false);
  const [modalCardShown, setModalCardShown] = useState(true);
  const modalComposerRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [log, setLog] = useState("Ready");
  useEffect(() => cancelDismissInBackground, []);
  const programmaticRef = useRef<HoldMenuHandle>(null);
  const laterRef = useRef<HoldMenuHandle>(null);
  // What a menu told the app, in order, each with the clock's time in ms.
  const [trail, setTrail] = useState<string[]>([]);
  const note = (entry: string) => setTrail((prev) => [...prev.slice(-11), `${entry}@${Date.now()}`]);
  const [turnedOff, setTurnedOff] = useState(false);
  const [laterDisabled, setLaterDisabled] = useState(false);
  const [laterText, setLaterText] = useState(false);
  const [liveReacted, setLiveReacted] = useState(false);
  const liveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rnghTap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd((_e, success) => {
          if (success) setLog("Inner RNGH tap fired");
        }),
    [],
  );

  const cardBg = dark ? "#1C1E22" : "#FFFFFF";
  const textColor = dark ? "#F3F4F6" : "#111827";
  const subColor = dark ? "#9CA3AF" : "#4B5563";

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={[styles.log, { color: subColor }]} testID="lab-log">
        {log}
      </Text>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>1. React Native &lt;Modal&gt;</Text>
        <Pressable
          onPress={() => {
            setModalCardShown(true);
            setTrail([]);
            setModalSheet(false);
            setModalOpen(true);
          }}
          style={styles.button}
          testID="open-modal-btn"
        >
          <Text style={styles.buttonText}>Open Modal with HoldMenu</Text>
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>2. User style.transform</Text>
        <HoldMenu.Root onOpenChange={(open) => setLog(`Transformed card open=${open}`)}>
          <HoldMenu.Trigger
            style={{ alignSelf: "flex-start", transform: [{ rotate: "-1.5deg" }] }}
            testID="transformed-trigger"
          >
            <View style={styles.tiltedCard}>
              <Text style={styles.tiltedText}>Hold me (rotated -1.5deg)</Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => setLog("Picked from transformed card")}>
                <HoldMenu.ItemTitle>Confirm</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon
                  md="check_circle"
                  sf="checkmark.circle"
                >
                  ✓
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>3. Ref open &amp; global dismiss</Text>
        <View style={styles.btnRow}>
          <Pressable
            onPress={() => void programmaticRef.current?.open()}
            style={styles.button}
            testID="programmatic-open-btn"
          >
            <Text style={styles.buttonText}>Open via ref</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setTrail([]);
              const first = programmaticRef.current?.open();
              const again = programmaticRef.current?.open();
              void Promise.all([first, again]).then(([a, b]) => note(`open() gave ${String(a)}, again ${String(b)}`));
            }}
            style={[styles.button, styles.secondaryBtn]}
            testID="programmatic-open-twice-btn"
          >
            <Text style={styles.buttonText}>Open twice</Text>
          </Pressable>
          <Pressable
            onPress={async () => {
              setTrail([]);
              const menu = programmaticRef.current;
              note(`open() ${String(await menu?.open())}`);
              const first = menu?.close().then((closed) => note(`close() ${String(closed)}`));
              await new Promise((resolve) => setTimeout(resolve, 50));
              const again = menu?.close().then((closed) => note(`close() mid-close ${String(closed)}`));
              await Promise.all([first, again]);
              note(`close() after ${String(await menu?.close())}`);
            }}
            style={[styles.button, styles.secondaryBtn]}
            testID="programmatic-close-btn"
          >
            <Text style={styles.buttonText}>Open, close twice</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setTrail([]);
              void dismissHoldMenu().then((closed) => note(`dismissHoldMenu() ${String(closed)}`));
            }}
            style={[styles.button, styles.secondaryBtn]}
            testID="dismiss-btn"
          >
            <Text style={styles.buttonText}>dismissHoldMenu()</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setTrail([]);
              dismissInBackground(note);
            }}
            style={[styles.button, styles.secondaryBtn]}
            testID="dismiss-in-background-btn"
          >
            <Text style={styles.buttonText}>dismissHoldMenu() 2 s into the background</Text>
          </Pressable>
        </View>
        <HoldMenu.Root onOpenChange={(open) => note(open ? "ref open" : "ref closed")} ref={programmaticRef}>
          <HoldMenu.Trigger>
            {({ isOpen }) => (
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#EEF2FF" }]}>
                <Text style={{ color: textColor }}>
                  Programmatic target (isOpen={String(isOpen)})
                </Text>
              </View>
            )}
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Reactions accessibilityLabel="Reactions">
              <HoldMenu.Reaction emoji="🚀" onSelect={() => setLog("Picked 🚀")} />
              <HoldMenu.Reaction emoji="🔥" onSelect={() => setLog("Picked 🔥")} />
            </HoldMenu.Reactions>
            <HoldMenu.Actions accessibilityLabel="Message actions">
              <HoldMenu.Item onSelect={() => setLog("Picked Action")}>
                <HoldMenu.ItemTitle>Run action</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon
                  md="play_arrow"
                  sf="play.fill"
                >
                  ▶
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>4. Empty Content (silent cancel)</Text>
        <HoldMenu.Root onOpenChange={(open) => setLog(`BUG: empty opened=${open}`)}>
          <HoldMenu.Trigger testID="empty-trigger">
            <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
              <Text style={{ color: subColor }}>Hold me — no haptic, no menu</Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>{null}</HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>5. Opens only from its button</Text>
        <HoldMenu.Root>
          <View style={styles.btnRow}>
            <HoldMenu.Trigger disabled testID="button-only-trigger">
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
                <Text style={{ color: subColor }}>Holding me does nothing</Text>
              </View>
            </HoldMenu.Trigger>
            <MenuButton />
          </View>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => setLog("Picked from button-only menu")}>
                <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon md="forward" sf="arrowshape.turn.up.forward">
                  ➜
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
              <HoldMenu.Group>
                <HoldMenu.Item onSelect={() => setLog("Picked Copy link")} testID="button-only-copy">
                  <HoldMenu.ItemTitle>Copy link</HoldMenu.ItemTitle>
                </HoldMenu.Item>
                <HoldMenu.Item onSelect={() => setLog("Picked Pin")}>
                  <HoldMenu.ItemTitle>Pin</HoldMenu.ItemTitle>
                </HoldMenu.Item>
              </HoldMenu.Group>
              <HoldMenu.Item destructive onSelect={() => setLog("Picked Delete")} testID="button-only-delete">
                <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>6. A newer open replaces this one</Text>
        <ReplacePair dark={dark} delay={1500} />
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>7. Turns off 0.25 s into a hold</Text>
        <View style={styles.btnRow}>
          <HoldMenu.Root onOpenChange={(open) => setLog(open ? "BUG: opened after turning off" : "Turned-off card closed")}>
            <HoldMenu.Trigger
              disabled={turnedOff}
              onTouchStart={() => setTimeout(() => setTurnedOff(true), 250)}
              testID="turns-off-trigger"
            >
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
                <Text style={{ color: subColor }}>
                  {turnedOff ? "Off: holding does nothing" : "Hold me: I turn off mid-press"}
                </Text>
              </View>
            </HoldMenu.Trigger>
            <HoldMenu.Content>
              <HoldMenu.Actions>
                <HoldMenu.Item onSelect={() => setLog("BUG: picked from a turned-off card")}>
                  <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
                </HoldMenu.Item>
              </HoldMenu.Actions>
            </HoldMenu.Content>
          </HoldMenu.Root>
          <Pressable onPress={() => setTurnedOff(false)} style={[styles.button, styles.secondaryBtn]} testID="turns-off-reset">
            <Text style={styles.buttonText}>Turn back on</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>8. A friend reacts 🙏 while it's open</Text>
        <HoldMenu.Root
          onOpenChange={(open) => {
            if (liveTimer.current !== null) clearTimeout(liveTimer.current);
            liveTimer.current = open ? setTimeout(() => setLiveReacted(true), 1000) : null;
            if (!open) setLiveReacted(false);
          }}
        >
          <HoldMenu.Trigger tabIndex={0} testID="live-trigger">
            <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
              <Text style={{ color: textColor }}>Hold me: 🙏 turns on 1 s after I open</Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Content testID="live-menu">
            {/* Class names the Web tests give a look to, as an app's stylesheet or Tailwind would. */}
            <HoldMenu.Reactions className="lab-bar">
              {QUICK_EMOJIS.map((emoji) => (
                <HoldMenu.Reaction
                  className="lab-cell"
                  emoji={emoji}
                  key={emoji}
                  onSelect={() => setLog(`Live card reacted ${emoji}`)}
                  selected={liveReacted && emoji === "🙏"}
                  testID={`live-${emoji}`}
                />
              ))}
              <HoldMenu.MoreReactions
                accessibilityLabel="More emoji"
                className="lab-cell"
                onSelect={() => setLog("Live card: more emoji")}
                testID="live-more"
              />
            </HoldMenu.Reactions>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => setLog("Live card replied")}>
                <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      {Platform.OS !== "web" && (
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <Text style={[styles.heading, { color: textColor }]}>9. Inner RNGH Tap</Text>
          <HoldMenu.Root onOpenChange={(open) => setLog(`RNGH card open=${open}`)}>
            <HoldMenu.Trigger testID="rngh-card-trigger">
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
                <GestureDetector gesture={rnghTap}>
                  <View style={styles.button} testID="inner-rngh-tap">
                    <Text style={styles.buttonText}>RNGH Tap (short tap vs hold)</Text>
                  </View>
                </GestureDetector>
              </View>
            </HoldMenu.Trigger>
            <HoldMenu.Content>
              <HoldMenu.Actions>
                <HoldMenu.Item onSelect={() => setLog("Picked from RNGH card")}>
                  <HoldMenu.ItemTitle>Confirm</HoldMenu.ItemTitle>
                  <HoldMenu.ItemIcon
                    md="check_circle"
                    sf="checkmark.circle"
                  >
                    ✓
                  </HoldMenu.ItemIcon>
                </HoldMenu.Item>
              </HoldMenu.Actions>
            </HoldMenu.Content>
          </HoldMenu.Root>
        </View>
      )}

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>9. Actions only, the first unavailable</Text>
        <HoldMenu.Root onOpenChange={(open) => note(open ? "actions open" : "actions closed")}>
          <HoldMenu.Trigger accessible testID="actions-only-trigger">
            <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
              <Text style={{ color: textColor }}>Hold me: Forward is unavailable</Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item disabled onSelect={() => setLog("BUG: picked an unavailable action")} testID="action-forward">
                <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon md="forward" sf="arrowshape.turn.up.forward">
                  ➜
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
              <HoldMenu.Item
                onSelect={() => {
                  setLog("Picked Save");
                  note("actions picked Save");
                }}
                testID="action-save"
              >
                <HoldMenu.ItemTitle>Save</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon md="bookmark" sf="bookmark">
                  ★
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>10. Opens by itself 2 s after a button</Text>
        <View style={styles.btnRow}>
          <Pressable
            onPress={() => {
              setTrail([]);
              void nativeDelay(2000).then(async () => note(`open() gave ${String(await laterRef.current?.open())}`));
            }}
            style={styles.button}
            testID="later-open-btn"
          >
            <Text style={styles.buttonText}>Open in 2 s</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setTrail([]);
              setModalCardShown(true);
              setModalSheet(false);
              setModalOpen(true);
              void nativeDelay(2000).then(async () => note(`open() gave ${String(await laterRef.current?.open())}`));
            }}
            style={[styles.button, styles.secondaryBtn]}
            testID="later-open-under-modal-btn"
          >
            <Text style={styles.buttonText}>Open in 2 s under the Modal</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setTrail([]);
              setModalCardShown(true);
              setModalSheet(true);
              setModalOpen(true);
              void nativeDelay(2000).then(async () => note(`open() gave ${String(await laterRef.current?.open())}`));
            }}
            style={[styles.button, styles.secondaryBtn]}
            testID="later-open-under-sheet-btn"
          >
            <Text style={styles.buttonText}>Open in 2 s under a sheet Modal</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setTrail([]);
              Alert.alert("Over the Lab", undefined, [{ text: "OK", onPress: () => note("alert gone") }]);
              void nativeDelay(2000).then(async () => note(`open() gave ${String(await laterRef.current?.open())}`));
            }}
            style={[styles.button, styles.secondaryBtn]}
            testID="later-open-under-alert-btn"
          >
            <Text style={styles.buttonText}>Open in 2 s under an alert</Text>
          </Pressable>
          <Pressable
            onPress={() => setLaterDisabled((value) => !value)}
            style={[styles.button, styles.secondaryBtn]}
            testID="later-disabled-btn"
          >
            <Text style={styles.buttonText}>{laterDisabled ? "Hold: off" : "Hold: on"}</Text>
          </Pressable>
          <Pressable
            onPress={() => setLaterText((value) => !value)}
            style={[styles.button, styles.secondaryBtn]}
            testID="later-text-btn"
          >
            <Text style={styles.buttonText}>{laterText ? "Inside: text" : "Inside: button"}</Text>
          </Pressable>
        </View>
        <HoldMenu.Root onOpenChange={(open) => note(open ? "later open" : "later closed")} ref={laterRef}>
          <HoldMenu.Trigger disabled={laterDisabled} testID="later-trigger">
            {laterText ? (
              <Text
                style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6", color: textColor }]}
                testID="later-inner"
              >
                I open by myself; I take no touch
              </Text>
            ) : (
              <Pressable
                onPress={() => note("later tapped")}
                style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}
                testID="later-inner"
              >
                <Text style={{ color: textColor }}>I open by myself; tapping me is noted</Text>
              </Pressable>
            )}
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => note("later picked")}>
                <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>11. In the app's own Material colours (Android)</Text>
        <BrandMenu dark={dark} note={note} />
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>12. Pressed inside, lifted at rest</Text>
        <PressedInside dark={dark} note={note} />
      </View>

      {/* Last, so a longer trail moves nothing above it. */}
      <Text style={[styles.trail, { color: subColor }]} testID="lab-trail">
        {trail.join(" › ")}
      </Text>

      <Modal
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
        presentationStyle={modalSheet ? "pageSheet" : "fullScreen"}
        visible={modalOpen}
      >
        <View style={[styles.modalBody, { backgroundColor: dark ? "#111317" : "#F9FAFB" }]}>
          <Text style={[styles.heading, { color: textColor }]}>Inside React Native &lt;Modal&gt;</Text>
          <Text style={{ color: subColor, marginBottom: 16 }}>
            {Platform.OS === "android"
              ? "Hold the card below, then press Back — the hold menu closes first, not the modal."
              : "Hold the card below, then tap outside or press Escape — the hold menu closes first, not the modal."}
          </Text>
          {modalCardShown ? (
            <HoldMenu.Root
              onOpenChange={(open) => {
                setLog(`Modal menu open=${open}`);
                note(open ? "open" : "closed");
              }}
            >
              <HoldMenu.Trigger accessible testID="modal-hold-trigger">
                <View style={[styles.pill, { backgroundColor: "#007AFF" }]}>
                  <Text style={styles.tiltedText}>Hold inside Modal</Text>
                </View>
              </HoldMenu.Trigger>
              <HoldMenu.Content>
                <HoldMenu.Reactions>
                  <HoldMenu.Reaction
                    emoji="👍"
                    onSelect={() => {
                      setLog("Modal 👍");
                      note("picked 👍");
                    }}
                  />
                  <HoldMenu.EmojiPicker
                    accessibilityLabel="More emoji"
                    onSelect={(e) => setLog(`Modal picked ${e}`)}
                  />
                  <HoldMenu.MoreReactions
                    accessibilityLabel="More emoji"
                    onSelect={() => setLog("Modal more emoji fallback")}
                  />
                </HoldMenu.Reactions>
                <HoldMenu.Actions>
                  <HoldMenu.Item
                    onSelect={() => {
                      setLog("Modal action picked");
                      note("picked action");
                    }}
                  >
                    <HoldMenu.ItemTitle>Modal action</HoldMenu.ItemTitle>
                    <HoldMenu.ItemIcon
                      md="auto_awesome"
                      sf="sparkles"
                    >
                      ✦
                    </HoldMenu.ItemIcon>
                  </HoldMenu.Item>
                  <HoldMenu.Item onSelect={() => modalComposerRef.current?.focus()} testID="action-modal-reply">
                    <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
                    <HoldMenu.ItemIcon md="reply" sf="arrowshape.turn.up.backward" />
                  </HoldMenu.Item>
                  <HoldMenu.Item destructive onSelect={() => setModalCardShown(false)} testID="action-modal-delete">
                    <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
                    <HoldMenu.ItemIcon md="delete" sf="trash" />
                  </HoldMenu.Item>
                </HoldMenu.Actions>
              </HoldMenu.Content>
            </HoldMenu.Root>
          ) : (
            <Pressable
              onPress={() => setModalCardShown(true)}
              style={styles.button}
              testID="modal-restore"
            >
              <Text style={styles.buttonText}>Deleted: put the card back</Text>
            </Pressable>
          )}
          <TextInput
            accessibilityLabel="Reply in modal"
            placeholder="Reply…"
            placeholderTextColor={subColor}
            ref={modalComposerRef}
            style={[styles.modalComposer, { color: textColor, borderColor: subColor }]}
            testID="modal-composer"
          />
          <View style={[styles.btnRow, { marginTop: 24 }]}>
            <Pressable onPress={() => setModalOpen(false)} style={styles.button}>
              <Text style={styles.buttonText}>Close Modal</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                note("closing in 4 s");
                setTimeout(() => {
                  note("modal closed");
                  setModalOpen(false);
                }, 4000);
              }}
              style={[styles.button, styles.secondaryBtn]}
              testID="modal-close-later"
            >
              <Text style={styles.buttonText}>Close in 4 s</Text>
            </Pressable>
          </View>
          <View style={{ gap: 10, marginTop: 16 }}>
            <ReplacePair dark={dark} delay={4000} prefix="modal-" />
          </View>
          <Text style={[styles.trail, { color: subColor, marginTop: 16 }]} testID="modal-trail">
            {trail.join(" › ")}
          </Text>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, gap: 12 },
  log: { fontSize: 13, fontWeight: "500" },
  trail: { fontSize: 10 },
  card: { borderRadius: 16, padding: 14, gap: 10 },
  heading: { fontSize: 15, fontWeight: "700" },
  btnRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  button: {
    backgroundColor: "#007AFF",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    alignSelf: "flex-start",
  },
  pressedMark: { backgroundColor: "#FF0000" },
  secondaryBtn: { backgroundColor: "#4B5563" },
  buttonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  tiltedCard: {
    backgroundColor: "#4F46E5",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
  },
  tiltedText: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
  pill: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12 },
  modalBody: { flex: 1, padding: 24, paddingTop: 72 },
  modalComposer: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, marginTop: 24 },
});

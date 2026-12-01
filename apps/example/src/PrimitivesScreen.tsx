import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  HoldMenu,
  HoldMenuControllerScope,
  HoldSurface,
  useHoldMenuController,
  useHoldMenuState,
} from "expo-hold-menu";
import type { HoldMenuControllerState, HoldSurfaceFrame } from "expo-hold-menu";

interface PrimitivesScreenProps {
  dark: boolean;
  onLog: (event: string) => void;
}

function RowStateBadge() {
  const { isHolding, isOpen } = useHoldMenuState();
  const label = isOpen ? "OPEN" : isHolding ? "HOLDING" : "RESTING";
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
}

export function PrimitivesScreen({ dark, onLog }: PrimitivesScreenProps) {
  const controller = useHoldMenuController();
  const [ctrlState, setCtrlState] = useState<HoldMenuControllerState>(controller.getState());
  const [surfaceFrame, setSurfaceFrame] = useState<HoldSurfaceFrame | null>(null);
  const [finger, setFinger] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => controller.subscribe(setCtrlState), [controller]);

  const bg = dark ? "#0D0E12" : "#F2F4F7";
  const cardBg = dark ? "#181A20" : "#FFFFFF";
  const text = dark ? "#F3F4F6" : "#111827";
  const subtext = dark ? "#9CA3AF" : "#6B7280";

  return (
    <HoldMenuControllerScope value={controller}>
      <ScrollView contentContainerStyle={styles.content} style={[styles.container, { backgroundColor: bg }]}>
        <Text style={[styles.heading, { color: text }]}>Layer 1B — Compound JSX</Text>
        <Text style={[styles.caption, { color: subtext }]}>
          Mounts only HoldMenu.Trigger at rest; reactions & actions compile lazily on hold start.
        </Text>

        <HoldMenu.Root
          itemKey="compound-card"
          onClose={(reason) => onLog(`Compound closed (${reason})`)}
        >
          <HoldMenu.Trigger>
            <View style={[styles.card, { backgroundColor: cardBg }]}>
              <View style={styles.cardHeader}>
                <Text style={[styles.cardTitle, { color: text }]}>Compound Menu Card</Text>
                <RowStateBadge />
              </View>
              <Text style={[styles.cardBody, { color: subtext }]}>
                Long-press (or right-click on web) to compile compound parts lazily.
              </Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Reactions
            emojis={["🚀", "✨", "👏", "🔥"]}
            moreButton="callback"
            onMorePress={() => onLog("Compound custom more pressed")}
            onSelect={({ emoji }) => onLog(`Compound reacted ${emoji}`)}
          />
          <HoldMenu.Actions>
            <HoldMenu.Item
              icon={{ ios: "square.and.arrow.up", android: "share", web: "↗" }}
              id="share"
              onPress={() => onLog("Compound Share")}
              title="Share"
            />
            <HoldMenu.Section id="manage" title="Manage">
              <HoldMenu.Item
                checked
                icon={{ ios: "bookmark", android: "save", web: "★" }}
                id="bookmark"
                onPress={() => onLog("Compound Bookmark")}
                title="Bookmarked"
              />
              <HoldMenu.Item
                icon={{ ios: "trash", android: "delete", web: "🗑" }}
                id="archive"
                onPress={() => onLog("Compound Delete")}
                role="destructive"
                title="Delete"
              />
            </HoldMenu.Section>
          </HoldMenu.Actions>
        </HoldMenu.Root>

        <Text style={[styles.heading, { color: text }]}>Scoped Controller</Text>
        <Text style={[styles.caption, { color: subtext }]}>
          State: {ctrlState.stage} ({ctrlState.activeKey ?? "none"})
        </Text>
        <View style={styles.btnRow}>
          <Pressable
            onPress={() => void controller.open("compound-card")}
            style={styles.btn}
          >
            <Text style={styles.btnText}>Open Compound</Text>
          </Pressable>
          <Pressable
            onPress={() => void controller.close()}
            style={[styles.btn, styles.btnSecondary]}
          >
            <Text style={styles.btnText}>Close Active</Text>
          </Pressable>
        </View>

        <Text style={[styles.heading, { color: text }]}>Layer 2 — Headless HoldSurface</Text>
        <Text style={[styles.caption, { color: subtext }]}>
          Native long-press + ancestor cancellation + frame geometry with zero prescribed overlay UI.
        </Text>

        <HoldSurface
          hideSourceWhileHeld
          itemKey="headless-demo"
          onClose={(reason) => {
            setSurfaceFrame(null);
            setFinger(null);
            onLog(`HoldSurface closed (${reason})`);
          }}
          onFingerMove={(pt) => setFinger(pt)}
          onFingerRelease={(pt) => onLog(`HoldSurface release (${pt.x ?? "null"}, ${pt.y ?? "null"})`)}
          onHoldStart={({ frame }) => {
            setSurfaceFrame(frame);
            onLog(`HoldSurface start @ ${Math.round(frame.x)},${Math.round(frame.y)}`);
          }}
          trackFinger
        >
          <View style={[styles.card, { backgroundColor: cardBg }]}>
            <Text style={[styles.cardTitle, { color: text }]}>Hold & Drag Surface</Text>
            <Text style={[styles.cardBody, { color: subtext }]}>
              Source hides while held (hideSourceWhileHeld) and streams finger coordinates.
            </Text>
          </View>
        </HoldSurface>

        {surfaceFrame && (
          <View style={[styles.surfaceReadout, { backgroundColor: "#111827" }]}>
            <Text style={styles.readoutText}>
              Frame: x={Math.round(surfaceFrame.x)} y={Math.round(surfaceFrame.y)}{" "}
              {Math.round(surfaceFrame.width)}×{Math.round(surfaceFrame.height)}
            </Text>
            <Text style={styles.readoutText}>
              Finger: {finger ? `${Math.round(finger.x)}, ${Math.round(finger.y)}` : "holding"}
            </Text>
          </View>
        )}
      </ScrollView>
    </HoldMenuControllerScope>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  heading: { fontSize: 16, fontWeight: "700", marginTop: 8 },
  caption: { fontSize: 13, lineHeight: 18 },
  card: {
    borderRadius: 16,
    padding: 16,
    gap: 6,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { fontSize: 16, fontWeight: "600" },
  cardBody: { fontSize: 14, lineHeight: 20 },
  badge: {
    backgroundColor: "#2563EB",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  btnRow: { flexDirection: "row", gap: 10 },
  btn: {
    backgroundColor: "#2563EB",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  btnSecondary: { backgroundColor: "#4B5563" },
  btnText: { color: "#FFFFFF", fontWeight: "600", fontSize: 13 },
  surfaceReadout: { borderRadius: 12, padding: 12, gap: 4 },
  readoutText: { color: "#E5E7EB", fontSize: 13, fontFamily: "monospace" },
});

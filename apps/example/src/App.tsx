import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View } from "react-native";
import { HoldMenu } from "expo-hold-menu";

const SAMPLE_MESSAGES = [
  { id: "m1", mine: false, text: "Hey — long-press any bubble to test expo-hold-menu." },
  { id: "m2", mine: true, text: "M0 native module scaffold & example app running." },
];

export function App() {
  return (
    <View style={styles.root}>
      <StatusBar style="auto" />
      <Text style={styles.title}>expo-hold-menu</Text>
      <View style={styles.list}>
        {SAMPLE_MESSAGES.map((message) => (
          <View
            key={message.id}
            style={[styles.row, message.mine ? styles.rowMine : styles.rowTheirs]}
          >
            <HoldMenu
              alignment={message.mine ? "trailing" : "leading"}
              itemKey={message.id}
              actions={[
                { id: "reply", title: "Reply", onPress: () => {} },
                { id: "copy", title: "Copy", onPress: () => {} },
              ]}
              reactions={{
                emojis: ["👍", "❤️", "😂", "😮", "😢", "🙏"],
                onSelect: () => {},
              }}
            >
              <View style={[styles.bubble, message.mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                <Text style={message.mine ? styles.textMine : styles.textTheirs}>
                  {message.text}
                </Text>
              </View>
            </HoldMenu>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#f4f5f7",
    paddingTop: 64,
    paddingHorizontal: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: "600",
    marginBottom: 20,
    color: "#111827",
  },
  list: {
    gap: 12,
  },
  row: {
    flexDirection: "row",
  },
  rowMine: {
    justifyContent: "flex-end",
  },
  rowTheirs: {
    justifyContent: "flex-start",
  },
  bubble: {
    maxWidth: 280,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bubbleMine: {
    backgroundColor: "#2563eb",
  },
  bubbleTheirs: {
    backgroundColor: "#ffffff",
  },
  textMine: {
    color: "#ffffff",
    fontSize: 16,
  },
  textTheirs: {
    color: "#111827",
    fontSize: 16,
  },
});

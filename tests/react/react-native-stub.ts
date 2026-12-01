// Minimal stub for Vitest so Vite never attempts to parse react-native's Flow source.
// Individual tests override behaviors via `vi.mock("react-native", ...)`.
export const Platform = { OS: "ios" };
export const I18nManager = { isRTL: false };
export const StyleSheet = { flatten: (s: unknown) => s };
export const processColor = (c: unknown) => c;
export const Keyboard = { isVisible: () => false, dismiss: () => {} };
export const AccessibilityInfo = { setAccessibilityFocus: () => {} };
export const findNodeHandle = () => null;
export const BackHandler = { addEventListener: () => ({ remove: () => {} }) };
export const View = "div";
export const Pressable = "button";
export const Text = "span";

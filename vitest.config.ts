import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    __DEV__: true,
  },
  resolve: {
    alias: {
      "react-native": path.resolve(import.meta.dirname, "tests/react/react-native-stub.ts"),
      "expo-modules-core": path.resolve(
        import.meta.dirname,
        "tests/react/expo-modules-core-stub.ts",
      ),
      "react-native-keyboard-controller": path.resolve(
        import.meta.dirname,
        "tests/react/rkc-stub.ts",
      ),
    },
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    testTimeout: 60_000,
  },
});

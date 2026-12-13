#!/usr/bin/env node
/**
 * Writes a copy of the example app on the lowest Expo SDK the package's peerDependencies allow, so CI can
 * build what the peer floor promises. Usage: node scripts/floor-app.mjs <out dir> (run `pnpm build` first).
 *
 * The floor is read from `peerDependencies.expo`, so the claim and the test can't drift apart. The SDK's
 * own versions of React, React Native and the example's other dependencies come from the `expo` package's
 * `bundledNativeModules.json` (what `expo install --fix` aligns to), and the script fails when the
 * `react` or `react-native` peer floor isn't what that SDK ships. The floor stays at SDK 56 or later because
 * the podspec needs iOS 16.4, the default from SDK 56; on SDK 55 (default 15.1) autolinking would leave the
 * pod out without a word unless the app raised its deployment target.
 */
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { floorSdk, packPackage, pkg, readJson, root, run, sdkPins } from "./sdk.mjs";

const out = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: node scripts/floor-app.mjs <out dir>");

const exampleDir = join(root, "apps/example");
const sdk = floorSdk();
const { pins, expo: expoVersion } = sdkPins(sdk);

for (const name of ["react", "react-native"]) {
  const [major, minor] = pins[name].split(".");
  const floor = `>=${major}.${minor}.0`;
  if (pkg.peerDependencies[name] !== floor) {
    throw new Error(
      `peerDependencies.${name} is "${pkg.peerDependencies[name]}", but Expo SDK ${sdk} ships ${pins[name]} (expected "${floor}")`,
    );
  }
}

mkdirSync(out, { recursive: true });
const tarball = packPackage(out);

const example = readJson(join(exampleDir, "package.json"));
const dependencies = {};
for (const [name, range] of Object.entries(example.dependencies)) {
  if (name === "expo-hold-menu") dependencies[name] = `file:${tarball}`;
  else if (name === "expo") dependencies[name] = `~${expoVersion}`;
  else dependencies[name] = pins[name] ?? range;
}
const app = join(out, "app");
mkdirSync(app, { recursive: true });
for (const file of ["src", "index.ts"]) cpSync(join(exampleDir, file), join(app, file), { recursive: true });
cpSync(join(exampleDir, "app.json"), join(app, "app.json"));
writeFileSync(join(app, "package.json"), JSON.stringify({ name: `example-sdk${sdk}`, private: true, main: "index.ts", dependencies }, null, 2));
run("npm", ["install", "--no-audit", "--no-fund"], app);
run("npm", ["ls", "--all"], app);
console.log(`Expo SDK ${sdk} example (react ${pins.react}, react-native ${pins["react-native"]}) in ${app}`);

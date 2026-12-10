#!/usr/bin/env node
/**
 * Writes a copy of the example app on the lowest Expo SDK the package's peerDependencies allow, so CI can
 * build what the peer floor promises. Usage: node scripts/floor-app.mjs <out dir> (run `pnpm build` first).
 *
 * The floor is read from `peerDependencies.expo`, so the claim and the test can't drift apart. The SDK's
 * own versions of React, React Native and the example's other dependencies come from the `expo` package's
 * `bundledNativeModules.json` (what `expo install --fix` aligns to), and the script fails when the
 * `react` or `react-native` peer floor isn't what that SDK ships. The podspec needs iOS 16.4, which is
 * the default from SDK 56; on SDK 55 (default 15.1) the app sets it with `expo-build-properties`, as a user
 * must, or autolinking leaves the pod out without a word.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: node scripts/floor-app.mjs <out dir>");

const root = process.cwd();
const pkgDir = join(root, "packages/expo-hold-menu");
const exampleDir = join(root, "apps/example");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "inherit"] });

const { version, peerDependencies: peers } = readJson(join(pkgDir, "package.json"));
const sdk = /^>=(\d+)\./.exec(peers.expo)?.[1];
if (!sdk) throw new Error(`peerDependencies.expo must be ">=<SDK>.0.0", got "${peers.expo}"`);

// The SDK's pins.
const scratch = mkdtempSync(join(tmpdir(), "floor-sdk-"));
run("npm", ["pack", `expo@~${sdk}.0.0`, "--silent"], scratch);
run("sh", ["-c", "tar -xzf expo-*.tgz package/bundledNativeModules.json package/package.json"], scratch);
const pins = readJson(join(scratch, "package/bundledNativeModules.json"));
const expoVersion = readJson(join(scratch, "package/package.json")).version;
rmSync(scratch, { recursive: true, force: true });

for (const name of ["react", "react-native"]) {
  const [major, minor] = pins[name].split(".");
  const floor = `>=${major}.${minor}.0`;
  if (peers[name] !== floor) {
    throw new Error(`peerDependencies.${name} is "${peers[name]}", but Expo SDK ${sdk} ships ${pins[name]} (expected "${floor}")`);
  }
}

// The package as it would be published (its built dist/), not the workspace link.
mkdirSync(out, { recursive: true });
run("npm", ["pack", "--ignore-scripts", "--silent", "--pack-destination", out], pkgDir);
const tarball = join(out, `expo-hold-menu-${version}.tgz`);

const example = readJson(join(exampleDir, "package.json"));
const dependencies = {};
for (const [name, range] of Object.entries(example.dependencies)) {
  if (name === "expo-hold-menu") dependencies[name] = `file:${tarball}`;
  else if (name === "expo") dependencies[name] = `~${expoVersion}`;
  else dependencies[name] = pins[name] ?? range;
}
dependencies["expo-build-properties"] = pins["expo-build-properties"];
const app = join(out, "app");
mkdirSync(app, { recursive: true });
for (const file of ["src", "index.ts"]) cpSync(join(exampleDir, file), join(app, file), { recursive: true });
const config = readJson(join(exampleDir, "app.json"));
config.expo.plugins = [["expo-build-properties", { ios: { deploymentTarget: "16.4" } }]];
writeFileSync(join(app, "app.json"), JSON.stringify(config, null, 2));
writeFileSync(join(app, "package.json"), JSON.stringify({ name: `example-sdk${sdk}`, private: true, main: "index.ts", dependencies }, null, 2));
run("npm", ["install", "--no-audit", "--no-fund", "--legacy-peer-deps"], app);
console.log(`Expo SDK ${sdk} example (react ${pins.react}, react-native ${pins["react-native"]}) in ${app}`);

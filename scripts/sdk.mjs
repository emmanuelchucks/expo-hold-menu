/**
 * Helpers for the scripts that make apps on a given Expo SDK from the packed package (floor-app.mjs,
 * install-matrix.mjs). Run them from the repo root after `pnpm build`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const root = process.cwd();
export const pkgDir = join(root, "packages/expo-hold-menu");
export const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
export const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "inherit"] });
export const pkg = readJson(join(pkgDir, "package.json"));

/** The SDK's own versions (what `expo install --fix` aligns to) and its `expo` version. */
export function sdkPins(sdk) {
  const scratch = mkdtempSync(join(tmpdir(), "sdk-pins-"));
  try {
    run("npm", ["pack", `expo@~${sdk}.0.0`, "--silent"], scratch);
    run("sh", ["-c", "tar -xzf expo-*.tgz package/bundledNativeModules.json package/package.json"], scratch);
    return {
      pins: readJson(join(scratch, "package/bundledNativeModules.json")),
      expo: readJson(join(scratch, "package/package.json")).version,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The lowest SDK the peerDependencies allow, and the SDK the repo builds against. */
export function floorSdk() {
  const sdk = /^>=(\d+)\./.exec(pkg.peerDependencies.expo)?.[1];
  if (!sdk) throw new Error(`peerDependencies.expo must be ">=<SDK>.0.0", got "${pkg.peerDependencies.expo}"`);
  return sdk;
}
export function currentSdk() {
  const sdk = /(\d+)\./.exec(pkg.devDependencies.expo)?.[1];
  if (!sdk) throw new Error(`devDependencies.expo has no SDK major: "${pkg.devDependencies.expo}"`);
  return sdk;
}

/** Packs the package as it would be published (its built dist/), not the workspace link. Returns the tarball. */
export function packPackage(out) {
  run("npm", ["pack", "--ignore-scripts", "--silent", "--pack-destination", out], pkgDir);
  return join(out, `expo-hold-menu-${pkg.version}.tgz`);
}

#!/usr/bin/env node
/**
 * Installs the packed package into stock `create-expo-app` apps on the floor SDK and the SDK the repo builds
 * against, under npm and under pnpm with strict peers, and fails on a peer conflict or on a second copy of
 * `expo` or `expo-modules-core`. Usage: node scripts/install-matrix.mjs <out dir> (run `pnpm build` first;
 * keep <out dir> outside a pnpm workspace).
 *
 * Apps come from the templates as they are, with nothing pinned by hand: `blank-typescript` is a mobile-only
 * app, and `default` (which has react-dom and react-native-web) gets React Aria at the package's peer ranges,
 * as README's install section says; `icons` is the mobile app with `expo-symbols` and `expo-font` at the
 * versions `npx expo install` picks. npm's default install fails only on a conflict it can't place, so
 * `npm ls --all` checks the tree too. The stock `default` app already has a peer issue of its own under pnpm
 * (`@react-native/metro-config`), so pnpm's `peers check` must match the same app's without the package.
 * A peer the app doesn't list is placed by the package manager, which can pick a newer release than the
 * one `expo` depends on, so every app must end with exactly one copy of `expo-modules-core`, expo's own,
 * and the package must resolve the app's `expo`.
 */
import { execFile } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { currentSdk, floorSdk, packPackage, pkg, readJson } from "./sdk.mjs";

const out = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: node scripts/install-matrix.mjs <out dir>");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const tarball = packPackage(out);
const exec = promisify(execFile);

const templates = { mobile: "blank-typescript", web: "default", icons: "blank-typescript" };
const steps = {
  npm: [
    ["npm", ["install", "--no-audit", "--no-fund"]],
    ["npm", ["ls", "--all"]],
  ],
  pnpm: [["pnpm", ["install", "--config.strict-peer-dependencies=false"]]],
};
/** `pnpm peers check`'s report (it exits 1 when it finds any). */
async function peerIssues(app) {
  try {
    return (await exec("pnpm", ["peers", "check"], { cwd: app, maxBuffer: 64 << 20 })).stdout.trim();
  } catch (error) {
    if (typeof error.stdout !== "string" || error.stdout === "") throw error;
    return error.stdout.trim();
  }
}

async function createApp(sdk, kind) {
  const dir = join(out, `template-sdk${sdk}-${kind}`);
  await exec("npx", ["--yes", "create-expo-app@latest", dir, "--template", `${templates[kind]}@sdk-${sdk}`, "--no-install"], {
    cwd: out,
    maxBuffer: 64 << 20,
  });
  return dir;
}

/** Every installed copy of `name` (npm's nested node_modules and pnpm's virtual store), by version. */
function installedVersions(app, name) {
  const versions = new Map();
  const scan = (modules) => {
    if (!existsSync(modules)) return;
    for (const entry of readdirSync(modules)) {
      const dir = join(modules, entry);
      if (entry === ".pnpm") {
        for (const store of readdirSync(dir)) scan(join(dir, store, "node_modules"));
      } else if (entry.startsWith("@")) {
        scan(dir);
      } else if (!entry.startsWith(".") && !lstatSync(dir).isSymbolicLink()) {
        if (entry === name) versions.set(readJson(join(dir, "package.json")).version, dir);
        scan(join(dir, "node_modules"));
      }
    }
  };
  scan(join(app, "node_modules"));
  return versions;
}

const resolveFrom = (dir, request) => realpathSync(createRequire(join(dir, "package.json")).resolve(request));

function checkSingleCopies(app) {
  const expoDir = realpathSync(join(app, "node_modules/expo"));
  const expoCore = readJson(resolveFrom(expoDir, "expo-modules-core/package.json")).version;
  const copies = [...installedVersions(app, "expo-modules-core").keys()];
  if (copies.length !== 1 || copies[0] !== expoCore) {
    return `expo-modules-core installed as ${copies.join(", ")}; expo ${readJson(join(expoDir, "package.json")).version} uses ${expoCore}`;
  }
  const libDir = realpathSync(join(app, "node_modules/expo-hold-menu"));
  if (resolveFrom(libDir, "expo/package.json") !== join(expoDir, "package.json")) {
    return `expo-hold-menu resolves expo at ${resolveFrom(libDir, "expo/package.json")}, not the app's`;
  }
  return null;
}

/** The stock app's own pnpm peer issues, to tell them from the package's. */
async function controlPeerIssues(template) {
  const app = `${template}-control`;
  cpSync(template, app, { recursive: true });
  await exec("pnpm", steps.pnpm[0][1], { cwd: app, maxBuffer: 64 << 20 });
  return peerIssues(app);
}

/** The versions `npx expo install` would pick for this app's SDK, from its installed `expo`. */
const sdkVersions = (template) => readJson(resolveFrom(join(`${template}-control`, "node_modules/expo"), "expo/bundledNativeModules.json"));

async function install(sdk, template, control, versions, kind, pm) {
  const app = join(out, `sdk${sdk}-${kind}-${pm}`);
  cpSync(template, app, { recursive: true });
  const manifest = readJson(join(app, "package.json"));
  manifest.dependencies["expo-hold-menu"] = `file:${tarball}`;
  if (kind === "web") {
    for (const name of ["react-aria", "react-aria-components"]) manifest.dependencies[name] = pkg.peerDependencies[name];
  }
  if (kind === "icons") {
    for (const name of ["expo-symbols", "expo-font"]) manifest.dependencies[name] = versions[name];
  }
  writeFileSync(join(app, "package.json"), JSON.stringify(manifest, null, 2));
  const label = `SDK ${sdk} ${kind} ${pm}`;
  for (const [cmd, args] of steps[pm]) {
    try {
      await exec(cmd, args, { cwd: app, maxBuffer: 64 << 20 });
    } catch (error) {
      return `FAIL ${label}: ${cmd} ${args[0]} failed\n${error.stdout}\n${error.stderr}`;
    }
  }
  if (pm === "pnpm") {
    const issues = await peerIssues(app);
    if (issues !== control) return `FAIL ${label}: peer issues beyond the stock app's\n${issues}\n--- stock app:\n${control}`;
  }
  const problem = checkSingleCopies(app);
  if (problem) return `FAIL ${label}: ${problem}`;
  return `ok   ${label} (expo-modules-core ${[...installedVersions(app, "expo-modules-core").keys()][0]})`;
}

const sdks = [...new Set([floorSdk(), currentSdk()])];
const cells = sdks.flatMap((sdk) => Object.keys(templates).map((kind) => ({ sdk, kind })));
// One at a time: parallel `npx --yes` runs on a cold cache race to install create-expo-app into the same
// npx folder, and the loser reads a half-written package.json (EJSONPARSE, first GitHub run).
const made = [];
for (const { sdk, kind } of cells) made.push(await createApp(sdk, kind));
const controls = await Promise.all(made.map(controlPeerIssues));
const results = await Promise.all(
  cells.flatMap(({ sdk, kind }, i) =>
    Object.keys(steps).map((pm) => install(sdk, made[i], controls[i], sdkVersions(made[i]), kind, pm)),
  ),
);
console.log(results.join("\n"));
if (results.some((result) => result.startsWith("FAIL"))) process.exit(1);

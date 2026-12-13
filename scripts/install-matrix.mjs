#!/usr/bin/env node
/**
 * Installs the packed package into fresh apps on the floor SDK and the SDK the repo builds against, each
 * mobile-only and with Web, under npm and under pnpm with strict peers, and fails on any peer conflict.
 * Usage: node scripts/install-matrix.mjs <out dir> (run `pnpm build` first; keep <out dir> outside a pnpm workspace).
 *
 * A mobile-only app installs the package and its required peers at the SDK's own versions; a Web app adds
 * react-dom and react-native-web at the SDK's versions and React Aria at the package's peer ranges, as
 * README's install section says. npm's default install already fails on a conflict it can't place, but an
 * auto-installed peer it overrides only warns, so `npm ls --all` checks the tree too.
 */
import { execFile } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { currentSdk, floorSdk, packPackage, pkg, sdkPins } from "./sdk.mjs";

const out = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: node scripts/install-matrix.mjs <out dir>");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const tarball = packPackage(out);
const exec = promisify(execFile);

const steps = {
  npm: [
    ["npm", ["install", "--no-audit", "--no-fund"]],
    ["npm", ["ls", "--all"]],
  ],
  pnpm: [["pnpm", ["install", "--config.strict-peer-dependencies=true", "--config.auto-install-peers=true"]]],
};

async function install(sdk, pins, kind, pm) {
  const deps = {
    expo: `~${pins.expo}`,
    react: pins.pins.react,
    "react-native": pins.pins["react-native"],
    "expo-modules-core": pins.pins["expo-modules-core"],
    "expo-hold-menu": `file:${tarball}`,
  };
  if (kind === "web") {
    for (const name of ["react-dom", "react-native-web"]) deps[name] = pins.pins[name];
    for (const name of ["react-aria", "react-aria-components"]) deps[name] = pkg.peerDependencies[name];
  }
  const app = join(out, `sdk${sdk}-${kind}-${pm}`);
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "scratch", private: true, dependencies: deps }, null, 2));
  for (const [cmd, args] of steps[pm]) {
    try {
      await exec(cmd, args, { cwd: app, maxBuffer: 64 << 20 });
    } catch (error) {
      return `FAIL SDK ${sdk} ${kind} ${pm}: ${cmd} ${args[0]} failed\n${error.stdout}\n${error.stderr}`;
    }
  }
  return `ok   SDK ${sdk} ${kind} ${pm}`;
}

const sdks = [...new Set([floorSdk(), currentSdk()])];
const pinsBySdk = Object.fromEntries(sdks.map((sdk) => [sdk, sdkPins(sdk)]));
const results = await Promise.all(
  sdks.flatMap((sdk) =>
    ["mobile", "web"].flatMap((kind) => ["npm", "pnpm"].map((pm) => install(sdk, pinsBySdk[sdk], kind, pm))),
  ),
);
console.log(results.join("\n"));
if (results.some((result) => result.startsWith("FAIL"))) process.exit(1);

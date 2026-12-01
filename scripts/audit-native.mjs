#!/usr/bin/env node
/**
 * Static native audit guardrail for expo-hold-menu.
 * Enforces:
 * 1. Zero private Apple or Android OS APIs, reflection, or method swizzling.
 * 2. Only the single documented React Native RCTSurfaceTouchHandler lookup on iOS.
 * 3. Zero Swift force-unwraps (`!`, `as!`, `try!`) and zero Kotlin `!!`.
 * 4. Zero stray client-internal or copyleft source-file references.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const iosDir = join(root, "packages/expo-hold-menu/ios");
const androidDir = join(root, "packages/expo-hold-menu/android/src");

function walk(dir, ext) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full, ext));
    else if (full.endsWith(ext)) out.push(full);
  }
  return out;
}

/** Strip line and block comments so force-unwrap checks don't trigger on prose. */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "");
}

/** Strip string literals so `!` inside strings doesn't false-positive. */
function stripStrings(source) {
  return source.replace(/"(?:\\.|[^"\\])*"/g, '""');
}

const failures = [];

function checkFile(file, rules) {
  const raw = readFileSync(file, "utf8");
  const rel = relative(root, file);
  const noComments = stripComments(raw);
  const codeOnly = stripStrings(noComments);

  for (const rule of rules) {
    const target = rule.scanRaw ? raw : rule.scanNoComments ? noComments : codeOnly;
    const lines = target.split("\n");
    lines.forEach((line, idx) => {
      if (rule.pattern.test(line) && !(rule.allow && rule.allow(rel, line))) {
        failures.push(`${rel}:${idx + 1} [${rule.id}] ${rule.message}: ${line.trim()}`);
      }
    });
  }
}

const sharedRules = [
  {
    id: "no-private-uikit",
    pattern: /_UI[A-Z][A-Za-z0-9_]+/,
    scanRaw: true,
    message: "Private UIKit symbol reference is forbidden",
  },
  {
    id: "no-private-android",
    pattern: /com\.android\.internal/,
    scanRaw: true,
    message: "Private Android internal API reference is forbidden",
  },
  {
    id: "no-reflection",
    pattern: /\b(getDeclaredMethod|getDeclaredField|setAccessible|method_exchangeImplementations)\b/,
    scanNoComments: true,
    message: "Reflection and method swizzling are forbidden",
  },
  {
    id: "no-external-internal-refs",
    pattern: /\b(celedom|Signal-iOS|Signal-Android|Telegram-iOS|MessageReactionPicker|ChatReactionOverlay|ReactionScrubber)\b/i,
    scanRaw: true,
    message: "Internal or copyleft source-file reference must not appear in the public library",
  },
];

const swiftRules = [
  ...sharedRules,
  {
    id: "no-nsclassfromstring",
    pattern: /\bNSClassFromString\b/,
    scanNoComments: true,
    allow: (rel, line) =>
      rel.endsWith("HoldMenuView.swift") && line.includes('"RCTSurfaceTouchHandler"'),
    message: "NSClassFromString is allowed only for the documented RCTSurfaceTouchHandler hook in HoldMenuView.swift",
  },
  {
    id: "no-swift-force-cast-try",
    pattern: /\b(as!|try!)\b/,
    message: "Swift force cast (as!) and force try (try!) are forbidden",
  },
  {
    id: "no-swift-force-unwrap",
    // Matches identifier/closing-paren/closing-bracket followed immediately by `!` (not `!=` or `!==`)
    pattern: /[A-Za-z0-9_)\]]!(?!=)/,
    message: "Swift force-unwrap (!) is forbidden",
  },
];

const kotlinRules = [
  ...sharedRules,
  {
    id: "no-kotlin-force-unwrap",
    pattern: /!!/,
    message: "Kotlin non-null assertion (!!) is forbidden",
  },
];

for (const f of walk(iosDir, ".swift")) checkFile(f, swiftRules);
for (const f of walk(androidDir, ".kt")) checkFile(f, kotlinRules);

if (failures.length > 0) {
  console.error("Native audit failed:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}

console.log("Native audit passed (zero private OS APIs, zero force-unwraps).");

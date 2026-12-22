import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { row as webRow } from "../../packages/expo-hold-menu/src/HoldMenuLayout";

// Placement and the slide state machine are written twice, in Swift and Kotlin; these tests run both
// on the same inputs, require them to agree, and check the result's invariants and pinned answers.

interface HoldMenuRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface HoldMenuSize {
  readonly width: number;
  readonly height: number;
}

type HoldMenuArrangement = "keep" | "shift" | "beside" | "shrink" | "cut" | "overlap";

interface HoldMenuPlacement {
  readonly arrangement: HoldMenuArrangement;
  readonly copy: HoldMenuRect;
  readonly scale: number;
  readonly bar: HoldMenuRect | null;
  readonly actions: HoldMenuRect | null;
  readonly viewport: HoldMenuRect;
  readonly clip: HoldMenuRect;
}

interface HoldMenuPlacementInput {
  readonly window: HoldMenuSize;
  readonly safe: { readonly top: number; readonly left: number; readonly bottom: number; readonly right: number };
  readonly copy: HoldMenuRect;
  readonly bar: HoldMenuSize | null;
  readonly actions: HoldMenuSize | null;
  readonly alignRight: boolean;
  readonly options?: {
    readonly pixelScale?: number;
    readonly barGap?: number;
    readonly lift?: number;
    readonly maxLift?: number;
    readonly overlap?: boolean;
  };
}

const root = join(import.meta.dirname, "../..");
const swiftSources = [
  join(root, "packages/expo-hold-menu/ios/HoldMenuPlacement.swift"),
  join(root, "packages/expo-hold-menu/ios/HoldMenuStretch.swift"),
  join(root, "tests/placement/main.swift"),
];
const kotlinSources = [
  join(root, "packages/expo-hold-menu/android/src/main/java/com/emmanuelchucks/holdmenu/HoldMenuPlacement.kt"),
  join(root, "tests/placement/Runner.kt"),
];

function buildRunner(name: string, sources: string[], build: (out: string) => void): string {
  const hash = createHash("sha256");
  for (const file of sources) hash.update(readFileSync(file));
  const dir = join(tmpdir(), "expo-hold-menu-placement-runners");
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${hash.digest("hex").slice(0, 16)}-${name}`);
  if (!existsSync(out)) build(out);
  return out;
}

const swiftBin = () =>
  buildRunner("swift", swiftSources, (out) => {
    execFileSync("swiftc", ["-O", ...swiftSources, "-o", out], { stdio: "pipe" });
  });

const kotlinJar = () =>
  buildRunner("kotlin.jar", kotlinSources, (out) => {
    execFileSync("kotlinc", [...kotlinSources, "-include-runtime", "-nowarn", "-d", out], {
      stdio: "pipe",
    });
  });

function runBatch(lines: string[], cmd: string, args: string[] = []): string[] {
  const out = execFileSync(cmd, args, {
    input: `${lines.join("\n")}\n`,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).trimEnd();
  return out === "" ? [] : out.split("\n");
}

function runNativeTwins(lines: string[]): { swift: string[]; kotlin: string[] } {
  return {
    swift: runBatch(lines, swiftBin()),
    kotlin: runBatch(lines, "java", ["-jar", kotlinJar()]),
  };
}

function placementLine(input: HoldMenuPlacementInput): string {
  const { window, safe, copy, bar, actions, alignRight, options } = input;
  return [
    "P",
    window.width,
    window.height,
    safe.top,
    safe.left,
    safe.bottom,
    safe.right,
    copy.x,
    copy.y,
    copy.width,
    copy.height,
    bar ? bar.width : -1,
    bar ? bar.height : -1,
    actions ? actions.width : -1,
    actions ? actions.height : -1,
    alignRight ? 1 : 0,
    options?.pixelScale ?? 0,
    options?.barGap ?? 8,
    options?.lift ?? 0,
    options?.maxLift ?? 1,
    options?.overlap ? 1 : 0,
  ].join(" ");
}

function parseRect(raw: string): HoldMenuRect | null {
  if (raw === "none") return null;
  const [x = 0, y = 0, width = 0, height = 0] = raw.split(" ").map(Number);
  return { x, y, width, height };
}

function parsePlacement(line: string): HoldMenuPlacement {
  const parts = line.split(" | ");
  return {
    arrangement: parts[0] as HoldMenuArrangement,
    scale: Number(parts[1]),
    copy: parseRect(parts[2] ?? "none")!,
    bar: parseRect(parts[3] ?? "none"),
    actions: parseRect(parts[4] ?? "none"),
    viewport: parseRect(parts[5] ?? "none")!,
    clip: parseRect(parts[6] ?? "none")!,
  };
}

const TOLERANCE = 0.01;

function rectClose(a: HoldMenuRect | null, b: HoldMenuRect | null, tol = TOLERANCE): boolean {
  if (a === null || b === null) return a === b;
  return (
    Math.abs(a.x - b.x) <= tol &&
    Math.abs(a.y - b.y) <= tol &&
    Math.abs(a.width - b.width) <= tol &&
    Math.abs(a.height - b.height) <= tol
  );
}

function placementsMatch(a: HoldMenuPlacement, b: HoldMenuPlacement): string[] {
  const errs: string[] = [];
  if (a.arrangement !== b.arrangement) errs.push(`arrangement ${a.arrangement} != ${b.arrangement}`);
  if (Math.abs(a.scale - b.scale) > 0.001) errs.push(`scale ${a.scale} != ${b.scale}`);
  if (!rectClose(a.copy, b.copy)) errs.push(`copy mismatch`);
  if (!rectClose(a.bar, b.bar)) errs.push(`bar mismatch`);
  if (!rectClose(a.actions, b.actions)) errs.push(`actions mismatch`);
  if (!rectClose(a.viewport, b.viewport)) errs.push(`viewport mismatch`);
  if (!rectClose(a.clip, b.clip)) errs.push(`clip mismatch`);
  return errs;
}

function overlaps(a: HoldMenuRect, b: HoldMenuRect): boolean {
  const eps = 0.01;
  return (
    a.x < b.x + b.width - eps &&
    b.x < a.x + a.width - eps &&
    a.y < b.y + b.height - eps &&
    b.y < a.y + a.height - eps
  );
}

function inside(inner: HoldMenuRect, outer: HoldMenuRect): boolean {
  const eps = 0.02;
  return (
    inner.x >= outer.x - eps &&
    inner.y >= outer.y - eps &&
    inner.x + inner.width <= outer.x + outer.width + eps &&
    inner.y + inner.height <= outer.y + outer.height + eps
  );
}

// Least copy kept in sight under the actions, and the actions' least share of the area beside a tall copy (iOS).
const LEAST_SHOWN = 44;
const LEAST_ACTIONS = 0.45;

function checkInvariants(input: HoldMenuPlacementInput, p: HoldMenuPlacement): string[] {
  const errs: string[] = [];
  const area = p.viewport;
  const rects = [p.copy, p.bar, p.actions].filter((r) => r !== null);
  if (rects.some((r) => ![r.x, r.y, r.width, r.height].every(Number.isFinite) || r.width < 0 || r.height < 0)) {
    errs.push("negative or non-finite size");
  }
  if (!Number.isFinite(p.scale) || p.scale < 0) errs.push(`invalid scale ${p.scale}`);
  const above = input.bar !== null ? input.bar.height + (input.options?.barGap ?? 8) : 0;
  // An area that can't hold the bar and a sliver of the copy can only be asked not to break.
  if (area.width <= 0 || area.height < above + LEAST_SHOWN) return errs;

  if (!inside(p.copy, area)) errs.push("copy outside viewport");
  if (p.bar !== null && !inside(p.bar, area)) errs.push("bar outside viewport");
  if (p.actions !== null && !inside(p.actions, area)) errs.push("actions outside viewport");
  if (p.clip.y < input.safe.top - 0.01) errs.push("clip enters status bar");
  if (p.bar !== null && overlaps(p.bar, p.copy)) errs.push("bar overlaps copy");
  if (p.actions !== null && p.arrangement !== "overlap" && overlaps(p.actions, p.copy)) errs.push("actions overlap copy");
  // Only a cut shows part of the copy; every other arrangement shows all of it.
  const whole = input.copy.height * p.scale;
  if (p.arrangement !== "cut" && Math.abs(p.copy.height - whole) > 1.01) errs.push("copy not whole");
  if (p.bar !== null && p.actions !== null && overlaps(p.bar, p.actions)) {
    errs.push("bar overlaps actions");
  }
  // Order: the bar sits above the copy; the actions sit below it, or beside it on the trigger's own side.
  if (p.bar !== null && p.bar.y + p.bar.height > p.copy.y + 0.01) errs.push("bar not above copy");
  if (p.bar !== null && (p.bar.x >= p.copy.x + p.copy.width - 0.01 || p.bar.x + p.bar.width <= p.copy.x + 0.01)) {
    errs.push("bar detached from copy");
  }
  if (p.actions !== null) {
    const sideBySide = p.actions.x >= p.copy.x + p.copy.width - 0.01 || p.actions.x + p.actions.width <= p.copy.x + 0.01;
    const covered = sideBySide
      ? 0
      : Math.max(0, Math.min(p.copy.y + p.copy.height, p.actions.y + p.actions.height) - Math.max(p.copy.y, p.actions.y));
    if (p.copy.height - covered < Math.min(p.copy.height, LEAST_SHOWN) - 1.01) errs.push("copy buried under the actions");
    // UIKit's overlap: the copy as high as it goes, the actions at the bottom given no more than their least share,
    // so they take only what that share lacks, first the gap, then the copy's end; and only then is it an overlap.
    // UIKit's rule (iOS) never cuts the copy, and never squeezes the actions below the room they'd scroll in: all of
    // them, or their least share of the area, or what's left beside the bar and the copy's least sliver.
    if (input.options?.overlap && input.actions !== null && p.arrangement !== "beside") {
      if (p.arrangement === "cut") errs.push("cut under the overlap rule");
      const least = Math.min(input.actions.height, LEAST_ACTIONS * area.height, area.height - above - LEAST_SHOWN);
      if (p.actions.height < least - 1.01) errs.push("actions squeezed below their least share");
    }
    if (p.arrangement === "overlap" && input.actions !== null) {
      if (p.actions.y > p.copy.y + p.copy.height + 8 - 0.01) errs.push("overlap that takes nothing");
      if (Math.abs(p.copy.y - (area.y + above)) > 1.01) errs.push("overlapped copy not moved up");
      if (Math.abs(p.actions.y + p.actions.height - (area.y + area.height)) > 1.01) errs.push("overlapping actions off the bottom");
      if (p.actions.height > Math.min(input.actions.height, LEAST_ACTIONS * area.height) + 1.01) {
        errs.push("overlapping actions taller than their least share");
      }
    }
  }
  if (
    p.actions !== null &&
    p.arrangement !== "beside" &&
    p.arrangement !== "overlap" &&
    p.actions.y < p.copy.y + p.copy.height - 0.01
  ) {
    errs.push("actions not below copy");
  }
  if (p.actions !== null && p.arrangement === "beside") {
    const besideOk = input.alignRight
      ? p.actions.x + p.actions.width <= p.copy.x + 0.01
      : p.actions.x >= p.copy.x + p.copy.width - 0.01;
    if (!besideOk) errs.push("actions on the wrong side of copy");
  }
  if (p.scale > (input.options?.maxLift ?? 1) + 0.001 || p.scale <= 0) errs.push(`invalid scale ${p.scale}`);
  if (p.actions !== null && input.actions !== null && p.actions.height > input.actions.height + 1.01) {
    errs.push("actions taller than they are");
  }
  if (input.bar === null && p.bar !== null) errs.push("bar created when omitted");
  if (input.actions === null && p.actions !== null) errs.push("actions created when omitted");
  return errs;
}

describe("deterministic snap() in Swift and Kotlin", () => {
  // Rounds half away from zero at the given pixel scale.
  const cases: Array<[number, number, number]> = [
    [0, 1, 0],
    [0, 2, 0],
    [0, 3, 0],
    [0.5, 1, 1],
    [-0.5, 1, -1],
    [1.5, 1, 2],
    [-1.5, 1, -2],
    [2.5, 1, 3],
    [-2.5, 1, -3],
    [10.25, 2, 10.5],
    [-10.25, 2, -10.5],
    [10.75, 2, 11],
    [-10.75, 2, -11],
    [100.5, 2, 100.5],
    [100.5, 3, 100.666667],
    [33.1666667, 3, 33.333333],
    [42.190476, 2.625, 42.285714],
    [-0.0001, 2, 0],
  ];

  it("produces identical half-away-from-zero results on exact .5 ties", () => {
    const lines = cases.map(([v, s]) => `N ${v} ${s}`);
    const { swift, kotlin } = runNativeTwins(lines);
    cases.forEach(([, , expected], i) => {
      expect(Math.abs(Number(swift[i]) - expected)).toBeLessThanOrEqual(1e-5);
      expect(swift[i]).toBe(kotlin[i]);
    });
  });
});

// The Web's row, printed as the native runners print theirs (`fmt`: four decimals).
function webRowLine([count = 0, room = 0, cell = 0, minCell = 0, inset = 0, minInset = 0]: number[]): string {
  const fit = webRow(count, room, cell, minCell, inset, minInset);
  return `${fit.count} ${fit.pitch.toFixed(4)} ${fit.inset.toFixed(4)}`;
}

describe("reaction row fit in Swift, Kotlin and on Web", () => {
  // [count, room, cell, minCell, inset, minInset] -> "count pitch inset"
  const cases: Array<[string, number[], string]> = [
    ["Android 360 dp phone (Galaxy A02), 6 emoji + picker: ends close in, all 7 stay", [7, 344, 48, 48, 8, 4], "7 48.0000 4.0000"],
    ["Android 411 dp phone, 6 + picker: Google's own sizes", [7, 395.4286, 48, 48, 8, 4], "7 48.0000 8.0000"],
    ["Android 3 emoji + picker", [4, 344, 48, 48, 8, 4], "4 48.0000 8.0000"],
    ["Android at a large display size (320 dp): one emoji left out", [7, 304, 48, 48, 8, 4], "6 48.0000 8.0000"],
    ["iOS 26+ on a 375 pt iPhone: Messages' sizes fit exactly", [7, 359, 49, 44, 8, 7.5], "7 49.0000 8.0000"],
    ["iOS 26+ zoomed to 320 pt: cells narrow, then one is left out", [7, 304, 49, 44, 8, 7.5], "6 48.1667 7.5000"],
    ["iOS 18 at 320 pt", [7, 304, 44, 44, 6, 4], "6 44.0000 6.0000"],
    ["no cells", [0, 344, 48, 48, 8, 4], "0 48.0000 8.0000"],
    // Web: 38 px cells and a 4 px gap counted as 42 px pitches, 8 px padding (6 in pitch terms), WCAG's 24 px least target.
    ["Web at 320 px (296 px of room less the border): cells narrow a little, all 7 stay", [7, 294, 42, 28, 6, 4], "7 40.8571 4.0000"],
    ["Web at 200% zoom on a 390 px phone (195 px): two emoji left out", [7, 169, 42, 28, 6, 4], "5 32.2000 4.0000"],
  ];

  it("pins the platforms' phones", () => {
    const { swift, kotlin } = runNativeTwins(cases.map(([, n]) => ["R", ...n].join(" ")));
    cases.forEach(([name, input, expected], i) => {
      expect(swift[i], name).toBe(expected);
      expect(kotlin[i], name).toBe(expected);
      expect(webRowLine(input), name).toBe(expected);
    });
  });

  it("agrees across random rooms and never goes below the floors", () => {
    const samples = fc.sample(
      fc.record({
        count: fc.integer({ min: 0, max: 14 }),
        room: fc.double({ min: 40, max: 1200, noNaN: true }),
        look: fc.constantFrom([48, 48, 8, 4], [49, 44, 8, 7.5], [44, 44, 6, 4], [42, 28, 6, 4]),
      }),
      400,
    );
    const lines = samples.map(({ count, room, look }) => ["R", count, room, ...look].join(" "));
    const { swift, kotlin } = runNativeTwins(lines);
    expect(swift).toEqual(kotlin);
    expect(samples.map(({ count, room, look }) => webRowLine([count, room, ...look]))).toEqual(swift);
    samples.forEach(({ count, room, look: [cell = 0, minCell = 0, , minInset = 0] }, i) => {
      const [fits = 0, pitch = 0, inset = 0] = (swift[i] ?? "").split(" ").map(Number);
      expect(fits).toBeLessThanOrEqual(count);
      if (fits === 0) return;
      expect(pitch).toBeGreaterThanOrEqual(Math.min(cell, minCell) - 1e-4);
      expect(pitch).toBeLessThanOrEqual(cell + 1e-4);
      if (fits > 1 || room >= minCell + 2 * minInset) {
        expect(fits * pitch + 2 * inset).toBeLessThanOrEqual(room + 1e-3);
        expect(inset).toBeGreaterThanOrEqual(minInset - 1e-4);
      }
    });
  });
});

describe("place() pinned answers, one per arrangement and side", () => {
  // Worked out by hand from the rules (gap 8, margin 8, minScale 0.55, no pixel snapping), so a
  // mistake made the same way in Swift and Kotlin can't pass on agreement alone.
  const phone = { window: { width: 390, height: 844 }, safe: { top: 59, left: 0, bottom: 34, right: 0 } };
  const landscape = { window: { width: 844, height: 390 }, safe: { top: 0, left: 59, bottom: 16, right: 59 } };
  const bar = { width: 300, height: 50 };
  const actions = { width: 250, height: 200 };
  const r = (x: number, y: number, width: number, height: number): HoldMenuRect => ({ x, y, width, height });
  const cases: Array<{
    name: string;
    input: HoldMenuPlacementInput;
    out: Pick<HoldMenuPlacement, "arrangement" | "scale" | "copy" | "bar" | "actions">;
  }> = [
    {
      name: "keep, their message",
      input: { ...phone, copy: r(16, 300, 200, 60), bar, actions, alignRight: false },
      out: { arrangement: "keep", scale: 1, copy: r(16, 300, 200, 60), bar: r(16, 242, 300, 50), actions: r(16, 368, 250, 200) },
    },
    {
      name: "keep, my message: bar and actions end at the copy's right edge",
      input: { ...phone, copy: r(174, 300, 200, 60), bar, actions, alignRight: true },
      out: { arrangement: "keep", scale: 1, copy: r(174, 300, 200, 60), bar: r(74, 242, 300, 50), actions: r(124, 368, 250, 200) },
    },
    {
      name: "keep, my message, bar on its edge 4 above the copy (Google Messages' gap)",
      input: { ...phone, copy: r(174, 300, 200, 60), bar, actions, alignRight: true, options: { barGap: 4 } },
      out: { arrangement: "keep", scale: 1, copy: r(174, 300, 200, 60), bar: r(74, 246, 300, 50), actions: r(124, 368, 250, 200) },
    },
    {
      name: "shift up from the bottom so the actions fit",
      input: { ...phone, copy: r(16, 700, 200, 60), bar, actions, alignRight: false },
      out: { arrangement: "shift", scale: 1, copy: r(16, 534, 200, 60), bar: r(16, 476, 300, 50), actions: r(16, 602, 250, 200) },
    },
    {
      name: "shrink a tall copy to fill the room between bar and actions",
      input: { ...phone, copy: r(16, 100, 200, 670), bar, actions, alignRight: false },
      out: { arrangement: "shrink", scale: 0.7, copy: r(16, 125, 140, 469), bar: r(16, 67, 300, 50), actions: r(16, 602, 250, 200) },
    },
    {
      name: "cut a copy that wouldn't fit whole at minScale, showing its start at its own size",
      input: { ...phone, copy: r(16, 100, 200, 2000), bar, actions, alignRight: false },
      out: { arrangement: "cut", scale: 1, copy: r(16, 125, 200, 469), bar: r(16, 67, 300, 50), actions: r(16, 602, 250, 200) },
    },
    {
      name: "iOS lift: a 200×60 copy grows 26 pt on its longest side about its middle (×1.13)",
      input: { ...phone, copy: r(150, 300, 200, 60), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15 } },
      out: { arrangement: "keep", scale: 1.13, copy: r(137, 296.1, 226, 67.8), bar: r(82, 238.1, 300, 50), actions: r(132, 371.9, 250, 200) },
    },
    {
      name: "iOS lift: a small copy grows at most ×1.15, and a grow past the area's edge moves it in",
      input: { ...phone, copy: r(10, 300, 80, 40), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15 } },
      out: { arrangement: "keep", scale: 1.15, copy: r(8, 297, 92, 46), bar: r(8, 239, 300, 50), actions: r(8, 351, 250, 200) },
    },
    {
      name: "iOS lift: no wider than the area",
      input: { ...phone, copy: r(16, 300, 360, 100), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15 } },
      out: { arrangement: "keep", scale: 374 / 360, copy: r(8, 298.0556, 374, 103.8889), bar: r(8, 240.0556, 300, 50), actions: r(8, 409.9444, 250, 200) },
    },
    {
      name: "with a lift, a copy too tall to fit whole at minScale is cut at its lifted size",
      input: { ...phone, copy: r(16, 100, 200, 2000), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15 } },
      out: { arrangement: "cut", scale: 1.013, copy: r(14.7, 125, 202.6, 469), bar: r(14.7, 67, 300, 50), actions: r(14.7, 602, 250, 200) },
    },
    {
      name: "iOS overlap: a copy taller than the room shrinks to show whole below the bar, the actions over its end",
      input: { ...phone, copy: r(16, 100, 200, 2000), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15, overlap: true } },
      out: { arrangement: "overlap", scale: 677 / 2000, copy: r(14.7, 125, 67.7, 677), bar: r(14.7, 67, 300, 50), actions: r(14.7, 602, 250, 200) },
    },
    {
      name: "iOS overlap, my message: the copy, bar and actions end at the lifted copy's right edge",
      input: { ...phone, copy: r(174, 100, 200, 2000), bar, actions, alignRight: true, options: { lift: 26, maxLift: 1.15, overlap: true } },
      out: { arrangement: "overlap", scale: 677 / 2000, copy: r(307.6, 125, 67.7, 677), bar: r(75.3, 67, 300, 50), actions: r(125.3, 602, 250, 200) },
    },
    {
      name: "iOS overlap: a copy that fits below the bar keeps its lifted size, and the actions cover what of it they must",
      input: { ...phone, copy: r(16, 100, 200, 600), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15, overlap: true } },
      out: { arrangement: "overlap", scale: 626 / 600, copy: r(16 - 13 / 3, 125, 200 * 626 / 600, 626), bar: r(16 - 13 / 3, 67, 300, 50), actions: r(16 - 13 / 3, 602, 250, 200) },
    },
    {
      name: "iOS overlap: a copy that leaves the actions less than their least share is covered only by what they lack",
      input: { ...phone, copy: r(16, 100, 200, 560), bar, actions: { width: 250, height: 400 }, alignRight: false, options: { lift: 26, maxLift: 1.15, overlap: true } },
      out: { arrangement: "overlap", scale: 586 / 560, copy: r(16 - 13 * 200 / 560, 125, 200 * 586 / 560, 586), bar: r(16 - 13 * 200 / 560, 67, 300, 50), actions: r(16 - 13 * 200 / 560, 802 - 0.45 * 735, 250, 0.45 * 735) },
    },
    {
      name: "iOS, a short message with a tall menu (AX5 text, 320×568): the message keeps its lift, moved up, the actions scroll below it",
      input: { window: { width: 320, height: 568 }, safe: { top: 20, left: 0, bottom: 0, right: 0 }, copy: r(16, 300, 200, 44), bar, actions: { width: 340, height: 520 }, alignRight: false, options: { lift: 26, maxLift: 1.15, overlap: true } },
      out: { arrangement: "shift", scale: 1.13, copy: r(8, 86, 226, 49.72), bar: r(8, 28, 300, 50), actions: r(8, 143.72, 304, 416.28) },
    },
    {
      name: "iOS: a full-bleed card wider than the area shrinks to its width, the actions below it",
      input: { ...phone, copy: r(0, 300, 390, 180), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15, overlap: true } },
      out: { arrangement: "shrink", scale: 374 / 390, copy: r(8, 300, 374, 180 * 374 / 390), bar: r(8, 242, 300, 50), actions: r(8, 300 + 180 * 374 / 390 + 8, 250, 200) },
    },
    {
      name: "iOS: a zero-height copy wider than the area is still held to its width",
      input: { ...phone, copy: r(0, 300, 420, 0), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15, overlap: true } },
      out: { arrangement: "shrink", scale: 374 / 420, copy: r(8, 300, 374, 0), bar: r(8, 242, 300, 50), actions: r(8, 308, 250, 200) },
    },
    {
      name: "iOS landscape, a tall message: beside, shrunk only to fit the height, never under the actions",
      input: { ...landscape, copy: r(87, 100, 200, 1000), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15, overlap: true } },
      out: { arrangement: "beside", scale: 0.3, copy: r(84.4, 66, 60, 300), bar: r(84.4, 8, 300, 50), actions: r(152.4, 66, 250, 200) },
    },
    {
      name: "iOS lift: grown to the area's width on a fractional safe area, it starts at the area's edge and keeps",
      input: { ...phone, safe: { ...phone.safe, left: 1 / 3 }, copy: r(16, 300, 360, 100), bar, actions, alignRight: false, options: { lift: 26, maxLift: 1.15 } },
      out: { arrangement: "keep", scale: (374 - 1 / 3) / 360, copy: r(8 + 1 / 3, 300 + 50 - 50 * (374 - 1 / 3) / 360, 374 - 1 / 3, 100 * (374 - 1 / 3) / 360), bar: r(8 + 1 / 3, 300 + 50 - 50 * (374 - 1 / 3) / 360 - 58, 300, 50), actions: r(8 + 1 / 3, 350 + 50 * (374 - 1 / 3) / 360 + 8, 250, 200) },
    },
    {
      name: "beside in landscape, their message: actions to the right",
      input: { ...landscape, copy: r(87, 100, 200, 375), bar, actions, alignRight: false },
      out: { arrangement: "beside", scale: 0.8, copy: r(87, 66, 160, 300), bar: r(87, 8, 300, 50), actions: r(255, 66, 250, 200) },
    },
    {
      name: "beside in landscape, my message: actions to the left",
      input: { ...landscape, copy: r(557, 100, 200, 375), bar, actions, alignRight: true },
      out: { arrangement: "beside", scale: 0.8, copy: r(597, 66, 160, 300), bar: r(457, 8, 300, 50), actions: r(339, 66, 250, 200) },
    },
    {
      name: "beside in landscape, short message, actions taller than the room: the message stays whole, the actions scroll",
      input: { ...landscape, copy: r(557, 200, 200, 90), bar, actions: { width: 250, height: 400 }, alignRight: true },
      out: { arrangement: "beside", scale: 1, copy: r(557, 66, 200, 90), bar: r(457, 8, 300, 50), actions: r(299, 66, 250, 300) },
    },
  ];

  it("Swift and Kotlin both give each pinned answer", () => {
    const { swift, kotlin } = runNativeTwins(cases.map(({ input }) => placementLine(input)));
    cases.forEach(({ name, out }, i) => {
      for (const [twin, lines] of [["swift", swift], ["kotlin", kotlin]] as const) {
        const got = parsePlacement(lines[i]!);
        const wrong = [
          got.arrangement !== out.arrangement && `arrangement ${got.arrangement}`,
          Math.abs(got.scale - out.scale) > 1e-4 && `scale ${got.scale}`,
          !rectClose(got.copy, out.copy, 1e-4) && `copy ${JSON.stringify(got.copy)}`,
          !rectClose(got.bar, out.bar, 1e-4) && `bar ${JSON.stringify(got.bar)}`,
          !rectClose(got.actions, out.actions, 1e-4) && `actions ${JSON.stringify(got.actions)}`,
        ].filter(Boolean);
        expect(wrong, `${twin}: ${name}`).toStrictEqual([]);
      }
    });
  });
});

type Sampled<A> = A extends fc.Arbitrary<infer T> ? T : never;

const anyLayout = fc.record({
  window: fc.record({
    width: fc.integer({ min: 260, max: 1400 }),
    height: fc.integer({ min: 100, max: 1400 }),
  }),
  safe: fc.record({
    top: fc.integer({ min: 0, max: 64 }),
    left: fc.integer({ min: 0, max: 60 }),
    bottom: fc.integer({ min: 0, max: 40 }),
    right: fc.integer({ min: 0, max: 60 }),
  }),
  copy: fc.record({
    x: fc.integer({ min: 0, max: 500 }),
    y: fc.integer({ min: 0, max: 900 }),
    width: fc.integer({ min: 40, max: 420 }),
    height: fc.integer({ min: 24, max: 4000 }),
  }),
  bar: fc.option(
    fc.record({
      width: fc.integer({ min: 100, max: 400 }),
      height: fc.integer({ min: 48, max: 80 }),
    }),
    { nil: null },
  ),
  actions: fc.option(
    fc.record({
      width: fc.integer({ min: 140, max: 360 }),
      height: fc.integer({ min: 44, max: 560 }),
    }),
    { nil: null },
  ),
  alignRight: fc.boolean(),
  pixelScale: fc.constantFrom(0, 1, 2, 2.625, 3),
  barGap: fc.constantFrom(4, 5, 8),
  platform: fc.constantFrom(
    { lift: 0, maxLift: 1, overlap: false },
    { lift: 26, maxLift: 1.15, overlap: true },
  ),
});

const layoutInput = ({ pixelScale, barGap, platform, ...layout }: Sampled<typeof anyLayout>): HoldMenuPlacementInput => ({
  ...layout,
  options: { pixelScale, barGap, ...platform },
});

describe("placement differential suite (Swift vs Kotlin)", () => {
  const windows = [
    { name: "se", w: 320, h: 568, safe: { top: 20, left: 0, bottom: 0, right: 0 } },
    { name: "phone", w: 390, h: 844, safe: { top: 59, left: 0, bottom: 34, right: 0 } },
    { name: "promax", w: 430, h: 932, safe: { top: 59, left: 0, bottom: 34, right: 0 } },
    { name: "android-zoom", w: 274, h: 610, safe: { top: 32, left: 0, bottom: 24, right: 0 } },
    { name: "landscape", w: 844, h: 390, safe: { top: 0, left: 59, bottom: 21, right: 59 } },
    { name: "ipad-split", w: 375, h: 1024, safe: { top: 24, left: 0, bottom: 20, right: 0 } },
    { name: "ipad-wide", w: 1194, h: 834, safe: { top: 24, left: 0, bottom: 20, right: 0 } },
  ];

  // Each platform's real bar (cells plus the lift room above them) and its gap to the copy: 6 emoji and the
  // picker, and 3 and the picker.
  // iOS lifts the copy 26 pt on its longest side, at most ×1.15, and lets the actions overlap a copy short of room;
  // Android does neither.
  const iosLift = { lift: 26, maxLift: 1.15, overlap: true };
  const barVariants = [
    { bar: { width: 352, height: 79 }, barGap: 4 }, // Android
    { bar: { width: 208, height: 79 }, barGap: 4 },
    { bar: { width: 359, height: 84 }, barGap: 5, ...iosLift }, // iOS, 18 and 26+ alike
    { bar: { width: 212, height: 84 }, barGap: 5, ...iosLift },
    { bar: null, barGap: 8 }, // actions-only, Android
    { bar: null, barGap: 8, ...iosLift }, // actions-only, iOS
  ];

  const actionVariants = [
    { width: 250, height: 220 },
    { width: 250, height: 420 },
    { width: 340, height: 520 }, // large AX5 text
    { width: 250, height: 800 }, // a long menu iOS 18 doesn't cap
    null, // reactions-only
  ];

  const copyHeights = [44, 160, 420, 760, 2200, 6000];
  const yPositions = [20, 140, 340, 680];

  const sweep: HoldMenuPlacementInput[] = [];
  for (const win of windows) {
    for (const { bar, barGap, lift, maxLift, overlap } of barVariants) {
      for (const actions of actionVariants) {
        for (const ch of copyHeights) {
          for (const cy of yPositions) {
            for (const alignRight of [false, true]) {
              const cw = Math.min(280, Math.max(120, win.w - win.safe.left - win.safe.right - 32));
              const cx = alignRight
                ? win.w - win.safe.right - 16 - cw
                : win.safe.left + 16;
              sweep.push({
                window: { width: win.w, height: win.h },
                safe: win.safe,
                copy: { x: cx, y: cy, width: cw, height: ch },
                bar,
                actions,
                alignRight,
                options: { pixelScale: 2, barGap, lift, maxLift, overlap },
              });
            }
          }
        }
      }
    }
  }

  // Edge cases: edge-to-edge full-bleed card, zero-height copy, cramped split-screen
  const edgeCases: HoldMenuPlacementInput[] = [
    {
      window: { width: 390, height: 844 },
      safe: { top: 59, left: 0, bottom: 34, right: 0 },
      copy: { x: 0, y: 200, width: 390, height: 180 },
      bar: { width: 344, height: 67 },
      actions: { width: 250, height: 220 },
      alignRight: false,
      options: { pixelScale: 3 },
    },
    {
      window: { width: 390, height: 844 },
      safe: { top: 59, left: 0, bottom: 34, right: 0 },
      copy: { x: 16, y: 300, width: 200, height: 0 },
      bar: { width: 300, height: 67 },
      actions: { width: 250, height: 180 },
      alignRight: true,
    },
    {
      window: { width: 320, height: 240 },
      safe: { top: 20, left: 0, bottom: 10, right: 0 },
      copy: { x: 16, y: 80, width: 240, height: 500 },
      bar: { width: 280, height: 67 },
      actions: { width: 240, height: 320 },
      alignRight: false,
    },
  ];

  // The same edge cases on iOS's rules, plus windows shorter than the bar.
  const iosEdgeCases: HoldMenuPlacementInput[] = [
    ...edgeCases,
    { window: { width: 320, height: 120 }, safe: { top: 0, left: 0, bottom: 0, right: 0 }, copy: { x: 16, y: 20, width: 200, height: 300 }, bar: { width: 300, height: 50 }, actions: { width: 250, height: 200 }, alignRight: false },
    { window: { width: 320, height: 60 }, safe: { top: 0, left: 0, bottom: 0, right: 0 }, copy: { x: 16, y: 20, width: 200, height: 300 }, bar: { width: 300, height: 50 }, actions: { width: 250, height: 200 }, alignRight: false },
  ].map((input) => ({ ...input, options: { ...input.options, ...iosLift, barGap: 5 } }));

  const allCases = [...sweep, ...edgeCases, ...iosEdgeCases];

  it(`agrees within ${TOLERANCE} pt between Swift and Kotlin for all ${allCases.length} matrix cases and exercises all 6 arrangements`, () => {
    const lines = allCases.map(placementLine);
    const { swift, kotlin } = runNativeTwins(lines);
    expect(swift).toHaveLength(allCases.length);
    expect(kotlin).toHaveLength(allCases.length);

    const seen = new Set<HoldMenuArrangement>();
    const mismatches: string[] = [];
    const invariantErrors: string[] = [];

    for (let i = 0; i < allCases.length; i++) {
      const input = allCases[i]!;
      const swP = parsePlacement(swift[i]!);
      const ktP = parsePlacement(kotlin[i]!);
      seen.add(swP.arrangement);

      const diff = placementsMatch(swP, ktP);
      if (diff.length > 0) mismatches.push(`case ${i}: ${diff.join(", ")}`);

      const inv = checkInvariants(input, swP);
      if (inv.length > 0) invariantErrors.push(`case ${i}: ${inv.join(", ")}`);
    }

    expect(mismatches.slice(0, 10)).toStrictEqual([]);
    expect(invariantErrors.slice(0, 10)).toStrictEqual([]);
    expect([...seen].sort()).toStrictEqual(["beside", "cut", "keep", "overlap", "shift", "shrink"]);
  });

  it("matches between Swift and Kotlin on 400 fast-check fuzzed layouts", () => {
    const samples = fc.sample(
      anyLayout,
      400,
    );

    const inputs = samples.map(layoutInput);

    const { swift, kotlin } = runNativeTwins(inputs.map(placementLine));
    const diffs: string[] = [];
    for (let i = 0; i < inputs.length; i++) {
      const swP = parsePlacement(swift[i]!);
      const ktP = parsePlacement(kotlin[i]!);
      const diff = placementsMatch(swP, ktP);
      if (diff.length > 0) diffs.push(`fuzz #${i}: ${diff.join(",")}`);
      const inv = checkInvariants(inputs[i]!, swP);
      if (inv.length > 0) diffs.push(`fuzz #${i} inv: ${inv.join(",")}`);
    }
    expect(diffs.slice(0, 10)).toStrictEqual([]);
  });

  // What lets the menu follow a row the keyboard's leaving moves as one piece: the menu it opens with is the menu it
  // lands with, somewhere else on the screen.
  it("a row moved up or down moves its whole menu by one distance, and changes nothing else", () => {
    const moved = fc.sample(fc.tuple(anyLayout, fc.integer({ min: -400, max: 1400 })), 5000);
    const inputs = moved.flatMap(([layout, y]) => {
      const input = layoutInput(layout);
      return [input, { ...input, copy: { ...input.copy, y } }];
    });
    const { swift, kotlin } = runNativeTwins(inputs.map(placementLine));
    const wrong: string[] = [];
    let travelled = 0;
    for (const answers of [swift, kotlin]) for (let i = 0; i < inputs.length; i += 2) {
      const [a, b] = [parsePlacement(answers[i]!), parsePlacement(answers[i + 1]!)];
      const by = b.copy.y - a.copy.y;
      if (Math.abs(by) > 1) travelled += 1;
      const along = (r: HoldMenuRect | null) => r && { ...r, y: r.y + by };
      // Each edge is snapped to a pixel on its own.
      const pixel = 1 / (inputs[i]!.options?.pixelScale || 1) + TOLERANCE;
      const same =
        Math.abs(a.scale - b.scale) < 0.001 &&
        rectClose(along(a.copy), b.copy, pixel) &&
        rectClose(along(a.bar), b.bar, 2 * pixel) &&
        rectClose(along(a.actions), b.actions, 2 * pixel) &&
        rectClose(a.viewport, b.viewport);
      if (!same) wrong.push(`${JSON.stringify(inputs[i])} to y ${inputs[i + 1]!.copy.y}: ${answers[i]} -> ${answers[i + 1]}`);
    }
    expect(wrong.slice(0, 3)).toStrictEqual([]);
    expect(travelled).toBeGreaterThan(800);
  });
});

describe("slide scrubber state machine (Swift vs Kotlin)", () => {
  const boxSpec = "emoji:👍=20,100,48,48;action:reply=20,260,250,44;action:copy=20,304,250,44";

  const cases = [
    { name: "still finger stays open", start: [40, 200], steps: ["M:44,203", "E:44,203"], out: "0:none stayOpen" },
    {
      name: "slide onto emoji and release picks emoji",
      start: [40, 200],
      steps: ["M:40,120", "E:40,120"],
      out: "1:emoji:👍 pick:emoji:👍",
    },
    {
      name: "slide across actions then off stays open",
      start: [40, 200],
      steps: ["M:80,280", "M:80,320", "M:350,320", "E:350,320"],
      out: "1:action:reply 1:action:copy 1:none stayOpen",
    },
    { name: "cancel over action stays open", start: [40, 200], steps: ["M:80,280", "C"], out: "1:action:reply stayOpen" },
    // An item the menu brought in under a resting finger, measured against UIKit's own context menu (iOS 27.2):
    // lifting there picks nothing, a tremor under the start distance picks nothing, and a deliberate move picks it.
    { name: "lifting on an item that arrived under the finger stays open", start: [40, 120], steps: ["E:40,120"], out: "stayOpen" },
    {
      name: "a tremor over an item that arrived under the finger stays open",
      start: [40, 120],
      steps: ["M:47,120", "M:40,120", "E:40,120"],
      out: "0:none 0:none stayOpen",
    },
    {
      name: "moving 12 pt and back over an item that arrived under the finger picks it",
      start: [40, 120],
      steps: ["M:52,120", "M:40,120", "E:40,120"],
      out: "1:emoji:👍 0:emoji:👍 pick:emoji:👍",
    },
  ];

  it("produces the same transitions in Swift and Kotlin", () => {
    const lines = cases.map((c) => `S ${c.start[0]} ${c.start[1]} | ${boxSpec} | ${c.steps.join(" ")}`);
    const { swift, kotlin } = runNativeTwins(lines);
    cases.forEach((c, i) => {
      expect(swift[i], c.name).toBe(c.out);
      expect(kotlin[i], c.name).toBe(c.out);
    });
  });
});

describe("iOS HoldMenuStretch & HoldMenuSpring", () => {
  it("computes rubber-band pull, suppresses pull toward the actions on the side placement put them, clamps clipTop, and converges spring", () => {
    const base = "57 215 20 169 106 72.5 20 261.5 250 220 20 94 344 67";
    const overlapping = "57 400 20 100 300 600 20 560 250 220 20 22 344 67";
    const besideLeft = "500 200 450 66 200 300 192 66 250 200 450 8 300 50";
    const queries = [
      "T band 50 0",
      "T band 150 0",
      "T band 300 0",
      `T pull shift 0 ${base} 0 -150`, // away from actions -> pulled up
      `T pull shift 0 ${base} 0 150`, // toward actions -> suppressed to 0
      `T scale shift 0 ${base} 300 120 0`, // over reaction bar -> stays 1.0
      `T scale shift 0 ${base} 73 180 1`, // crossing upper half of copy between bar and actions -> stays 1.0
      `T scale shift 0 ${base} 330 400 1`, // 60pt outside actions -> 0.8
      `T kept shift 0 ${base} 3 -12 90`, // bar top 94, clipTop 90 -> clamped to -4
      "T spring 12 0 0.016667 45", // 0.75s at 60Hz -> settled at 0 (iOS 18)
      "T spring 12 0 0.016667 45 1", // same on iOS 26+'s spring
      "T spring 12 0 0.016667 6 1", // 0.1s in: still on its way, not past rest
      // A tall copy with the actions over its end (overlap) is still a menu below: no pull down toward them.
      `T pull overlap 0 ${overlapping} 0 150`,
      `T pull overlap 0 ${overlapping} 0 -150`,
      // Beside, on the trigger's own side: my message's actions are to its left, so no pull leftward.
      `T pull beside 1 ${besideLeft} -150 0`,
      `T pull beside 1 ${besideLeft} 150 0`,
    ];
    const out = runBatch(queries, swiftBin());

    expect(out[0]).toBe("6.0000 0.0000");
    expect(out[1]).toBe("10.0000 0.0000");
    expect(out[2]).toBe("12.0000 0.0000");
    expect(out[3]).toBe("0.0000 -10.0000");
    expect(out[4]).toBe("0.0000 0.0000");
    expect(out[5]).toBe("1.0000");
    expect(out[6]).toBe("1.0000");
    expect(out[7]).toBe("0.8000");
    expect(out[8]).toBe("3.0000 -4.0000");
    expect(out[9]?.endsWith(" 1")).toBe(true);
    expect(out[10]?.endsWith(" 1")).toBe(true);
    const early = Number(out[11]?.split(" ")[0]);
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(12);
    expect(out.slice(12)).toStrictEqual(["0.0000 0.0000", "0.0000 -10.0000", "0.0000 0.0000", "10.0000 0.0000"]);
  });
});

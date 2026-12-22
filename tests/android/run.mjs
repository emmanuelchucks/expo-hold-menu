#!/usr/bin/env node
// run.mjs <adb serial> [out dir]: drives the example app's release build on an emulator or phone and checks what its
// Lab reports and what's drawn. A finger holds a control inside a bubble (pressed and red until the hold takes the
// touch), the menu opens with that control pictured at rest, and the control never fires; then the menu ends by a
// slide onto its item, a tap on it, a tap outside and Back, each reported once and in order. Then, in light and dark, a
// menu and its emoji sheet drawn in the app's own Material colours. Last, holds made while typing, on a list that rides
// the keyboard and one that jumps with it: the menu comes to rest where one opened on that message with no keyboard
// does, the keyboard is gone, and however early it ends nothing is left open and a pick lands. The app must be installed.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const PKG = "com.emmanuelchucks.holdmenuexample";
// Long enough to picture the press before the hold fires, however slow the machine.
const HOLD_MS = 1500;
const [serial, out] = process.argv.slice(2);
if (serial === undefined) throw new Error("usage: run.mjs <adb serial> [out dir]");
if (out !== undefined) mkdirSync(out, { recursive: true });

const adb = (...args) => execFileSync("adb", ["-s", serial, ...args], { maxBuffer: 1 << 28 });
const shell = (command) => adb("shell", command).toString().trim();
const touch = (kind, [x, y]) => shell(`input motionevent ${kind} ${x} ${y}`);
const tap = ([x, y]) => shell(`input tap ${x} ${y}`);

function nodes() {
  // A dump that fails (the screen never went idle) leaves no file, so nothing is read from the one before.
  const xml = shell("rm -f /sdcard/hold-menu-ui.xml; uiautomator dump /sdcard/hold-menu-ui.xml >/dev/null 2>&1; cat /sdcard/hold-menu-ui.xml 2>/dev/null; true");
  return [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => {
    const of = (key) => node.match(new RegExp(` ${key}="([^"]*)"`))?.[1] ?? "";
    const [x1, y1, x2, y2] = (of("bounds").match(/-?\d+/g) ?? []).map(Number);
    return { id: of("resource-id"), text: of("text"), box: [x1, y1, x2, y2], at: [(x1 + x2) >> 1, (y1 + y2) >> 1] };
  });
}

async function until(what, find, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const found = find();
    if (found) return found;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(250);
  }
}

const byId = (id) => nodes().find((node) => node.id === id);

/**
 * The screen's pixels, uncompressed: how many are `color` (within 12 a channel) inside `box`, or anywhere. Kept as a
 * picture under `name`, which takes a second capture, so not while a hold is being timed.
 */
function screen(name) {
  const raw = adb("exec-out", "screencap");
  const [width, height] = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
  const start = raw.length - width * height * 4;
  if (out !== undefined && name !== undefined) writeFileSync(`${out}/${name}.png`, adb("exec-out", "screencap", "-p"));
  return (color, [x1, y1, x2, y2] = [0, 0, width, height]) => {
    let count = 0;
    for (let y = Math.max(0, y1); y < Math.min(height, y2); y += 1) {
      for (let x = Math.max(0, x1); x < Math.min(width, x2); x += 1) {
        const at = start + (y * width + x) * 4;
        if (color.every((channel, i) => Math.abs(raw[at + i] - channel) <= 12)) count += 1;
      }
    }
    return count;
  };
}

const RED = [255, 0, 0];
const BLUE = [0, 122, 255];
let failed = false;
function check(name, ok, detail = "") {
  if (!ok) failed = true;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : ` (${detail})`}`);
}

const nightBefore = shell("cmd uimode night").match(/yes|no|auto/)?.[0] ?? "no";
const holdBefore = shell("settings get secure long_press_timeout");
try {
  shell(`settings put secure long_press_timeout ${HOLD_MS}`);
  shell(`am force-stop ${PKG}`);
  shell(`am start -W -n ${PKG}/.MainActivity`);
  tap((await until("the Lab tab", () => byId("tab-lab"), 60_000)).at);
  await until("the Lab", () => byId("lab-log"));
  const [width, height] = shell("wm size").match(/\d+/g).slice(-2).map(Number);
  // Pixels in a square dp, so a count means the same on any screen.
  const dp2 = (Number(shell("wm density").match(/\d+/g).at(-1)) / 160) ** 2;
  // The Lab's last card, whole on the screen once two looks a swipe apart find it in the same place.
  let place = "";
  await until("the pressed-inside card", () => {
    const card = byId("pressed-trigger");
    if (card !== undefined && card.box.join() === place) return card;
    place = card?.box.join() ?? "";
    shell(`input swipe ${width >> 1} ${height >> 1} ${width >> 1} ${height >> 2} 200`);
    return undefined;
  }, 60_000);

  // The Lab's log keeps its last 12 entries, each with its time, so what's new is what follows the last one seen.
  const trail = () => (byId("lab-trail")?.text ?? "").split(" › ").filter((entry) => entry !== "");
  let last = trail().at(-1);
  const told = async (what, expected) => {
    const news = () => {
      const entries = trail();
      return entries.slice(last === undefined ? 0 : entries.lastIndexOf(last) + 1);
    };
    await until(what, () => news().length >= expected.length, 5000).catch(() => {});
    await sleep(300);
    const entries = news();
    last = entries.at(-1) ?? last;
    const said = entries.map((entry) => entry.replace(/@\d+$/, "")).join(" › ");
    check(what, said === expected.join(" › "), said);
  };
  const reply = () => until("the menu", () => nodes().find((node) => node.text === "Reply"));

  const find = (id) => byId(id) ?? (() => { throw new Error(`no ${id}`); })();
  const card = find("pressed-trigger");
  const blueAtRest = screen("rest")(BLUE, card.box);

  // The link is the start of its line; the Text around it can be wider.
  const text = find("pressed-text");
  const controls = {
    pressable: { at: find("pressed-pressable").at, marked: (count) => count(RED) > 500 },
    link: { at: [text.box[0] + 40, text.at[1]], marked: (count) => count(RED) > 500 },
  };
  for (const [name, { at, marked }] of Object.entries(controls)) {
    touch("DOWN", at);
    await sleep(400);
    check(`${name}: shows its press before the hold fires`, marked(screen()));
    const item = await reply();
    const lifted = screen(`${name}-lifted`);
    // The scrim dims every other blue on the screen, so what's left is the lifted picture's: all of it, as the link is
    // only a few in a hundred of the card's.
    const blue = lifted(BLUE);
    check(`${name}: pictured at rest`, lifted(RED) === 0 && blue > blueAtRest * 0.99, `blue ${blue} of ${blueAtRest}`);
    touch("MOVE", [(at[0] + item.at[0]) >> 1, (at[1] + item.at[1]) >> 1]);
    touch("MOVE", item.at);
    await sleep(200);
    touch("UP", item.at);
    await told(`${name}: slide onto Reply picks it, and the control never fires`, ["pressed open", "pressed picked", "pressed closed"]);
  }

  const endings = {
    "a tap on Reply": { end: (item) => tap(item.at), told: ["pressed open", "pressed picked", "pressed closed"] },
    "a tap outside": { end: () => tap([width - 8, height >> 3]), told: ["pressed open", "pressed closed"] },
    Back: { end: () => shell("input keyevent BACK"), told: ["pressed open", "pressed closed"] },
  };
  for (const [name, ending] of Object.entries(endings)) {
    const { at } = controls.pressable;
    touch("DOWN", at);
    const item = await reply();
    touch("UP", at);
    await sleep(300);
    check(`${name}: the menu stays when the finger lifts in place`, nodes().some((node) => node.text === "Reply"));
    ending.end(item);
    await told(`${name} ends it`, ending.told);
  }

  // The Lab's BRAND_COLORS, by what the menu draws in each.
  const brand = {
    no: { bar: [255, 224, 184], list: [255, 244, 229], ink: [74, 37, 0], quiet: [138, 90, 43], line: [224, 178, 122], error: [208, 0, 0] },
    yes: { bar: [74, 48, 24], list: [58, 36, 16], ink: [255, 232, 204], quiet: [208, 160, 112], line: [107, 74, 40], error: [255, 96, 64] },
  };
  for (const [night, { bar, list, ink, quiet, line, error }] of Object.entries(brand)) {
    const scheme = night === "yes" ? "dark" : "light";
    shell(`cmd uimode night ${night}`);
    await sleep(1500);
    const { at } = await until("the brand card", () => byId("brand-trigger"));
    touch("DOWN", at);
    const remove = await until("the brand menu", () => byId("brand-delete"));
    touch("UP", at);
    await sleep(500);
    const menu = screen(`brand-${scheme}`);
    check(`${scheme}: the bar and the list are the app's colours`, menu(bar) > 3000 * dp2 && menu(list) > 25_000 * dp2, `${Math.round(menu(bar) / dp2)}, ${Math.round(menu(list) / dp2)} dp²`);
    check(`${scheme}: Delete is the app's error colour`, menu(error, remove.box) > 150 * dp2, `${Math.round(menu(error, remove.box) / dp2)} dp²`);
    const more = find("brand-more");
    const drawn = { title: menu(ink, find("brand-reply").box), "emoji button": menu(quiet, more.box), line: menu(line) };
    for (const [part, count] of Object.entries(drawn)) {
      check(`${scheme}: the ${part} is the app's colour`, count > 60 * dp2, `${Math.round(count / dp2)} dp²`);
    }
    const lower = [0, height >> 1, width, height];
    tap(more.at);
    await sleep(2500);
    check(`${scheme}: the emoji sheet is the app's colour`, screen(`brand-${scheme}-sheet`)(list, lower) > width * height * 0.15);
    shell("input keyevent BACK");
    await sleep(1200);
    check(
      `${scheme}: Back leaves the menu open under the sheet`,
      byId("brand-delete") !== undefined && screen()(list, lower) < width * height * 0.15,
    );
    shell("input keyevent BACK");
    await told(`${scheme}: a second Back closes the menu`, ["brand open", "brand closed"]);
  }
  const typing = () => /mInputShown=true/.test(shell("dumpsys input_method | grep mInputShown; true"));
  const menuBox = (all = nodes()) => all.find((node) => node.id === "action-reply")?.box;
  const settled = async (what, read) => {
    let before = "";
    return until(what, () => {
      const now = read();
      const same = now !== undefined && now.join() === before;
      before = now?.join() ?? "";
      return same ? now : undefined;
    });
  };
  for (const [tab, composer] of [["chat", "chat-composer"], ["kav", "kav-composer"]]) {
    tap(find(`tab-${tab}`).at);
    const type = async () => {
      if (typing()) return;
      tap((await until(`${tab}'s composer`, () => byId(composer))).at);
      await until("the keyboard", typing);
      await sleep(700);
    };
    // A message whole on the screen above the composer, clear of it.
    const row = () => {
      const all = nodes();
      const bottom = all.find((node) => node.id === composer).box[1];
      return all.filter(({ id, box: [, y1, , y2] }) => id.startsWith("bubble-") && y1 > height * 0.12 && y2 < bottom - 60).at(-1);
    };
    await type();
    const held = await until("a message to hold", row);
    touch("DOWN", held.at);
    await until("the menu", () => menuBox());
    touch("UP", held.at);
    const opened = await settled("the menu at rest", menuBox);
    screen(`typing-${tab}`);
    check(`${tab}: the keyboard goes down with the menu`, !typing());
    shell("input keyevent BACK");
    await until("the menu to close", () => menuBox() === undefined);
    const home = await settled("the message at rest", () => byId(held.id)?.box);
    const { at } = byId(held.id);
    touch("DOWN", at);
    await until("the menu again", () => menuBox());
    touch("UP", at);
    const plain = await settled("the menu at rest", menuBox);
    const off = Math.max(...opened.map((edge, i) => Math.abs(edge - plain[i])));
    // The chat's list rides the keyboard; without that this would prove nothing.
    if (tab === "chat") check("chat: its message moved with the keyboard", Math.abs(home[1] - held.box[1]) > height * 0.1);
    check(`${tab}: the menu rests where one opened with no keyboard does`, off <= 2, `${off} px off, its message ${home[1] - held.box[1]} px from where it was held`);
    shell("input keyevent BACK");
    await until("the menu to close", () => menuBox() === undefined);

    // Ended while it's still landing: `input` takes tens of ms to start, so the shell sleeps on the phone.
    for (const ms of [0, 120, 300]) {
      await type();
      const { id, at: [x, y] } = await until("a message to hold", row);
      shell(`input motionevent DOWN ${x} ${y}; sleep ${((HOLD_MS + 150 + ms) / 1000).toFixed(3)}; input motionevent UP ${x} ${y}; input tap ${width - 8} ${height >> 3}`);
      await sleep(1200);
      const after = nodes();
      // The keyboard goes only as a menu shows, so this one did.
      check(`${tab}: a menu had opened ${ms} ms in`, !typing());
      check(`${tab}: a tap outside ${ms} ms in ends it, its message back in the list`, menuBox(after) === undefined && after.some((node) => node.id === id));
    }
    if (tab !== "chat") continue;
    // Reply, picked by a slide while the menu is still landing: it runs once the keyboard is down, and brings it back.
    await type();
    const { at: [x, y] } = await until("a message to hold", row);
    const [toX, toY] = [(plain[0] + plain[2]) >> 1, (plain[1] + plain[3]) >> 1];
    shell(`input motionevent DOWN ${x} ${y}; sleep ${((HOLD_MS + 250) / 1000).toFixed(3)}; input motionevent MOVE ${(x + toX) >> 1} ${(y + toY) >> 1}; input motionevent MOVE ${toX} ${toY}; input motionevent UP ${toX} ${toY}`);
    await sleep(2000);
    const status = nodes().find((node) => node.id === "status-banner")?.text ?? "";
    check("chat: Reply picked mid-landing runs and brings the keyboard back", status.startsWith("Replying to") && typing(), status);
  }
} finally {
  shell(`cmd uimode night ${nightBefore}`);
  if (holdBefore === "null") shell("settings delete secure long_press_timeout");
  else shell(`settings put secure long_press_timeout ${holdBefore}`);
}
console.log(failed ? "FAIL" : "PASS");
process.exit(failed ? 1 : 0);

import type { CDPSession, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const BASE_URL = process.env.HOLD_MENU_WEB_URL ?? "http://127.0.0.1:4173";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36";
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

// Chromium plays Android Chrome, which fires its own `contextmenu` ~500 ms into a still touch and cancels the touch.
// WebKit plays iPhone Safari, which fires nothing, so React Aria times the hold itself; it reads
// `navigator.platform` to know it's on iOS, and WebKit on Linux says "Linux".
test.use({
  hasTouch: true,
  userAgent: async ({ browserName }, provide) => provide(browserName === "webkit" ? IPHONE_SAFARI : ANDROID_CHROME),
});

test.beforeEach(async ({ context, browserName }, testInfo) => {
  test.skip(testInfo.project.name === "chromium-desktop", "touch runs on the phone projects");
  if (browserName === "webkit") {
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "platform", { get: () => "iPhone" });
      Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => 5 });
    });
  }
});

async function center(page: Page, testId: string): Promise<{ x: number; y: number }> {
  const box = await page.getByTestId(testId).boundingBox();
  if (box === null) throw new Error(`${testId} isn't on screen`);
  return { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 40) };
}

async function holdToOpen(page: Page, cdp: CDPSession | null, testId: string): Promise<void> {
  const { x, y } = await center(page, testId);
  if (cdp !== null) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    await page.waitForTimeout(520);
    await page.evaluate(
      ({ x, y }) =>
        document
          .elementFromPoint(x, y)!
          .dispatchEvent(new MouseEvent("contextmenu", { clientX: x, clientY: y, bubbles: true, cancelable: true })),
      { x, y },
    );
    await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    return;
  }
  await page.evaluate(
    ({ x, y }) => {
      const target = document.elementFromPoint(x, y)!;
      const init = { pointerType: "touch", isPrimary: true, pointerId: 7, clientX: x, clientY: y, bubbles: true, composed: true };
      target.dispatchEvent(new PointerEvent("pointerdown", { ...init, cancelable: true, buttons: 1 }));
      return new Promise<void>((resolve) =>
        setTimeout(() => {
          target.dispatchEvent(new PointerEvent("pointerup", init));
          resolve();
        }, 600),
      );
    },
    { x, y },
  );
}

async function tap(page: Page, cdp: CDPSession | null, testId: string): Promise<void> {
  const { x, y } = await center(page, testId);
  if (cdp !== null) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.touchscreen.tap(x, y);
  }
}

async function phone(page: Page, browserName: string): Promise<CDPSession | null> {
  const cdp = browserName === "chromium" ? await page.context().newCDPSession(page) : null;
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  return cdp;
}

const activeTestId = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName);

test("reacting with the keyboard up leaves it down: focus goes to the message, not back to the composer", async ({
  page,
  browserName,
}) => {
  const cdp = await phone(page, browserName);
  await tap(page, cdp, "chat-composer");
  await expect(page.getByTestId("chat-composer")).toBeFocused();

  await holdToOpen(page, cdp, "bubble-msg-2");
  await expect(page.getByTestId("menu-msg-2")).toBeVisible();
  // The hold takes focus out of the composer, as native puts the keyboard down before the lift.
  expect(await activeTestId(page)).not.toBe("chat-composer");
  // A touch open isn't a keyboard open: nothing in the menu takes keyboard focus (an iPhone's long press once
  // read as a keyboard open and focused Reply).
  await expect(page.locator('[data-testid="action-reply"][data-focused]')).toHaveCount(0);
  await page.waitForTimeout(300);
  await tap(page, cdp, "reaction-🙏");
  await expect(page.getByTestId("menu-msg-2")).toBeHidden();
  await expect(page.getByTestId("status-banner")).toContainText("Reacted 🙏");
  await expect(page.getByTestId("bubble-msg-2")).toBeFocused();
});

test("the menu pops in once it's drawn, not while React Aria still holds it hidden", async ({ page, browserName }) => {
  const cdp = await phone(page, browserName);
  // When React Aria reveals the popover (it removes the inline `opacity: 0` it hid it with), the pop has to be
  // at its start, so the whole of it is seen.
  await page.evaluate(() => {
    const seen: { hiddenMs: number; popAtReveal: number | null }[] = [];
    (window as unknown as { __reveals: typeof seen }).__reveals = seen;
    let mountedAt = 0;
    new MutationObserver((records) => {
      for (const record of records) {
        const el = record.target as HTMLElement;
        if (record.type === "childList") {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement && node.querySelector("[data-hold-menu-content]")) mountedAt = performance.now();
          }
        } else if (el.matches("[data-hold-menu-content]") && el.style.opacity !== "0" && seen.length === 0 && mountedAt > 0) {
          const pop = el.getAnimations().find((a) => (a as CSSAnimation).animationName === "expoHoldMenuPop");
          seen.push({
            hiddenMs: performance.now() - mountedAt,
            popAtReveal: pop && pop.playState !== "finished" ? Number(pop.currentTime ?? 0) : null,
          });
        }
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
  });
  await holdToOpen(page, cdp, "bubble-msg-2");
  await expect(page.getByTestId("menu-msg-2")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __reveals: unknown[] }).__reveals.length))
    .toBe(1);
  const [reveal] = await page.evaluate(
    () => (window as unknown as { __reveals: { hiddenMs: number; popAtReveal: number | null }[] }).__reveals,
  );
  expect(reveal!.popAtReveal, `revealed ${Math.round(reveal!.hiddenMs)} ms after mounting`).not.toBeNull();
  expect(reveal!.popAtReveal!).toBeLessThan(40);
});

test("a tap before the menu is drawn goes nowhere: no pick, nothing behind it, and the menu closes", async ({
  page,
  browserName,
}) => {
  const cdp = await phone(page, browserName);
  await holdToOpen(page, cdp, "bubble-msg-2");
  await page.locator("[data-hold-menu-content]").waitFor({ state: "attached" });
  // Straight away, on the composer behind it: it doesn't take focus (the keyboard would come up) and the
  // menu closes without a pick, as native's shield ends a hold that's still waiting for its menu.
  await tap(page, cdp, "chat-composer");
  await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await activeTestId(page)).not.toBe("chat-composer");
  await expect(page.getByTestId("status-banner")).not.toContainText("Reacted");

  // Once drawn, a tap lands on what's drawn.
  await holdToOpen(page, cdp, "bubble-msg-2");
  await expect(page.getByTestId("menu-msg-2")).toBeVisible();
  await expect
    .poll(() => page.locator("[data-hold-menu-content]").evaluate((el) => (el as HTMLElement).style.opacity))
    .not.toBe("0");
  await tap(page, cdp, "reaction-😮");
  await expect(page.getByTestId("status-banner")).toContainText("Reacted 😮");
});

// The on-screen keyboard shrinks the visual viewport, and only that, as iPhone Safari does; `__keyboard(px)` raises
// or lowers it. React Aria reads `window.visualViewport` once, as it loads, so this replaces it before the app does.
async function fakeKeyboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = window.visualViewport!;
    let keyboard = 0;
    const fake = new EventTarget() as VisualViewport;
    for (const name of ["width", "offsetLeft", "offsetTop", "pageLeft", "pageTop", "scale"] as const) {
      Object.defineProperty(fake, name, { get: () => real[name] });
    }
    Object.defineProperty(fake, "height", { get: () => real.height - keyboard });
    Object.defineProperty(window, "visualViewport", { get: () => fake });
    (window as unknown as { __keyboard: (px: number) => void }).__keyboard = (px) => {
      keyboard = px;
      fake.dispatchEvent(new Event("resize"));
    };
  });
}

const raiseKeyboard = (page: Page, px: number) =>
  page.evaluate((px) => (window as unknown as { __keyboard: (px: number) => void }).__keyboard(px), px);

async function boxes(page: Page, testId: string) {
  return page.evaluate((testId) => {
    const bubble = document.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect();
    const menu = document.querySelector("[data-hold-menu-content]")!.getBoundingClientRect();
    return { bubble: bubble.toJSON() as DOMRect, menu: menu.toJSON() as DOMRect };
  }, testId);
}

test("a hold with the keyboard up anchors to the message, and the menu moves off it once the keyboard is down", async ({
  page,
  browserName,
}) => {
  await fakeKeyboard(page);
  const cdp = await phone(page, browserName);
  await tap(page, cdp, "chat-composer");
  await raiseKeyboard(page, 336);
  // 508 px left: a message 200 px down has less than 240 px above it and below it, so the menu covers it,
  // its first 44 px still showing.
  const bubble = page.getByTestId("bubble-msg-2");
  await bubble.evaluate((el) => {
    let list = el.parentElement;
    while (list !== null && !/(auto|scroll)/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
    list!.scrollTop += el.getBoundingClientRect().top - 200;
  });
  await holdToOpen(page, cdp, "bubble-msg-2");
  await expect(page.locator("[data-hold-menu-content][data-placement]")).toHaveCount(1);
  const up = await boxes(page, "bubble-msg-2");
  expect(up.bubble.bottom).toBeGreaterThan(508 - 240);
  expect(up.menu.top).toBeGreaterThanOrEqual(up.bubble.top + 44);
  expect(up.menu.top).toBeLessThan(up.bubble.bottom);

  // The hold took focus from the composer, so the keyboard goes down; with the whole screen back there's room
  // below the message, and the menu goes there, still beside the message rather than where it was.
  await raiseKeyboard(page, 0);
  await expect
    .poll(async () => {
      const down = await boxes(page, "bubble-msg-2");
      return down.menu.top >= down.bubble.bottom || down.menu.bottom <= down.bubble.top;
    })
    .toBe(true);
  const down = await boxes(page, "bubble-msg-2");
  expect(Math.min(Math.abs(down.menu.top - down.bubble.bottom), Math.abs(down.bubble.top - down.menu.bottom))).toBeLessThan(
    20,
  );
});

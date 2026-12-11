import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const BASE_URL = process.env.HOLD_MENU_WEB_URL ?? "http://127.0.0.1:4173";
const CONTAINER_PADDING = 12;
const LEAST_TARGET = 24;

// Opens a message's menu the way a keyboard or screen reader user does; it anchors to the message as a hold does.
async function openFromKeyboard(page: Page, id: string): Promise<void> {
  const bubble = page.getByTestId(`bubble-${id}`);
  await bubble.scrollIntoViewIfNeeded();
  await bubble.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByTestId(`menu-${id}`)).toBeVisible();
  // React Aria places the popover after it mounts.
  await page.waitForTimeout(250);
}

async function closeMenu(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
}

interface Geometry {
  viewport: { width: number; height: number };
  bar: { left: number; right: number };
  popover: { left: number; right: number; top: number; bottom: number };
  actions: { height: number; scrolls: boolean };
  cells: { label: string; left: number; width: number }[];
}

async function geometry(page: Page): Promise<Geometry> {
  return page.evaluate(() => {
    const pop = document.querySelector("[data-hold-menu-content]")!;
    const rect = (el: Element) => el.getBoundingClientRect();
    const bar = rect(pop.querySelector("[data-hold-menu-reactions]")!);
    const actions = pop.querySelector<HTMLElement>("[data-hold-menu-actions]")!;
    const p = rect(pop);
    return {
      viewport: { width: document.documentElement.clientWidth, height: window.innerHeight },
      bar: { left: bar.left, right: bar.right },
      popover: { left: p.left, right: p.right, top: p.top, bottom: p.bottom },
      actions: { height: rect(actions).height, scrolls: actions.scrollHeight > actions.clientHeight },
      cells: [...pop.querySelectorAll<HTMLElement>("[data-hold-menu-reaction], [data-hold-menu-more]")]
        .filter((el) => el.offsetParent !== null)
        .map((el) => ({ label: el.dataset.holdMenuReaction ?? "+", left: rect(el).left, width: rect(el).width })),
    };
  });
}

test.describe("narrow screens and 200% zoom", () => {
  test("at 320 px the whole bar fits, its cells narrowed", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await openFromKeyboard(page, "msg-2");
    const g = await geometry(page);
    expect(g.cells.map((c) => c.label)).toEqual(["👍", "❤️", "😂", "😮", "😢", "🙏", "+"]);
    expect(g.bar.left).toBeGreaterThanOrEqual(CONTAINER_PADDING - 0.5);
    expect(g.bar.right).toBeLessThanOrEqual(g.viewport.width - CONTAINER_PADDING + 0.5);
    for (const cell of g.cells) expect(cell.width).toBeGreaterThanOrEqual(LEAST_TARGET);
  });

  test("at 200% zoom on a phone trailing unselected emoji drop, selected ones and the emoji button stay", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    // msg-2 has ❤️; add 🙏, the last emoji, so the drop has to pass over a selected one.
    await openFromKeyboard(page, "msg-2");
    await page.getByTestId("reaction-🙏").click();
    await expect(page.getByTestId("status-banner")).toContainText("Reacted 🙏");

    // 200% page zoom, as a browser does it: the same screen in half the CSS px.
    await page.setViewportSize({ width: 195, height: 422 });
    await openFromKeyboard(page, "msg-2");
    const g = await geometry(page);
    expect(g.cells.map((c) => c.label)).toEqual(["👍", "❤️", "😂", "🙏", "+"]);
    expect(g.bar.left).toBeGreaterThanOrEqual(CONTAINER_PADDING - 0.5);
    expect(g.bar.right).toBeLessThanOrEqual(g.viewport.width - CONTAINER_PADDING + 0.5);
    for (const cell of g.cells) expect(cell.width).toBeGreaterThanOrEqual(LEAST_TARGET);
    expect(g.popover.left).toBeGreaterThanOrEqual(CONTAINER_PADDING - 0.5);
    expect(g.popover.right).toBeLessThanOrEqual(g.viewport.width - CONTAINER_PADDING + 0.5);
  });

  test("a message with no room above or below keeps its start in view and the actions a usable, scrolling list", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 195, height: 332 });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    for (const id of ["msg-1", "msg-2"]) {
      await openFromKeyboard(page, id);
      const bubbleTop = await page.getByTestId(`bubble-${id}`).evaluate((el) => el.getBoundingClientRect().top);
      const g = await geometry(page);
      // About three rows or more, scrolling for the rest.
      expect(g.actions.height).toBeGreaterThanOrEqual(120);
      expect(g.actions.scrolls).toBe(true);
      expect(g.popover.top).toBeGreaterThanOrEqual(Math.max(bubbleTop, 0) + 40);
      expect(g.popover.bottom).toBeLessThanOrEqual(g.viewport.height - CONTAINER_PADDING + 0.5);
      await closeMenu(page);
    }
  });
});

async function readMenuDirection(page: Page) {
  return page.evaluate(() => {
    const pop = document.querySelector("[data-hold-menu-content]")!;
    const item = pop.querySelector('[data-testid="action-reply"]')!;
    const title = item.querySelector("[data-hold-menu-item-title]")!.getBoundingClientRect();
    const icon = item.querySelector("[data-hold-menu-item-icon]")!.getBoundingClientRect();
    const emoji = [...pop.querySelectorAll("[data-hold-menu-reaction]")].map((el) => el.getBoundingClientRect().left);
    return {
      dir: pop.getAttribute("dir"),
      titleBeforeIcon: title.left < icon.left,
      firstEmojiLeftmost: emoji[0] === Math.min(...emoji),
    };
  });
}

test.describe("the menu reads the way the app renders, not the browser's language", () => {
  test("an Arabic page in an English browser gets a right-to-left menu", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    expect(await page.evaluate(() => navigator.language)).toMatch(/^en/);
    await page.evaluate(() => {
      document.documentElement.lang = "ar";
      document.documentElement.dir = "rtl";
    });
    await openFromKeyboard(page, "msg-1");
    expect(await readMenuDirection(page)).toEqual({ dir: "rtl", titleBeforeIcon: false, firstEmojiLeftmost: false });

    // The reaction row's arrow keys follow it: the next emoji is to the left.
    await page.getByTestId("reaction-👍").focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("reaction-❤️")).toBeFocused();
  });

  test("a right-to-left page that declares an English lang still gets a right-to-left menu", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });
    await openFromKeyboard(page, "msg-1");
    expect((await readMenuDirection(page)).dir).toBe("rtl");
  });

  test.describe("in an Arabic browser", () => {
    test.use({ locale: "ar-EG" });

    test("a left-to-right page gets a left-to-right menu", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      expect(await page.evaluate(() => navigator.language)).toMatch(/^ar/);
      await openFromKeyboard(page, "msg-1");
      expect(await readMenuDirection(page)).toEqual({ dir: "ltr", titleBeforeIcon: true, firstEmojiLeftmost: true });
    });
  });
});

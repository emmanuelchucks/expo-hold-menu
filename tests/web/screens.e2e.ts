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
  await placed(page);
}

// React Aria marks the popover with its placement once it has placed it, and with `data-entering` while it pops in
// (scaled, so its parts measure smaller until it ends).
async function placed(page: Page): Promise<void> {
  await expect(page.locator("[data-hold-menu-content][data-placement]:not([data-entering])")).toHaveCount(1);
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
  cells: { label: string; left: number; width: number; height: number }[];
  // Inline styles on the library's parts (the popover's own position, from React Aria, aside).
  inline: string[];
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
        .map((el) => ({
          label: el.dataset.holdMenuReaction ?? "+",
          left: rect(el).left,
          width: rect(el).width,
          height: rect(el).height,
        })),
      inline: [...pop.querySelectorAll<HTMLElement>("[data-hold-menu-reactions], [data-hold-menu-reactions] > *")]
        .flatMap((el) => [...el.style].filter((name) => !name.startsWith("--_hold-menu-")))
        .filter((name, i, all) => all.indexOf(name) === i),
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
    for (const cell of g.cells) {
      expect(cell.width).toBeGreaterThanOrEqual(LEAST_TARGET);
      // Narrowed cells stay circles, as native draws them.
      expect(Math.abs(cell.height - cell.width)).toBeLessThan(0.5);
    }
    expect(g.popover.left).toBeGreaterThanOrEqual(CONTAINER_PADDING - 0.5);
    expect(g.popover.right).toBeLessThanOrEqual(g.viewport.width - CONTAINER_PADDING + 0.5);
    expect(g.inline).toEqual([]);

    // Back to the phone's full width with the menu still open: every emoji and its full size come back.
    await page.setViewportSize({ width: 390, height: 844 });
    // WebKit can report the new width only on a later resize event, so this waits for the last one.
    await expect
      .poll(async () => (await geometry(page)).cells.map((c) => `${c.label} ${Math.round(c.width)}`))
      .toEqual(["👍 38", "❤️ 38", "😂 38", "😮 38", "😢 38", "🙏 38", "+ 38"]);
    expect((await geometry(page)).inline).toEqual([]);
  });

  test("a reaction that turns on while the menu is open is shown, and the next unselected one makes room", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 195, height: 422 });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    const trigger = page.getByTestId("live-trigger");
    await trigger.scrollIntoViewIfNeeded();
    await trigger.focus();
    await page.keyboard.press("Shift+F10");
    await placed(page);
    const before = await geometry(page);
    expect(before.cells.map((c) => c.label)).toEqual(["👍", "❤️", "😂", "😮", "+"]);

    // The Lab card selects 🙏 1 s after the menu opens, as a friend's reaction arriving would.
    await expect(page.getByTestId("live-🙏")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("live-🙏")).toBeVisible();
    const after = await geometry(page);
    expect(after.cells.map((c) => c.label)).toEqual(["👍", "❤️", "😂", "🙏", "+"]);
    expect(after.bar.right).toBeLessThanOrEqual(after.viewport.width - CONTAINER_PADDING + 0.5);
  });

  test("the open message's ring is the app's to change with the README's one rule", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await openFromKeyboard(page, "msg-2");
    const ring = () =>
      page.locator("[data-hold-menu-open]").evaluate((el) => getComputedStyle(el, "::after").boxShadow);
    expect(await ring()).toContain("2px inset");
    await page.addStyleTag({ content: "[data-hold-menu-open]::after { box-shadow: none; }" });
    expect(await ring()).toBe("none");
    await closeMenu(page);
    await expect(page.locator("[data-hold-menu-open]")).toHaveCount(0);
  });

  test("the app's class names style the bar's parts, and fitting the row never overrides them", async ({ page }) => {
    await page.setViewportSize({ width: 200, height: 640 });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    // A compact bar, as an app's stylesheet or Tailwind would give it: 20 px cells (under WCAG's 24 px, the
    // app's call), 2 px apart, 4 px in from the ends.
    await page.addStyleTag({
      content: ".lab-bar { gap: 2px; padding: 4px; } .lab-cell { width: 20px; height: 20px; font-size: 14px; }",
    });
    await page.getByTestId("tab-lab").click();
    const trigger = page.getByTestId("live-trigger");
    await trigger.scrollIntoViewIfNeeded();
    await trigger.focus();
    await page.keyboard.press("Shift+F10");
    await placed(page);
    // 7 × 22 px fits the 174 px the bar has here, so nothing narrows or drops, though 7 × 26 px wouldn't.
    const g = await geometry(page);
    expect(g.cells.map((c) => c.label)).toEqual(["👍", "❤️", "😂", "😮", "😢", "🙏", "+"]);
    for (const cell of g.cells) expect([cell.width, cell.height]).toEqual([20, 20]);
    expect(g.inline).toEqual([]);
    const padding = await page
      .locator("[data-hold-menu-reactions]")
      .evaluate((el) => getComputedStyle(el).paddingInlineStart);
    expect(padding).toBe("4px");
    // Narrower still, the row fits as it would by default: cells narrow to their least, then emoji drop.
    await page.setViewportSize({ width: 150, height: 640 });
    await expect(page.locator("[data-hold-menu-content] [data-hold-menu-reaction]:visible")).not.toHaveCount(6);
    const narrow = await geometry(page);
    expect(narrow.bar.right).toBeLessThanOrEqual(narrow.viewport.width - CONTAINER_PADDING + 0.5);
    expect(narrow.cells.at(-1)?.label).toBe("+");
    expect(narrow.inline).toEqual([]);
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

  test("a tall message scrolled under the top of its list keeps 44 px showing below the list's edge", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const bubble = page.getByTestId("bubble-msg-8");
    // The list renders rows as they scroll into view, from the end.
    await expect
      .poll(async () => {
        await page.evaluate(() => {
          let list = document.querySelector('[data-testid^="bubble-"]')!.parentElement;
          while (list !== null && !/(auto|scroll)/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
          list!.scrollTop = list!.scrollHeight;
        });
        return bubble.count();
      })
      .toBe(1);
    await bubble.getByText("Read more").click();
    await expect(bubble.getByText("Show less")).toBeVisible();
    // Scroll the list so the message starts 120 px above the list's top edge, under the app's header.
    const listTop = await bubble.evaluate((el) => {
      let list = el.parentElement;
      while (list !== null && !/(auto|scroll)/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
      if (list === null) throw new Error("no scrolling list");
      const top = list.getBoundingClientRect().top;
      list.scrollTop += el.getBoundingClientRect().top - top + 120;
      el.focus({ preventScroll: true });
      return top;
    });
    const bubbleBox = await bubble.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    expect(bubbleBox.top).toBeLessThan(listTop - 100);
    expect(bubbleBox.bottom).toBeGreaterThan(640);
    await page.keyboard.press("Shift+F10");
    await placed(page);
    const g = await geometry(page);
    expect(g.popover.top).toBeGreaterThanOrEqual(listTop + 44);
    expect(g.popover.top).toBeLessThan(listTop + 44 + 20);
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

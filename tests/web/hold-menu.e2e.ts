import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const BASE_URL = process.env.HOLD_MENU_WEB_URL ?? "http://127.0.0.1:4173";

test.describe("expo-hold-menu Web", () => {
  test("right-click opens at pointer, passes axe (trigger + menu), switches i18n via wrapped component, and picks reaction", async ({
    page,
  }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const bubble = page.getByTestId("bubble-msg-2");
    await expect(bubble).toBeVisible();

    await bubble.click({ button: "right" });
    const menu = page.getByTestId("menu-msg-2");
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("action-reply")).toContainText("Reply");

    const axe = await new AxeBuilder({ page })
      .include("[data-hold-menu-trigger]")
      .include("[data-hold-menu-content]")
      .analyze();
    expect(axe.violations).toEqual([]);

    // Pick a reaction and verify menu closes and status updates.
    await page.getByTestId("reaction-😂").click();
    await expect(menu).toBeHidden();
    await expect(page.getByTestId("status-banner")).toContainText("Reacted 😂");

    // Toggle locale to FR — wrapped <MessageMenu> calls useCopy() fresh on next open.
    await page.getByTestId("toggle-locale").click();
    await bubble.click({ button: "right" });
    await expect(page.getByTestId("action-reply")).toContainText("Répondre");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  });

  test("desktop slow mouse click (>450ms) on inner Link still fires and never hijacks mouse", async ({
    page,
  }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const link = page.getByTestId("inner-pressable");
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down({ button: "left" });
    await page.waitForTimeout(480);
    await page.mouse.up({ button: "left" });

    await expect(page.getByTestId("status-banner")).toContainText("Opened link");
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
  });

  test("keyboard Shift+F10 focuses the first action item and restores focus on Escape", async ({
    page,
  }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const trigger = page.locator("[data-hold-menu-trigger]").first();
    await trigger.focus();
    await page.keyboard.press("Shift+F10");

    const firstAction = page.getByTestId("action-reply");
    await expect(firstAction).toBeVisible();
    await expect(firstAction).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(firstAction).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("a menu a screen reader or key opens focuses its first item, even after a mouse click on the message", async ({
    page,
  }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const bubble = page.getByTestId("bubble-msg-2");
    // A plain click first, so a pointer was the last thing to touch the message.
    await bubble.click();
    // VoiceOver's Control-Option-Shift-M and a keyboard's menu key fire `contextmenu` with no pointer pressed,
    // at the element's centre: a MouseEvent in some engines, a PointerEvent with no pointer type in others.
    for (const init of [
      { kind: "MouseEvent" },
      { kind: "PointerEvent", pointerType: "" },
    ] as const) {
      await bubble.evaluate((el, init) => {
        const r = el.getBoundingClientRect();
        const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true };
        el.dispatchEvent(
          init.kind === "MouseEvent"
            ? new MouseEvent("contextmenu", at)
            : new PointerEvent("contextmenu", { ...at, pointerType: init.pointerType }),
        );
      }, init);
      await expect(page.getByTestId("action-reply"), init.kind).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("menu-msg-2")).toBeHidden();
    }

    // A right-click still opens at the pointer, with nothing focused in the list.
    await bubble.click({ button: "right" });
    await expect(page.getByTestId("menu-msg-2")).toBeVisible();
    await expect(page.getByTestId("action-reply")).not.toBeFocused();
  });

  test.describe("on a Mac", () => {
    test.beforeEach(async ({ context }) => {
      // React Aria reads the platform from `userAgentData` where the browser has it (Chromium), else `platform`.
      await context.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" });
        Object.defineProperty(Navigator.prototype, "userAgentData", { get: () => undefined });
      });
    });

    test("Control-Enter opens the menu with its first item focused", async ({ page }) => {
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      // Reached with Tab, as a keyboard user does: React Aria moves focus into the menu at once only once it has
      // seen the keyboard in use (Control-Enter itself doesn't count), and after any animation for a screen reader.
      const bubble = page.getByTestId("bubble-msg-2");
      await bubble.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(bubble).toBeFocused();
      await page.keyboard.press("Control+Enter");
      await expect(page.getByTestId("action-reply")).toBeFocused();
    });
  });

  test("selecting Reply focuses the composer after the popover unmounts", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const bubble = page.getByTestId("bubble-msg-2");
    await bubble.click({ button: "right" });
    await page.getByTestId("action-reply").click();

    await expect(page.getByTestId("menu-msg-2")).toBeHidden();
    await expect(page.getByTestId("chat-composer")).toBeFocused();
  });

  test("Web hover pill opens via open({ anchorRef }) and + opens React Aria Sheet picker", async ({
    page,
  }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const pill = page.getByTestId("web-hover-pill").first();
    await pill.click();

    const more = page.getByTestId("reaction-more");
    await expect(more).toBeVisible();
    await more.click();

    const fireInSheet = page.getByTestId("sheet-emoji-🚀");
    await expect(fireInSheet).toBeVisible();
    await fireInSheet.click();
    await expect(page.getByTestId("status-banner")).toContainText("Reacted 🚀");
  });

  test("tall message opens full-height scrollable menu without collapsing", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const tallBubble = page.getByTestId("bubble-msg-7");
    await tallBubble.scrollIntoViewIfNeeded();
    await tallBubble.click({ button: "right" });

    const menu = page.getByTestId("menu-msg-7");
    await expect(menu).toBeVisible();
    const box = await page.locator("[data-hold-menu-actions]").boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThan(120);
  });

  test("a disabled Trigger ignores right-click but its own button opens the menu", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    const trigger = page.getByTestId("button-only-trigger");
    await trigger.click({ button: "right" });
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);

    await page.getByTestId("button-only-open").click();
    const forward = page.locator("[data-hold-menu-item]", { hasText: "Forward" });
    await expect(forward).toBeVisible();
    await forward.click();
    await expect(page.getByTestId("lab-log")).toContainText("Picked from button-only menu");
  });

  test("typing a letter moves focus to the next action that starts with it", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.locator("[data-hold-menu-trigger]").first().focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByTestId("action-reply")).toBeFocused();
    await page.keyboard.press("d");
    await expect(page.getByTestId("action-delete")).toBeFocused();
    await page.waitForTimeout(1100);
    await page.keyboard.press("p");
    await expect(page.getByTestId("action-pin")).toBeFocused();
    await page.keyboard.press("Escape");
  });

  test("draws a line between groups as native does: items straight in the list are a group of their own", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    // Each row of the action list: its first title, and whether a line is drawn above it.
    const rows = () =>
      page.locator("[data-hold-menu-actions] > *").evaluateAll((els) =>
        els.map((el) => {
          const line = getComputedStyle(el, "::before");
          const title = el.querySelector("[data-hold-menu-item-title]")?.textContent ?? "";
          return `${line.content !== "none" && line.height === "1px" ? "line, " : ""}${title}`;
        }),
      );

    await page.locator("[data-hold-menu-trigger]").first().focus();
    await page.keyboard.press("Shift+F10");
    expect(await rows()).toEqual(["Reply", "line, Delete"]);
    await page.keyboard.press("Escape");

    await page.getByTestId("tab-lab").click();
    await page.getByTestId("button-only-open").click();
    await expect(page.getByTestId("button-only-delete")).toBeVisible();
    expect(await rows()).toEqual(["Forward", "line, Copy link", "line, Delete"]);
  });

  test("open() answers true once the menu is on screen, and false over the menu it already opened", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    await page.getByTestId("programmatic-open-twice-btn").click();
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(1);
    await expect(page.getByTestId("lab-trail")).toHaveText(/^ref open@\d+ › open\(\) gave true, again false@\d+$/);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
  });

  test("close() answers true once the menu is gone and onOpenChange(false) has run, false with no menu", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    await page.getByTestId("programmatic-close-btn").click();
    await expect(page.getByTestId("lab-trail")).toHaveText(
      /^ref open@\d+ › open\(\) true@\d+ › ref closed@\d+ › close\(\) true@\d+ › close\(\) mid-close false@\d+ › close\(\) after false@\d+$/,
    );
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
    await page.getByTestId("dismiss-btn").click();
    await expect(page.getByTestId("lab-trail")).toHaveText(/^dismissHoldMenu\(\) false@\d+$/);
  });

  test("open() under React Native's <Modal> opens no menu over it and says false", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    await page.getByTestId("later-open-under-modal-btn").click();
    await expect(page.getByTestId("modal-trail")).toHaveText(/open\(\) gave false@\d+$/, { timeout: 6000 });
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
    await expect(page.getByTestId("modal-hold-trigger")).toBeVisible();
  });

  test("a menu whose every action is absent ends as it mounts: nothing modal, never reported open, the next click lands", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { seen: string[] }).seen = seen;
      new MutationObserver((records) => {
        for (const { target, attributeName } of records) {
          const el = target as Element;
          if (attributeName === "inert" && el.hasAttribute("inert")) seen.push("inert");
          if (attributeName === "aria-hidden" && el.getAttribute("aria-hidden") === "true") seen.push("aria-hidden");
          if (attributeName === "data-hold-menu-open" && el.hasAttribute("data-hold-menu-open")) seen.push("open mark");
          if (el === document.documentElement && document.documentElement.style.overflow === "hidden") seen.push("scroll lock");
        }
      }).observe(document.documentElement, { attributes: true, subtree: true });
    });
    await page.getByTestId("empty-trigger").click({ button: "right" });
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0, { timeout: 200 });
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
    await page.getByTestId("programmatic-open-btn").click({ timeout: 200 });
    await expect(page.locator("[data-hold-menu-content]")).toBeVisible();
    await expect(page.getByTestId("lab-log")).not.toContainText("BUG");
  });

  test("open() isn't stopped by a modal dialog that's closed or hidden", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    // Closed or hidden modal dialogs at the end of the page draw nothing over the Lab.
    await page.evaluate(() => {
      const dialog = document.body.appendChild(document.createElement("dialog"));
      const hidden = document.body.appendChild(document.createElement("div"));
      hidden.hidden = true;
      const none = document.body.appendChild(document.createElement("div"));
      none.style.display = "none";
      for (const el of [dialog, hidden, none]) el.setAttribute("aria-modal", "true");
    });
    await page.getByTestId("programmatic-open-twice-btn").click();
    await expect(page.getByTestId("lab-trail")).toHaveText(/^ref open@\d+ › open\(\) gave true, again false@\d+$/);
  });

  test("open() inside React Native's <Modal> goes by the modal dialog drawn over the trigger, not the page's order", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    // A modal dialog earlier in the page but drawn over the <Modal> stops A's menu; one later but drawn under doesn't.
    await page.getByTestId("open-modal-btn").click();
    await expect(page.getByTestId("modal-replace-A")).toBeVisible();
    await page.waitForTimeout(600);
    const layer = (where: "over" | "under") =>
      page.evaluate((where) => {
        const el = document.createElement("div");
        el.id = "layer";
        el.setAttribute("aria-modal", "true");
        el.style.cssText = `position: fixed; inset: 0; z-index: ${where === "over" ? 10000 : 1}; background: rgba(0,0,0,0.2)`;
        if (where === "over") document.body.prepend(el);
        else document.body.append(el);
      }, where);
    await layer("over");
    await page.getByTestId("modal-replace-btn").dispatchEvent("click");
    await page.waitForTimeout(500);
    await expect(page.getByTestId("modal-replace-log")).not.toContainText("A open");
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
    await page.evaluate(() => document.getElementById("layer")?.remove());
    await page.waitForTimeout(4000);

    await layer("under");
    await page.getByTestId("modal-replace-btn").dispatchEvent("click");
    await expect(page.getByTestId("modal-replace-log")).toContainText("A open", { timeout: 1000 });
    await expect(page.locator("[data-hold-menu-content]")).toBeVisible();
  });

  test("open() opens nothing for a trigger that can't be seen, as on a screen that isn't showing", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    await page
      .locator("[data-hold-menu-trigger]", { hasText: "Programmatic target" })
      .evaluate((el) => ((el as HTMLElement).style.display = "none"));
    await page.getByTestId("programmatic-open-twice-btn").click();
    await expect(page.getByTestId("lab-trail")).toHaveText(/^open\(\) gave false, again false@\d+$/);
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
  });

  test("a second opener on an open menu's trigger, or a held key, leaves the menu as it is", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const bubble = page.getByTestId("bubble-msg-2");
    await bubble.click({ button: "right" });
    const menu = page.getByTestId("menu-msg-2");
    await expect(menu).toBeVisible();
    await menu.evaluate((el) => el.setAttribute("data-first", ""));
    await bubble.dispatchEvent("keydown", { key: "F10", shiftKey: true, repeat: true, bubbles: true });
    await bubble.dispatchEvent("keydown", { key: "ContextMenu", bubbles: true });
    await bubble.dispatchEvent("contextmenu", { bubbles: true });
    await page.waitForTimeout(200);
    await expect(page.locator("[data-hold-menu-content][data-first]")).toHaveCount(1);
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(1);
  });

  test("Escape inside an RN <Modal> closes the hold menu, and the next Escape the modal", async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    await page.getByTestId("open-modal-btn").click();
    const trigger = page.getByTestId("modal-hold-trigger");
    await trigger.click({ button: "right" });
    await expect(page.locator("[data-hold-menu-content]")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
    // The modal slides out over ~300 ms when it closes, so look after that.
    await page.waitForTimeout(600);
    await expect(trigger).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(trigger).toBeHidden();
  });

  test("the menu follows the app's own light/dark toggle, not only the OS", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const bubble = page.getByTestId("bubble-msg-2");
    const actions = page.locator("[data-hold-menu-actions]");
    const background = () => actions.evaluate((el) => getComputedStyle(el).backgroundColor);

    await page.getByTestId("toggle-scheme").click();
    await expect(page.getByTestId("toggle-scheme")).toContainText("dark");
    await bubble.click({ button: "right" });
    expect(await background()).toBe("rgba(32, 32, 36, 0.96)");
    await page.keyboard.press("Escape");

    await page.getByTestId("toggle-scheme").click();
    await expect(page.getByTestId("toggle-scheme")).toContainText("light");
    await page.emulateMedia({ colorScheme: "dark" });
    await bubble.click({ button: "right" });
    expect(await background()).toBe("rgba(255, 255, 255, 0.96)");
  });

  test("a page that declares no color-scheme follows the OS; a .dark marker beats the OS; a declared one beats both", async ({
    page,
  }) => {
    const bubble = page.getByTestId("bubble-msg-2");
    const background = async () => {
      await bubble.click({ button: "right" });
      const value = await page
        .locator("[data-hold-menu-actions]")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-hold-menu-content]")).toHaveCount(0);
      return value;
    };
    const dark = "rgba(32, 32, 36, 0.96)";
    const light = "rgba(255, 255, 255, 0.96)";

    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("normal");
    expect(await background()).toBe(dark);
    await page.emulateMedia({ colorScheme: "light" });
    expect(await background()).toBe(light);

    await page.evaluate(() => document.documentElement.classList.add("dark"));
    expect(await background()).toBe(dark);
    await page.evaluate(() => {
      document.documentElement.style.colorScheme = "light";
    });
    expect(await background()).toBe(light);
  });

  test("a newer open replaces the open menu: one menu at a time, the old one's close reported first", async ({
    page,
  }) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByTestId("tab-lab").click();
    await page.getByTestId("replace-btn").click();
    await expect(page.getByTestId("replace-pick-A")).toBeVisible();
    await expect(page.getByTestId("replace-pick-B")).toBeVisible();
    await expect(page.locator("[data-hold-menu-content]")).toHaveCount(1);
    await expect(page.getByTestId("replace-log")).toHaveText("A open › A closed › B open");
  });

  test("showcase link shows the chat alone, in the scheme the link names", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(`${BASE_URL}/?showcase&scheme=dark`, { waitUntil: "networkidle" });
    await expect(page.getByText("Kofi Mensah")).toBeVisible();
    await expect(page.getByTestId("tab-chat")).toHaveCount(0);
    await expect(page.getByTestId("toggle-scheme")).toHaveCount(0);
    await expect(page.getByTestId("status-banner")).toHaveCount(0);

    const tall = page.getByTestId("bubble-msg-7");
    await tall.scrollIntoViewIfNeeded();
    await expect(tall).toContainText("Read more");
    await tall.click({ button: "right" });
    const background = await page
      .locator("[data-hold-menu-actions]")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(background).toBe("rgba(32, 32, 36, 0.96)");
  });

  test("mobile viewport touch drag scrolls without 0ms press-shrink bounce", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const trigger = page.locator("[data-hold-menu-trigger]").first();
    await expect(trigger).toBeVisible();

    // Pointer down should NOT immediately set data-hold-menu-pressing at 0ms.
    await trigger.dispatchEvent("pointerdown", {
      pointerType: "touch",
      isPrimary: true,
      clientX: 120,
      clientY: 200,
    });
    const pressingImmediate = await trigger.getAttribute("data-hold-menu-pressing");
    expect(pressingImmediate).toBeNull();
    await trigger.dispatchEvent("pointercancel", { pointerType: "touch", isPrimary: true });
  });
});

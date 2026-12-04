import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const DIST_DIR = process.env.HOLD_MENU_WEB_DIST ?? "/tmp/hold-menu-web-dist";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

let server: http.Server;
let baseUrl: string;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
    const filePath = path.join(DIST_DIR, reqPath === "/" ? "index.html" : reqPath);
    const target = fs.existsSync(filePath) && fs.statSync(filePath).isFile()
      ? filePath
      : path.join(DIST_DIR, "index.html");
    const ext = path.extname(target);
    res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
    fs.createReadStream(target).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("opens via right-click, picks reaction & action, passes axe-core, and works in RTL", async ({
  page,
}, testInfo) => {
  const consoleErrors: string[] = [];
  page.on("pageerror", (err) => consoleErrors.push(err.message));

  await page.goto(baseUrl, { waitUntil: "networkidle" });
  const msg2 = page.locator('[data-hold-menu-item="msg-2"]');
  await expect(msg2).toBeVisible();

  // Right-click opens popover with reactions & actions.
  await msg2.click({ button: "right" });
  await expect(page.locator("[data-hold-menu-reactions]")).toBeVisible();
  await expect(page.locator("[data-hold-menu-actions]")).toBeVisible();

  // Capture screenshot in chromium for visual verification.
  if (testInfo.project.name === "chromium") {
    await page.screenshot({ path: "/tmp/hold-menu-web-open.png" });
  }

  // Run axe-core against the open menu overlay (serious/critical violations fail).
  const axe = await new AxeBuilder({ page })
    .include("[data-hold-menu-reactions]")
    .include("[data-hold-menu-actions]")
    .analyze();
  const severe = axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect(severe).toEqual([]);

  // Pick a reaction emoji.
  await page.locator('[data-hold-menu-reaction="😂"]').click();
  await expect(page.locator("[data-hold-menu-actions]")).toBeHidden();
  await expect(msg2).toContainText("😂");

  // Re-open with right-click, pick Reply action.
  await msg2.click({ button: "right" });
  await page.locator('[data-hold-menu-action="reply"]').click();
  await expect(page.getByText("Replying to You:")).toBeVisible();

  // Switch to Primitives tab, test Compound menu + scoped controller.
  await page.getByTestId("tab-primitives").click();
  await page.getByText("Open Compound").click();
  await expect(page.locator('[data-hold-menu-action="share"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-hold-menu-action="share"]')).toBeHidden();

  // Verify RTL direction keeps menu inside viewport.
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
  });
  await page.getByTestId("tab-chat").click();
  const msg1 = page.locator('[data-hold-menu-item="msg-1"]');
  await msg1.click({ button: "right" });
  const box = await page.locator("[data-hold-menu-actions]").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(430);
  await page.keyboard.press("Escape");

  // Restore LTR and verify an expanded tall message (> viewport height) opens a full-height menu.
  await page.evaluate(() => {
    document.documentElement.dir = "ltr";
  });
  const readMore = page.getByText("Read more").first();
  await readMore.scrollIntoViewIfNeeded();
  await readMore.click();
  const tallItem = page.locator("[data-hold-menu-item]", { hasText: "Stop 15" }).first();
  await tallItem.scrollIntoViewIfNeeded();
  const tallBox = await tallItem.boundingBox();
  expect(tallBox).not.toBeNull();
  await page.mouse.click(
    tallBox!.x + 100,
    Math.min(Math.max(tallBox!.y + 120, 160), 500),
    { button: "right" },
  );
  const tallActionsBox = await page.locator("[data-hold-menu-actions]").boundingBox();
  expect(tallActionsBox).not.toBeNull();
  expect(tallActionsBox!.height).toBeGreaterThanOrEqual(120);
  await expect(page.locator('[data-hold-menu-action="reply"]')).toBeVisible();
  await page.keyboard.press("Escape");

  expect(consoleErrors).toEqual([]);
});

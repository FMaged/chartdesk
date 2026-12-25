// Purpose: Use the built UI in a real browser, as a new user does.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";

import view from "../src/onboarding/view.json" with { type: "json" };

/** The only outside address the page itself may contact: company and coin logos. */
const logos = "https://api.elbstream.com";
const tour = [
  "Watch the market from your dashboard",
  "Make the chart yours",
  "Ask the Agent for an indicator",
  "All your agents, in one place",
  "Alerts put agents to work",
];

/**
 * Opens `url` as a first visit, follows the tour, and opens the main pages. Fails on
 * any page error, failed request, or outside address, after listing all of them.
 * Screenshots go to `screenshots`, one more when it fails.
 * @example await checkBrowser("http://127.0.0.1:4400", "/tmp/screenshots");
 */
export async function checkBrowser(
  url: string,
  screenshots: string,
): Promise<void> {
  await mkdir(screenshots, { recursive: true });
  const problems: string[] = [];
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  context.setDefaultTimeout(20_000);
  await watch(context, url, problems);
  let page = await context.newPage();
  const picture = (name: string) =>
    page.screenshot({ path: join(screenshots, `${name}.png`) });
  try {
    await page.goto(url);
    const agents = page.getByRole("dialog", { name: "Connect your agent" });
    await agents.getByRole("button", { name: "Skip for now" }).waitFor();
    await picture("1-first-visit");
    await agents.getByRole("button", { name: "Skip for now" }).click();
    assert.equal(new URL(page.url()).pathname, view.path);

    await checkChart(page);
    await picture("2-dashboard");
    for (const [index, title] of tour.entries()) {
      const card = page.getByRole("dialog", { name: title });
      const last = index === tour.length - 1;
      const next = card.getByRole("button", { name: last ? "Done" : "Next" });
      await next.waitFor();
      if (index > 2) await picture(`3-tour-${index + 1}`);
      await next.click();
    }
    await page.locator(".onboarding-card").waitFor({ state: "detached" });
    await page.close();

    // Later visits start with an empty chat.
    page = await context.newPage();
    await page.goto(url);
    await page.getByRole("textbox", { name: "Message" }).waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    await picture("4-chat");
    for (const [name, path, heading] of [
      ["5-settings", "/app/settings/interface", "Appearance"],
      ["6-models", "/app/settings/models", "Models"],
      ["7-providers", "/app/settings/providers", "Data Providers"],
    ] as const) {
      await page.goto(url + path);
      await page.getByRole("heading", { name: heading }).first().waitFor();
      await picture(name);
    }
    // The address of a page works on its own, and the chart comes back.
    await page.goto(url + view.path);
    await checkChart(page);
  } catch (cause) {
    await picture("failure").catch(() => {});
    console.error(`Page: ${page.url()}\n${await visibleText(page)}`);
    problems.push(String(cause));
  } finally {
    await browser.close();
  }
  assert.deepEqual(problems, []);
}

/** Collects everything that goes wrong in any page of `context`. */
async function watch(context: BrowserContext, url: string, problems: string[]) {
  await context.route(
    (address) => /^https?:$/.test(address.protocol) && address.origin !== url,
    async (route) => {
      const address = route.request().url();
      if (address.startsWith(logos))
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
        });
      problems.push(`Outside address: ${address}`);
      await route.abort();
    },
  );
  context.on("page", (page) => {
    page.on("pageerror", (error) =>
      problems.push(`Page error: ${error.stack ?? error.message}`),
    );
    page.on("websocket", (socket) => {
      if (!socket.url().startsWith(url.replace("http", "ws")))
        problems.push(`Outside address: ${socket.url()}`);
    });
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      // Binance has no trading calendar, and the chart works without one.
      const optional =
        pathname === "/trpc/feed.calendar.get" && response.status() === 503;
      if (response.status() >= 400 && !optional)
        problems.push(`HTTP ${response.status()}: ${response.url()}`);
    });
    page.on("console", (message) => {
      // Failed requests are collected above, with their address.
      if (
        message.type() === "error" &&
        !message.text().startsWith("Failed to load resource")
      )
        problems.push(`Console: ${message.text().slice(0, 600)}`);
    });
  });
}

/** Waits for a price in the legend and for coloured candles in the drawing. */
async function checkChart(page: Page) {
  await page
    .getByLabel("BTCUSDT prices", { exact: true })
    .filter({ hasText: /\d{2},?\d{3}/ })
    .first()
    .waitFor({ state: "attached" });
  const colored = () =>
    page.locator("canvas").evaluateAll((canvases) =>
      canvases.reduce((total, canvas) => {
        const { width, height } = canvas as HTMLCanvasElement;
        const context = (canvas as HTMLCanvasElement).getContext("2d");
        if (!context || !width || !height) return total;
        const { data } = context.getImageData(0, 0, width, height);
        // Grid, axes and text are grey; candles are not.
        for (let at = 0; at < data.length; at += 4) {
          const [red, green, blue] = data.subarray(at, at + 3);
          if (
            Math.max(red!, green!, blue!) - Math.min(red!, green!, blue!) >
            60
          )
            total++;
        }
        return total;
      }, 0),
    );
  const end = Date.now() + 20_000;
  while ((await colored()) < 1_000) {
    if (Date.now() > end) throw new Error("The chart shows no candles");
    await new Promise((done) => setTimeout(done, 250));
  }
}

const visibleText = (page: Page) =>
  page
    .locator("body")
    .innerText({ timeout: 2_000 })
    .then(
      (text) => text.slice(0, 3_000),
      () => "(no text)",
    );

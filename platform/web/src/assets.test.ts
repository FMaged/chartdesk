// Purpose: Verify that only built files and page addresses are answered from the UI folder.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";

import { resolveAsset } from "./assets";

let parent: string;
let ui: string;
beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), "chartdesk-assets-"));
  ui = join(parent, "ui");
  await mkdir(join(ui, "assets"), { recursive: true });
  await writeFile(join(ui, "index.html"), "<html>");
  await writeFile(join(ui, "favicon.ico"), "icon");
  await writeFile(join(ui, "assets/app 1.js"), "export {};");
  await writeFile(join(parent, "secret.txt"), "secret");
  await mkdir(join(parent, "ui-old"));
  await writeFile(join(parent, "ui-old/secret.txt"), "secret");
});
afterAll(() => rm(parent, { recursive: true, force: true }));

const find = (url: string, method = "GET", accept = "text/html,*/*") =>
  resolveAsset(ui, { method, url, headers: { accept } });

test("finds built files", async () => {
  expect(await find("/favicon.ico", "GET", "*/*")).toBe(
    join(ui, "favicon.ico"),
  );
  expect(await find("/assets/app%201.js?v=1#top", "HEAD", "*/*")).toBe(
    join(ui, "assets/app 1.js"),
  );
});

test("answers page addresses with the start page", async () => {
  const index = join(ui, "index.html");
  expect(await find("/", "GET", "*/*")).toBe(index);
  expect(await find("/?a=1", "GET", "*/*")).toBe(index);
  expect(await find("/app/dashboards/dsh_1")).toBe(index);
  expect(await find("/app/dashboards/dsh_1", "GET", "*/*")).toBeUndefined();
});

test.each([
  "/assets/missing.js",
  "/assets",
  "/trpc",
  "/trpc/x",
  "/hose",
  "/../secret.txt",
  "/..%2fsecret.txt",
  "/%2e%2e/ui-old/secret.txt",
  "/%ZZ",
  "/%00",
])("does not answer %s", async (url) => {
  expect(await find(url)).toBeUndefined();
});

test("does not answer other methods", async () => {
  expect(await find("/favicon.ico", "POST")).toBeUndefined();
});

// Purpose: Verify that a build naming the original company is found.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { temporaryHome } from "@openchart/server/home.test-utils";
import { expect, test } from "vitest";

import { findOriginalAddresses } from "./original-addresses";

test("finds the original company's addresses in every folder", async () => {
  const directory = temporaryHome();
  await mkdir(join(directory, "ui/assets"), { recursive: true });
  await writeFile(
    join(directory, "ui/assets/app.js"),
    'fetch("https://api.Longsurf.ai"); fetch("https://openchart.co/docs");',
  );
  await writeFile(
    join(directory, "logo.png"),
    Buffer.from([0xff, 0, ...Buffer.from("https://img.clerk.com/a"), 0xfe]),
  );
  await writeFile(join(directory, "help.txt"), "discord.com/invite/PR4gfbMKUD");
  await writeFile(join(directory, "LICENSE"), "Copyright (c) Longsurf, Inc.");
  await writeFile(
    join(directory, "ui/fine.js"),
    'import "openchart.config"; import "@openchart/core"; const clerk = {}; clerk.name;',
  );
  expect(await findOriginalAddresses(directory)).toEqual([
    "help.txt: PR4gfbMKUD",
    "logo.png: clerk.com",
    "ui/assets/app.js: Longsurf",
    "ui/assets/app.js: openchart.co",
  ]);
});

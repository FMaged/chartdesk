// Purpose: Verify that install.sh installs, updates and goes back without leaving a broken version.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";

const run = promisify(execFile);
const script = join(import.meta.dirname, "install.sh");

let folder: string;
let home: string;
let root: string;
let command: string;
let newest: string;
let files: Map<string, Buffer>;

/** Works like the releases page on GitHub: `/latest` leads to the newest tag. */
const page = createServer((request, response) => {
  if (request.url === "/latest") {
    response.writeHead(302, { location: `/tag/v${newest}` }).end();
    return;
  }
  const file = files.get(request.url ?? "");
  if (request.url === `/tag/v${newest}`) response.end("release");
  else response.writeHead(file ? 200 : 404).end(file);
});

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "chartdesk-install-"));
  home = join(folder, "home");
  root = join(home, ".local/share/chartdesk");
  command = join(home, ".local/bin/chartdesk");
  files = new Map();
  await new Promise<void>((done) => page.listen(0, "127.0.0.1", done));
});

afterEach(async () => {
  await new Promise((done) => page.close(done));
  rmSync(folder, { recursive: true, force: true });
});

/** Publishes a tiny release whose program only prints its version. */
async function publish(version: string) {
  const build = join(folder, `build-${version}`);
  const packed = join(folder, `${version}.tar.gz`);
  mkdirSync(join(build, "server"), { recursive: true });
  writeFileSync(
    join(build, "server/main.js"),
    `console.log("running ${version}");`,
  );
  await run("tar", ["-czf", packed, "-C", build, "."]);

  const content = readFileSync(packed);
  const hash = createHash("sha256").update(content).digest("hex");
  const name = `chartdesk-${version}.tar.gz`;
  files.set(`/download/v${version}/${name}`, content);
  files.set(
    `/download/v${version}/${name}.sha256`,
    Buffer.from(`${hash}  ${name}\n`),
  );
  newest = version;
}

async function install(...options: string[]) {
  const { port } = page.address() as AddressInfo;
  const env = {
    HOME: home,
    PATH: `${join(folder, "bin")}:${process.env.PATH}`,
    CHARTDESK_RELEASES: `http://127.0.0.1:${port}`,
  };
  try {
    const { stderr } = await run("bash", [script, ...options], { env });
    return { code: 0, output: stderr };
  } catch (cause) {
    const { code, stderr } = cause as { code: number; stderr: string };
    return { code, output: stderr };
  }
}

async function start() {
  const env = { HOME: home, PATH: process.env.PATH };
  return (await run(command, { env })).stdout.trim();
}

const installed = () => readdirSync(root).sort();

test("the newest release is installed and starts with the command", async () => {
  await publish("0.1.9");

  expect(await install()).toMatchObject({ code: 0 });
  expect(await start()).toBe("running 0.1.9");
  expect(installed()).toEqual(["0.1.9", "current"]);

  files.clear();
  const again = await install();
  expect(again.code).toBe(0);
  expect(again.output).toContain("already the newest version");
  expect(await start()).toBe("running 0.1.9");
});

test("an update keeps one older version, and --rollback returns to it", async () => {
  for (const version of ["0.1.8", "0.1.9", "0.1.10"]) {
    await publish(version);
    expect(await install()).toMatchObject({ code: 0 });
  }
  expect(installed()).toEqual(["0.1.10", "0.1.9", "current"]);

  expect(await install("--rollback")).toMatchObject({ code: 0 });
  expect(await start()).toBe("running 0.1.9");

  const further = await install("--rollback");
  expect(further.code).toBe(1);
  expect(further.output).toContain("no version older than 0.1.9");
  expect(await start()).toBe("running 0.1.9");

  // The version that was left must go, not the one that works.
  await publish("0.1.11");
  expect(await install()).toMatchObject({ code: 0 });
  expect(await start()).toBe("running 0.1.11");
  expect(installed()).toEqual(["0.1.11", "0.1.9", "current"]);
});

test("a damaged or missing download changes nothing", async () => {
  await publish("0.1.8");
  await install();

  await publish("0.1.9");
  const address = "/download/v0.1.9/chartdesk-0.1.9.tar.gz";
  files.set(address, Buffer.from("damaged"));
  const damaged = await install();
  expect(damaged.code).toBe(1);
  expect(damaged.output).toContain("SHA-256 is wrong");

  files.delete(address);
  const missing = await install();
  expect(missing.code).toBe(1);
  expect(missing.output).toContain("could not download");

  expect(installed()).toEqual(["0.1.8", "current"]);
  expect(readlinkSync(join(root, "current"))).toBe("0.1.8");
});

test("a full disk stops the installation before the download", async () => {
  await publish("0.1.9");
  mkdirSync(join(folder, "bin"));
  const df = join(folder, "bin/df");
  writeFileSync(df, "#!/bin/sh\nprintf 'Avail\\n102400\\n'\n");
  chmodSync(df, 0o755);

  const result = await install();
  expect(result.code).toBe(1);
  expect(result.output).toContain("500 MB needed, 100 MB free");
  expect(installed()).toEqual([]);
});

test("another program with the same command name is kept", async () => {
  await publish("0.1.9");
  mkdirSync(join(home, ".local/bin"), { recursive: true });
  writeFileSync(command, "someone else's program");

  const result = await install();
  expect(result.code).toBe(1);
  expect(result.output).toContain("belongs to another program");
  expect(readFileSync(command, "utf8")).toBe("someone else's program");
  expect(installed()).toEqual([]);
});

test("a wrong option changes nothing", async () => {
  expect(await install("--roll-back")).toMatchObject({ code: 2 });
  expect(existsSync(root)).toBe(false);
});

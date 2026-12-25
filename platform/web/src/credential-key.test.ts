// Purpose: Verify the key file is created once, stays private, and is refused when unsafe or damaged.

import {
  chmod,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

import { loadCredentialKey } from "./credential-key";

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "chartdesk-key-"));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const mode = async (path: string) => (await stat(path)).mode & 0o777;

test("the first start creates a private key, and later starts reuse it", async () => {
  const home = join(directory, "new", "home");
  const file = join(home, "credential.key");
  const key = await loadCredentialKey(file);
  expect(key.byteLength).toBe(32);
  expect(await mode(file)).toBe(0o600);
  expect(await mode(home)).toBe(0o700);
  expect(await loadCredentialKey(file)).toEqual(key);
  expect(await readdir(home)).toEqual(["credential.key"]);
});

test("starts at the same moment agree on one key", async () => {
  const file = join(directory, "credential.key");
  const keys = await Promise.all(
    Array.from({ length: 8 }, () => loadCredentialKey(file)),
  );
  for (const key of keys) expect(key).toEqual(keys[0]);
  expect(await readdir(directory)).toEqual(["credential.key"]);
});

test.each([0o640, 0o604, 0o620])(
  "a key file with mode %o is refused and left alone",
  async (unsafe) => {
    const file = join(directory, "credential.key");
    const key = await loadCredentialKey(file);
    await chmod(file, unsafe);
    await expect(loadCredentialKey(file)).rejects.toThrow("chmod 600");
    expect(await readFile(file)).toEqual(key);
    await chmod(file, 0o600);
    expect(await loadCredentialKey(file)).toEqual(key);
  },
);

test.each([0, 31, 33])(
  "a key file with %i bytes is refused and left alone",
  async (size) => {
    const file = join(directory, "credential.key");
    await writeFile(file, Buffer.alloc(size), { mode: 0o600 });
    await expect(loadCredentialKey(file)).rejects.toThrow("is damaged");
    expect((await stat(file)).size).toBe(size);
  },
);

test("other read failures are reported, never answered with a new key", async () => {
  const file = join(directory, "credential.key");
  await writeFile(join(directory, "file"), "");
  await expect(
    loadCredentialKey(join(directory, "file", "credential.key")),
  ).rejects.toMatchObject({ code: "ENOTDIR" });
  await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
});

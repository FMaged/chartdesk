// Purpose: Create and load the key file that encrypts saved provider logins.

import { randomBytes, randomUUID } from "node:crypto";
import { link, mkdir, open, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const KEY_BYTES = 32;

/**
 * Loads the 32-byte key from `file`, or creates it on the first start, with a
 * private folder if that is missing. An existing key is never replaced, because
 * saved logins cannot be read without it. Throws when the file has the wrong size
 * or other users have access to it.
 * @example const key = await loadCredentialKey(join(config.home, "credential.key"));
 */
export async function loadCredentialKey(file: string): Promise<Uint8Array> {
  const saved = await readKey(file);
  if (saved) return saved;

  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const staging = `${file}.${randomUUID()}`;
  try {
    await writeFile(staging, randomBytes(KEY_BYTES), {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    // Unlike a rename, a link never replaces a key that another start just created.
    await link(staging, file).catch((cause: NodeJS.ErrnoException) => {
      if (cause.code !== "EEXIST") throw cause;
    });
  } finally {
    await rm(staging, { force: true });
  }
  const created = await readKey(file);
  if (!created) throw new Error(`The key file ${file} disappeared.`);
  return created;
}

/** Reads and checks the key; undefined when the file does not exist. */
async function readKey(file: string): Promise<Uint8Array | undefined> {
  const handle = await open(file).catch((cause: NodeJS.ErrnoException) => {
    if (cause.code === "ENOENT") return undefined;
    throw cause;
  });
  if (!handle) return undefined;
  try {
    // Check the opened file itself, so it cannot be swapped after the check.
    const { mode } = await handle.stat();
    if (mode & 0o077)
      throw new Error(
        `Other users have access to the key file ${file}. Run: chmod 600 "${file}"`,
      );
    const key = await handle.readFile();
    if (key.byteLength !== KEY_BYTES)
      throw new Error(
        `The key file ${file} is damaged: it has ${key.byteLength} bytes instead of ${KEY_BYTES}. Restore it from a backup. If you delete it, saved provider logins are lost.`,
      );
    return key;
  } finally {
    await handle.close();
  }
}

// Purpose: Find addresses of the original OpenChart company in a finished build.

import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

const addresses =
  /longsurf|openchart\.co\b|\bclerk\.(accounts|com|dev)\b|PR4gfbMKUD/gi;

/**
 * Lists every file below `directory` that names the original company, its website,
 * its sign-in service or its Discord invitation, as "file: address". Chartdesk must
 * never contact them. LICENSE is skipped, because it must keep the copyright line.
 * @example const found = await findOriginalAddresses("/opt/chartdesk");
 */
export async function findOriginalAddresses(
  directory: string,
): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  for (const entry of entries) {
    const file = join(entry.parentPath, entry.name);
    const name = relative(directory, file);
    if (!entry.isFile() || name === "LICENSE") continue;
    // latin1 keeps every byte, so this also searches images and WebAssembly.
    const matches = (await readFile(file, "latin1")).match(addresses) ?? [];
    for (const address of new Set(matches)) found.push(`${name}: ${address}`);
  }
  return found.sort();
}

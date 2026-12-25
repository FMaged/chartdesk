// Purpose: Give a new home folder its sample dashboard before the server opens it.

import { constants } from "node:fs";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Installs the sample content when the home folder has no database yet, and tells
 * whether it did. Call it before the server starts, which then migrates and owns the
 * database like any other. Existing files, including empty databases and studies of
 * the same name, are never opened or replaced. The database appears complete or not
 * at all, so a failed start can be repeated.
 * @example await installSampleContent(config.home);
 */
export async function installSampleContent(home: string): Promise<boolean> {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const root = await realpath(home);
  const destination = join(root, "openchart.sqlite3");
  try {
    await lstat(destination);
    return false;
  } catch (cause) {
    if (!(cause instanceof Error && "code" in cause && cause.code === "ENOENT"))
      throw cause;
  }

  const workspace = join(root, "workspaces", "default");
  const directory = await mkdtemp(join(root, ".onboarding-content-"));
  try {
    const [schema, content] = await Promise.all([
      readFile(
        join(import.meta.dirname, "onboarding-content-schema.sql"),
        "utf8",
      ),
      readFile(join(import.meta.dirname, "onboarding-content.sql"), "utf8"),
    ]);
    const filename = join(directory, "openchart.sqlite3");
    const database = new DatabaseSync(filename);
    try {
      database.function("onboarding_workspace_root", () => workspace);
      database.exec(
        `PRAGMA foreign_keys = ON; BEGIN;\n${schema}\n${content}\nCOMMIT;`,
      );
    } finally {
      database.close();
    }
    // Starter studies belong to the user from the start: editable, never reinstalled.
    const studies = join(workspace, "studies");
    await mkdir(studies, { recursive: true });
    for (const name of await readdir(join(import.meta.dirname, "studies")))
      try {
        await copyFile(
          join(import.meta.dirname, "studies", name),
          join(studies, name),
          constants.COPYFILE_EXCL,
        );
      } catch (cause) {
        if (!(
          cause instanceof Error &&
          "code" in cause &&
          cause.code === "EEXIST"
        ))
          throw cause;
      }
    try {
      await link(filename, destination);
    } catch (cause) {
      // Another first launch may have finished while this snapshot was built.
      if (cause instanceof Error && "code" in cause && cause.code === "EEXIST")
        return false;
      throw cause;
    }
    return true;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

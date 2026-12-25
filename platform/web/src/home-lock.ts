// Purpose: Allow only one running server per home folder.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SQLITE_BUSY = 5;

/**
 * Locks an existing home folder until the returned function is called. SQLite holds
 * the lock through the operating system, so it also ends when the process crashes
 * and never needs cleaning up. Throws when another server uses the folder.
 * @example const unlock = lockHome(config.home);
 */
export function lockHome(home: string): () => void {
  const lock = new DatabaseSync(join(home, "server.lock"), { timeout: 0 });
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch (cause) {
    lock.close();
    if ((cause as { errcode?: number }).errcode === SQLITE_BUSY)
      throw new Error(
        `Chartdesk is already running with the folder ${home}. Stop it first, or set CHARTDESK_HOME to another folder.`,
      );
    throw cause;
  }
  return () => lock.close();
}

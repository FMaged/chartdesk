// Purpose: Read and check the settings of the Chartdesk web server.

import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/** Checked settings; every value is ready to use. */
export type Config = {
  /** Loopback address to listen on. */
  readonly host: string;
  readonly port: number;
  /** Origin the browser uses, without a trailing slash, e.g. "http://127.0.0.1:4400". */
  readonly publicUrl: string;
  /** Absolute folder for the database, settings, workspaces and key. */
  readonly home: string;
};

/**
 * Reads the `CHARTDESK_*` settings from `env`. All are optional, and an empty value
 * counts as missing. Throws with the setting's name when a value is wrong.
 * @example const { host, port } = readConfig(process.env);
 */
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const host = env.CHARTDESK_HOST || "127.0.0.1";
  // There is no login, so no other device may reach the server. Names such as
  // "localhost" are refused too: what they point to depends on the computer.
  if (host !== "127.0.0.1" && host !== "::1")
    throw new Error(
      `CHARTDESK_HOST must be 127.0.0.1 or ::1, not "${host}". Chartdesk has no login yet, so it only listens on this computer.`,
    );

  const portText = env.CHARTDESK_PORT || "4400";
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || port < 1 || port > 65535)
    throw new Error(
      `CHARTDESK_PORT must be a number from 1 to 65535, not "${portText}".`,
    );

  const home = env.CHARTDESK_HOME || join(homedir(), ".chartdesk");
  if (!isAbsolute(home))
    throw new Error(
      `CHARTDESK_HOME must be a full folder path, not "${home}". "~" does not work here.`,
    );

  const address = host === "::1" ? "[::1]" : host;
  return {
    host,
    port,
    publicUrl: readOrigin(
      env.CHARTDESK_PUBLIC_URL || `http://${address}:${port}`,
    ),
    home,
  };
}

function readOrigin(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  // Comparing with the bare origin refuses a path, query, fragment and login.
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.href !== `${url.origin}/`
  )
    throw new Error(
      `CHARTDESK_PUBLIC_URL must be an address like http://127.0.0.1:4400, without a path, not "${value}".`,
    );
  return url.origin;
}

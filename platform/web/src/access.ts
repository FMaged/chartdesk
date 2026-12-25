// Purpose: Decide whether a request may reach Chartdesk. A later login belongs here.

import type { IncomingMessage } from "node:http";

/** What to do with a request: serve it, send the browser elsewhere, or answer 403. */
export type Access =
  | { readonly type: "allow" }
  | { readonly type: "redirect"; readonly location: string }
  | { readonly type: "refuse"; readonly reason: string };

/**
 * Checks one request before anything else reads it. The server can open files and
 * run agents without a login, so other websites must not reach it:
 * - `Host` must be the public address. This stops a website that points its own
 *   name at this computer (DNS rebinding).
 * - `Origin` and `Sec-Fetch-Site`, which a website cannot fake, must not name
 *   another website. A WebSocket must send `Origin`, because browsers let every
 *   website open one.
 *
 * Page requests for `localhost` go to the public address instead. Programs on this
 * computer can send any header, so this does not keep them out.
 * @example const access = checkAccess(request, "http", config.publicUrl);
 */
export function checkAccess(
  request: Pick<IncomingMessage, "method" | "url" | "headers">,
  kind: "http" | "websocket",
  publicUrl: string,
): Access {
  const { host, origin } = request.headers;
  if (host?.toLowerCase() !== new URL(publicUrl).host) {
    const path = request.url ?? "/";
    if (kind === "http" && isLocalhost(host) && isPage(request.method, path))
      return { type: "redirect", location: `${publicUrl}${path}` };
    return refuse(`Open ${publicUrl} instead of this address.`);
  }
  const site = request.headers["sec-fetch-site"];
  if (
    (origin !== undefined && origin !== publicUrl) ||
    (site !== undefined && site !== "same-origin" && site !== "none")
  )
    return refuse(
      `This request came from another website. Open ${publicUrl} directly.`,
    );
  if (kind === "websocket" && origin === undefined)
    return refuse("A WebSocket needs the Origin header.");
  return { type: "allow" };
}

function refuse(reason: string): Access {
  return { type: "refuse", reason };
}

function isLocalhost(host: string | undefined) {
  return /^localhost(:\d+)?$/i.test(host ?? "");
}

/** Pages and their files; the API never redirects. A full URL as path is no page. */
function isPage(method: string | undefined, path: string) {
  return (
    (method === "GET" || method === "HEAD") &&
    path.startsWith("/") &&
    !/^\/(trpc|hose)([/?]|$)/.test(path)
  );
}

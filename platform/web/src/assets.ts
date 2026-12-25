// Purpose: Serve only the built UI files, and the UI's start page for page addresses.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, isAbsolute, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".ogg": "audio/ogg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

type AssetRequest = Pick<IncomingMessage, "method" | "url" | "headers">;

/**
 * Finds the file that answers `request` inside `directory`. Page addresses such as
 * `/app/settings` get `index.html`. Missing files, other methods and paths outside
 * the folder return undefined; other file errors throw.
 * @example const file = await resolveAsset("/opt/chartdesk/ui", request);
 */
export async function resolveAsset(
  directory: string,
  { method, url = "/", headers }: AssetRequest,
): Promise<string | undefined> {
  if (method !== "GET" && method !== "HEAD") return undefined;
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.split(/[?#]/, 1)[0]!);
  } catch {
    return undefined; // Broken %-encoding.
  }
  const index = resolve(directory, "index.html");
  if (pathname === "/") return index;
  const file = resolve(directory, `.${pathname}`);
  const path = relative(directory, file);
  if (path.startsWith("..") || isAbsolute(path) || pathname.includes("\0"))
    return undefined;
  const entry = await stat(file).catch((cause: NodeJS.ErrnoException) => {
    if (cause.code === "ENOENT" || cause.code === "ENOTDIR") return undefined;
    throw cause;
  });
  if (entry?.isFile()) return file;
  // A missing file or API call must stay an error, never become the start page.
  const page =
    !/^\/(assets|trpc|hose)(\/|$)/.test(pathname) &&
    headers.accept?.includes("text/html");
  return page ? index : undefined;
}

/**
 * Answers `request` with a file from the built UI, or 404. The policy limits the
 * page to its own files, this server, and market logos, and lets no other website
 * show it in a frame. Custom widgets are compiled in the page, hence `unsafe-eval`.
 * @example await serveAsset(config.uiDirectory, config.publicUrl, request, response);
 */
export async function serveAsset(
  directory: string,
  publicUrl: string,
  request: AssetRequest,
  response: ServerResponse,
): Promise<void> {
  const file = await resolveAsset(directory, request);
  if (!file) {
    response.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    return;
  }
  response.writeHead(200, {
    "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream",
    "Content-Length": (await stat(file)).size,
    // The build puts a content hash into the names below assets/.
    "Cache-Control": relative(directory, file).startsWith("assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache",
    "Content-Security-Policy": [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' blob: data: https://api.elbstream.com",
      "media-src 'self' blob: data:",
      "font-src 'self' data:",
      `connect-src 'self' blob: ${publicUrl.replace(/^http/, "ws")}`,
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  await pipeline(createReadStream(file), response).catch(
    (cause: NodeJS.ErrnoException) => {
      // The browser left before the whole file was sent.
      if (cause.code !== "ERR_STREAM_PREMATURE_CLOSE") throw cause;
    },
  );
}

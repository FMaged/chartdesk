// Purpose: Run the application services, API, WebSocket and UI as one web server.

import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { join } from "node:path";

import { HoseServer } from "@openchart/hose/node";
import { createRequestHandler, hoseRouter } from "@openchart/server";
import { jweEncryption } from "@openchart/server/access/credential/encryption";
import { TRADINGVIEW } from "@openchart/server/access/integration/tradingview";
import { makeRuntime, type RuntimeOptions } from "@openchart/server/runtime";

import { checkAccess } from "./access";
import { serveAsset } from "./assets";
import type { Config } from "./config";
import { loadCredentialKey } from "./credential-key";
import { lockHome } from "./home-lock";

export type ServerOptions = {
  readonly config: Config;
  /** Built UI with its index.html. */
  readonly uiDirectory: string;
  /** Documentation that agents may read. */
  readonly documentationDirectory: string;
  /** Tests replace services that need the disk or a network. */
  readonly runtime?: Partial<RuntimeOptions>;
};

/**
 * Starts Chartdesk and resolves once it accepts requests. Every request and
 * WebSocket passes `checkAccess` first. `close` ends connections, services and
 * agents, then unlocks the home folder; calling it again returns the same promise.
 * Throws, with everything released, when the folder or port is in use.
 * @example const server = await startServer({ config, uiDirectory, documentationDirectory });
 */
export async function startServer({
  config,
  uiDirectory,
  documentationDirectory,
  runtime: overrides,
}: ServerOptions): Promise<{ close: () => Promise<void> }> {
  const { home, host, port, publicUrl } = config;
  // Loading the key also creates the home folder, closed to other users.
  const key = await loadCredentialKey(join(home, "credential.key"));
  const unlock = lockHome(home);
  const runtime = makeRuntime({
    home,
    credentialEncryption: jweEncryption(key),
    profiles: { documentationDirectory },
    // An agent program is downloaded when the user connects it, not before.
    models: { installOnStartup: false },
    integrations: {
      integrations: [{ id: TRADINGVIEW.integrationID, name: "TradingView" }],
      methods: [TRADINGVIEW],
    },
    ...overrides,
  });
  const handleApi = createRequestHandler(runtime);

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    const access = checkAccess(request, "http", publicUrl);
    if (access.type === "redirect")
      response.writeHead(302, { Location: access.location }).end();
    else if (access.type === "refuse")
      response
        .writeHead(403, { "Content-Type": "text/plain; charset=utf-8" })
        .end(access.reason);
    else if (request.url?.startsWith("/trpc/")) handleApi(request, response);
    else await serveAsset(uiDirectory, publicUrl, request, response);
  };
  const server = createServer((request, response) => {
    answer(request, response).catch((cause: unknown) => {
      console.error(cause);
      if (response.headersSent) response.destroy();
      else response.writeHead(500).end();
    });
  });

  let hose: HoseServer<{ runtime: typeof runtime }> | undefined;
  const release = async () => {
    try {
      hose?.dispose();
    } finally {
      try {
        if (server.listening) {
          const closed = once(server, "close");
          server.close();
          server.closeAllConnections();
          await closed;
        }
      } finally {
        await runtime.dispose().finally(unlock);
      }
    }
  };
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= release());

  try {
    await runtime.context();
    server.listen(port, host);
    await once(server, "listening").catch((cause: NodeJS.ErrnoException) => {
      throw cause.code === "EADDRINUSE"
        ? new Error(
            `Port ${port} is already in use. Stop the other program, or set CHARTDESK_PORT to another port.`,
          )
        : cause;
    });
    // Attached after listening: the WebSocket server turns a listen error into a crash.
    hose = new HoseServer({
      server,
      path: "/hose",
      router: hoseRouter,
      createContext: () => ({ runtime }),
      authorize: (request) =>
        checkAccess(request, "websocket", publicUrl).type === "allow",
    });
  } catch (cause) {
    await close();
    throw cause;
  }
  return { close };
}

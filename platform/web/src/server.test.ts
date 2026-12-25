// Purpose: Verify the running server: UI, API, WebSocket, refused requests, start and stop.

import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request, type IncomingHttpHeaders } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTRPCClient, httpLink } from "@trpc/client";
import type { AppRouter } from "@openchart/server/contract";
import { ConfigProvider } from "effect";
import { afterEach, beforeEach, expect, test } from "vitest";
import WebSocket from "ws";

import { startServer } from "./server";

let directory: string;
let port: number;
const running: { close: () => Promise<void> }[] = [];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "chartdesk-server-"));
  await mkdir(join(directory, "ui/assets"), { recursive: true });
  await writeFile(join(directory, "ui/index.html"), "<html>Chartdesk</html>");
  await writeFile(join(directory, "ui/assets/app.js"), "export {};");
  await writeFile(join(directory, "secret.txt"), "secret");
  port = await freePort();
});
afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
  await rm(directory, { recursive: true, force: true });
});

async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return port;
}

async function start(options: { port?: number; home?: string } = {}) {
  const at = options.port ?? port;
  const server = await startServer({
    config: {
      host: "127.0.0.1",
      port: at,
      publicUrl: `http://127.0.0.1:${at}`,
      home: options.home ?? join(directory, "home"),
    },
    uiDirectory: join(directory, "ui"),
    documentationDirectory: join(directory, "docs"),
    runtime: { config: ConfigProvider.fromUnknown({}) },
  });
  running.push(server);
  return server;
}

/** Sends exactly these headers; fetch would replace Host. */
async function send(
  path: string,
  { method = "GET", headers = {} as IncomingHttpHeaders, body = "" } = {},
) {
  const outgoing = request({ port, host: "127.0.0.1", path, method, headers });
  outgoing.end(body);
  const [response] = await once(outgoing, "response");
  let text = "";
  for await (const chunk of response) text += chunk;
  return { status: response.statusCode, headers: response.headers, text };
}

/** Resolves to "open" or the refusing HTTP status. */
async function connect(headers: Record<string, string>) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/hose`, { headers });
  const answer = await new Promise<string | number | undefined>((resolve) => {
    socket.on("open", () => resolve("open"));
    socket.on("unexpected-response", (_request, response) => {
      response.resume();
      resolve(response.statusCode);
    });
    socket.on("error", () => {});
  });
  return { socket, answer };
}

test("serves the UI, the API and the WebSocket on one address", async () => {
  await start();
  const page = await send("/app/settings", {
    headers: { accept: "text/html" },
  });
  expect(page).toMatchObject({ status: 200, text: "<html>Chartdesk</html>" });
  expect(page.headers).toMatchObject({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
  });
  const policy = page.headers["content-security-policy"];
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain(`ws://127.0.0.1:${port}`);

  const script = await send("/assets/app.js");
  expect(script).toMatchObject({ status: 200, text: "export {};" });
  expect(script.headers).toMatchObject({
    "content-type": "text/javascript; charset=utf-8",
    "cache-control": "public, max-age=31536000, immutable",
  });
  expect(await send("/assets/app.js", { method: "HEAD" })).toMatchObject({
    status: 200,
    text: "",
  });
  for (const path of [
    "/assets/missing.js",
    "/..%2fsecret.txt",
    "/../secret.txt",
  ])
    expect(
      await send(path, { headers: { accept: "text/html" } }),
    ).toMatchObject({ status: 404, text: "Not found" });

  const client = createTRPCClient<AppRouter>({
    links: [httpLink({ url: `http://127.0.0.1:${port}/trpc` })],
  });
  expect(await client.echo.query({ message: "hello" })).toEqual({
    message: "hello",
  });
  const { socket, answer } = await connect({
    origin: `http://127.0.0.1:${port}`,
  });
  expect(answer).toBe("open");
  socket.terminate();
});

test("other websites reach neither the API, the WebSocket nor the pages", async () => {
  await start();
  const client = createTRPCClient<AppRouter>({
    links: [httpLink({ url: `http://127.0.0.1:${port}/trpc` })],
  });
  const before = await client.resources.workspace.list.query({});
  const folder = join(directory, "studies");
  await mkdir(folder);
  const own = `127.0.0.1:${port}`;
  const foreign: IncomingHttpHeaders[] = [
    { host: "evil.example" },
    { host: own, origin: "https://evil.example" },
    { host: own, "sec-fetch-site": "cross-site" },
  ];
  const read = `/trpc/workspace.read?input=${encodeURIComponent(
    JSON.stringify({ workspaceId: before.items[0]!.id, path: "a.md" }),
  )}`;
  for (const headers of foreign) {
    expect((await send("/", { headers })).status).toBe(403);
    expect((await send(read, { headers })).status).toBe(403);
    const change = await send("/trpc/resources.workspace.register", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ root: folder }),
    });
    expect(change.status).toBe(403);
  }
  expect(await client.resources.workspace.list.query({})).toEqual(before);
  // The same change from Chartdesk's own page works, so only the check refused it.
  expect(
    await client.resources.workspace.register.mutate({ root: folder }),
  ).toMatchObject({ root: folder });

  expect((await connect({ origin: "https://evil.example" })).answer).toBe(401);
  expect((await connect({})).answer).toBe(401);
  expect(
    await send("/app?a=1", { headers: { host: `localhost:${port}` } }),
  ).toMatchObject({
    status: 302,
    headers: { location: `http://127.0.0.1:${port}/app?a=1` },
  });
});

test("closing ends open connections and frees the port and the home folder", async () => {
  const server = await start();
  const { socket } = await connect({ origin: `http://127.0.0.1:${port}` });
  const ended = once(socket, "close");
  await Promise.all([server.close(), server.close()]);
  await ended;
  await expect(send("/")).rejects.toMatchObject({ code: "ECONNREFUSED" });
  await start();
  expect((await send("/")).status).toBe(200);
});

test("a second server for the same home folder is refused, and the first keeps running", async () => {
  await start();
  await expect(start({ port: await freePort() })).rejects.toThrow(
    "already running with the folder",
  );
  expect((await send("/")).status).toBe(200);
});

test("a used port is reported, and the home folder is free again", async () => {
  const other = createServer().listen(port, "127.0.0.1");
  await once(other, "listening");
  await expect(start()).rejects.toThrow(`Port ${port} is already in use`);
  await new Promise((done) => other.close(done));
  await start();
  expect((await send("/")).status).toBe(200);
});

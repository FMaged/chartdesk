// Purpose: Run a finished build away from the source code and use everything it ships,
// with recorded market data and no other outside service.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, cp, mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTRPCClient, httpLink } from "@trpc/client";
import WebSocket from "ws";
import type { AppRouter } from "@openchart/server/contract";

import { checkBrowser } from "./browser.ts";

const dist = join(import.meta.dirname, "../dist");
await access(join(dist, "server/main.js"));
const root = await mkdtemp(join(tmpdir(), "chartdesk-smoke-"));
const application = join(root, "chartdesk");
await cp(dist, application, { recursive: true });
const port = await freePort();
const url = `http://127.0.0.1:${port}`;
// A clean environment and home: neither this checkout nor the user's agent logins.
const child = spawn(
  process.execPath,
  [
    "--import",
    join(import.meta.dirname, "recorded-services.ts"),
    join(application, "server/main.js"),
  ],
  {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      HOME: root,
      CHARTDESK_HOME: join(root, "home"),
      CHARTDESK_PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let log = "";
const exited = once(child, "exit");
const deadline = setTimeout(() => child.kill("SIGKILL"), 180_000);
try {
  await new Promise<void>((resolve, reject) => {
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (data) => {
        log += String(data);
        if (log.includes(`Open ${url}`)) resolve();
      });
    void exited.then(() => reject(new Error("The server did not start")));
  });
  await checkServer();
  await checkBrowser(url, join(import.meta.dirname, "../test-results"));
  child.kill("SIGTERM");
  assert.deepEqual(await exited, [0, null], "The server must stop cleanly");
  assert.doesNotMatch(log, /FORBIDDEN ADDRESS/);
  console.log("The build works away from the source code.");
} catch (cause) {
  console.error(log);
  throw cause;
} finally {
  clearTimeout(deadline);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
    await exited;
  }
  await rm(root, { recursive: true, force: true });
}

async function checkServer() {
  const client = createTRPCClient<AppRouter>({
    links: [httpLink({ url: `${url}/trpc` })],
  });
  // Sample content.
  const dashboards = await client.resources.dashboard.list.query({});
  assert.equal(dashboards.items[0]?.name, "Bitcoin");

  // Tea with its library, and the built-in indicators.
  const workspaceId = await client.resources.workspace.getDefault.query();
  await client.workspace.write.mutate({
    workspaceId,
    path: "smoke.tea",
    expected: null,
    text: 'import geometry\nemit "average" ta.sma(close, 3)\n',
  });
  const study = await client.tea.compile.mutate({
    workspaceId,
    path: "smoke.tea",
  });
  await client.tea.dispose.mutate({ id: study.id });
  const indicators = await client.indicators.list.query();
  assert(indicators.length > 0);
  for (const { id } of indicators) {
    const source = await client.indicators.install.mutate({ id });
    const indicator = await client.tea.compile.mutate(source);
    await client.tea.dispose.mutate({ id: indicator.id });
  }

  // TypeScript with the generated declarations of workflows and widgets.
  await client.agent.buildCommand.mutate({
    command: "best-of-n",
    arguments: "2 Research",
  });
  await client.workspace.write.mutate({
    workspaceId,
    path: "widgets/smoke.widget.tsx",
    expected: null,
    text: [
      'import { Button, defineWidget } from "@openchart/widget";',
      "const Smoke = () => <Button>Smoke</Button>;",
      'export default defineWidget({ kind: "smoke", title: "Smoke", Component: Smoke });',
    ].join("\n"),
  });
  const widget = await client.resources.custom_widget.save.mutate({
    workspaceId,
    path: "widgets/smoke.widget.tsx",
  });
  assert.equal(widget.kind, "smoke");

  await checkLivePrices();

  // Guides for agents.
  for (const file of [
    "tea/introduction.md",
    "tea-lib/ta.tea",
    "openchart/widget.md",
  ])
    await access(join(application, "docs", file));
}

/** Subscribes to daily Bitcoin prices, and waits for the history and two updates. */
async function checkLivePrices() {
  const request = {
    provider: "binance",
    listing: {
      symbol: "BTCUSDT",
      name: "BTC / USDT",
      class: "crypto",
      venue: "Binance",
      currency: "USDT",
    },
    resolution: "1d",
    session: "24h",
    adjustment: "raw",
    from: Date.now() - 30 * 86_400_000,
    to: "now",
    countBack: 30,
  };
  const socket = new WebSocket(`${url.replace("http", "ws")}/hose`, {
    headers: { origin: url },
  });
  try {
    await once(socket, "open");
    socket.send(
      JSON.stringify({
        type: "open",
        id: "prices",
        body: { type: "bars.open", request },
      }),
    );
    for (const type of ["snapshot", "updates", "updates"]) {
      const [message] = await once(socket, "message");
      const { body } = JSON.parse(String(message)) as {
        body?: { type: string };
      };
      assert.equal(body?.type, type, String(message).slice(0, 300));
    }
  } finally {
    socket.terminate();
  }
}

async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return port;
}

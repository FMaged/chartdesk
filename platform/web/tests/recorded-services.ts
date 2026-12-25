// Purpose: Loaded into the tested server before it starts: answers its outside requests from recordings.

import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";
import tls from "node:tls";
import { WebSocketServer } from "ws";

/** Services the server may contact; smoke.ts fails when it reads FORBIDDEN ADDRESS. */
const allowedHosts = [
  "data-api.binance.vision",
  "data-stream.binance.vision",
  "api.binance.com",
  "stream.binance.com",
  "query1.finance.yahoo.com",
  "models.dev",
  "icons.duckduckgo.com",
];

const { bars } = JSON.parse(
  readFileSync(
    new URL(
      "../../../app/src/features/chart/assets/market-examples/btcusdt-2024-1d.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as { bars: [number, number, number, number, number, number][] };
const minute = 60_000;
const durations: Record<string, number> = {
  "1m": minute,
  "5m": 5 * minute,
  "15m": 15 * minute,
  "30m": 30 * minute,
  "1h": 60 * minute,
  "4h": 240 * minute,
  "1d": 1440 * minute,
};

/** The recorded days repeat, so that the newest one is always the current bar. */
function recordedBar(bucket: number, duration: number) {
  const age = Math.floor(Date.now() / duration) - bucket;
  const index = bars.length - 1 - (age % bars.length);
  return bars[index]!;
}

function klines(query: URLSearchParams): unknown[] | undefined {
  const duration = durations[query.get("interval") ?? ""];
  if (query.get("symbol") !== "BTCUSDT" || !duration) return undefined;
  const limit = Number(query.get("limit") ?? 500);
  const end = Math.min(Number(query.get("endTime") ?? Infinity), Date.now());
  const last = Math.floor(end / duration);
  const start = query.get("startTime");
  const first =
    start === null ? last - limit + 1 : Math.ceil(Number(start) / duration);
  const rows: unknown[] = [];
  for (let at = first; at <= last && rows.length < limit; at++) {
    const [, open, high, low, close, volume] = recordedBar(at, duration);
    const prices = [open, high, low, close, volume].map(String);
    const from = at * duration;
    rows.push([from, ...prices, from + duration - 1, "1", 1, "1", "1", "0"]);
  }
  return rows;
}

function recordedAnswer(url: URL): unknown {
  if (url.hostname === "models.dev") return {};
  if (url.hostname.includes("binance"))
    switch (url.pathname) {
      case "/api/v3/ping":
        return {};
      case "/api/v3/klines":
        return klines(url.searchParams);
      case "/api/v3/exchangeInfo":
        return {
          symbols: [
            {
              symbol: "BTCUSDT",
              baseAsset: "BTC",
              quoteAsset: "USDT",
              status: "TRADING",
              isSpotTradingAllowed: true,
            },
          ],
        };
    }
  return undefined;
}

globalThis.fetch = (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!allowedHosts.includes(url.hostname)) {
    console.error(`FORBIDDEN ADDRESS: ${url.origin}`);
    return Promise.reject(new TypeError("Blocked by the test"));
  }
  const answer = recordedAnswer(url);
  if (answer !== undefined) return Promise.resolve(Response.json(answer));
  console.error(`No recording: ${url.href}`);
  return Promise.resolve(new Response(null, { status: 503 }));
};

// Binance's live prices: `ws` connects through tls.connect, which leads here instead.
const live = createServer().listen(0, "127.0.0.1").unref();
new WebSocketServer({ server: live }).on("connection", (socket, request) => {
  const [, symbol, interval] =
    /^\/ws\/(\w+)@kline_(\w+)$/.exec(request.url ?? "") ?? [];
  const duration = durations[interval ?? ""];
  if (!symbol || !duration) return socket.close();
  let tick = 0;
  const timer = setInterval(() => {
    const bucket = Math.floor(Date.now() / duration);
    const [, open, high, low, close, volume] = recordedBar(bucket, duration);
    // The price keeps moving a little, inside the recorded bar.
    const price = Math.max(low, close - (++tick % 10));
    socket.send(
      JSON.stringify({
        e: "kline",
        E: Date.now(),
        s: symbol.toUpperCase(),
        k: {
          t: bucket * duration,
          s: symbol.toUpperCase(),
          i: interval,
          o: String(open),
          h: String(high),
          l: String(low),
          c: String(price),
          v: String(volume),
          n: tick,
          x: false,
        },
      }),
    );
  }, 500);
  socket.on("close", () => clearInterval(timer));
});
tls.connect = ((options: tls.ConnectionOptions) => {
  const host = options.host ?? "";
  if (!allowedHosts.includes(host)) console.error(`FORBIDDEN ADDRESS: ${host}`);
  // A forbidden address leads to a closed port.
  const port = /^(data-)?stream\.binance\./.test(host)
    ? (live.address() as AddressInfo).port
    : 1;
  return connect(port, "127.0.0.1");
}) as typeof tls.connect;

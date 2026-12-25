// Purpose: Verify that only Chartdesk's own pages, and direct visits, reach the server.

import type { IncomingHttpHeaders } from "node:http";
import { expect, test } from "vitest";

import { checkAccess } from "./access";

const publicUrl = "http://127.0.0.1:4400";
const own = { host: "127.0.0.1:4400" };
const read = "/trpc/workspace.read?input=%7B%7D";
const register = "/trpc/resources.workspace.register";

const http = (method: string, url: string, headers: IncomingHttpHeaders) =>
  checkAccess({ method, url, headers }, "http", publicUrl);
const socket = (headers: IncomingHttpHeaders) =>
  checkAccess({ method: "GET", url: "/hose", headers }, "websocket", publicUrl);

test.each<[string, string, string, IncomingHttpHeaders]>([
  ["a typed address", "GET", "/", { "sec-fetch-site": "none" }],
  ["a page file", "GET", "/a.js", { "sec-fetch-site": "same-origin" }],
  ["an API read", "GET", read, { "sec-fetch-site": "same-origin" }],
  [
    "an API change",
    "POST",
    register,
    { origin: publicUrl, "sec-fetch-site": "same-origin" },
  ],
  ["a local program without browser headers", "GET", read, {}],
])("allows %s", (_name, method, url, headers) => {
  expect(http(method, url, { ...own, ...headers })).toEqual({ type: "allow" });
});

// Each header alone must be enough, because browsers do not always send both.
const foreign: [string, IncomingHttpHeaders][] = [
  ["another website", { origin: "https://evil.example" }],
  ["a page without an address", { origin: "null" }],
  ["another port", { origin: "http://127.0.0.1:5000" }],
  ["the same address with https", { origin: "https://127.0.0.1:4400" }],
  ["a longer look-alike address", { origin: `${publicUrl}.evil.example` }],
  ["a cross-site request", { "sec-fetch-site": "cross-site" }],
  ["a same-site request", { "sec-fetch-site": "same-site" }],
];
test.each(foreign)("refuses %s everywhere", (_name, headers) => {
  const refused = {
    type: "refuse",
    reason: expect.stringContaining("another"),
  };
  expect(http("GET", "/", { ...own, ...headers })).toEqual(refused);
  expect(http("GET", read, { ...own, ...headers })).toEqual(refused);
  expect(http("POST", register, { ...own, ...headers })).toEqual(refused);
  expect(http("OPTIONS", register, { ...own, ...headers })).toEqual(refused);
  expect(socket({ ...own, origin: publicUrl, ...headers })).toEqual(refused);
});

test.each([
  undefined,
  "",
  "evil.example",
  "evil.example:4400",
  "127.0.0.1",
  "127.0.0.1:5000",
  "127.0.0.1:4400.evil.example",
  "localhost.evil.example:4400",
])("refuses the wrong Host %s everywhere", (host) => {
  for (const access of [
    http("GET", "/", { host }),
    http("GET", read, { host }),
    http("POST", register, { host, origin: publicUrl }),
    socket({ host, origin: publicUrl }),
  ])
    expect(access).toEqual({
      type: "refuse",
      reason: expect.stringContaining(publicUrl),
    });
});

test("a WebSocket needs Chartdesk's own Origin", () => {
  expect(socket({ ...own, origin: publicUrl })).toEqual({ type: "allow" });
  expect(socket(own)).toMatchObject({ type: "refuse" });
});

test.each(["localhost:4400", "LOCALHOST:4400", "localhost"])(
  "sends pages for %s to the public address, but never the API",
  (host) => {
    expect(http("GET", "/app/settings?tab=1", { host })).toEqual({
      type: "redirect",
      location: `${publicUrl}/app/settings?tab=1`,
    });
    expect(http("GET", "//evil.example/", { host })).toEqual({
      type: "redirect",
      location: `${publicUrl}//evil.example/`,
    });
    for (const access of [
      http("GET", read, { host }),
      http("GET", "/hose", { host }),
      http("POST", register, { host, origin: "http://localhost:4400" }),
      http("POST", "/", { host }),
      http("GET", "http://evil.example/", { host }),
      http("GET", "@evil.example/", { host }),
      socket({ host, origin: "http://localhost:4400" }),
    ])
      expect(access).toMatchObject({ type: "refuse" });
  },
);

test("a public address behind a proxy is checked the same way", () => {
  const lab = "https://chartdesk.lab.example";
  const visit = (headers: IncomingHttpHeaders) =>
    checkAccess({ method: "GET", url: "/", headers }, "http", lab).type;
  expect(visit({ host: "chartdesk.lab.example", origin: lab })).toBe("allow");
  expect(visit({ host: "Chartdesk.lab.example" })).toBe("allow");
  expect(visit({ host: "127.0.0.1:4400" })).toBe("refuse");
  expect(visit({ host: "localhost:4400" })).toBe("redirect");
});

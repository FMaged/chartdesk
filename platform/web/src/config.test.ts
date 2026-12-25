// Purpose: Verify the web server's default settings and that wrong values are refused by name.

import { homedir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

import { readConfig } from "./config";

test("without settings, Chartdesk runs on this computer only", () => {
  const defaults = {
    host: "127.0.0.1",
    port: 4400,
    publicUrl: "http://127.0.0.1:4400",
    home: join(homedir(), ".chartdesk"),
  };
  expect(readConfig({})).toEqual(defaults);
  expect(
    readConfig({
      CHARTDESK_HOST: "",
      CHARTDESK_PORT: "",
      CHARTDESK_PUBLIC_URL: "",
      CHARTDESK_HOME: "",
    }),
  ).toEqual(defaults);
});

test("the public address follows the host and port unless it is set", () => {
  expect(readConfig({ CHARTDESK_PORT: "5000" }).publicUrl).toBe(
    "http://127.0.0.1:5000",
  );
  expect(readConfig({ CHARTDESK_HOST: "::1" }).publicUrl).toBe(
    "http://[::1]:4400",
  );
  expect(
    readConfig({ CHARTDESK_PUBLIC_URL: "https://Chartdesk.lab.example/" }),
  ).toMatchObject({
    host: "127.0.0.1",
    publicUrl: "https://chartdesk.lab.example",
  });
});

test.each(["0.0.0.0", "::", "192.168.1.10", "localhost", "chartdesk.lab"])(
  "refuses to listen on %s",
  (host) => {
    expect(() => readConfig({ CHARTDESK_HOST: host })).toThrow(
      /^CHARTDESK_HOST .*only listens on this computer/,
    );
  },
);

test.each(["0", "65536", "-1", "80.5", "1e3", " 4400", "http"])(
  "refuses port %j",
  (port) => {
    expect(() => readConfig({ CHARTDESK_PORT: port })).toThrow(
      /^CHARTDESK_PORT /,
    );
  },
);

test.each([
  "127.0.0.1:4400",
  "ftp://127.0.0.1",
  "http://127.0.0.1:4400/app",
  "http://127.0.0.1:4400/?a=1",
  "http://127.0.0.1:4400/#a",
  "http://me:secret@127.0.0.1:4400",
])("refuses public address %s", (url) => {
  expect(() => readConfig({ CHARTDESK_PUBLIC_URL: url })).toThrow(
    /^CHARTDESK_PUBLIC_URL /,
  );
});

test.each(["chartdesk", "./data", "~/chartdesk"])(
  "refuses home folder %s",
  (home) => {
    expect(() => readConfig({ CHARTDESK_HOME: home })).toThrow(
      /^CHARTDESK_HOME /,
    );
  },
);

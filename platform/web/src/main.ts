// Purpose: Start Chartdesk as a program and stop it cleanly.

import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { join } from "node:path";
import { Agent, setGlobalDispatcher } from "undici";

import { readConfig } from "./config";
import { installSampleContent } from "./onboarding/content";
import { startServer } from "./server";

// Node gives up on each address after 250 ms, less than a round trip to distant
// hosts such as Binance (~260 ms), so new connections tried them all; 1 s still
// skips a dead one.
setDefaultAutoSelectFamilyAttemptTimeout(1_000);
// Node's fetch drops a connection after 4 s idle unless the server sends a
// Keep-Alive hint; Yahoo and Binance send none and keep it 60-170 s.
setGlobalDispatcher(new Agent({ keepAliveTimeout: 30_000 }));

async function main() {
  const config = readConfig(process.env);
  await installSampleContent(config.home);
  // The build puts this program into dist/server, beside dist/ui and dist/docs.
  const server = await startServer({
    config,
    uiDirectory: join(import.meta.dirname, "../ui"),
    documentationDirectory: join(import.meta.dirname, "../docs"),
  });
  console.log(`Chartdesk is ready. Open ${config.publicUrl}`);

  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, () => {
      // A second signal stops at once, in case something hangs.
      if (stopping) process.exit(1);
      stopping = true;
      console.log("Chartdesk is stopping.");
      server.close().then(() => process.exit(0), fail);
    });
}

function fail(cause: unknown) {
  console.error("Chartdesk failed:", cause);
  process.exit(1);
}

main().catch(fail);

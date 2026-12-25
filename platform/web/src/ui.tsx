// Purpose: Open the shared app in a browser, connected to the server that sent the page.

import type { PropsWithChildren } from "react";

import { prepareFirstVisit } from "./first-visit";

/** There is no login; a later one wraps the app here. */
function NoAccount({ children }: PropsWithChildren) {
  return <>{children}</>;
}

prepareFirstVisit(window);
// App modules read the storage and the address as they load, so they load after this.
void import("@openchart/app/bootstrap").then(({ bootstrap }) =>
  // A browser cannot open or show local files, so the host offers nothing.
  bootstrap({ origin: location.origin }, NoAccount, {}),
);

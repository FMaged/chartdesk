// Purpose: Define the operations the host around the app supplies.
import { createContext, useContext } from "react";

/**
 * What the host can do for the app. A browser cannot open or show local files, so
 * the UI hides those actions when they are missing.
 */
export type AppHost = {
  /** Opens a single-folder picker; cancellation returns null and failures reject. */
  pickDirectory: () => Promise<string | null>;
  /** Opens an absolute local path with the system's default app; failures reject. */
  openPath?: (path: string) => Promise<void>;
  /** Shows an absolute local path selected in the system file manager; failures reject. */
  revealPath?: (path: string) => Promise<void>;
};

const AppHostContext = createContext<AppHost | undefined>(undefined);

/**
 * Shares the host's operations throughout the app without owning state.
 * @example <AppHostProvider value={host}>{children}</AppHostProvider>
 */
export const AppHostProvider = AppHostContext.Provider;

/**
 * Reads the host operations supplied at the app entry; throws without its provider.
 * @example const { pickDirectory } = useAppHost();
 */
export function useAppHost(): AppHost {
  const host = useContext(AppHostContext);
  if (!host) throw new Error("useAppHost requires AppHostProvider");
  return host;
}

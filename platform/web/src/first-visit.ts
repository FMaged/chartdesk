// Purpose: Open the sample dashboard and its tour on the first visit in a browser.

import view from "./onboarding/view.json";

/**
 * Prepares a browser that has never opened Chartdesk: saves the sample chart's view
 * and the tour's start, then opens the sample dashboard unless the address already
 * names a page. Later visits change nothing. Call it before the app's code loads,
 * because that reads the storage and the address at once.
 * @example prepareFirstVisit(window);
 */
export function prepareFirstVisit({
  localStorage,
  location,
  history,
}: Pick<Window, "localStorage" | "location" | "history">): void {
  // The tour's progress stays saved after the tour, so it marks every later visit.
  if (localStorage.getItem("local:onboarding") !== null) return;
  for (const [key, value] of Object.entries(view.localStorage))
    if (localStorage.getItem(key) === null)
      localStorage.setItem(key, JSON.stringify(value));
  if (location.pathname === "/") history.replaceState(null, "", view.path);
}

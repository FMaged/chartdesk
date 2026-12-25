// Purpose: Verify that only a browser's first visit gets the sample dashboard and tour.

import { expect, test, vi } from "vitest";

import { prepareFirstVisit } from "./first-visit";
import view from "./onboarding/view.json";

function browser(pathname: string, saved: Record<string, string> = {}) {
  const storage = new Map(Object.entries(saved));
  const replaceState = vi.fn();
  const visit = () =>
    prepareFirstVisit({
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
      location: { pathname },
      history: { replaceState },
    } as unknown as Window);
  return { storage, replaceState, visit };
}

test("the first visit saves the sample view and opens its dashboard", () => {
  const { storage, replaceState, visit } = browser("/");
  visit();
  expect(
    Object.fromEntries(
      [...storage].map(([key, value]) => [key, JSON.parse(value)]),
    ),
  ).toEqual(view.localStorage);
  expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", view.path);
  // Nothing changes on the next visit.
  const saved = new Map(storage);
  visit();
  expect(storage).toEqual(saved);
  expect(replaceState).toHaveBeenCalledOnce();
});

test("a first visit to a page stays on that page", () => {
  const { storage, replaceState, visit } = browser("/app/settings/interface");
  visit();
  expect(storage.size).toBeGreaterThan(0);
  expect(replaceState).not.toHaveBeenCalled();
});

test("a browser that finished the tour keeps its own values", () => {
  const saved = { "local:onboarding": '{"state":{"seen":[]},"version":1}' };
  const { storage, replaceState, visit } = browser("/", saved);
  visit();
  expect(Object.fromEntries(storage)).toEqual(saved);
  expect(replaceState).not.toHaveBeenCalled();
});

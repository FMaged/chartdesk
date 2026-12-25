// Purpose: Verify the starter workflow opens with its agent page, explains each page once, opens the next one on Next, finishes, and reads saved progress safely.
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Link, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import { expect, test, vi } from "vitest";

// Load the lazy card up front: its first import can outlast a query timeout.
import "@openchart/app/app/trellis/corner-card";
import { OnboardingHost } from "@openchart/app/app/trellis/host";
import { useOnboardingProgress } from "@openchart/app/app/trellis/progress";
import type { OnboardingPageProps } from "@openchart/app/app/trellis/views";
import type { AppTransport } from "@openchart/app/lib/transport/transport";

// The page has its own tests; here it only needs to hand back control.
const transport = {} as AppTransport;
vi.mock(
  "@openchart/app/app/trellis/workflows/starter/connect-agents-page",
  () => ({
    ConnectAgentsPage: ({ transport: given, onDone }: OnboardingPageProps) => (
      <div role="dialog" aria-label="Connect your agent">
        {given === transport ? (
          <button onClick={onDone}>Skip for now</button>
        ) : null}
      </div>
    ),
  }),
);
const dashboard = "/app/dashboards/dsh_88JOx0yX7TH65p";
const session = "/app/sessions/ses_rrbFx6CsSf2Xk8";
const alert = "/app/alerts/rules/alr_88PH5QdFSkCg4R";

function Page() {
  return <output aria-label="Page">{useLocation().pathname}</output>;
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: (
          <>
            <Page />
            <Link to="/app/feed">Feed</Link>
            <Link to="/app/watchlist">Watchlist</Link>
            <OnboardingHost transport={transport} />
          </>
        ),
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
}

const page = () => screen.getByRole("status", { name: "Page" });

test("the agent page opens first wherever the user is, then the tour starts", async () => {
  const user = userEvent.setup();
  useOnboardingProgress.setState({ workflow: "starter", seen: [] });
  renderAt(session);

  await screen.findByRole("dialog", { name: "Connect your agent" });
  await user.click(screen.getByRole("button", { name: "Skip for now" }));
  expect(page()).toHaveTextContent(dashboard);
  expect(
    await screen.findByRole("dialog", {
      name: "Watch the market from your dashboard",
    }),
  ).toHaveTextContent("1 of 5");
  expect(useOnboardingProgress.getState().seen).toEqual([0]);
});

test("Next opens each next page until the workflow finishes", async () => {
  const user = userEvent.setup();
  useOnboardingProgress.setState({ workflow: "starter", seen: [0] });
  renderAt(dashboard);

  expect(
    await screen.findByRole("dialog", {
      name: "Watch the market from your dashboard",
    }),
  ).toHaveTextContent("1 of 5");
  // The chart cards follow on the same dashboard.
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(page()).toHaveTextContent(dashboard);
  expect(
    await screen.findByRole("dialog", { name: "Make the chart yours" }),
  ).toHaveTextContent("2 of 5");

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(page()).toHaveTextContent(dashboard);
  expect(
    await screen.findByRole("dialog", {
      name: "Ask the Agent for an indicator",
    }),
  ).toHaveTextContent("3 of 5");

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(page()).toHaveTextContent(session);
  expect(
    screen.getByRole("dialog", { name: "All your agents, in one place" }),
  ).toHaveTextContent("4 of 5");

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(page()).toHaveTextContent(alert);
  expect(
    screen.getByRole("dialog", { name: "Alerts put agents to work" }),
  ).toHaveTextContent("5 of 5");

  await user.click(screen.getByRole("button", { name: "Done" }));

  expect(page()).toHaveTextContent(alert);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(useOnboardingProgress.getState()).toMatchObject({
    workflow: undefined,
    seen: [],
  });
});

test("leaving a page counts as seeing it", async () => {
  const user = userEvent.setup();
  useOnboardingProgress.setState({ workflow: "starter", seen: [0] });
  renderAt(alert);

  await screen.findByRole("dialog", { name: "Alerts put agents to work" });
  await user.click(screen.getByRole("link", { name: "Feed" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(useOnboardingProgress.getState().seen).toEqual([0, 5]);
});

test("Next out of order opens the first unseen step", async () => {
  const user = userEvent.setup();
  useOnboardingProgress.setState({ workflow: "starter", seen: [0] });
  renderAt(session);

  await user.click(await screen.findByRole("button", { name: "Next" }));
  expect(page()).toHaveTextContent(dashboard);
});

test("saved progress drops a workflow this build no longer has", async () => {
  localStorage.setItem(
    "local:onboarding",
    JSON.stringify({ state: { workflow: "retired", seen: [0] }, version: 1 }),
  );
  await act(() => useOnboardingProgress.persist.rehydrate());
  expect(useOnboardingProgress.getState().workflow).toBeUndefined();
});

test("saved progress keeps its seen steps", async () => {
  localStorage.setItem(
    "local:onboarding",
    JSON.stringify({
      state: { workflow: "starter", seen: [0, 1, 2, 3] },
      version: 1,
    }),
  );
  await act(() => useOnboardingProgress.persist.rehydrate());
  expect(useOnboardingProgress.getState()).toMatchObject({
    workflow: "starter",
    seen: [0, 1, 2, 3],
  });

  // A finished tour stays finished.
  localStorage.setItem(
    "local:onboarding",
    JSON.stringify({ state: { seen: [] }, version: 1 }),
  );
  await act(() => useOnboardingProgress.persist.rehydrate());
  expect(useOnboardingProgress.getState()).toMatchObject({
    workflow: undefined,
    seen: [],
  });
});

test("a completed Pine conversion offer is not repeated", async () => {
  localStorage.setItem(
    "local:onboarding",
    JSON.stringify({
      state: { seen: [], started: ["pine-conversion"] },
      version: 1,
    }),
  );
  await act(() => useOnboardingProgress.persist.rehydrate());
  useOnboardingProgress.getState().startOnce("pine-conversion");
  expect(useOnboardingProgress.getState()).toMatchObject({
    workflow: undefined,
    seen: [],
    started: ["pine-conversion"],
  });
});

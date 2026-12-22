import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "../app/App";
import { appRoutes } from "../app/router";
import {
  establishAuthenticatedSession,
  mockAuthenticatedFetch,
} from "./testAuth";

async function renderAppAt(path: string) {
  establishAuthenticatedSession();
  mockAuthenticatedFetch();
  const router = createMemoryRouter(appRoutes, {
    initialEntries: [path],
  });
  render(<App router={router} />);
  await waitFor(() => {
    expect(
      screen.queryByRole("heading", {
        level: 1,
        name: "Checking your session",
      }),
    ).not.toBeInTheDocument();
  });
  return router;
}

const pageCases = [
  ["/", "Operations Dashboard"],
  ["/reports", "Report Queue"],
  ["/reports/report-123", "Report Details"],
  ["/investigations", "Investigation Workspace"],
  ["/cases", "Case Management"],
  ["/cases/case-456", "Case Details"],
  ["/moderation", "Moderation History"],
] as const;

describe("application routes", () => {
  it.each(pageCases)("renders %s with heading %s", async (path, heading) => {
    await renderAppAt(path);

    expect(
      screen.getByRole("heading", { level: 1, name: heading }),
    ).toBeInTheDocument();
  });

  it("shows an invalid report ID state for non-numeric detail routes", async () => {
    await renderAppAt("/reports/report-123");

    expect(
      screen.getByRole("heading", { level: 2, name: "Invalid report ID" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The report address must contain a positive whole-number report ID.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to Report Queue" }),
    ).toHaveAttribute("href", "/reports");
    expect(
      screen.queryByText(/route parameter "report-123"/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/No backend report data is loaded/),
    ).not.toBeInTheDocument();
  });

  it("loads report details and both user profiles through the app shell", async () => {
    await renderAppAt("/reports/101");

    const summary = await screen.findByRole("region", {
      name: "Report information",
    });
    expect(within(summary).getByText("101")).toBeInTheDocument();
    expect(within(summary).getByText("harassment")).toBeInTheDocument();
    expect(within(summary).getByText("Pending")).toBeInTheDocument();

    const reporter = await screen.findByRole("region", { name: "Reporter" });
    const reported = screen.getByRole("region", { name: "Reported user" });
    expect(await within(reporter).findByText("user_11")).toBeInTheDocument();
    expect(await within(reported).findByText("user_22")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to Report Queue" }),
    ).toHaveAttribute("href", "/reports");
  });

  it("loads investigation workspace notes and evidence through the app shell", async () => {
    await renderAppAt("/investigations?report_id=101");

    const summary = await screen.findByRole("region", {
      name: "Report information",
    });
    expect(within(summary).getByText("101")).toBeInTheDocument();

    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    expect(
      await within(notes).findByText(
        "Initial review confirms the reported thread.",
      ),
    ).toBeInTheDocument();

    const evidence = screen.getByRole("region", { name: "Evidence" });
    expect(
      await within(evidence).findByText("https://example.com/evidence/1"),
    ).toBeInTheDocument();
  });

  it("navigates from the Dashboard shortcut to the pending report filter", async () => {
    const user = userEvent.setup();
    const router = await renderAppAt("/");

    await user.click(
      await screen.findByRole("link", { name: "View pending reports" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports");
      expect(router.state.location.search).toBe("?status=pending");
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "No reports match this status",
      }),
    ).toBeInTheDocument();
  });

  it("loads moderation history from a direct URL through the app shell", async () => {
    await renderAppAt("/moderation?user_id=1001");

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 1001",
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Warning")).toBeInTheDocument();
    expect(
      screen.getByText("Confirmed policy violation after review."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", {
        name: "User 1001 (not found in user list)",
      }),
    ).toBeInTheDocument();
  });

  it("shows an invalid case ID state for non-numeric detail routes", async () => {
    await renderAppAt("/cases/case-456");

    expect(
      screen.getByRole("heading", { level: 2, name: "Invalid case ID" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The case address must contain a positive whole-number case ID.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to Case Management" }),
    ).toHaveAttribute("href", "/cases");
    expect(
      screen.queryByText(/route parameter "case-456"/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/No backend case data is loaded/),
    ).not.toBeInTheDocument();
  });

  it("loads case details and activity through the app shell", async () => {
    await renderAppAt("/cases/456");

    const summary = await screen.findByRole("region", {
      name: "Case information",
    });
    expect(within(summary).getByText("456")).toBeInTheDocument();
    expect(
      within(summary).getByText("Coordinated harassment review"),
    ).toBeInTheDocument();
    expect(within(summary).getByText("Open")).toBeInTheDocument();

    const activity = await screen.findByRole("region", {
      name: "Case activity",
    });
    expect(
      await within(activity).findByRole("article", {
        name: "Case event 901: Case created",
      }),
    ).toBeInTheDocument();

    const associated = await screen.findByRole("region", {
      name: "Associated reports",
    });
    expect(
      within(associated).getByRole("link", { name: "View report 101" }),
    ).toHaveAttribute("href", "/reports/101");
  });

  it.each(["/unknown", "/reports/report-123/edit"])(
    "renders Not Found for unknown route %s",
    async (path) => {
      await renderAppAt(path);

      expect(
        screen.getByRole("heading", { level: 1, name: "Page Not Found" }),
      ).toBeInTheDocument();
    },
  );

  it("navigates from Not Found to the Dashboard", async () => {
    const user = userEvent.setup();
    const router = await renderAppAt("/missing");

    await user.click(
      screen.getByRole("link", { name: "Return to Dashboard" }),
    );

    expect(router.state.location.pathname).toBe("/");
    expect(
      screen.getByRole("heading", { level: 1, name: "Operations Dashboard" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Page Not Found" }),
    ).not.toBeInTheDocument();
  });
});

describe("sidebar navigation", () => {
  it("changes the displayed page through user clicks", async () => {
    const user = userEvent.setup();
    await renderAppAt("/");

    const navigationSequence = [
      ["Report Queue", "Report Queue"],
      ["Investigation Workspace", "Investigation Workspace"],
      ["Case Management", "Case Management"],
      ["Moderation History", "Moderation History"],
      ["Dashboard", "Operations Dashboard"],
    ] as const;

    for (const [linkName, heading] of navigationSequence) {
      await user.click(screen.getByRole("link", { name: linkName }));

      expect(
        screen.getByRole("heading", { level: 1, name: heading }),
      ).toBeInTheDocument();
    }
  });

  it("marks the active link with aria-current=page", async () => {
    const user = userEvent.setup();
    const router = await renderAppAt("/");

    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("link", { name: "Case Management" }),
    ).not.toHaveAttribute("aria-current");

    await user.click(screen.getByRole("link", { name: "Case Management" }));

    expect(router.state.location.pathname).toBe("/cases");
    expect(
      screen.getByRole("link", { name: "Case Management" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it.each([
    ["/reports/report-123", "Report Queue"],
    ["/cases/case-456", "Case Management"],
  ])(
    "keeps the parent link active on %s",
    async (path, activeLinkName) => {
      await renderAppAt(path);

      expect(
        screen.getByRole("link", { name: activeLinkName }),
      ).toHaveAttribute("aria-current", "page");
    },
  );

  it("supports keyboard navigation", async () => {
    const user = userEvent.setup();
    await renderAppAt("/reports");

    await user.tab();
    expect(
      screen.getByRole("link", { name: "Skip to main content" }),
    ).toHaveFocus();

    await user.tab();
    const dashboardLink = screen.getByRole("link", { name: "Dashboard" });
    expect(dashboardLink).toHaveFocus();

    await user.keyboard("{Enter}");

    expect(
      screen.getByRole("heading", { level: 1, name: "Operations Dashboard" }),
    ).toBeInTheDocument();
  });
});

describe("application shell", () => {
  it("renders the expected semantic landmarks and skip link", async () => {
    await renderAppAt("/");

    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main-content");

    const sidebar = screen.getByRole("complementary");
    expect(
      within(sidebar).getByText("Trust & Safety Operations"),
    ).toBeInTheDocument();

    const navigation = screen.getByRole("navigation", {
      name: "Primary navigation",
    });
    expect(within(navigation).getAllByRole("link")).toHaveLength(5);

    const skipLink = screen.getByRole("link", {
      name: "Skip to main content",
    });
    expect(skipLink).toHaveAttribute("href", "#main-content");

    expect(
      within(main).getByRole("heading", {
        level: 1,
        name: "Operations Dashboard",
      }),
    ).toBeInTheDocument();
  });
});

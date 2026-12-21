import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "../app/App";
import { appRoutes } from "../app/router";

function renderAppAt(path: string) {
  const router = createMemoryRouter(appRoutes, {
    initialEntries: [path],
  });
  render(<App router={router} />);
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
  it.each(pageCases)("renders %s with heading %s", (path, heading) => {
    renderAppAt(path);

    expect(
      screen.getByRole("heading", { level: 1, name: heading }),
    ).toBeInTheDocument();
  });

  it("shows detail route parameters without claiming backend data", () => {
    renderAppAt("/reports/report-123");

    expect(
      screen.getByText(/route parameter "report-123"/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No backend report data is loaded/),
    ).toBeInTheDocument();
  });

  it("shows case detail route parameters without claiming backend data", () => {
    renderAppAt("/cases/case-456");

    expect(screen.getByText(/route parameter "case-456"/)).toBeInTheDocument();
    expect(
      screen.getByText(/No backend case data is loaded/),
    ).toBeInTheDocument();
  });

  it.each(["/unknown", "/reports/report-123/edit"])(
    "renders Not Found for unknown route %s",
    (path) => {
      renderAppAt(path);

      expect(
        screen.getByRole("heading", { level: 1, name: "Page Not Found" }),
      ).toBeInTheDocument();
    },
  );

  it("navigates from Not Found to the Dashboard", async () => {
    const user = userEvent.setup();
    const router = renderAppAt("/missing");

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
    renderAppAt("/");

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
    const router = renderAppAt("/");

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
  ])("keeps the parent link active on %s", (path, activeLinkName) => {
    renderAppAt(path);

    expect(
      screen.getByRole("link", { name: activeLinkName }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("supports keyboard navigation", async () => {
    const user = userEvent.setup();
    renderAppAt("/reports");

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
  it("renders the expected semantic landmarks and skip link", () => {
    renderAppAt("/");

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

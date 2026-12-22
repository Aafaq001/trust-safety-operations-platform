import { Link } from "react-router-dom";

const DASHBOARD_LINKS = [
  { to: "/reports?status=pending", label: "View pending reports" },
  { to: "/reports?status=under_review", label: "View under-review reports" },
  { to: "/cases", label: "Open Case Management" },
  { to: "/investigations", label: "Open Investigation Workspace" },
] as const;

export function DashboardNavigation() {
  return (
    <section
      className="report-summary dashboard-navigation"
      aria-labelledby="dashboard-navigation-title"
    >
      <h2 id="dashboard-navigation-title">Operations navigation</h2>
      <nav aria-label="Operations shortcuts">
        <ul className="dashboard-navigation__list">
          {DASHBOARD_LINKS.map((link) => (
            <li key={link.to}>
              <Link className="dashboard-navigation__link" to={link.to}>
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  );
}

import { NavLink } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/useAuth";

const navItems = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/reports", label: "Report Queue", end: false },
  { to: "/investigations", label: "Investigation Workspace", end: false },
  { to: "/cases", label: "Case Management", end: false },
  { to: "/moderation", label: "Moderation History", end: false },
];

export function Sidebar() {
  const { logout } = useAuth();

  return (
    <aside className="app-sidebar">
      <div className="app-brand">
        <span className="app-brand__mark" aria-hidden="true">
          TS
        </span>
        <span className="app-brand__title">Trust &amp; Safety Operations</span>
      </div>
      <nav aria-label="Primary navigation">
        <ul className="nav-list">
          {navItems.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  isActive ? "nav-link nav-link--active" : "nav-link"
                }
              >
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="sidebar-footer">
        <button type="button" className="sidebar-signout" onClick={logout}>
          Sign out
        </button>
      </div>
    </aside>
  );
}

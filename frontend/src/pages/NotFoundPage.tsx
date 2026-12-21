import { Link } from "react-router-dom";
import { PageHeader } from "../components/layout/PageHeader";

export function NotFoundPage() {
  return (
    <>
      <PageHeader
        title="Page Not Found"
        description="The page you requested does not exist in this operations workspace."
      />
      <section className="empty-state" aria-label="Not found navigation">
        <h2>Nothing here</h2>
        <p>Check the address or return to the dashboard to continue.</p>
        <Link className="button-link" to="/">
          Return to Dashboard
        </Link>
      </section>
    </>
  );
}

import { Link } from "react-router-dom";
import { REPORT_STATUSES } from "../types/report";
import type { ReportStatus } from "../types/report";
import { REPORT_STATUS_LABELS } from "../utils/reportPresentation";

interface ReportFiltersProps {
  selectedStatus?: ReportStatus;
}

export function ReportFilters({ selectedStatus }: ReportFiltersProps) {
  const options: Array<{ status?: ReportStatus; label: string }> = [
    { label: "All" },
    ...REPORT_STATUSES.map((status) => ({
      status,
      label: REPORT_STATUS_LABELS[status],
    })),
  ];

  return (
    <nav className="report-filters" aria-label="Filter reports by status">
      <ul className="report-filters__list">
        {options.map((option) => {
          const isSelected = option.status === selectedStatus;
          const to = option.status
            ? `/reports?status=${option.status}`
            : "/reports";
          return (
            <li key={option.status ?? "all"}>
              <Link
                to={to}
                className={
                  isSelected
                    ? "report-filters__link report-filters__link--active"
                    : "report-filters__link"
                }
                aria-current={isSelected ? "true" : undefined}
              >
                {option.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

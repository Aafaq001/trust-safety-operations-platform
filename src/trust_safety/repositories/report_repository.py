"""Database access for reports.

No assignment or decision logic lives here; that belongs to the services.
"""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from trust_safety.db.models import Report


def create_report(session: Session, report: Report) -> Report:
    """Add ``report`` and flush it into the caller's transaction."""
    session.add(report)
    session.flush()
    return report


def get_report_by_id(session: Session, report_id: int) -> Report | None:
    """Return the report with ``report_id``, or ``None`` when absent."""
    return session.scalars(
        select(Report).where(Report.id == report_id)
    ).one_or_none()


def list_reports(session: Session) -> list[Report]:
    """Return every report ordered by ID ascending."""
    return list(session.scalars(select(Report).order_by(Report.id)).all())


def get_reports_for_user(session: Session, user_id: int) -> list[Report]:
    """Return reports where ``user_id`` is the reporter or the reported user."""
    return list(
        session.scalars(
            select(Report)
            .where(
                or_(
                    Report.reporter_id == user_id,
                    Report.reported_user_id == user_id,
                )
            )
            .order_by(Report.id)
        ).all()
    )


def get_reports_by_status(session: Session, status: str) -> list[Report]:
    """Return reports whose status matches exactly, ordered by ID ascending."""
    return list(
        session.scalars(
            select(Report).where(Report.status == status).order_by(Report.id)
        ).all()
    )

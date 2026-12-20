"""SQLAlchemy ORM models mirroring the data dictionary.

Constraints that are true of the data itself (allowed values, uniqueness,
non-negative counters, no self-reports, consistent ban flags, referential
integrity) are enforced by the database. Workflow rules such as "only active
moderators receive assignments" remain business rules for the services.

No cascading deletes are configured: deleting a user or report must never
silently erase moderation history.

Timestamps use ``UTCDateTime``: aware UTC on storage and read; naive values
are rejected.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from trust_safety.db.database import Base, UTCDateTime

ACCOUNT_STATUSES = "('active', 'suspended', 'banned')"
MODERATOR_ROLES = "('moderator', 'senior_moderator', 'administrator')"
REPORT_CATEGORIES = (
    "('harassment', 'spam', 'hate_speech', "
    "'sexual_content', 'fraud', 'impersonation')"
)
REPORT_SEVERITIES = "('low', 'medium', 'high', 'critical')"
REPORT_STATUSES = "('pending', 'under_review', 'resolved', 'dismissed')"
MODERATION_ACTIONS = (
    "('warning', 'suspension', 'ban', 'reinstatement', 'dismissal')"
)
EVIDENCE_TYPES = "('url', 'text_reference', 'external_reference')"
CASE_STATUSES = (
    "('open', 'investigating', 'pending_review', 'resolved', 'closed')"
)
CASE_PRIORITIES = "('low', 'normal', 'high', 'critical')"
CASE_EVENT_TYPES = (
    "('case_created', 'report_added', 'case_assigned', 'case_unassigned', "
    "'status_changed', 'priority_changed')"
)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "length(trim(username)) > 0",
            name="ck_users_username_non_empty",
        ),
        CheckConstraint(
            f"account_status IN {ACCOUNT_STATUSES}",
            name="ck_users_account_status",
        ),
        CheckConstraint(
            "(account_status = 'banned') = is_banned",
            name="ck_users_is_banned_matches_status",
        ),
        CheckConstraint(
            "warnings_count >= 0", name="ck_users_warnings_non_negative"
        ),
        CheckConstraint("bans_count >= 0", name="ck_users_bans_non_negative"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    country: Mapped[str] = mapped_column(String(100), nullable=False)
    account_status: Mapped[str] = mapped_column(String(20), nullable=False)
    warnings_count: Mapped[int] = mapped_column(Integer, nullable=False)
    bans_count: Mapped[int] = mapped_column(Integer, nullable=False)
    is_banned: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class Moderator(Base):
    __tablename__ = "moderators"
    __table_args__ = (
        CheckConstraint(
            "length(trim(username)) > 0",
            name="ck_moderators_username_non_empty",
        ),
        CheckConstraint(
            f"role IN {MODERATOR_ROLES}", name="ck_moderators_role"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    role: Mapped[str] = mapped_column(String(30), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class ModeratorCredential(Base):
    """One Argon2 password hash per moderator; plaintext is never stored."""

    __tablename__ = "moderator_credentials"
    __table_args__ = (
        CheckConstraint(
            "length(trim(password_hash)) > 0",
            name="ck_moderator_credentials_password_hash_non_empty",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    moderator_id: Mapped[int] = mapped_column(
        ForeignKey("moderators.id"), unique=True, nullable=False
    )
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class Report(Base):
    __tablename__ = "reports"
    __table_args__ = (
        CheckConstraint(
            "length(trim(description)) > 0",
            name="ck_reports_description_non_empty",
        ),
        CheckConstraint(
            f"category IN {REPORT_CATEGORIES}", name="ck_reports_category"
        ),
        CheckConstraint(
            f"severity IN {REPORT_SEVERITIES}", name="ck_reports_severity"
        ),
        CheckConstraint(
            f"status IN {REPORT_STATUSES}", name="ck_reports_status"
        ),
        CheckConstraint(
            "reporter_id != reported_user_id", name="ck_reports_no_self_reports"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    reporter_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    reported_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    assigned_moderator_id: Mapped[int | None] = mapped_column(
        ForeignKey("moderators.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class ModerationAction(Base):
    __tablename__ = "moderation_actions"
    __table_args__ = (
        CheckConstraint(
            f"action IN {MODERATION_ACTIONS}",
            name="ck_moderation_actions_action",
        ),
        CheckConstraint(
            "length(trim(reason)) > 0",
            name="ck_moderation_actions_reason_non_empty",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    moderator_id: Mapped[int] = mapped_column(
        ForeignKey("moderators.id"), nullable=False
    )
    report_id: Mapped[int | None] = mapped_column(
        ForeignKey("reports.id"), nullable=True
    )
    action: Mapped[str] = mapped_column(String(30), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class InvestigationNote(Base):
    __tablename__ = "investigation_notes"
    __table_args__ = (
        CheckConstraint(
            "length(trim(content)) > 0",
            name="ck_investigation_notes_content_non_empty",
        ),
        Index(
            "ix_investigation_notes_report_id_created_at_id",
            "report_id",
            "created_at",
            "id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey(
            "reports.id", name="fk_investigation_notes_report_id_reports"
        ),
        nullable=False,
    )
    moderator_id: Mapped[int] = mapped_column(
        ForeignKey(
            "moderators.id",
            name="fk_investigation_notes_moderator_id_moderators",
        ),
        nullable=False,
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class ReportEvidence(Base):
    __tablename__ = "report_evidence"
    __table_args__ = (
        CheckConstraint(
            f"evidence_type IN {EVIDENCE_TYPES}",
            name="ck_report_evidence_evidence_type",
        ),
        CheckConstraint(
            "length(trim(reference)) > 0",
            name="ck_report_evidence_reference_non_empty",
        ),
        CheckConstraint(
            "length(trim(description)) > 0",
            name="ck_report_evidence_description_non_empty",
        ),
        Index(
            "ix_report_evidence_report_id_created_at_id",
            "report_id",
            "created_at",
            "id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", name="fk_report_evidence_report_id_reports"),
        nullable=False,
    )
    submitted_by_moderator_id: Mapped[int] = mapped_column(
        ForeignKey(
            "moderators.id",
            name="fk_report_evidence_submitted_by_moderator_id_moderators",
        ),
        nullable=False,
    )
    evidence_type: Mapped[str] = mapped_column(String(30), nullable=False)
    reference: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class InvestigationCase(Base):
    __tablename__ = "investigation_cases"
    __table_args__ = (
        CheckConstraint(
            "length(trim(title)) > 0",
            name="ck_investigation_cases_title_non_empty",
        ),
        CheckConstraint(
            "description IS NULL OR length(trim(description)) > 0",
            name="ck_investigation_cases_description_non_empty",
        ),
        CheckConstraint(
            f"status IN {CASE_STATUSES}",
            name="ck_investigation_cases_status",
        ),
        CheckConstraint(
            f"priority IN {CASE_PRIORITIES}",
            name="ck_investigation_cases_priority",
        ),
        Index(
            "ix_investigation_cases_assigned_moderator_id",
            "assigned_moderator_id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="open"
    )
    priority: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="normal"
    )
    assigned_moderator_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "moderators.id",
            name="fk_investigation_cases_assigned_moderator_id_moderators",
        ),
        nullable=True,
    )
    created_by_moderator_id: Mapped[int] = mapped_column(
        ForeignKey(
            "moderators.id",
            name="fk_investigation_cases_created_by_moderator_id_moderators",
        ),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class CaseReport(Base):
    __tablename__ = "case_reports"
    __table_args__ = (
        UniqueConstraint("report_id", name="uq_case_reports_report_id"),
        Index("ix_case_reports_case_id", "case_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    case_id: Mapped[int] = mapped_column(
        ForeignKey(
            "investigation_cases.id",
            name="fk_case_reports_case_id_investigation_cases",
        ),
        nullable=False,
    )
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", name="fk_case_reports_report_id_reports"),
        nullable=False,
    )
    added_by_moderator_id: Mapped[int] = mapped_column(
        ForeignKey(
            "moderators.id",
            name="fk_case_reports_added_by_moderator_id_moderators",
        ),
        nullable=False,
    )
    added_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)


class CaseEvent(Base):
    __tablename__ = "case_events"
    __table_args__ = (
        CheckConstraint(
            f"event_type IN {CASE_EVENT_TYPES}",
            name="ck_case_events_event_type",
        ),
        Index(
            "ix_case_events_case_id_created_at_id",
            "case_id",
            "created_at",
            "id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    case_id: Mapped[int] = mapped_column(
        ForeignKey(
            "investigation_cases.id",
            name="fk_case_events_case_id_investigation_cases",
        ),
        nullable=False,
    )
    moderator_id: Mapped[int] = mapped_column(
        ForeignKey(
            "moderators.id",
            name="fk_case_events_moderator_id_moderators",
        ),
        nullable=False,
    )
    event_type: Mapped[str] = mapped_column(String(30), nullable=False)
    details: Mapped[dict] = mapped_column(
        JSON(none_as_null=True), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)

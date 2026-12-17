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
    Boolean,
    CheckConstraint,
    ForeignKey,
    Integer,
    String,
    Text,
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

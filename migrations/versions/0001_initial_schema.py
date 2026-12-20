"""Initial schema: users, moderators, credentials, reports, actions.

Creates the five tables with the same columns, unique constraints, foreign
keys and CHECK constraints as the SQLAlchemy models in
trust_safety.db.models. Timestamps use timezone-aware DateTime columns.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-20

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0001_initial_schema"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("username", sa.String(length=50), nullable=False),
        sa.Column("country", sa.String(length=100), nullable=False),
        sa.Column("account_status", sa.String(length=20), nullable=False),
        sa.Column("warnings_count", sa.Integer(), nullable=False),
        sa.Column("bans_count", sa.Integer(), nullable=False),
        sa.Column("is_banned", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username"),
        sa.CheckConstraint(
            "length(trim(username)) > 0",
            name="ck_users_username_non_empty",
        ),
        sa.CheckConstraint(
            "account_status IN ('active', 'suspended', 'banned')",
            name="ck_users_account_status",
        ),
        sa.CheckConstraint(
            "(account_status = 'banned') = is_banned",
            name="ck_users_is_banned_matches_status",
        ),
        sa.CheckConstraint(
            "warnings_count >= 0", name="ck_users_warnings_non_negative"
        ),
        sa.CheckConstraint(
            "bans_count >= 0", name="ck_users_bans_non_negative"
        ),
    )
    op.create_table(
        "moderators",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("username", sa.String(length=50), nullable=False),
        sa.Column("display_name", sa.String(length=100), nullable=False),
        sa.Column("email", sa.String(length=200), nullable=False),
        sa.Column("role", sa.String(length=30), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username"),
        sa.UniqueConstraint("email"),
        sa.CheckConstraint(
            "length(trim(username)) > 0",
            name="ck_moderators_username_non_empty",
        ),
        sa.CheckConstraint(
            "role IN ('moderator', 'senior_moderator', 'administrator')",
            name="ck_moderators_role",
        ),
    )
    op.create_table(
        "moderator_credentials",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("moderator_id", sa.Integer(), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["moderator_id"], ["moderators.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("moderator_id"),
        sa.CheckConstraint(
            "length(trim(password_hash)) > 0",
            name="ck_moderator_credentials_password_hash_non_empty",
        ),
    )
    op.create_table(
        "reports",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("reporter_id", sa.Integer(), nullable=False),
        sa.Column("reported_user_id", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(length=30), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("severity", sa.String(length=20), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("assigned_moderator_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["assigned_moderator_id"], ["moderators.id"]),
        sa.ForeignKeyConstraint(["reported_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["reporter_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "length(trim(description)) > 0",
            name="ck_reports_description_non_empty",
        ),
        sa.CheckConstraint(
            "category IN ('harassment', 'spam', 'hate_speech', "
            "'sexual_content', 'fraud', 'impersonation')",
            name="ck_reports_category",
        ),
        sa.CheckConstraint(
            "severity IN ('low', 'medium', 'high', 'critical')",
            name="ck_reports_severity",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'under_review', 'resolved', 'dismissed')",
            name="ck_reports_status",
        ),
        sa.CheckConstraint(
            "reporter_id != reported_user_id",
            name="ck_reports_no_self_reports",
        ),
    )
    op.create_table(
        "moderation_actions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("moderator_id", sa.Integer(), nullable=False),
        sa.Column("report_id", sa.Integer(), nullable=True),
        sa.Column("action", sa.String(length=30), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["moderator_id"], ["moderators.id"]),
        sa.ForeignKeyConstraint(["report_id"], ["reports.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "action IN ('warning', 'suspension', 'ban', "
            "'reinstatement', 'dismissal')",
            name="ck_moderation_actions_action",
        ),
        sa.CheckConstraint(
            "length(trim(reason)) > 0",
            name="ck_moderation_actions_reason_non_empty",
        ),
    )


def downgrade() -> None:
    op.drop_table("moderation_actions")
    op.drop_table("reports")
    op.drop_table("moderator_credentials")
    op.drop_table("moderators")
    op.drop_table("users")

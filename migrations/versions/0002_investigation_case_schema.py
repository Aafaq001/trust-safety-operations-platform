"""Investigation and case management schema.

Adds investigation_notes, report_evidence, investigation_cases,
case_reports and case_events with their foreign keys, unique and CHECK
constraints, and query indexes. Timestamps use timezone-aware DateTime
columns. All relationships use explicit foreign keys without cascading
deletes so historical investigation data is never erased automatically.

Revision ID: 0002_investigation_case_schema
Revises: 0001_initial_schema
Create Date: 2026-12-21

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0002_investigation_case_schema"
down_revision: Union[str, Sequence[str], None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "investigation_cases",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default="open",
            nullable=False,
        ),
        sa.Column(
            "priority",
            sa.String(length=20),
            server_default="normal",
            nullable=False,
        ),
        sa.Column("assigned_moderator_id", sa.Integer(), nullable=True),
        sa.Column("created_by_moderator_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["assigned_moderator_id"],
            ["moderators.id"],
            name="fk_investigation_cases_assigned_moderator_id_moderators",
        ),
        sa.ForeignKeyConstraint(
            ["created_by_moderator_id"],
            ["moderators.id"],
            name="fk_investigation_cases_created_by_moderator_id_moderators",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "length(trim(title)) > 0",
            name="ck_investigation_cases_title_non_empty",
        ),
        sa.CheckConstraint(
            "description IS NULL OR length(trim(description)) > 0",
            name="ck_investigation_cases_description_non_empty",
        ),
        sa.CheckConstraint(
            "status IN ('open', 'investigating', 'pending_review', "
            "'resolved', 'closed')",
            name="ck_investigation_cases_status",
        ),
        sa.CheckConstraint(
            "priority IN ('low', 'normal', 'high', 'critical')",
            name="ck_investigation_cases_priority",
        ),
    )
    op.create_index(
        "ix_investigation_cases_assigned_moderator_id",
        "investigation_cases",
        ["assigned_moderator_id"],
        unique=False,
    )
    op.create_table(
        "investigation_notes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("report_id", sa.Integer(), nullable=False),
        sa.Column("moderator_id", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["moderator_id"],
            ["moderators.id"],
            name="fk_investigation_notes_moderator_id_moderators",
        ),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["reports.id"],
            name="fk_investigation_notes_report_id_reports",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "length(trim(content)) > 0",
            name="ck_investigation_notes_content_non_empty",
        ),
    )
    op.create_index(
        "ix_investigation_notes_report_id_created_at_id",
        "investigation_notes",
        ["report_id", "created_at", "id"],
        unique=False,
    )
    op.create_table(
        "report_evidence",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("report_id", sa.Integer(), nullable=False),
        sa.Column("submitted_by_moderator_id", sa.Integer(), nullable=False),
        sa.Column("evidence_type", sa.String(length=30), nullable=False),
        sa.Column("reference", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["reports.id"],
            name="fk_report_evidence_report_id_reports",
        ),
        sa.ForeignKeyConstraint(
            ["submitted_by_moderator_id"],
            ["moderators.id"],
            name="fk_report_evidence_submitted_by_moderator_id_moderators",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "evidence_type IN ('url', 'text_reference', "
            "'external_reference')",
            name="ck_report_evidence_evidence_type",
        ),
        sa.CheckConstraint(
            "length(trim(reference)) > 0",
            name="ck_report_evidence_reference_non_empty",
        ),
        sa.CheckConstraint(
            "length(trim(description)) > 0",
            name="ck_report_evidence_description_non_empty",
        ),
    )
    op.create_index(
        "ix_report_evidence_report_id_created_at_id",
        "report_evidence",
        ["report_id", "created_at", "id"],
        unique=False,
    )
    op.create_table(
        "case_reports",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("case_id", sa.Integer(), nullable=False),
        sa.Column("report_id", sa.Integer(), nullable=False),
        sa.Column("added_by_moderator_id", sa.Integer(), nullable=False),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["added_by_moderator_id"],
            ["moderators.id"],
            name="fk_case_reports_added_by_moderator_id_moderators",
        ),
        sa.ForeignKeyConstraint(
            ["case_id"],
            ["investigation_cases.id"],
            name="fk_case_reports_case_id_investigation_cases",
        ),
        sa.ForeignKeyConstraint(
            ["report_id"],
            ["reports.id"],
            name="fk_case_reports_report_id_reports",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("report_id", name="uq_case_reports_report_id"),
    )
    op.create_index(
        "ix_case_reports_case_id",
        "case_reports",
        ["case_id"],
        unique=False,
    )
    op.create_table(
        "case_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("case_id", sa.Integer(), nullable=False),
        sa.Column("moderator_id", sa.Integer(), nullable=False),
        sa.Column("event_type", sa.String(length=30), nullable=False),
        sa.Column(
            "details", sa.JSON(none_as_null=True), nullable=False
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["case_id"],
            ["investigation_cases.id"],
            name="fk_case_events_case_id_investigation_cases",
        ),
        sa.ForeignKeyConstraint(
            ["moderator_id"],
            ["moderators.id"],
            name="fk_case_events_moderator_id_moderators",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "event_type IN ('case_created', 'report_added', "
            "'case_assigned', 'case_unassigned', 'status_changed', "
            "'priority_changed')",
            name="ck_case_events_event_type",
        ),
    )
    op.create_index(
        "ix_case_events_case_id_created_at_id",
        "case_events",
        ["case_id", "created_at", "id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_table("case_events")
    op.drop_table("case_reports")
    op.drop_table("report_evidence")
    op.drop_table("investigation_notes")
    op.drop_table("investigation_cases")

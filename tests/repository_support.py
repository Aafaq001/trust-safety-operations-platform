"""Shared setup and builders for repository and seed-importer tests."""

import hashlib
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from sqlalchemy import func, select  # noqa: E402
from sqlalchemy.exc import IntegrityError  # noqa: E402

from trust_safety.db.database import (  # noqa: E402
    create_tables,
    make_engine,
    make_session_factory,
)
from trust_safety.db.models import (  # noqa: E402
    CaseEvent,
    CaseReport,
    InvestigationCase,
    InvestigationNote,
    Moderator,
    ModerationAction,
    Report,
    ReportEvidence,
    User,
)

CREATED_AT = datetime(2026, 8, 1, 9, 0, tzinfo=timezone.utc)

SEED_DIR = Path(__file__).resolve().parents[1] / "data" / "seed"
SEED_FILES = ("users.json", "reports.json", "moderators.json")


def seed_digests():
    return {
        name: hashlib.sha256((SEED_DIR / name).read_bytes()).hexdigest()
        for name in SEED_FILES
    }


def user(user_id=1001, username="user_alpha", **overrides):
    values = {
        "id": user_id,
        "username": username,
        "country": "Pakistan",
        "account_status": "active",
        "warnings_count": 0,
        "bans_count": 0,
        "is_banned": False,
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return User(**values)


def moderator(mod_id=2001, username="mod_sarah", **overrides):
    values = {
        "id": mod_id,
        "username": username,
        "display_name": "Sarah Khan",
        "email": f"{username}@example.com",
        "role": "moderator",
        "is_active": True,
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return Moderator(**values)


def report(report_id=5001, reporter_id=1002, reported_user_id=1001, **overrides):
    values = {
        "id": report_id,
        "reporter_id": reporter_id,
        "reported_user_id": reported_user_id,
        "category": "harassment",
        "description": "Repeated abusive messages.",
        "severity": "medium",
        "status": "pending",
        "assigned_moderator_id": None,
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return Report(**values)


def moderation_action(
    action_id=None,
    user_id=1001,
    moderator_id=2001,
    report_id=None,
    **overrides,
):
    values = {
        "user_id": user_id,
        "moderator_id": moderator_id,
        "report_id": report_id,
        "action": "warning",
        "reason": "Repeated prohibited language.",
        "created_at": CREATED_AT,
    }
    if action_id is not None:
        values["id"] = action_id
    values.update(overrides)
    return ModerationAction(**values)


def investigation_note(
    note_id=None,
    report_id=5001,
    moderator_id=2001,
    content="Pattern of suspicious activity observed in the report.",
    created_at=CREATED_AT,
    **overrides,
):
    values = {
        "report_id": report_id,
        "moderator_id": moderator_id,
        "content": content,
        "created_at": created_at,
    }
    if note_id is not None:
        values["id"] = note_id
    values.update(overrides)
    return InvestigationNote(**values)


def report_evidence(
    evidence_id=None,
    report_id=5001,
    submitted_by_moderator_id=2001,
    evidence_type="url",
    reference="https://example.invalid/evidence/123",
    description="Reference to a fictional evidence resource.",
    created_at=CREATED_AT,
    **overrides,
):
    values = {
        "report_id": report_id,
        "submitted_by_moderator_id": submitted_by_moderator_id,
        "evidence_type": evidence_type,
        "reference": reference,
        "description": description,
        "created_at": created_at,
    }
    if evidence_id is not None:
        values["id"] = evidence_id
    values.update(overrides)
    return ReportEvidence(**values)


def investigation_case(
    case_id=None,
    title="Coordinated suspicious account activity",
    description="Investigation into related fictional reports.",
    status="open",
    priority="normal",
    assigned_moderator_id=None,
    created_by_moderator_id=2001,
    created_at=CREATED_AT,
    updated_at=CREATED_AT,
    **overrides,
):
    values = {
        "title": title,
        "description": description,
        "status": status,
        "priority": priority,
        "assigned_moderator_id": assigned_moderator_id,
        "created_by_moderator_id": created_by_moderator_id,
        "created_at": created_at,
        "updated_at": updated_at,
    }
    if case_id is not None:
        values["id"] = case_id
    values.update(overrides)
    return InvestigationCase(**values)


def case_report(
    case_report_id=None,
    case_id=6001,
    report_id=5001,
    added_by_moderator_id=2001,
    added_at=CREATED_AT,
    **overrides,
):
    values = {
        "case_id": case_id,
        "report_id": report_id,
        "added_by_moderator_id": added_by_moderator_id,
        "added_at": added_at,
    }
    if case_report_id is not None:
        values["id"] = case_report_id
    values.update(overrides)
    return CaseReport(**values)


def case_event(
    event_id=None,
    case_id=6001,
    moderator_id=2001,
    event_type="status_changed",
    details="default",
    created_at=CREATED_AT,
    **overrides,
):
    values = {
        "case_id": case_id,
        "moderator_id": moderator_id,
        "event_type": event_type,
        "details": (
            {"previous_status": "open", "new_status": "investigating"}
            if details == "default"
            else details
        ),
        "created_at": created_at,
    }
    if event_id is not None:
        values["id"] = event_id
    values.update(overrides)
    return CaseEvent(**values)


def add_base_records(session):
    """Insert two users and one moderator without using the code under test."""
    session.add_all(
        [user(1001, "user_alpha"), user(1002, "user_beta"), moderator()]
    )
    session.flush()


def table_counts(session):
    return {
        "users": session.scalar(select(func.count()).select_from(User)),
        "moderators": session.scalar(select(func.count()).select_from(Moderator)),
        "reports": session.scalar(select(func.count()).select_from(Report)),
        "moderation_actions": session.scalar(
            select(func.count()).select_from(ModerationAction)
        ),
    }


class RepositoryTestCase(unittest.TestCase):
    """Temporary SQLite database plus a session per test."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        database_url = f"sqlite:///{(Path(self.tmp.name) / 'test.db').as_posix()}"
        self.engine = make_engine(database_url)
        self.addCleanup(self.engine.dispose)
        create_tables(self.engine)
        self.Session = make_session_factory(self.engine)
        self.session = self.open_session()

    def open_session(self):
        session = self.Session()
        self.addCleanup(session.close)
        return session

    def assert_flush_rejected(self, instance):
        self.session.add(instance)
        with self.assertRaises(IntegrityError):
            self.session.flush()
        self.session.rollback()

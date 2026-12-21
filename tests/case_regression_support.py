"""Shared helpers for Part 5 API security and transaction regression tests."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from sqlalchemy import func, select  # noqa: E402

from api_support import ACTIVE_MODERATOR_ID, ApiTestCase, bearer_headers  # noqa: E402
from trust_safety.db.models import (  # noqa: E402
    CaseEvent,
    CaseReport,
    InvestigationCase,
    InvestigationNote,
    ReportEvidence,
)
from trust_safety.repositories import case_event_repository  # noqa: E402

CASES_URL = "/api/v1/cases"
NOTES_URL = "/api/v1/reports/5001/notes"
EVIDENCE_URL = "/api/v1/reports/5001/evidence"
VALID_CASE = {
    "title": "Coordinated account abuse investigation",
    "description": "Related synthetic reports require investigation.",
    "priority": "high",
}
VALID_NOTE = {"content": "Observed a repeated pattern across reports."}
VALID_EVIDENCE = {
    "evidence_type": "url",
    "reference": "https://evidence.invalid/report/5001",
    "description": "Reference to a fictional evidence resource.",
}


def case_url(case_id):
    return f"{CASES_URL}/{case_id}"


class SecurityRegressionTestCase(ApiTestCase):
    """Shared helpers for Part 5 regression tests."""

    def create_case(self, client=None, body=None, params=None, headers=None):
        response = (client or self.client).post(
            CASES_URL,
            json=dict(VALID_CASE if body is None else body),
            params=params,
            headers=headers,
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def add_report(self, case_id, report_id=5001, client=None):
        return (client or self.client).post(
            f"{case_url(case_id)}/reports", json={"report_id": report_id}
        )

    def assign(self, case_id, target=2001, client=None, params=None, headers=None):
        return (client or self.client).patch(
            f"{case_url(case_id)}/assignment",
            json={"target_moderator_id": target},
            params=params,
            headers=headers,
        )

    def unassign(self, case_id, client=None, params=None, headers=None):
        return (client or self.client).delete(
            f"{case_url(case_id)}/assignment",
            params=params,
            headers=headers,
        )

    def set_status(self, case_id, value, client=None, params=None, headers=None):
        return (client or self.client).patch(
            f"{case_url(case_id)}/status",
            json={"status": value},
            params=params,
            headers=headers,
        )

    def set_priority(self, case_id, value, client=None, params=None, headers=None):
        return (client or self.client).patch(
            f"{case_url(case_id)}/priority",
            json={"priority": value},
            params=params,
            headers=headers,
        )

    def count(self, model):
        with self.Session() as fresh:
            return fresh.scalar(select(func.count()).select_from(model))

    def case_count(self):
        return self.count(InvestigationCase)

    def note_count(self):
        return self.count(InvestigationNote)

    def evidence_count(self):
        return self.count(ReportEvidence)

    def association_count(self):
        return self.count(CaseReport)

    def event_count(self):
        return self.count(CaseEvent)

    def events_for(self, case_id):
        with self.Session() as fresh:
            return case_event_repository.get_events_for_case(fresh, case_id)

    def get_json(self, path):
        response = self.client.get(path)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def impersonation_headers(self):
        return {
            **bearer_headers(ACTIVE_MODERATOR_ID),
            "X-Moderator-Id": "2002",
            "X-Authenticated-User": "mod_daniel",
        }

    def assert_generic_500(self, response, sentinel):
        self.assertEqual(response.status_code, 500, response.text)
        self.assertEqual(response.text, "Internal Server Error")
        for leaked in (
            sentinel,
            "Traceback",
            "RuntimeError",
            "SELECT",
            "sqlite",
            ".py",
            "secret",
        ):
            self.assertNotIn(leaked, response.text)

"""HTTP integration tests for investigation notes and report evidence."""

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from api_support import (  # noqa: E402
    ACTIVE_MODERATOR_ID,
    ApiTestCase,
)
from trust_safety.api.dependencies import (  # noqa: E402
    INVALID_TOKEN_DETAIL,
    NOT_AUTHENTICATED_DETAIL,
)
from trust_safety.auth.token import create_access_token  # noqa: E402
from trust_safety.repositories import (  # noqa: E402
    investigation_note_repository,
    report_evidence_repository,
)

NOTES_URL = "/api/v1/reports/5001/notes"
EVIDENCE_URL = "/api/v1/reports/5001/evidence"
NOTE_FIELDS = {
    "id",
    "report_id",
    "moderator_id",
    "content",
    "created_at",
}
EVIDENCE_FIELDS = {
    "id",
    "report_id",
    "submitted_by_moderator_id",
    "evidence_type",
    "reference",
    "description",
    "created_at",
}
VALID_NOTE = {"content": "Possible coordinated account activity."}
VALID_EVIDENCE = {
    "evidence_type": "text_reference",
    "reference": "external-ticket-4821",
    "description": "Reference to a synthetic investigation record.",
}


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def aware_and_recent(testcase, value):
    parsed = datetime.fromisoformat(value)
    testcase.assertIsNotNone(parsed.tzinfo)
    testcase.assertEqual(parsed.utcoffset().total_seconds(), 0)
    elapsed = (datetime.now(timezone.utc) - parsed).total_seconds()
    testcase.assertLess(abs(elapsed), 60)
    return parsed


class InvestigationApiTestCase(ApiTestCase):
    def create_note(self, report_id=5001, body=None, client=None):
        return (client or self.client).post(
            f"/api/v1/reports/{report_id}/notes",
            json=dict(VALID_NOTE if body is None else body),
        )

    def create_evidence(self, report_id=5001, body=None, client=None):
        return (client or self.client).post(
            f"/api/v1/reports/{report_id}/evidence",
            json=dict(VALID_EVIDENCE if body is None else body),
        )

    def get_json(self, path):
        response = self.client.get(path)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def note_count(self):
        fresh = self.open_session()
        return len(investigation_note_repository.list_notes(fresh))

    def evidence_count(self):
        fresh = self.open_session()
        return len(report_evidence_repository.list_evidence(fresh))


class InvestigationAuthenticationTests(InvestigationApiTestCase):
    OPERATIONS = [
        ("POST", NOTES_URL, VALID_NOTE),
        ("GET", NOTES_URL, None),
        ("GET", "/api/v1/notes/1", None),
        ("POST", EVIDENCE_URL, VALID_EVIDENCE),
        ("GET", EVIDENCE_URL, None),
        ("GET", "/api/v1/evidence/1", None),
    ]

    def test_every_investigation_endpoint_rejects_missing_token(self):
        for method, path, body in self.OPERATIONS:
            with self.subTest(method=method, path=path):
                response = self.anonymous_client.request(
                    method, path, json=body
                )
                self.assertEqual(response.status_code, 401, response.text)
                self.assertEqual(
                    response.json(), {"detail": NOT_AUTHENTICATED_DETAIL}
                )

    def test_malformed_invalid_and_expired_tokens_are_rejected(self):
        tokens = {
            "malformed": "not-a-real-jwt",
            "nonexistent moderator": create_access_token(999999),
            "expired": create_access_token(
                ACTIVE_MODERATOR_ID, expires_delta=timedelta(seconds=-1)
            ),
        }
        for path in (NOTES_URL, EVIDENCE_URL):
            for label, token in tokens.items():
                with self.subTest(path=path, token=label):
                    response = self.anonymous_client.get(
                        path, headers=bearer(token)
                    )
                    self.assertEqual(
                        response.status_code, 401, response.text
                    )
                    self.assertEqual(
                        response.json(), {"detail": INVALID_TOKEN_DETAIL}
                    )

    def test_authenticated_requests_succeed(self):
        self.assertEqual(self.create_note().status_code, 201)
        self.assertEqual(self.create_evidence().status_code, 201)
        self.assertEqual(self.client.get(NOTES_URL).status_code, 200)
        self.assertEqual(self.client.get(EVIDENCE_URL).status_code, 200)


class InvestigationNoteApiTests(InvestigationApiTestCase):
    def test_create_note_returns_expected_fields_and_actor(self):
        response = self.create_note()

        self.assertEqual(response.status_code, 201, response.text)
        note = response.json()
        self.assertEqual(set(note), NOTE_FIELDS)
        self.assertEqual(note["report_id"], 5001)
        self.assertEqual(note["moderator_id"], ACTIVE_MODERATOR_ID)
        self.assertEqual(note["content"], VALID_NOTE["content"])
        self.assertGreater(note["id"], 0)
        aware_and_recent(self, note["created_at"])

    def test_actor_comes_from_the_authenticated_moderator(self):
        response = self.create_note(
            client=self.client_for(2002)
        )

        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["moderator_id"], 2002)

    def test_client_cannot_supply_moderator_id_id_or_timestamp(self):
        for field, value in (
            ("moderator_id", 2002),
            ("id", 9999),
            ("created_at", "2020-01-01T00:00:00Z"),
            ("report_id", 5002),
        ):
            with self.subTest(field=field):
                response = self.create_note(
                    body={**VALID_NOTE, field: value}
                )
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.note_count(), 0)

    def test_missing_report_returns_404_without_storing_a_note(self):
        response = self.create_note(report_id=9999)
        self.assertEqual(response.status_code, 404, response.text)
        self.assertEqual(self.note_count(), 0)

    def test_blank_or_missing_content_returns_422(self):
        for body in ({}, {"content": ""}, {"content": "   "}, {"content": None}):
            with self.subTest(body=body):
                self.assertEqual(
                    self.create_note(body=body).status_code, 422
                )
        self.assertEqual(self.note_count(), 0)

    def test_list_notes_returns_notes_for_the_report(self):
        first = self.create_note().json()
        second = self.create_note(
            body={"content": "Second observation."},
            client=self.client_for(2002),
        ).json()

        notes = self.get_json(NOTES_URL)
        self.assertEqual([note["id"] for note in notes], [first["id"], second["id"]])
        self.assertEqual(set(notes[0]), NOTE_FIELDS)

    def test_existing_report_without_notes_returns_empty_list(self):
        self.assertEqual(self.get_json(NOTES_URL), [])

    def test_list_notes_for_nonexistent_report_returns_404(self):
        response = self.client.get("/api/v1/reports/9999/notes")
        self.assertEqual(response.status_code, 404, response.text)

    def test_retrieve_existing_and_missing_note(self):
        created = self.create_note().json()

        self.assertEqual(
            self.get_json(f"/api/v1/notes/{created['id']}"), created
        )
        response = self.client.get("/api/v1/notes/9999")
        self.assertEqual(response.status_code, 404, response.text)

    def test_created_note_persists_for_a_fresh_request(self):
        created = self.create_note().json()
        self.assertEqual(self.get_json(NOTES_URL), [created])


class ReportEvidenceApiTests(InvestigationApiTestCase):
    def test_create_all_supported_evidence_types(self):
        for evidence_type in ("url", "text_reference", "external_reference"):
            with self.subTest(evidence_type=evidence_type):
                response = self.create_evidence(
                    body={
                        "evidence_type": evidence_type,
                        "reference": f"{evidence_type}-reference",
                        "description": "Synthetic evidence reference.",
                    }
                )
                self.assertEqual(response.status_code, 201, response.text)
                evidence = response.json()
                self.assertEqual(set(evidence), EVIDENCE_FIELDS)
                self.assertEqual(evidence["evidence_type"], evidence_type)
                self.assertEqual(evidence["report_id"], 5001)
                self.assertEqual(
                    evidence["submitted_by_moderator_id"],
                    ACTIVE_MODERATOR_ID,
                )
                self.assertEqual(
                    evidence["reference"], f"{evidence_type}-reference"
                )
                aware_and_recent(self, evidence["created_at"])

    def test_actor_comes_from_the_authenticated_moderator(self):
        response = self.create_evidence(client=self.client_for(2002))
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(
            response.json()["submitted_by_moderator_id"], 2002
        )

    def test_client_cannot_supply_moderator_id_or_other_fields(self):
        for field, value in (
            ("moderator_id", 2002),
            ("submitted_by_moderator_id", 2002),
            ("id", 9999),
            ("report_id", 5002),
            ("created_at", "2020-01-01T00:00:00Z"),
        ):
            with self.subTest(field=field):
                response = self.create_evidence(
                    body={**VALID_EVIDENCE, field: value}
                )
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.evidence_count(), 0)

    def test_missing_report_returns_404_without_storing_evidence(self):
        response = self.create_evidence(report_id=9999)
        self.assertEqual(response.status_code, 404, response.text)
        self.assertEqual(self.evidence_count(), 0)

    def test_invalid_evidence_type_returns_422(self):
        response = self.create_evidence(
            body={**VALID_EVIDENCE, "evidence_type": "file_upload"}
        )
        self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.evidence_count(), 0)

    def test_blank_reference_or_description_returns_422(self):
        for body in (
            {**VALID_EVIDENCE, "reference": ""},
            {**VALID_EVIDENCE, "reference": "   "},
            {**VALID_EVIDENCE, "description": ""},
            {**VALID_EVIDENCE, "description": "   "},
        ):
            with self.subTest(body=body):
                self.assertEqual(
                    self.create_evidence(body=body).status_code, 422
                )
        self.assertEqual(self.evidence_count(), 0)

    def test_reference_is_stored_verbatim_as_untrusted_text(self):
        reference = "https://unresolvable.invalid/path?token=not-a-real-token"
        created = self.create_evidence(
            body={**VALID_EVIDENCE, "evidence_type": "url", "reference": reference}
        ).json()

        fresh = self.open_session()
        stored = report_evidence_repository.get_evidence_by_id(
            fresh, created["id"]
        )
        self.assertEqual(stored.reference, reference)

    def test_list_evidence_for_existing_and_missing_reports(self):
        self.assertEqual(self.get_json(EVIDENCE_URL), [])
        created = self.create_evidence().json()
        self.assertEqual(self.get_json(EVIDENCE_URL), [created])

        response = self.client.get("/api/v1/reports/9999/evidence")
        self.assertEqual(response.status_code, 404, response.text)

    def test_retrieve_existing_and_missing_evidence(self):
        created = self.create_evidence().json()
        self.assertEqual(
            self.get_json(f"/api/v1/evidence/{created['id']}"), created
        )
        response = self.client.get("/api/v1/evidence/9999")
        self.assertEqual(response.status_code, 404, response.text)

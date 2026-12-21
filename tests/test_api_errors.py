"""Tests for mapping service exceptions to HTTP errors."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi import HTTPException  # noqa: E402

from trust_safety.api.errors import (  # noqa: E402
    SERVICE_ERROR_TYPES,
    raise_http_error,
)
from trust_safety.services.investigation_note_service import (  # noqa: E402
    InvestigationNoteError,
    NoteModeratorNotFoundError,
)
from trust_safety.services.report_evidence_service import (  # noqa: E402
    EvidenceModeratorNotFoundError,
    ReportEvidenceError,
)


class ModeratorNotFoundMappingTests(unittest.TestCase):
    def test_missing_moderator_errors_map_to_404(self):
        cases = (
            (NoteModeratorNotFoundError, "Moderator 2001 does not exist."),
            (EvidenceModeratorNotFoundError, "Moderator 2002 does not exist."),
        )
        for error_type, message in cases:
            with self.subTest(error_type=error_type.__name__):
                error = error_type(message)

                with self.assertRaises(HTTPException) as ctx:
                    raise_http_error(error)

                self.assertEqual(ctx.exception.status_code, 404)
                self.assertEqual(ctx.exception.detail, message)
                self.assertIs(ctx.exception.__cause__, error)
                self.assertTrue(issubclass(error_type, SERVICE_ERROR_TYPES))

    def test_unmapped_service_error_still_fails_loudly(self):
        for error in (
            InvestigationNoteError("base note error"),
            ReportEvidenceError("base evidence error"),
        ):
            with self.subTest(error_type=type(error).__name__):
                with self.assertRaises(AssertionError):
                    raise_http_error(error)


if __name__ == "__main__":
    unittest.main()

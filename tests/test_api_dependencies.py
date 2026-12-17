"""Lifecycle tests for the request-scoped session dependency."""

import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from trust_safety.api.dependencies import get_session  # noqa: E402


class FakeSession:
    def __init__(self):
        self.closed = False
        self.committed = False
        self.rolled_back = False

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True

    def close(self):
        self.closed = True


class FakeSessionFactory:
    def __init__(self):
        self.sessions = []

    def __call__(self):
        session = FakeSession()
        self.sessions.append(session)
        return session


def request_for(factory):
    return SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(session_factory=factory))
    )


class SessionDependencyTests(unittest.TestCase):
    def setUp(self):
        self.factory = FakeSessionFactory()
        self.session = None

    def test_obtains_a_session_from_the_configured_factory(self):
        generator = get_session(request_for(self.factory))
        self.addCleanup(generator.close)
        self.session = next(generator)
        self.assertEqual(len(self.factory.sessions), 1)
        self.assertIs(self.session, self.factory.sessions[0])

    def test_yields_the_created_session(self):
        generator = get_session(request_for(self.factory))
        self.addCleanup(generator.close)
        yielded = next(generator)
        self.assertIsInstance(yielded, FakeSession)
        self.assertFalse(yielded.closed)

    def test_closes_the_session_after_normal_completion(self):
        generator = get_session(request_for(self.factory))
        session = next(generator)
        self.assertFalse(session.closed)

        with self.assertRaises(StopIteration):
            next(generator)

        self.assertTrue(session.closed)
        self.assertFalse(session.committed)
        self.assertFalse(session.rolled_back)

    def test_closes_the_session_after_an_exception(self):
        generator = get_session(request_for(self.factory))
        session = next(generator)

        with self.assertRaisesRegex(ValueError, "route failed"):
            generator.throw(ValueError("route failed"))

        self.assertTrue(session.closed)
        self.assertFalse(session.committed)
        self.assertFalse(session.rolled_back)

    def test_each_call_creates_its_own_session(self):
        first = get_session(request_for(self.factory))
        second = get_session(request_for(self.factory))
        first_session = next(first)
        second_session = next(second)

        self.assertIsNot(first_session, second_session)
        self.assertEqual(len(self.factory.sessions), 2)

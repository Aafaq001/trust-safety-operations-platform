"""Database access layer.

Repositories read and persist rows through a caller-supplied SQLAlchemy
session. They do not decide business rules and never commit; the caller owns
the transaction.
"""

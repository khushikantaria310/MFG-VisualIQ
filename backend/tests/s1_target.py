import os

from sqlalchemy.engine import make_url

PG_TEST_URL = "postgresql+psycopg://postgres@127.0.0.1:5433/plantguard_test"
POSTGRES_TESTS = os.environ.get("TEST_USE_POSTGRES") == "1"


def checked_test_target(explicit):
    # An exact match also rejects passwords, query overrides and implicit ports.
    if explicit != PG_TEST_URL:
        raise ValueError("Expected the approved password-free 127.0.0.1:5433/plantguard_test URL")
    return make_url(explicit)

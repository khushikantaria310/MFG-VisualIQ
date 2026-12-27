"""Backfill only unambiguous same-organization MAIN assignments."""

import logging

import sqlalchemy as sa
from alembic import op

revision = "0004_plant_admin_and_scope"
down_revision = "0003_full_platform_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    db = op.get_bind()
    db.execute(
        sa.text("""
        UPDATE users SET plant_id = (
            SELECT min(p.id) FROM plants p WHERE p.org_id = users.org_id AND p.code = 'MAIN'
        ) WHERE role <> 'admin' AND plant_id IS NULL AND (
            SELECT count(*) FROM plants p WHERE p.org_id = users.org_id AND p.code = 'MAIN'
        ) = 1
    """)
    )
    unresolved = db.execute(sa.text("SELECT id FROM users WHERE role <> 'admin' AND plant_id IS NULL")).scalars().all()
    if unresolved:
        logging.getLogger("alembic.runtime.migration").warning("Denied unassigned user IDs: %s", unresolved)


def downgrade() -> None:
    # Existing and backfilled MAIN assignments cannot be distinguished safely.
    pass

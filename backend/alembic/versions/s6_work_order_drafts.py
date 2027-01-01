"""Extend existing work orders without reclassifying historical alerts or QA notes."""
import sqlalchemy as sa
from alembic import op

revision = "s6_work_order_drafts"
down_revision = "0005_asset_component_metadata"
branch_labels = None
depends_on = None

TEXT_FIELDS = ("safety_notes", "comments", "rejection_reason", "qa_notes")


def upgrade():
    op.add_column("work_orders", sa.Column("source", sa.String(16), nullable=False, server_default="telemetry"))
    for name in TEXT_FIELDS:
        op.add_column("work_orders", sa.Column(name, sa.Text()))
    op.add_column("work_orders", sa.Column("missing_info", sa.JSON()))
    # SQLite accepts an inline nullable REFERENCES clause without rebuilding the table.
    if op.get_bind().dialect.name == "sqlite":
        op.execute("ALTER TABLE work_orders ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL")
    else:
        op.add_column("work_orders", sa.Column("created_by", sa.Integer(),
                      sa.ForeignKey("users.id", name="fk_wo_creator", ondelete="SET NULL")))


def downgrade():
    if op.get_bind().dialect.name != "sqlite":
        op.drop_constraint("fk_wo_creator", "work_orders", type_="foreignkey")
    for name in ("created_by", "missing_info", *TEXT_FIELDS, "source"):
        op.drop_column("work_orders", name)

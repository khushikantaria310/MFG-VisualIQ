"""Add asset provenance, specifications and component metadata."""

import sqlalchemy as sa
from alembic import op

revision = "0005_asset_component_metadata"
down_revision = "0004_plant_admin_and_scope"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("assets", sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("assets", sa.Column("rated_specs", sa.JSON(), nullable=True))
    op.add_column(
        "asset_types", sa.Column("geometry_is_illustrative", sa.Boolean(), nullable=False, server_default=sa.true())
    )
    for field in ("function", "material", "notes"):
        op.add_column("type_parts", sa.Column(field, sa.Text(), nullable=True))


def downgrade() -> None:
    for field in ("notes", "material", "function"):
        op.drop_column("type_parts", field)
    op.drop_column("asset_types", "geometry_is_illustrative")
    op.drop_column("assets", "rated_specs")
    op.drop_column("assets", "is_demo")
